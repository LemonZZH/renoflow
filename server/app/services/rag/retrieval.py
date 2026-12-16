"""RBAC document filtering, BM25 + vector/pgvector hybrid retrieval, RRF fusion, and calibrated rerank."""
from __future__ import annotations

from collections import Counter
import math
import re
import time
from typing import Any

import httpx
from sqlalchemy import select, text as sql_text
from sqlalchemy.orm import Session

from ... import models as m
from ...config import settings
from ...security import CurrentUser
from ...workflow import owned
from .chunking import tokenize
from .constants import _DOC_PREFIX_RE, _has_pgvector, logger
from .embeddings import _cosine, _current_embedding_spec, _vec_literal, embed_texts


def permitted_documents(db: Session, user: CurrentUser, *, project_id: str | None = None) -> list[m.KnowledgeDocument]:
    """Tenant + role permission filter for knowledge documents."""
    if project_id:
        owned(db, m.Project, project_id, user)
    docs = db.scalars(
        select(m.KnowledgeDocument)
        .where(m.KnowledgeDocument.organization_id == user.organization_id)
        .order_by(m.KnowledgeDocument.created_at.desc())
    ).all()
    if user.role != "customer":
        if project_id:
            return [d for d in docs if d.visibility == "org_shared" or d.project_id == project_id]
        return list(docs)

    own_lead_ids = set(db.scalars(select(m.Lead.id).where(
        m.Lead.organization_id == user.organization_id,
        m.Lead.customer_user_id == user.id,
    )).all())
    own_project_ids = set(db.scalars(select(m.Project.id).where(
        m.Project.organization_id == user.organization_id,
        m.Project.lead_id.in_(own_lead_ids),
    )).all()) if own_lead_ids else set()

    allowed: list[m.KnowledgeDocument] = []
    for d in docs:
        if d.visibility == "org_shared":
            allowed.append(d)
            continue
        if d.visibility == "staff_internal":
            continue
        is_mine = (
            d.uploaded_by == user.id
            or (d.lead_id is not None and d.lead_id in own_lead_ids)
            or (d.project_id is not None and d.project_id in own_project_ids)
        )
        if not is_mine:
            continue
        if project_id and d.project_id not in {None, project_id}:
            continue
        allowed.append(d)
    return allowed


def _bm25_scores(query: str, chunks: list[m.KnowledgeChunk]) -> dict[str, float]:
    q_tokens = tokenize(query)
    if not q_tokens or not chunks:
        return {}
    doc_tokens: list[tuple[str, Counter[str], int]] = []
    df: Counter[str] = Counter()
    total_len = 0
    for chunk in chunks:
        text_for_bm25 = f"{chunk.section} {chunk.content}" if chunk.section else chunk.content
        toks = tokenize(text_for_bm25)
        counts = Counter(toks)
        doc_tokens.append((chunk.id, counts, len(toks)))
        total_len += len(toks)
        for tok in counts:
            df[tok] += 1
    n_docs = len(chunks)
    avgdl = max(1.0, total_len / n_docs)
    k1, b = 1.5, 0.75
    scores: dict[str, float] = {}
    for cid, counts, dl in doc_tokens:
        score = 0.0
        for tok in q_tokens:
            tf = counts.get(tok, 0)
            if tf <= 0:
                continue
            doc_freq = df.get(tok, 0)
            idf = math.log((n_docs - doc_freq + 0.5) / (doc_freq + 0.5) + 1.0)
            score += idf * (tf * (k1 + 1.0)) / (tf + k1 * (1.0 - b + b * dl / avgdl))
        if score > 0:
            scores[cid] = round(score, 6)
    return scores


def _vector_scores(
    db: Session,
    organization_id: str,
    query_vec: list[float],
    chunks: list[m.KnowledgeChunk],
    allowed_doc_ids: list[str],
    limit: int,
) -> tuple[dict[str, float], str]:
    if not chunks or not allowed_doc_ids:
        return {}, "pgvector" if _has_pgvector() else "sqlite"
    if _has_pgvector():
        rows = db.execute(
            sql_text(
                "SELECT id, 1 - (embedding <=> CAST(:qvec AS vector)) AS sim "
                "FROM knowledge_chunks "
                "WHERE organization_id = :org_id AND document_id = ANY(:doc_ids) AND embedding IS NOT NULL "
                "ORDER BY embedding <=> CAST(:qvec AS vector) "
                "LIMIT :lim"
            ),
            {"qvec": _vec_literal(query_vec), "org_id": organization_id, "doc_ids": allowed_doc_ids, "lim": limit},
        ).all()
        return {str(row[0]): round(float(row[1]), 6) for row in rows}, "pgvector"
    scores: dict[str, float] = {}
    mismatched = 0
    for chunk in chunks:
        emb = chunk.embedding_json or []
        if not emb or len(emb) != len(query_vec):
            mismatched += 1
        sim = _cosine(query_vec, emb)
        scores[chunk.id] = round(sim, 6)
    if mismatched:
        logger.warning(
            "Found %d/%d chunks with missing or mismatched embedding dimensions (expected dim=%d); "
            "run reindex_stale_documents() or re-seed knowledge base to refresh embeddings.",
            mismatched,
            len(chunks),
            len(query_vec),
        )
    return scores, "sqlite"


def _external_rerank(query: str, candidates: list[dict[str, Any]]) -> list[dict[str, Any]] | None:
    """Invoke external cross-encoder reranker supporting both Cohere/SiliconFlow/Jina (`results`) and vLLM/BGE (`data`)."""
    url = settings.ai_rerank_url.strip()
    if not url or not candidates:
        return None
    api_key = settings.ai_rerank_api_key.strip()
    headers = {"Authorization": f"Bearer {api_key}"} if api_key else {}
    model = settings.ai_rerank_model.strip() or "rerank"
    try:
        resp = httpx.post(
            url,
            headers=headers,
            json={
                "model": model,
                "query": query,
                "documents": [c["content"] for c in candidates],
                "top_n": len(candidates),
            },
            timeout=min(float(settings.ai_timeout), 20.0),
        )
        resp.raise_for_status()
        body = resp.json()
        raw_items = body.get("results") if isinstance(body, dict) else None
        if not raw_items and isinstance(body, dict):
            raw_items = body.get("data")
        if not isinstance(raw_items, list):
            return None

        best_by_idx: dict[int, float] = {}
        for item in raw_items:
            if not isinstance(item, dict) or "index" not in item:
                continue
            idx = int(item["index"])
            if idx < 0 or idx >= len(candidates):
                continue
            raw_score = item.get("relevance_score")
            if raw_score is None:
                raw_score = item.get("score")
            if raw_score is None:
                continue
            score = round(float(raw_score), 6)
            if idx not in best_by_idx or score > best_by_idx[idx]:
                best_by_idx[idx] = score

        if not best_by_idx:
            return None
        scored = [
            {**candidates[idx], "rerank_score": score}
            for idx, score in best_by_idx.items()
        ]
        return sorted(scored, key=lambda x: x["rerank_score"], reverse=True)
    except Exception as exc:
        logger.warning(
            "External rerank (%s) failed (%s); falling back to builtin_calibrated",
            model,
            type(exc).__name__,
        )
        return None


def _builtin_rerank(query: str, candidates: list[dict[str, Any]]) -> list[dict[str, Any]]:
    # Built-in cross-feature reranker: min-max calibrated RRF + vector + BM25 + pool-IDF coverage & title/section match
    def _minmax(values: list[float]) -> list[float]:
        if not values:
            return []
        lo, hi = min(values), max(values)
        if hi <= 1e-12:
            return [0.0 for _ in values]
        if hi - lo <= 1e-12:
            return [1.0 if v > 0 else 0.0 for v in values]
        return [(v - lo) / (hi - lo) for v in values]

    q_terms = [t for t in dict.fromkeys(tokenize(query)) if len(t) >= 2] or list(dict.fromkeys(tokenize(query)))
    q_clean = re.sub(r"\s+", "", query.lower())
    rrf_norms = _minmax([float(c["rrf_score"]) for c in candidates])
    vec_norms = _minmax([max(0.0, float(c["vector_score"])) for c in candidates])
    bm25_norms = _minmax([max(0.0, float(c["bm25_score"])) for c in candidates])

    combined_texts = []
    header_texts = []
    for cand in candidates:
        content_low = cand["content"].lower()
        section_low = (cand.get("section") or "").lower()
        title_low = _DOC_PREFIX_RE.sub("", (cand.get("document_title") or "").lower()).strip()
        header_texts.append(f"{title_low} {section_low}")
        combined_texts.append(f"{title_low} {section_low} {content_low}")

    pool_n = len(candidates)
    term_idf: dict[str, float] = {}
    for t in q_terms:
        df = sum(1 for txt in combined_texts if t in txt)
        term_idf[t] = math.log((pool_n + 1.0) / (df + 1.0)) + 1.0
    total_idf = sum(term_idf.values()) or 1.0

    reranked: list[dict[str, Any]] = []
    for idx, cand in enumerate(candidates):
        combined = combined_texts[idx]
        header = header_texts[idx]
        idf_coverage = sum(term_idf[t] for t in q_terms if t in combined) / total_idf
        header_coverage = sum(term_idf[t] for t in q_terms if t in header) / total_idf
        phrase_bonus = 0.08 if (len(q_clean) >= 3 and q_clean in re.sub(r"\s+", "", combined)) else 0.0
        section_bonus = round(0.06 * header_coverage, 6)
        score = round(
            0.42 * rrf_norms[idx]
            + 0.34 * vec_norms[idx]
            + 0.14 * bm25_norms[idx]
            + 0.10 * idf_coverage
            + phrase_bonus
            + section_bonus,
            6,
        )
        reranked.append({**cand, "rerank_score": score})
    return sorted(reranked, key=lambda x: x["rerank_score"], reverse=True)


def _rerank_candidates_with_backend(query: str, candidates: list[dict[str, Any]]) -> tuple[list[dict[str, Any]], str]:
    if not candidates:
        return [], "builtin_calibrated"
    ext = _external_rerank(query, candidates)
    if ext is not None:
        model = settings.ai_rerank_model.strip() or "rerank"
        return ext, f"external:{model}"
    return _builtin_rerank(query, candidates), "builtin_calibrated"


def _rerank_candidates(query: str, candidates: list[dict[str, Any]]) -> list[dict[str, Any]]:
    ranked, _ = _rerank_candidates_with_backend(query, candidates)
    return ranked


def retrieve_chunks(
    db: Session,
    user: CurrentUser,
    query: str,
    *,
    top_k: int = 5,
    mode: str = "hybrid",
    use_rerank: bool = True,
    project_id: str | None = None,
) -> dict[str, Any]:
    """Run permission-filtered retrieval (bm25 / vector / hybrid RRF) + optional rerank."""
    started = time.perf_counter()
    docs = permitted_documents(db, user, project_id=project_id)
    if not docs:
        return {
            "query": query,
            "mode": mode,
            "reranked": use_rerank,
            "rerank_backend": "builtin_calibrated" if use_rerank else "none",
            "backend": "pgvector" if _has_pgvector() else "sqlite",
            "embedding_model": _current_embedding_spec()[0],
            "latency_ms": round((time.perf_counter() - started) * 1000),
            "hits": [],
        }

    doc_map = {d.id: d for d in docs}
    allowed_ids = list(doc_map.keys())
    chunks = list(db.scalars(
        select(m.KnowledgeChunk).where(
            m.KnowledgeChunk.organization_id == user.organization_id,
            m.KnowledgeChunk.document_id.in_(allowed_ids),
        )
    ).all())
    if not chunks:
        return {
            "query": query, "mode": mode, "reranked": use_rerank,
            "rerank_backend": "builtin_calibrated" if use_rerank else "none",
            "backend": "pgvector" if _has_pgvector() else "sqlite",
            "embedding_model": _current_embedding_spec()[0],
            "latency_ms": round((time.perf_counter() - started) * 1000), "hits": [],
        }

    chunk_map = {c.id: c for c in chunks}
    bm25_map = _bm25_scores(query, chunks) if mode in {"bm25", "hybrid"} else {}
    vec_map: dict[str, float] = {}
    backend = "pgvector" if _has_pgvector() else "sqlite"
    embed_model = _current_embedding_spec()[0]
    if mode in {"vector", "hybrid"}:
        q_vecs, embed_model = embed_texts([query])
        vec_map, backend = _vector_scores(db, user.organization_id, q_vecs[0], chunks, allowed_ids, limit=max(top_k * 4, 20))

    bm25_ranked = [cid for cid, _ in sorted(bm25_map.items(), key=lambda kv: kv[1], reverse=True)]
    vec_ranked = [cid for cid, _ in sorted(vec_map.items(), key=lambda kv: kv[1], reverse=True)]
    bm25_rank = {cid: rank for rank, cid in enumerate(bm25_ranked, 1)}
    vec_rank = {cid: rank for rank, cid in enumerate(vec_ranked, 1)}

    rrf_k = 60.0
    candidate_ids = set(bm25_ranked[: max(top_k * 4, 20)]) | set(vec_ranked[: max(top_k * 4, 20)])
    candidates: list[dict[str, Any]] = []
    for cid in candidate_ids:
        chunk = chunk_map[cid]
        doc = doc_map[chunk.document_id]
        b_score = bm25_map.get(cid, 0.0)
        v_score = vec_map.get(cid, 0.0)
        if mode == "bm25":
            rrf = (1.0 / (rrf_k + bm25_rank[cid])) if cid in bm25_rank else 0.0
        elif mode == "vector":
            rrf = (1.0 / (rrf_k + vec_rank[cid])) if cid in vec_rank else 0.0
        else:
            rrf = (
                (1.0 / (rrf_k + bm25_rank[cid]) if cid in bm25_rank else 0.0)
                + (1.0 / (rrf_k + vec_rank[cid]) if cid in vec_rank else 0.0)
            )
        candidates.append({
            "chunk_id": chunk.id,
            "document_id": doc.id,
            "document_title": doc.title,
            "source_type": doc.source_type,
            "visibility": doc.visibility,
            "page_number": chunk.page_number,
            "section": chunk.section,
            "citation": f"[{doc.title} p.{chunk.page_number}]",
            "content": chunk.content,
            "bm25_score": b_score,
            "vector_score": v_score,
            "rrf_score": round(rrf, 6),
            "rerank_score": round(rrf, 6),
        })

    if mode == "bm25":
        ordered = sorted(candidates, key=lambda x: (x["bm25_score"], x["chunk_id"]), reverse=True)
    elif mode == "vector":
        ordered = sorted(candidates, key=lambda x: (x["vector_score"], x["chunk_id"]), reverse=True)
    else:
        ordered = sorted(
            candidates,
            key=lambda x: (x["rrf_score"], x["vector_score"], x["bm25_score"], x["chunk_id"]),
            reverse=True,
        )

    pool = ordered[: max(top_k * 3, 12)]
    if use_rerank:
        ranked, rerank_backend = _rerank_candidates_with_backend(query, pool)
        final_hits = ranked[:top_k]
    else:
        final_hits = ordered[:top_k]
        rerank_backend = "none"
    return {
        "query": query,
        "mode": mode,
        "reranked": use_rerank,
        "rerank_backend": rerank_backend,
        "backend": backend,
        "embedding_model": embed_model,
        "latency_ms": round((time.perf_counter() - started) * 1000),
        "hits": final_hits,
    }

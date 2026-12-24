"""Hash & OpenAI-compatible dense embeddings (bge-m3), cosine math, and stale-vector refresh."""
from __future__ import annotations

import hashlib
import math
from typing import Any

import httpx
from sqlalchemy import select, text as sql_text
from sqlalchemy.orm import Session

from ... import models as m
from ...config import settings
from .chunking import _embedding_input, tokenize
from .constants import _has_pgvector, logger


def _l2_normalize(vec: list[float]) -> list[float]:
    norm = math.sqrt(sum(v * v for v in vec))
    if norm <= 1e-12:
        return vec
    return [round(v / norm, 6) for v in vec]


def _hash_embed_one(text: str, dim: int) -> list[float]:
    vec = [0.0] * dim
    toks = tokenize(text)
    if not toks:
        return vec
    for tok in toks:
        digest = hashlib.blake2b(tok.encode("utf-8"), digest_size=8).digest()
        idx = int.from_bytes(digest[:4], "big") % dim
        sign = 1.0 if (digest[4] & 1) else -1.0
        # Weight CJK bigrams and alphanumeric terms higher than single CJK chars
        weight = 1.6 if len(tok) >= 2 else 0.7
        vec[idx] += sign * weight
    return _l2_normalize(vec)


def _fit_dim(vec: list[float], target_dim: int) -> list[float]:
    if len(vec) == target_dim:
        return _l2_normalize(vec)
    if len(vec) > target_dim:
        return _l2_normalize(vec[:target_dim])
    return _l2_normalize(vec + [0.0] * (target_dim - len(vec)))


def _post_embeddings_batch(
    base_url: str,
    headers: dict[str, str],
    model: str,
    batch: list[str],
    dim: int,
) -> list[list[float]]:
    last_exc: Exception | None = None
    for attempt in range(2):
        try:
            resp = httpx.post(
                base_url + "/embeddings",
                headers=headers,
                json={"model": model, "input": batch},
                timeout=settings.ai_timeout,
            )
            resp.raise_for_status()
            rows = sorted(resp.json()["data"], key=lambda item: item.get("index", 0))
            return [_fit_dim([float(x) for x in row["embedding"]], dim) for row in rows]
        except httpx.HTTPStatusError as exc:
            last_exc = exc
            # If a multi-item batch got 400 (e.g. token limit / batch cap on local servers),
            # split into single-item calls before retrying or falling back.
            if exc.response.status_code == 400 and len(batch) > 1:
                out: list[list[float]] = []
                for item in batch:
                    out.extend(_post_embeddings_batch(base_url, headers, model, [item[:1800]], dim))
                return out
            if exc.response.status_code in {400, 429, 500, 502, 503, 504} and attempt == 0:
                continue
            raise
        except httpx.HTTPError as exc:
            last_exc = exc
            if attempt == 0:
                continue
            raise
    if last_exc is not None:
        raise last_exc
    return []


def embed_texts(texts: list[str]) -> tuple[list[list[float]], str]:
    """Generate L2-normalized embeddings via OpenAI-compatible /embeddings or local deterministic hash."""
    dim = max(64, int(settings.ai_embedding_dim))
    if not texts:
        return [], f"hash-{dim}"
    if settings.ai_embedding_provider == "openai":
        base_url = (settings.ai_embedding_base_url or settings.ai_base_url).rstrip("/")
        api_key = settings.ai_embedding_api_key or settings.ai_api_key
        headers = {"Authorization": f"Bearer {api_key}"} if api_key else {}
        model = settings.ai_embedding_model
        vectors: list[list[float]] = []
        batch_size = 16
        try:
            for start in range(0, len(texts), batch_size):
                batch = texts[start:start + batch_size]
                vectors.extend(_post_embeddings_batch(base_url, headers, model, batch, dim))
            return vectors, model
        except Exception as exc:
            logger.warning("OpenAI embedding call failed (%s), falling back to hash-%d", exc, dim)
            return [_hash_embed_one(t, dim) for t in texts], f"hash-{dim}"
    return [_hash_embed_one(t, dim) for t in texts], f"hash-{dim}"


def _cosine(a: list[float], b: list[float]) -> float:
    if not a or not b or len(a) != len(b):
        return 0.0
    return sum(x * y for x, y in zip(a, b))


def _current_embedding_spec() -> tuple[str, int]:
    dim = max(64, int(settings.ai_embedding_dim))
    if settings.ai_embedding_provider == "openai":
        return settings.ai_embedding_model, dim
    return f"hash-{dim}", dim


def _vec_literal(vec: list[float]) -> str:
    return "[" + ",".join(f"{v:.6f}" for v in vec) + "]"


def _chunks_need_reembed(
    db: Session,
    doc_id: str,
    chunk_rows: list[m.KnowledgeChunk],
    target_model: str,
    target_dim: int,
) -> bool:
    if not chunk_rows:
        return True
    for row in chunk_rows:
        if row.embedding_model != target_model or row.embedding_dim != target_dim:
            return True
        if not isinstance(row.embedding_json, list) or len(row.embedding_json) != target_dim:
            return True
    if _has_pgvector():
        null_count = int(
            db.execute(
                sql_text("SELECT COUNT(*) FROM knowledge_chunks WHERE document_id = :doc_id AND embedding IS NULL"),
                {"doc_id": doc_id},
            ).scalar() or 0
        )
        if null_count > 0:
            return True
    return False


def _refresh_chunk_embeddings(db: Session, title: str, chunk_rows: list[m.KnowledgeChunk]) -> int:
    if not chunk_rows:
        return 0
    embed_inputs = [_embedding_input(title, row.section, row.content) for row in chunk_rows]
    vectors, embed_model = embed_texts(embed_inputs)
    dim = len(vectors[0]) if vectors else max(64, int(settings.ai_embedding_dim))
    for row, vec in zip(chunk_rows, vectors):
        row.embedding_json = vec
        row.embedding_model = embed_model
        row.embedding_dim = dim
    db.flush()
    if _has_pgvector():
        for row, vec in zip(chunk_rows, vectors):
            db.execute(
                sql_text("UPDATE knowledge_chunks SET embedding = CAST(:vec AS vector) WHERE id = :id"),
                {"vec": _vec_literal(vec), "id": row.id},
            )
    return len(chunk_rows)


def reindex_stale_documents(db: Session, organization_id: str | None = None) -> dict[str, Any]:
    """Recompute stale chunk embeddings in-place while preserving KnowledgeDocument.id."""
    target_model, target_dim = _current_embedding_spec()
    stmt = select(m.KnowledgeDocument).order_by(m.KnowledgeDocument.created_at.asc(), m.KnowledgeDocument.id.asc())
    if organization_id is not None:
        stmt = stmt.where(m.KnowledgeDocument.organization_id == organization_id)
    docs = list(db.scalars(stmt).all())

    refreshed_documents = 0
    refreshed_chunks = 0
    skipped_documents = 0
    for doc in docs:
        chunk_rows = list(db.scalars(
            select(m.KnowledgeChunk)
            .where(m.KnowledgeChunk.document_id == doc.id)
            .order_by(m.KnowledgeChunk.chunk_index.asc(), m.KnowledgeChunk.id.asc())
        ).all())
        if not chunk_rows:
            skipped_documents += 1
            continue
        if not _chunks_need_reembed(db, doc.id, chunk_rows, target_model, target_dim):
            skipped_documents += 1
            continue
        refreshed_chunks += _refresh_chunk_embeddings(db, doc.title, chunk_rows)
        refreshed_documents += 1

    if refreshed_documents:
        logger.info(
            "Reindexed %d stale documents (%d chunks) for org=%s using %s (dim=%d)",
            refreshed_documents,
            refreshed_chunks,
            organization_id or "*",
            target_model,
            target_dim,
        )
    return {
        "checked_documents": len(docs),
        "refreshed_documents": refreshed_documents,
        "refreshed_chunks": refreshed_chunks,
        "skipped_documents": skipped_documents,
        "embedding_model": target_model,
        "embedding_dim": target_dim,
    }

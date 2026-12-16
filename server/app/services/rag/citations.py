"""Pre-generation grounding gate, refusal detection, and deterministic citation verification."""
from __future__ import annotations

import json
import re
from typing import Any

from ...config import settings
from .chunking import _normalize_doc_title
from .constants import (
    _BRACKET_SPAN_RE,
    _DOC_PREFIX_RE,
    _PAGE_NUM_RE,
    _REFUSAL_PATTERNS,
    _SINGLE_CITE_RE,
    _WORD_RE,
    REFUSAL_TAG,
    logger,
)


def detect_refusal(answer_text: str) -> bool:
    """Detect whether an answer represents a controlled refusal rather than a substantive KB answer."""
    text = (answer_text or "").strip()
    if not text:
        return True
    if text.startswith(REFUSAL_TAG) or REFUSAL_TAG in text[:80]:
        return True
    head = text[:240]
    return any(pat in head for pat in _REFUSAL_PATTERNS)


def assess_retrieval_grounding(
    query: str,
    hits: list[dict[str, Any]],
    *,
    mode: str = "hybrid",
    embedding_model: str = "",
) -> dict[str, Any]:
    """Deterministic pre-generation relevance gate using raw (unnormalized) BM25 & vector scores."""
    if not hits:
        return {
            "grounded": False,
            "reason": "no_hits",
            "max_vector_score": 0.0,
            "max_bm25_score": 0.0,
        }
    max_vec = max(float(h.get("vector_score") or 0.0) for h in hits)
    max_bm25 = max(float(h.get("bm25_score") or 0.0) for h in hits)
    is_hash = embedding_model.startswith("hash-") or (
        not embedding_model and settings.ai_embedding_provider != "openai"
    )

    grounded = True
    if mode == "bm25":
        grounded = max_bm25 >= settings.rag_min_bm25_score and max_bm25 > 0.0
    elif not is_hash:
        if mode == "vector":
            grounded = max_vec >= settings.rag_min_vector_score
        else:
            q_codes = [w.lower() for w in _WORD_RE.findall(query) if len(w) >= 4]
            top_haystack = " ".join(
                f"{h.get('document_title') or ''} {h.get('content') or ''}" for h in hits[:2]
            ).lower()
            has_exact_code = bool(q_codes and any(code in top_haystack for code in q_codes))
            grounded = (
                max_vec >= settings.rag_min_vector_score
                or (has_exact_code and max_bm25 >= settings.rag_min_bm25_score)
            )
    else:
        if mode == "vector":
            grounded = max_vec >= settings.rag_min_hash_vector_score
        else:
            grounded = (
                max_bm25 >= settings.rag_min_bm25_score
                or max_vec >= settings.rag_min_hash_vector_score
            )

    return {
        "grounded": grounded,
        "reason": "ok" if grounded else "low_relevance",
        "max_vector_score": round(max_vec, 6),
        "max_bm25_score": round(max_bm25, 6),
    }


def verify_citations(
    answer_text: str,
    hits: list[dict[str, Any]],
    *,
    refused: bool = False,
) -> dict[str, Any]:
    """Deterministically verify all [document_title p.X] citations against this turn's retrieved hits."""
    hit_by_key: dict[tuple[str, int], dict[str, Any]] = {}
    retrieved_titles: set[str] = set()
    for hit in hits:
        doc_title = str(hit.get("document_title") or "").strip()
        page_num = int(hit.get("page_number") or 0)
        if not doc_title or page_num <= 0:
            continue
        full_norm = _normalize_doc_title(doc_title)
        stripped_norm = _normalize_doc_title(_DOC_PREFIX_RE.sub("", doc_title))
        for norm in {full_norm, stripped_norm}:
            if norm:
                retrieved_titles.add(norm)
                hit_by_key.setdefault((norm, page_num), hit)

    verified: list[dict[str, Any]] = []
    ungrounded: list[dict[str, Any]] = []
    seen_verified: set[tuple[str, int]] = set()
    seen_ungrounded: set[tuple[str, int]] = set()

    for span_match in _BRACKET_SPAN_RE.finditer(answer_text or ""):
        inner = span_match.group(1)
        for part in re.split(r"[;；]", inner):
            m_cite = _SINGLE_CITE_RE.match(part)
            if not m_cite:
                continue
            cited_title = m_cite.group(1).strip()
            pages = [int(p) for p in _PAGE_NUM_RE.findall(m_cite.group(2))]
            t_full = _normalize_doc_title(cited_title)
            t_stripped = _normalize_doc_title(_DOC_PREFIX_RE.sub("", cited_title))
            for page_num in pages:
                raw_ref = f"[{cited_title} p.{page_num}]"
                matched_hit = hit_by_key.get((t_full, page_num)) or hit_by_key.get((t_stripped, page_num))
                if matched_hit is not None:
                    v_key = (str(matched_hit["document_id"]), page_num)
                    if v_key not in seen_verified:
                        seen_verified.add(v_key)
                        verified.append({
                            "raw": raw_ref,
                            "canonical": matched_hit["citation"],
                            "document_id": matched_hit["document_id"],
                            "title": matched_hit["document_title"],
                            "page_number": page_num,
                        })
                else:
                    u_key = (t_full or cited_title, page_num)
                    if u_key not in seen_ungrounded:
                        seen_ungrounded.add(u_key)
                        title_seen = bool(
                            (t_full and t_full in retrieved_titles)
                            or (t_stripped and t_stripped in retrieved_titles)
                        )
                        ungrounded.append({
                            "raw": raw_ref,
                            "title": cited_title,
                            "page_number": page_num,
                            "reason": "page_not_in_retrieved_hits" if title_seen else "document_not_in_retrieved_hits",
                        })

    v_count = len(verified)
    u_count = len(ungrounded)
    total = v_count + u_count
    if u_count > 0:
        status = "ungrounded_detected"
    elif refused:
        status = "refused"
    elif v_count > 0:
        status = "verified"
    else:
        status = "no_citations"

    return {
        "status": status,
        "total_refs": total,
        "verified_count": v_count,
        "ungrounded_count": u_count,
        "verified_citations": verified,
        "ungrounded_citations": ungrounded,
        "ungrounded_refs": [u["raw"] for u in ungrounded],
        "citation_precision": round(v_count / total, 4) if total > 0 else None,
    }


def _log_ungrounded_citations(trace_id: str, query: str, citation_check: dict[str, Any]) -> None:
    if citation_check.get("ungrounded_count", 0) <= 0:
        return
    logger.warning(json.dumps({
        "event": "rag_ungrounded_citation",
        "trace_id": trace_id,
        "query": query[:200],
        "verified_count": citation_check["verified_count"],
        "ungrounded_count": citation_check["ungrounded_count"],
        "ungrounded_refs": citation_check["ungrounded_refs"],
        "status": citation_check["status"],
    }, ensure_ascii=False))


def _citations_from_hits(hits: list[dict[str, Any]]) -> list[dict[str, Any]]:
    citations: list[dict[str, Any]] = []
    seen: set[tuple[str, int]] = set()
    for hit in hits:
        key = (hit["document_id"], hit["page_number"])
        if key not in seen:
            seen.add(key)
            citations.append({
                "document_id": hit["document_id"],
                "title": hit["document_title"],
                "page_number": hit["page_number"],
                "section": hit.get("section"),
                "citation": hit["citation"],
                "snippet": hit["content"][:180],
            })
    return citations

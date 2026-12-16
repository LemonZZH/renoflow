"""Home-renovation RAG package: chunk -> embed -> BM25 + vector (RRF) -> rerank -> cited answer.

Re-exports all public and internal symbols previously defined in ``app.services.rag``
(including ``httpx``, ``settings``, and ``has_pgvector`` for monkeypatch compatibility).
"""
from __future__ import annotations

import httpx

from ...config import settings
from ...db import has_pgvector
from .chat import (
    answer_with_citations,
    run_knowledge_chat_stream,
)
from .chunking import (
    _embedding_input,
    _normalize_doc_title,
    build_retrieval_query,
    chunk_segments,
    parse_document_segments,
    tokenize,
)
from .citations import (
    _citations_from_hits,
    _log_ungrounded_citations,
    assess_retrieval_grounding,
    detect_refusal,
    verify_citations,
)
from .constants import (
    LOW_RELEVANCE_REFUSAL_ANSWER,
    NO_HITS_REFUSAL_ANSWER,
    REFUSAL_TAG,
    _BRACKET_SPAN_RE,
    _CJK_RE,
    _CJK_STOPCHARS,
    _DOC_PREFIX_RE,
    _FOLLOWUP_PREFIXES,
    _MODE_LABELS,
    _PAGE_NUM_RE,
    _RAG_AGENT_SYSTEM_PROMPT,
    _RAG_GROUNDED_SYSTEM_PROMPT,
    _REFUSAL_PATTERNS,
    _SINGLE_CITE_RE,
    _WORD_RE,
    logger,
)
from .tools import (
    _KB_CHAT_TOOLS,
    _ROLE_MENTION_HINTS,
    _collect_viewer_forbidden_terms,
    _extract_mentioned_users,
    _lookup_standard_topics,
    _lookup_workspace_directory,
    _parse_tool_arguments,
    _run_kb_tool,
)
from .embeddings import (
    _chunks_need_reembed,
    _cosine,
    _current_embedding_spec,
    _fit_dim,
    _hash_embed_one,
    _l2_normalize,
    _refresh_chunk_embeddings,
    _vec_literal,
    embed_texts,
    reindex_stale_documents,
)
from .retrieval import (
    _bm25_scores,
    _builtin_rerank,
    _external_rerank,
    _rerank_candidates,
    _rerank_candidates_with_backend,
    _vector_scores,
    permitted_documents,
    retrieve_chunks,
)
from .seed import (
    delete_documents_for_assets,
    index_document,
    seed_builtin_kb,
)

__all__ = [
    "httpx",
    "settings",
    "has_pgvector",
    "logger",
    "_CJK_RE",
    "_WORD_RE",
    "_CJK_STOPCHARS",
    "_DOC_PREFIX_RE",
    "_FOLLOWUP_PREFIXES",
    "_BRACKET_SPAN_RE",
    "_SINGLE_CITE_RE",
    "_PAGE_NUM_RE",
    "REFUSAL_TAG",
    "NO_HITS_REFUSAL_ANSWER",
    "LOW_RELEVANCE_REFUSAL_ANSWER",
    "_REFUSAL_PATTERNS",
    "_RAG_GROUNDED_SYSTEM_PROMPT",
    "_RAG_AGENT_SYSTEM_PROMPT",
    "_MODE_LABELS",
    "_KB_CHAT_TOOLS",
    "_ROLE_MENTION_HINTS",
    "_lookup_standard_topics",
    "chunk_segments",
    "parse_document_segments",
    "tokenize",
    "_embedding_input",
    "_normalize_doc_title",
    "build_retrieval_query",
    "_l2_normalize",
    "_hash_embed_one",
    "_fit_dim",
    "embed_texts",
    "_cosine",
    "_current_embedding_spec",
    "_vec_literal",
    "_chunks_need_reembed",
    "_refresh_chunk_embeddings",
    "reindex_stale_documents",
    "index_document",
    "seed_builtin_kb",
    "delete_documents_for_assets",
    "permitted_documents",
    "_bm25_scores",
    "_vector_scores",
    "_external_rerank",
    "_builtin_rerank",
    "_rerank_candidates_with_backend",
    "_rerank_candidates",
    "retrieve_chunks",
    "detect_refusal",
    "assess_retrieval_grounding",
    "verify_citations",
    "_log_ungrounded_citations",
    "_citations_from_hits",
    "_extract_mentioned_users",
    "_parse_tool_arguments",
    "_collect_viewer_forbidden_terms",
    "_lookup_workspace_directory",
    "_run_kb_tool",
    "answer_with_citations",
    "run_knowledge_chat_stream",
]

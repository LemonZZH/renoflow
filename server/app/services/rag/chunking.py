"""Document slicing, CJK tokenization, contextualized embedding formatting, and follow-up query rewriting."""
from __future__ import annotations

import re

from ..parsers import chunk_segments, parse_document_segments
from .constants import (
    _CJK_RE,
    _CJK_STOPCHARS,
    _DOC_PREFIX_RE,
    _FOLLOWUP_PREFIXES,
    _WORD_RE,
)


def tokenize(text: str) -> list[str]:
    """Chinese-friendly tokenizer: stopword-filtered CJK unigrams + bigrams + lowercase ASCII/number terms."""
    tokens: list[str] = []
    for run in _CJK_RE.findall(text):
        for ch in run:
            if ch not in _CJK_STOPCHARS:
                tokens.append(ch)
        if len(run) >= 2:
            for i in range(len(run) - 1):
                bg = run[i:i + 2]
                if not (bg[0] in _CJK_STOPCHARS and bg[1] in _CJK_STOPCHARS):
                    tokens.append(bg)
    tokens.extend(w.lower() for w in _WORD_RE.findall(text))
    return tokens


def _embedding_input(title: str, section: str | None, content: str) -> str:
    """Build contextualized chunk text (document title + section + body) for dense embedding."""
    clean_title = _DOC_PREFIX_RE.sub("", title or "").strip()
    clean_section = (section or "").strip()
    header_parts = [p for p in (clean_title, clean_section) if p and p != "正文"]
    if header_parts:
        return "｜".join(header_parts) + "\n" + content
    return content


def _normalize_doc_title(title: str) -> str:
    cleaned = re.sub(r"\s+", "", (title or "").strip()).lower()
    return re.sub(r"\.(?:md|txt|pdf|docx)$", "", cleaned)


def build_retrieval_query(query: str, history: list[dict[str, str]] | None = None) -> str:
    """Enrich short multi-turn follow-up queries with the previous user turn for better recall."""
    clean = query.strip()
    if not history:
        return clean
    prev_users = [
        str(turn.get("content", "")).strip()
        for turn in history
        if turn.get("role") == "user" and str(turn.get("content", "")).strip()
    ]
    if not prev_users:
        return clean
    if len(clean) <= 24 or clean.startswith(_FOLLOWUP_PREFIXES):
        return f"{prev_users[-1][:200]} {clean}"
    return clean


__all__ = [
    "chunk_segments",
    "parse_document_segments",
    "tokenize",
    "_embedding_input",
    "_normalize_doc_title",
    "build_retrieval_query",
]

"""Document indexing, built-in KB seeding, and cascade deletion for RAG."""
from __future__ import annotations

import hashlib
from pathlib import Path

from sqlalchemy import delete, or_, select, text as sql_text
from sqlalchemy.orm import Session

from ... import models as m
from ...config import settings
from .chunking import _embedding_input, chunk_segments, parse_document_segments
from .constants import _has_pgvector
from .embeddings import (
    _chunks_need_reembed,
    _current_embedding_spec,
    _refresh_chunk_embeddings,
    _vec_literal,
    embed_texts,
)


def index_document(
    db: Session,
    organization_id: str,
    title: str,
    segments: list[dict],
    *,
    visibility: str = "org_shared",
    source_type: str = "kb",
    asset_id: str | None = None,
    lead_id: str | None = None,
    project_id: str | None = None,
    uploaded_by: str | None = None,
) -> m.KnowledgeDocument | None:
    """Chunk, embed, and store a document idempotently with provenance (page + section)."""
    chunks = chunk_segments(segments)
    if not chunks:
        return None
    joined = "\n".join(c["content"] for c in chunks)
    digest = hashlib.sha256(f"{title}\n{joined}".encode("utf-8")).hexdigest()
    existing = db.scalar(select(m.KnowledgeDocument).where(
        m.KnowledgeDocument.organization_id == organization_id,
        m.KnowledgeDocument.content_sha256 == digest,
        m.KnowledgeDocument.asset_id == asset_id,
    ))
    if existing:
        target_model, target_dim = _current_embedding_spec()
        existing_chunks = list(db.scalars(
            select(m.KnowledgeChunk)
            .where(m.KnowledgeChunk.document_id == existing.id)
            .order_by(m.KnowledgeChunk.chunk_index.asc(), m.KnowledgeChunk.id.asc())
        ).all())
        if not _chunks_need_reembed(db, existing.id, existing_chunks, target_model, target_dim):
            return existing
        if existing_chunks and len(existing_chunks) == len(chunks):
            _refresh_chunk_embeddings(db, existing.title, existing_chunks)
            return existing
        if existing_chunks:
            db.execute(delete(m.KnowledgeChunk).where(m.KnowledgeChunk.document_id == existing.id))
        embed_inputs = [_embedding_input(existing.title, c.get("section"), c["content"]) for c in chunks]
        vectors, embed_model = embed_texts(embed_inputs)
        dim = len(vectors[0]) if vectors else target_dim
        rebuilt_rows: list[tuple[m.KnowledgeChunk, list[float]]] = []
        for item, vec in zip(chunks, vectors):
            row = m.KnowledgeChunk(
                organization_id=organization_id,
                document_id=existing.id,
                chunk_index=item["chunk_index"],
                page_number=item["page_number"],
                section=item.get("section"),
                content=item["content"],
                embedding_json=vec,
                embedding_model=embed_model,
                embedding_dim=dim,
            )
            db.add(row)
            rebuilt_rows.append((row, vec))
        existing.chunk_count = len(chunks)
        db.flush()
        if _has_pgvector():
            for row, vec in rebuilt_rows:
                db.execute(
                    sql_text("UPDATE knowledge_chunks SET embedding = CAST(:vec AS vector) WHERE id = :id"),
                    {"vec": _vec_literal(vec), "id": row.id},
                )
        return existing

    embed_inputs = [_embedding_input(title, c.get("section"), c["content"]) for c in chunks]
    vectors, embed_model = embed_texts(embed_inputs)
    doc = m.KnowledgeDocument(
        organization_id=organization_id,
        asset_id=asset_id,
        lead_id=lead_id,
        project_id=project_id,
        uploaded_by=uploaded_by,
        visibility=visibility,
        source_type=source_type,
        title=title[:240],
        content_sha256=digest,
        chunk_count=len(chunks),
    )
    db.add(doc)
    db.flush()

    dim = len(vectors[0]) if vectors else max(64, int(settings.ai_embedding_dim))
    chunk_rows: list[tuple[m.KnowledgeChunk, list[float]]] = []
    for item, vec in zip(chunks, vectors):
        row = m.KnowledgeChunk(
            organization_id=organization_id,
            document_id=doc.id,
            chunk_index=item["chunk_index"],
            page_number=item["page_number"],
            section=item.get("section"),
            content=item["content"],
            embedding_json=vec,
            embedding_model=embed_model,
            embedding_dim=dim,
        )
        db.add(row)
        chunk_rows.append((row, vec))
    db.flush()

    if _has_pgvector():
        for row, vec in chunk_rows:
            db.execute(
                sql_text("UPDATE knowledge_chunks SET embedding = CAST(:vec AS vector) WHERE id = :id"),
                {"vec": _vec_literal(vec), "id": row.id},
            )
    return doc


def seed_builtin_kb(db: Session, organization_id: str, kb_dir: Path | None = None) -> list[m.KnowledgeDocument]:
    if kb_dir is not None:
        root = kb_dir
    else:
        resolved = Path(__file__).resolve()
        candidates = [
            resolved.parents[4] / "examples" / "kb",
            resolved.parents[3] / "examples" / "kb",
            resolved.parents[2] / "examples" / "kb",
        ]
        root = next((p for p in candidates if p.is_dir()), candidates[0])
    if not root.is_dir():
        return []
    docs: list[m.KnowledgeDocument] = []
    for path in sorted(root.glob("*.md")):
        segments, _, _ = parse_document_segments(path.read_bytes(), ".md")
        doc = index_document(
            db,
            organization_id=organization_id,
            title=path.stem,
            segments=segments,
            visibility="org_shared",
            source_type="kb",
        )
        if doc is not None:
            docs.append(doc)
    return docs


def delete_documents_for_assets(db: Session, asset_ids: list[str], lead_ids: list[str], project_ids: list[str]) -> None:
    clauses = []
    if asset_ids:
        clauses.append(m.KnowledgeDocument.asset_id.in_(asset_ids))
    if lead_ids:
        clauses.append(m.KnowledgeDocument.lead_id.in_(lead_ids))
    if project_ids:
        clauses.append(m.KnowledgeDocument.project_id.in_(project_ids))
    if not clauses:
        return
    doc_ids = set(db.scalars(select(m.KnowledgeDocument.id).where(or_(*clauses))).all())
    if doc_ids:
        db.execute(delete(m.KnowledgeChunk).where(m.KnowledgeChunk.document_id.in_(doc_ids)))
        db.execute(delete(m.KnowledgeDocument).where(m.KnowledgeDocument.id.in_(doc_ids)))

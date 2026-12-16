"""Reconcile pgvector embedding column dimension with AI_EMBEDDING_DIM (e.g. 768 -> 1024 for bge-m3).

Revision ID: 20261216_0002
Revises: 20261210_0001
Create Date: 2026-12-16
"""
import logging

from alembic import op
from sqlalchemy import text

from app.config import settings

logger = logging.getLogger("renoflow.alembic.20261216_0002")

revision = "20261216_0002"
down_revision = "20261210_0001"
branch_labels = None
depends_on = None


def _reconcile_vector_dim(target_dim: int) -> None:
    bind = op.get_bind()
    if bind.dialect.name != "postgresql":
        return
    try:
        with bind.begin_nested():
            bind.execute(text("CREATE EXTENSION IF NOT EXISTS vector"))
    except Exception as exc:
        logger.warning(
            "pgvector extension unavailable during migration 20261216_0002; "
            "skipping knowledge_chunks.embedding column reconciliation: %s",
            exc,
        )
        return

    col_type = bind.execute(text(
        "SELECT format_type(a.atttypid, a.atttypmod) "
        "FROM pg_attribute a "
        "JOIN pg_class c ON a.attrelid = c.oid "
        "JOIN pg_namespace n ON c.relnamespace = n.oid "
        "WHERE c.relname = 'knowledge_chunks' "
        "AND n.nspname = current_schema() "
        "AND a.attname = 'embedding' AND NOT a.attisdropped"
    )).scalar()
    expected = f"vector({target_dim})"
    if col_type is None:
        bind.execute(text(f"ALTER TABLE knowledge_chunks ADD COLUMN embedding vector({target_dim})"))
        res = bind.execute(text("UPDATE knowledge_chunks SET embedding_dim = 0 WHERE embedding IS NULL"))
        affected = res.rowcount if res.rowcount is not None and res.rowcount >= 0 else 0
        if affected > 0:
            logger.warning(
                "Added knowledge_chunks.embedding (%s); marked %d existing chunks with NULL vectors as "
                "embedding_dim = 0. Run seed_builtin_kb() / reindex_stale_documents() to recompute embeddings.",
                expected,
                affected,
            )
    elif col_type != expected:
        bind.execute(text("DROP INDEX IF EXISTS ix_knowledge_chunks_embedding_hnsw"))
        res = bind.execute(text("UPDATE knowledge_chunks SET embedding = NULL, embedding_dim = 0"))
        affected = res.rowcount if res.rowcount is not None and res.rowcount >= 0 else 0
        bind.execute(text(f"ALTER TABLE knowledge_chunks ALTER COLUMN embedding TYPE vector({target_dim})"))
        logger.warning(
            "Rebuilt knowledge_chunks.embedding from %s to %s; cleared %d existing chunk vectors "
            "(embedding = NULL, embedding_dim = 0). Run seed_builtin_kb() / reindex_stale_documents() "
            "to recompute embeddings.",
            col_type,
            expected,
            affected,
        )
    bind.execute(text(
        "CREATE INDEX IF NOT EXISTS ix_knowledge_chunks_embedding_hnsw "
        "ON knowledge_chunks USING hnsw (embedding vector_cosine_ops)"
    ))


def upgrade() -> None:
    _reconcile_vector_dim(max(64, int(settings.ai_embedding_dim)))


def downgrade() -> None:
    _reconcile_vector_dim(768)

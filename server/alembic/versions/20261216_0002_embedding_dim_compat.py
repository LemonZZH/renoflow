"""Reconcile pgvector embedding column dimension with AI_EMBEDDING_DIM (e.g. 768 -> 1024 for bge-m3).

Revision ID: 20261216_0002
Revises: 20261210_0001
Create Date: 2026-12-16
"""
from alembic import op
from sqlalchemy import text

from app.config import settings

revision = "20261216_0002"
down_revision = "20261210_0001"
branch_labels = None
depends_on = None


def _reconcile_vector_dim(target_dim: int) -> None:
    bind = op.get_bind()
    if bind.dialect.name != "postgresql":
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
    elif col_type != expected:
        bind.execute(text("DROP INDEX IF EXISTS ix_knowledge_chunks_embedding_hnsw"))
        bind.execute(text("UPDATE knowledge_chunks SET embedding = NULL"))
        bind.execute(text(f"ALTER TABLE knowledge_chunks ALTER COLUMN embedding TYPE vector({target_dim})"))
    bind.execute(text(
        "CREATE INDEX IF NOT EXISTS ix_knowledge_chunks_embedding_hnsw "
        "ON knowledge_chunks USING hnsw (embedding vector_cosine_ops)"
    ))


def upgrade() -> None:
    _reconcile_vector_dim(max(64, int(settings.ai_embedding_dim)))


def downgrade() -> None:
    _reconcile_vector_dim(768)

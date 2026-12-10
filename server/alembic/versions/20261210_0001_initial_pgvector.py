"""Initial RenoFlow schema with PostgreSQL + pgvector indexes.

Revision ID: 20261210_0001
Revises:
Create Date: 2026-12-10
"""
from alembic import op
from sqlalchemy import text

from app import models as _models  # noqa: F401
from app.config import settings
from app.db import Base

revision = "20261210_0001"
down_revision = None
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    Base.metadata.create_all(bind=bind)
    if bind.dialect.name == "postgresql":
        dim = max(64, int(settings.ai_embedding_dim))
        bind.execute(text("CREATE EXTENSION IF NOT EXISTS vector"))
        bind.execute(text(f"ALTER TABLE knowledge_chunks ADD COLUMN IF NOT EXISTS embedding vector({dim})"))
        bind.execute(text(
            "CREATE INDEX IF NOT EXISTS ix_knowledge_chunks_embedding_hnsw "
            "ON knowledge_chunks USING hnsw (embedding vector_cosine_ops)"
        ))
        bind.execute(text(
            "CREATE INDEX IF NOT EXISTS ix_knowledge_chunks_content_tsv "
            "ON knowledge_chunks USING gin (to_tsvector('simple', content))"
        ))


def downgrade() -> None:
    bind = op.get_bind()
    if bind.dialect.name == "postgresql":
        bind.execute(text("DROP INDEX IF EXISTS ix_knowledge_chunks_content_tsv"))
        bind.execute(text("DROP INDEX IF EXISTS ix_knowledge_chunks_embedding_hnsw"))
    Base.metadata.drop_all(bind=bind)

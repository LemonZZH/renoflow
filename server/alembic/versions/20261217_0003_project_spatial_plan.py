"""Add projects.spatial_plan_json column for 3D spatial renovation twin persistence.

Revision ID: 20261217_0003
Revises: 20261216_0002
Create Date: 2026-12-17
"""
from __future__ import annotations

from alembic import op
import sqlalchemy as sa

revision = "20261217_0003"
down_revision = "20261216_0002"
branch_labels = None
depends_on = None


def _has_spatial_plan_column() -> bool:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    if "projects" not in inspector.get_table_names():
        return False
    columns = {col["name"] for col in inspector.get_columns("projects")}
    return "spatial_plan_json" in columns


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    if "projects" not in inspector.get_table_names():
        return
    if not _has_spatial_plan_column():
        op.add_column("projects", sa.Column("spatial_plan_json", sa.JSON(), nullable=True))


def downgrade() -> None:
    if _has_spatial_plan_column():
        with op.batch_alter_table("projects") as batch_op:
            batch_op.drop_column("spatial_plan_json")

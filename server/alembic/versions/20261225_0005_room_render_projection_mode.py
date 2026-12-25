"""Add room_renders.projection_mode for 360-degree panorama support.

Revision ID: 20261225_0005
Revises: 20261217_0004
Create Date: 2026-12-25
"""
from __future__ import annotations

from alembic import op
import sqlalchemy as sa

revision = "20261225_0005"
down_revision = "20261217_0004"
branch_labels = None
depends_on = None


def _has_projection_mode() -> bool:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    if "room_renders" not in inspector.get_table_names():
        return False
    columns = {col["name"] for col in inspector.get_columns("room_renders")}
    return "projection_mode" in columns


def upgrade() -> None:
    bind = op.get_bind()
    if "room_renders" not in sa.inspect(bind).get_table_names():
        return
    if not _has_projection_mode():
        op.add_column(
            "room_renders",
            sa.Column(
                "projection_mode",
                sa.String(length=32),
                nullable=False,
                server_default="perspective",
            ),
        )


def downgrade() -> None:
    if _has_projection_mode():
        with op.batch_alter_table("room_renders") as batch_op:
            batch_op.drop_column("projection_mode")

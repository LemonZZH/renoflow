"""Add projects.service_tier, room_renders, and site_inspections tables.

Revision ID: 20261217_0004
Revises: 20261217_0003
Create Date: 2026-12-17
"""
from __future__ import annotations

from alembic import op
import sqlalchemy as sa

revision = "20261217_0004"
down_revision = "20261217_0003"
branch_labels = None
depends_on = None


def _table_names() -> set[str]:
    bind = op.get_bind()
    return set(sa.inspect(bind).get_table_names())


def _has_service_tier_column() -> bool:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    if "projects" not in inspector.get_table_names():
        return False
    columns = {col["name"] for col in inspector.get_columns("projects")}
    return "service_tier" in columns


def upgrade() -> None:
    tables = _table_names()
    if "projects" in tables and not _has_service_tier_column():
        op.add_column(
            "projects",
            sa.Column("service_tier", sa.String(length=40), nullable=False, server_default="standard"),
        )

    if "room_renders" not in tables:
        op.create_table(
            "room_renders",
            sa.Column("id", sa.String(length=36), primary_key=True),
            sa.Column("organization_id", sa.String(length=36), sa.ForeignKey("organizations.id"), nullable=False),
            sa.Column("project_id", sa.String(length=36), sa.ForeignKey("projects.id"), nullable=False),
            sa.Column("room_id", sa.String(length=64), nullable=False),
            sa.Column("room_name", sa.String(length=120), nullable=False),
            sa.Column("style", sa.String(length=80), nullable=False, server_default="现代原木简约"),
            sa.Column("prompt_zh", sa.Text(), nullable=False, server_default=""),
            sa.Column("prompt_en", sa.Text(), nullable=False, server_default=""),
            sa.Column("spec_json", sa.JSON(), nullable=False),
            sa.Column("source", sa.String(length=32), nullable=False, server_default="prompt_ready"),
            sa.Column("status", sa.String(length=32), nullable=False, server_default="draft"),
            sa.Column("image_path", sa.String(length=500), nullable=True),
            sa.Column("snapshot_path", sa.String(length=500), nullable=True),
            sa.Column("model", sa.String(length=120), nullable=True),
            sa.Column("latency_ms", sa.Integer(), nullable=False, server_default="0"),
            sa.Column("customer_feedback", sa.Text(), nullable=True),
            sa.Column("created_by", sa.String(length=36), sa.ForeignKey("users.id"), nullable=True),
            sa.Column("created_at", sa.DateTime(), nullable=False),
            sa.Column("updated_at", sa.DateTime(), nullable=False),
        )
        op.create_index("ix_room_renders_organization_id", "room_renders", ["organization_id"])
        op.create_index("ix_room_renders_project_id", "room_renders", ["project_id"])
        op.create_index("ix_room_renders_room_id", "room_renders", ["room_id"])
        op.create_index("ix_room_renders_created_by", "room_renders", ["created_by"])
        op.create_index("ix_room_renders_proj_room", "room_renders", ["project_id", "room_id"])

    if "site_inspections" not in tables:
        op.create_table(
            "site_inspections",
            sa.Column("id", sa.String(length=36), primary_key=True),
            sa.Column("organization_id", sa.String(length=36), sa.ForeignKey("organizations.id"), nullable=False),
            sa.Column("project_id", sa.String(length=36), sa.ForeignKey("projects.id"), nullable=False),
            sa.Column("room_id", sa.String(length=64), nullable=False),
            sa.Column("room_name", sa.String(length=120), nullable=False),
            sa.Column("phase", sa.String(length=40), nullable=False, server_default="mep"),
            sa.Column("inspector_user_id", sa.String(length=36), sa.ForeignKey("users.id"), nullable=True),
            sa.Column("inspector_name", sa.String(length=120), nullable=False, server_default="项目巡检员"),
            sa.Column("asset_id", sa.String(length=36), sa.ForeignKey("assets.id"), nullable=True),
            sa.Column("notes", sa.Text(), nullable=False, server_default=""),
            sa.Column("ai_vision_json", sa.JSON(), nullable=False),
            sa.Column("pass_status", sa.String(length=32), nullable=False, server_default="pending"),
            sa.Column("published_to_customer", sa.Boolean(), nullable=False, server_default=sa.false()),
            sa.Column("service_tier", sa.String(length=40), nullable=False, server_default="standard"),
            sa.Column("created_at", sa.DateTime(), nullable=False),
        )
        op.create_index("ix_site_inspections_organization_id", "site_inspections", ["organization_id"])
        op.create_index("ix_site_inspections_project_id", "site_inspections", ["project_id"])
        op.create_index("ix_site_inspections_room_id", "site_inspections", ["room_id"])
        op.create_index("ix_site_inspections_inspector_user_id", "site_inspections", ["inspector_user_id"])
        op.create_index("ix_site_inspections_asset_id", "site_inspections", ["asset_id"])
        op.create_index("ix_site_inspections_proj_created", "site_inspections", ["project_id", "created_at"])


def downgrade() -> None:
    tables = _table_names()
    if "site_inspections" in tables:
        op.drop_table("site_inspections")
    if "room_renders" in tables:
        op.drop_table("room_renders")
    if _has_service_tier_column():
        with op.batch_alter_table("projects") as batch_op:
            batch_op.drop_column("service_tier")

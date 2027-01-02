"""Add budget_milestones, snag_items, and reconcile project/change columns.

Revision ID: 20270102_0006
Revises: 20261225_0005
Create Date: 2027-01-02
"""
from __future__ import annotations

from alembic import op
import sqlalchemy as sa

revision = "20270102_0006"
down_revision = "20261225_0005"
branch_labels = None
depends_on = None


def _table_columns(table_name: str) -> set[str]:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    if table_name not in inspector.get_table_names():
        return set()
    return {col["name"] for col in inspector.get_columns(table_name)}


def _has_table(table_name: str) -> bool:
    bind = op.get_bind()
    return table_name in sa.inspect(bind).get_table_names()


def upgrade() -> None:
    if _has_table("projects"):
        proj_cols = _table_columns("projects")
        if "spatial_plan_json" not in proj_cols:
            op.add_column("projects", sa.Column("spatial_plan_json", sa.JSON(), nullable=True))
        if "service_tier" not in proj_cols:
            op.add_column(
                "projects",
                sa.Column("service_tier", sa.String(length=40), nullable=False, server_default="standard"),
            )
        if "contract_budget_yuan" not in proj_cols:
            op.add_column("projects", sa.Column("contract_budget_yuan", sa.Integer(), nullable=True))

    if _has_table("change_requests"):
        chg_cols = _table_columns("change_requests")
        if "cost_delta_yuan" not in chg_cols:
            op.add_column("change_requests", sa.Column("cost_delta_yuan", sa.Integer(), nullable=True))

    if not _has_table("budget_milestones"):
        op.create_table(
            "budget_milestones",
            sa.Column("id", sa.String(length=36), primary_key=True),
            sa.Column("organization_id", sa.String(length=36), sa.ForeignKey("organizations.id"), nullable=False),
            sa.Column("project_id", sa.String(length=36), sa.ForeignKey("projects.id"), nullable=False),
            sa.Column("title", sa.String(length=120), nullable=False),
            sa.Column("stage_key", sa.String(length=32), nullable=False, server_default="deposit"),
            sa.Column("ratio_pct", sa.Float(), nullable=False, server_default="0"),
            sa.Column("amount_yuan", sa.Integer(), nullable=False, server_default="0"),
            sa.Column("status", sa.String(length=32), nullable=False, server_default="planned"),
            sa.Column("due_date", sa.String(length=32), nullable=True),
            sa.Column("paid_at", sa.DateTime(), nullable=True),
            sa.Column("sort_order", sa.Integer(), nullable=False, server_default="0"),
            sa.Column("note", sa.String(length=300), nullable=True),
            sa.Column("created_at", sa.DateTime(), nullable=False),
        )
        op.create_index("ix_budget_milestones_organization_id", "budget_milestones", ["organization_id"])
        op.create_index("ix_budget_milestones_project_id", "budget_milestones", ["project_id"])
        op.create_index("ix_budget_milestones_proj_sort", "budget_milestones", ["project_id", "sort_order"])

    if not _has_table("snag_items"):
        op.create_table(
            "snag_items",
            sa.Column("id", sa.String(length=36), primary_key=True),
            sa.Column("organization_id", sa.String(length=36), sa.ForeignKey("organizations.id"), nullable=False),
            sa.Column("project_id", sa.String(length=36), sa.ForeignKey("projects.id"), nullable=False),
            sa.Column("inspection_id", sa.String(length=36), sa.ForeignKey("site_inspections.id"), nullable=True),
            sa.Column("room_id", sa.String(length=64), nullable=False, server_default="living-dining"),
            sa.Column("room_name", sa.String(length=120), nullable=False, server_default="客厅 / 餐厅"),
            sa.Column("title", sa.String(length=160), nullable=False),
            sa.Column("description", sa.Text(), nullable=False, server_default=""),
            sa.Column("severity", sa.String(length=20), nullable=False, server_default="warning"),
            sa.Column("source", sa.String(length=32), nullable=False, server_default="staff"),
            sa.Column("status", sa.String(length=24), nullable=False, server_default="open"),
            sa.Column("asset_id", sa.String(length=36), sa.ForeignKey("assets.id"), nullable=True),
            sa.Column("resolution_note", sa.Text(), nullable=True),
            sa.Column("customer_note", sa.Text(), nullable=True),
            sa.Column("due_date", sa.String(length=32), nullable=True),
            sa.Column("created_by", sa.String(length=36), sa.ForeignKey("users.id"), nullable=True),
            sa.Column("verified_at", sa.DateTime(), nullable=True),
            sa.Column("created_at", sa.DateTime(), nullable=False),
            sa.Column("updated_at", sa.DateTime(), nullable=False),
        )
        op.create_index("ix_snag_items_organization_id", "snag_items", ["organization_id"])
        op.create_index("ix_snag_items_project_id", "snag_items", ["project_id"])
        op.create_index("ix_snag_items_inspection_id", "snag_items", ["inspection_id"])
        op.create_index("ix_snag_items_room_id", "snag_items", ["room_id"])
        op.create_index("ix_snag_items_asset_id", "snag_items", ["asset_id"])
        op.create_index("ix_snag_items_proj_status", "snag_items", ["project_id", "status"])


def downgrade() -> None:
    if _has_table("snag_items"):
        op.drop_table("snag_items")
    if _has_table("budget_milestones"):
        op.drop_table("budget_milestones")
    if "cost_delta_yuan" in _table_columns("change_requests"):
        with op.batch_alter_table("change_requests") as batch_op:
            batch_op.drop_column("cost_delta_yuan")
    if "contract_budget_yuan" in _table_columns("projects"):
        with op.batch_alter_table("projects") as batch_op:
            batch_op.drop_column("contract_budget_yuan")

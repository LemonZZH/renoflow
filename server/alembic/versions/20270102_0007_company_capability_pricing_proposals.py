"""Add company stylebooks, craft capabilities, pricing policies, design proposals, and render audit logs.

Revision ID: 20270102_0007
Revises: 20270102_0006
Create Date: 2027-01-02
"""
from __future__ import annotations

from alembic import op
import sqlalchemy as sa

revision = "20270102_0007"
down_revision = "20270102_0006"
branch_labels = None
depends_on = None


def _has_table(table_name: str) -> bool:
    return table_name in sa.inspect(op.get_bind()).get_table_names()


def upgrade() -> None:
    if not _has_table("company_stylebooks"):
        op.create_table(
            "company_stylebooks",
            sa.Column("id", sa.String(length=36), primary_key=True),
            sa.Column("organization_id", sa.String(length=36), sa.ForeignKey("organizations.id"), nullable=False),
            sa.Column("style_code", sa.String(length=64), nullable=False),
            sa.Column("name", sa.String(length=120), nullable=False),
            sa.Column("summary", sa.Text(), nullable=False, server_default=""),
            sa.Column("applicable_tiers_json", sa.JSON(), nullable=False),
            sa.Column("color_palette_json", sa.JSON(), nullable=False),
            sa.Column("default_hard_finish_map_json", sa.JSON(), nullable=False),
            sa.Column("banned_elements_json", sa.JSON(), nullable=False),
            sa.Column("prompt_template_en", sa.Text(), nullable=False, server_default=""),
            sa.Column("negative_prompt_en", sa.Text(), nullable=False, server_default=""),
            sa.Column("kb_citation_hint", sa.String(length=240), nullable=True),
            sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.true()),
            sa.Column("created_at", sa.DateTime(), nullable=False),
        )
        op.create_index("ix_company_stylebooks_organization_id", "company_stylebooks", ["organization_id"])
        op.create_index("ix_company_stylebooks_org_code", "company_stylebooks", ["organization_id", "style_code"], unique=True)

    if not _has_table("craft_capabilities"):
        op.create_table(
            "craft_capabilities",
            sa.Column("id", sa.String(length=36), primary_key=True),
            sa.Column("organization_id", sa.String(length=36), sa.ForeignKey("organizations.id"), nullable=False),
            sa.Column("craft_code", sa.String(length=64), nullable=False),
            sa.Column("name", sa.String(length=120), nullable=False),
            sa.Column("capability_level", sa.String(length=32), nullable=False, server_default="supported"),
            sa.Column("rule_expr_json", sa.JSON(), nullable=False),
            sa.Column("surcharge_per_sqm_yuan", sa.Integer(), nullable=False, server_default="0"),
            sa.Column("flat_surcharge_yuan", sa.Integer(), nullable=False, server_default="0"),
            sa.Column("extra_days", sa.Integer(), nullable=False, server_default="0"),
            sa.Column("fallback_craft_code", sa.String(length=64), nullable=True),
            sa.Column("fallback_title", sa.String(length=160), nullable=False, server_default=""),
            sa.Column("fallback_explanation", sa.Text(), nullable=False, server_default=""),
            sa.Column("negative_prompt_en", sa.Text(), nullable=False, server_default=""),
            sa.Column("kb_citation_hint", sa.String(length=240), nullable=True),
            sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.true()),
            sa.Column("created_at", sa.DateTime(), nullable=False),
        )
        op.create_index("ix_craft_capabilities_organization_id", "craft_capabilities", ["organization_id"])
        op.create_index("ix_craft_capabilities_org_code", "craft_capabilities", ["organization_id", "craft_code"], unique=True)

    if not _has_table("organization_pricing_policies"):
        op.create_table(
            "organization_pricing_policies",
            sa.Column("id", sa.String(length=36), primary_key=True),
            sa.Column("organization_id", sa.String(length=36), sa.ForeignKey("organizations.id"), nullable=False, unique=True),
            sa.Column("price_display_mode", sa.String(length=36), nullable=False, server_default="manual_approval_only"),
            sa.Column("floor_lite_yuan_sqm", sa.Integer(), nullable=False, server_default="1600"),
            sa.Column("floor_standard_yuan_sqm", sa.Integer(), nullable=False, server_default="2200"),
            sa.Column("floor_bespoke_yuan_sqm", sa.Integer(), nullable=False, server_default="3200"),
            sa.Column("old_house_surcharge_yuan_sqm", sa.Integer(), nullable=False, server_default="220"),
            sa.Column("concealed_base_yuan_sqm", sa.Integer(), nullable=False, server_default="260"),
            sa.Column("management_fee_pct", sa.Float(), nullable=False, server_default="8.0"),
            sa.Column("tax_pct", sa.Float(), nullable=False, server_default="3.3"),
            sa.Column("min_gross_margin_pct", sa.Float(), nullable=False, server_default="28.0"),
            sa.Column("range_buffer_min_pct", sa.Float(), nullable=False, server_default="0.0"),
            sa.Column("range_buffer_max_pct", sa.Float(), nullable=False, server_default="15.0"),
            sa.Column("validity_days", sa.Integer(), nullable=False, server_default="7"),
            sa.Column(
                "disclaimer_text",
                sa.String(length=400),
                nullable=False,
                server_default="按公司现行标准价目表确定性测算，仅供意向参考，最终以现场量房复尺与人工审核正式报价单为准。",
            ),
            sa.Column("updated_by", sa.String(length=36), sa.ForeignKey("users.id"), nullable=True),
            sa.Column("updated_at", sa.DateTime(), nullable=False),
        )
        op.create_index("ix_organization_pricing_policies_organization_id", "organization_pricing_policies", ["organization_id"], unique=True)

    if not _has_table("design_proposals"):
        op.create_table(
            "design_proposals",
            sa.Column("id", sa.String(length=36), primary_key=True),
            sa.Column("organization_id", sa.String(length=36), sa.ForeignKey("organizations.id"), nullable=False),
            sa.Column("project_id", sa.String(length=36), sa.ForeignKey("projects.id"), nullable=False),
            sa.Column("variant_key", sa.String(length=48), nullable=False, server_default="budget_faithful"),
            sa.Column("title", sa.String(length=180), nullable=False),
            sa.Column("summary", sa.Text(), nullable=False, server_default=""),
            sa.Column("style_code", sa.String(length=64), nullable=False, server_default="warm_cream_wood"),
            sa.Column("style_name", sa.String(length=120), nullable=False, server_default="现代原木奶油风"),
            sa.Column("budget_tier", sa.String(length=24), nullable=False, server_default="standard"),
            sa.Column("target_budget_yuan", sa.Integer(), nullable=True),
            sa.Column("estimated_total_yuan", sa.Integer(), nullable=False, server_default="0"),
            sa.Column("internal_cost_yuan", sa.Integer(), nullable=False, server_default="0"),
            sa.Column("estimated_margin_pct", sa.Float(), nullable=False, server_default="30.0"),
            sa.Column("floor_guard_triggered", sa.Boolean(), nullable=False, server_default=sa.false()),
            sa.Column("margin_escalation_required", sa.Boolean(), nullable=False, server_default=sa.false()),
            sa.Column("price_release_status", sa.String(length=32), nullable=False, server_default="unreleased"),
            sa.Column("released_price_yuan", sa.Integer(), nullable=True),
            sa.Column("price_released_by", sa.String(length=36), sa.ForeignKey("users.id"), nullable=True),
            sa.Column("price_released_at", sa.DateTime(), nullable=True),
            sa.Column("price_release_note", sa.String(length=300), nullable=True),
            sa.Column("reference_asset_ids_json", sa.JSON(), nullable=False),
            sa.Column("reference_dna_json", sa.JSON(), nullable=False),
            sa.Column("craft_interceptions_json", sa.JSON(), nullable=False),
            sa.Column("boq_json", sa.JSON(), nullable=False),
            sa.Column("spatial_patch_json", sa.JSON(), nullable=False),
            sa.Column("citations_json", sa.JSON(), nullable=False),
            sa.Column("citation_status", sa.String(length=32), nullable=False, server_default="verified"),
            sa.Column("compliance_score", sa.Integer(), nullable=False, server_default="100"),
            sa.Column("status", sa.String(length=32), nullable=False, server_default="pending_review"),
            sa.Column("created_by", sa.String(length=36), sa.ForeignKey("users.id"), nullable=True),
            sa.Column("reviewed_by", sa.String(length=36), sa.ForeignKey("users.id"), nullable=True),
            sa.Column("created_at", sa.DateTime(), nullable=False),
            sa.Column("updated_at", sa.DateTime(), nullable=False),
        )
        op.create_index("ix_design_proposals_organization_id", "design_proposals", ["organization_id"])
        op.create_index("ix_design_proposals_project_id", "design_proposals", ["project_id"])
        op.create_index("ix_design_proposals_proj_created", "design_proposals", ["project_id", "created_at"])

    if not _has_table("render_audit_logs"):
        op.create_table(
            "render_audit_logs",
            sa.Column("id", sa.String(length=36), primary_key=True),
            sa.Column("organization_id", sa.String(length=36), sa.ForeignKey("organizations.id"), nullable=False),
            sa.Column("render_id", sa.String(length=36), sa.ForeignKey("room_renders.id"), nullable=False),
            sa.Column("geometry_score", sa.Integer(), nullable=False, server_default="80"),
            sa.Column("bom_coverage_score", sa.Integer(), nullable=False, server_default="80"),
            sa.Column("craft_compliance_score", sa.Integer(), nullable=False, server_default="100"),
            sa.Column("overall_score", sa.Integer(), nullable=False, server_default="85"),
            sa.Column("redline_violations_json", sa.JSON(), nullable=False),
            sa.Column("missing_skus_json", sa.JSON(), nullable=False),
            sa.Column("summary", sa.Text(), nullable=False, server_default=""),
            sa.Column("audit_status", sa.String(length=24), nullable=False, server_default="passed"),
            sa.Column("model", sa.String(length=80), nullable=False, server_default="deterministic-guard"),
            sa.Column("created_at", sa.DateTime(), nullable=False),
        )
        op.create_index("ix_render_audit_logs_organization_id", "render_audit_logs", ["organization_id"])
        op.create_index("ix_render_audit_logs_render_id", "render_audit_logs", ["render_id"])
        op.create_index("ix_render_audit_logs_render_created", "render_audit_logs", ["render_id", "created_at"])


def downgrade() -> None:
    for tbl in (
        "render_audit_logs",
        "design_proposals",
        "organization_pricing_policies",
        "craft_capabilities",
        "company_stylebooks",
    ):
        if _has_table(tbl):
            op.drop_table(tbl)

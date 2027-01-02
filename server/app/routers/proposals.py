"""Router #10 (proposals): Company Design Gene, Craft Capability Matrix, Zero-LLM Pricing Governance & KB Proposals."""
from __future__ import annotations

from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy.orm import Session

from .. import models as m
from ..deps import (
    PREFIX,
    CurrentUser,
    audit,
    get_current_user,
    get_db,
    owned,
    require_staff,
)
from ..services.company_capability import (
    ensure_company_capabilities,
    serialize_craft,
    serialize_pricing_policy,
    serialize_stylebook,
)
from ..services.pricing_engine import VALID_PRICE_DISPLAY_MODES, serialize_proposal_for_role
from ..services.proposal_service import (
    approve_and_apply_proposal,
    generate_kb_proposals,
    release_proposal_price,
)
from ..services.reference_analyzer import analyze_reference_images
from ..services.render_studio import audit_room_render

router = APIRouter(prefix=PREFIX, tags=["proposals"])


class _Input(BaseModel):
    model_config = ConfigDict(extra="forbid")


class PricingPolicyUpdate(_Input):
    price_display_mode: Literal[
        "manual_approval_only",
        "conservative_range_only",
        "rule_engine_itemized",
    ] | None = None
    floor_lite_yuan_sqm: int | None = Field(default=None, ge=800, le=10000)
    floor_standard_yuan_sqm: int | None = Field(default=None, ge=1000, le=15000)
    floor_bespoke_yuan_sqm: int | None = Field(default=None, ge=1500, le=30000)
    old_house_surcharge_yuan_sqm: int | None = Field(default=None, ge=0, le=3000)
    concealed_base_yuan_sqm: int | None = Field(default=None, ge=0, le=3000)
    management_fee_pct: float | None = Field(default=None, ge=0.0, le=30.0)
    tax_pct: float | None = Field(default=None, ge=0.0, le=20.0)
    min_gross_margin_pct: float | None = Field(default=None, ge=5.0, le=70.0)
    range_buffer_min_pct: float | None = Field(default=None, ge=0.0, le=30.0)
    range_buffer_max_pct: float | None = Field(default=None, ge=1.0, le=50.0)
    validity_days: int | None = Field(default=None, ge=1, le=180)
    disclaimer_text: str | None = Field(default=None, min_length=4, max_length=500)


class AnalyzeReferenceIn(_Input):
    reference_asset_ids: list[str] = Field(default_factory=list, max_length=3)
    style_note: str = Field(default="", max_length=500)
    requested_crafts: list[str] = Field(default_factory=list, max_length=12)
    preferred_style_code: str | None = Field(default=None, max_length=64)


class GenerateProposalsIn(_Input):
    target_budget_yuan: int | None = Field(default=None, ge=20000, le=50_000_000)
    ceiling_height_m: float = Field(default=2.70, ge=2.10, le=6.00)
    is_old_house: bool = False
    household_tags: list[str] = Field(default_factory=list, max_length=8)
    preferred_style_code: str | None = Field(default=None, max_length=64)
    style_note: str = Field(default="", max_length=600)
    reference_asset_ids: list[str] = Field(default_factory=list, max_length=3)
    requested_crafts: list[str] = Field(default_factory=list, max_length=12)


class ReleasePriceIn(_Input):
    released_price_yuan: int | None = Field(default=None, ge=1000, le=50_000_000)
    note: str = Field(default="", max_length=300)


@router.get("/company/pricing-policy")
def get_company_pricing_policy(
    user: CurrentUser = Depends(require_staff),
    db: Session = Depends(get_db),
):
    caps = ensure_company_capabilities(db, user.organization_id)
    return {
        **serialize_pricing_policy(caps["policy"]),
        "can_edit": user.role == "company_admin",
    }


@router.put("/company/pricing-policy")
def update_company_pricing_policy(
    body: PricingPolicyUpdate,
    user: CurrentUser = Depends(require_staff),
    db: Session = Depends(get_db),
):
    if user.role != "company_admin":
        raise HTTPException(403, "仅工作室管理员可修改公司报价风控与展示策略")
    caps = ensure_company_capabilities(db, user.organization_id)
    policy: m.OrganizationPricingPolicy = caps["policy"]

    data = body.model_dump(exclude_none=True)
    if "price_display_mode" in data and data["price_display_mode"] not in VALID_PRICE_DISPLAY_MODES:
        raise HTTPException(422, "无效的客户端报价展示模式")

    next_lite = data.get("floor_lite_yuan_sqm", policy.floor_lite_yuan_sqm)
    next_std = data.get("floor_standard_yuan_sqm", policy.floor_standard_yuan_sqm)
    next_bespoke = data.get("floor_bespoke_yuan_sqm", policy.floor_bespoke_yuan_sqm)
    if not (next_lite <= next_std <= next_bespoke):
        raise HTTPException(422, "单方底价必须满足：轻享档 ≤ 标准档 ≤ 高定档")

    next_buf_min = data.get("range_buffer_min_pct", policy.range_buffer_min_pct)
    next_buf_max = data.get("range_buffer_max_pct", policy.range_buffer_max_pct)
    if next_buf_min > next_buf_max:
        raise HTTPException(422, "保守区间下限不能大于上限")

    for k, v in data.items():
        setattr(policy, k, v)
    policy.updated_by = user.id
    policy.updated_at = m.now()

    audit(db, user, "update_pricing_policy", policy, data)
    db.commit()
    db.refresh(policy)
    return {
        **serialize_pricing_policy(policy),
        "can_edit": True,
    }


@router.get("/company/capabilities")
def get_company_capabilities(
    user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    caps = ensure_company_capabilities(db, user.organization_id)
    policy: m.OrganizationPricingPolicy = caps["policy"]
    policy_out = (
        {**serialize_pricing_policy(policy), "can_edit": user.role == "company_admin"}
        if user.role != "customer"
        else {
            "price_display_mode": policy.price_display_mode,
            "validity_days": int(policy.validity_days),
            "disclaimer_text": policy.disclaimer_text,
        }
    )
    return {
        "stylebooks": [serialize_stylebook(s) for s in caps["stylebooks"]],
        "crafts": [serialize_craft(c) for c in caps["crafts"]],
        "policy": policy_out,
    }


@router.post("/projects/{project_id}/proposals/analyze-reference")
def analyze_project_reference_images(
    project_id: str,
    body: AnalyzeReferenceIn,
    user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    project = owned(db, m.Project, project_id, user)
    dna = analyze_reference_images(
        db,
        org_id=project.organization_id,
        asset_ids=body.reference_asset_ids,
        style_note=body.style_note,
        requested_crafts=body.requested_crafts,
        preferred_style_code=body.preferred_style_code,
    )
    return {"project_id": project.id, "reference_dna": dna}


@router.post("/projects/{project_id}/proposals/generate", status_code=201)
def create_project_proposals(
    project_id: str,
    body: GenerateProposalsIn,
    user: CurrentUser = Depends(require_staff),
    db: Session = Depends(get_db),
):
    project = owned(db, m.Project, project_id, user)
    caps = ensure_company_capabilities(db, project.organization_id)
    policy: m.OrganizationPricingPolicy = caps["policy"]

    rows = generate_kb_proposals(
        db,
        user=user,
        project=project,
        target_budget_yuan=body.target_budget_yuan,
        ceiling_height_m=body.ceiling_height_m,
        is_old_house=body.is_old_house,
        household_tags=body.household_tags,
        preferred_style_code=body.preferred_style_code,
        style_note=body.style_note,
        reference_asset_ids=body.reference_asset_ids,
        requested_crafts=body.requested_crafts,
    )
    audit(
        db,
        user,
        "generate_kb_proposals",
        project,
        {
            "proposal_count": len(rows),
            "style_code": rows[0].style_code if rows else None,
            "is_old_house": body.is_old_house,
            "ceiling_height_m": body.ceiling_height_m,
            "reference_asset_count": len(body.reference_asset_ids),
        },
    )
    db.commit()
    return {
        "project_id": project.id,
        "price_display_mode": policy.price_display_mode,
        "proposals": [serialize_proposal_for_role(r, policy, user.role) for r in rows],
    }


@router.get("/projects/{project_id}/proposals")
def list_project_proposals(
    project_id: str,
    user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    project = owned(db, m.Project, project_id, user)
    caps = ensure_company_capabilities(db, project.organization_id)
    policy: m.OrganizationPricingPolicy = caps["policy"]
    rows = (
        db.query(m.DesignProposal)
        .filter(
            m.DesignProposal.organization_id == project.organization_id,
            m.DesignProposal.project_id == project.id,
        )
        .order_by(m.DesignProposal.created_at.desc())
        .all()
    )
    return {
        "project_id": project.id,
        "price_display_mode": policy.price_display_mode,
        "proposals": [serialize_proposal_for_role(r, policy, user.role) for r in rows],
    }


@router.post("/projects/{project_id}/proposals/{proposal_id}/approve-and-apply")
def apply_project_proposal(
    project_id: str,
    proposal_id: str,
    user: CurrentUser = Depends(require_staff),
    db: Session = Depends(get_db),
):
    project = owned(db, m.Project, project_id, user)
    proposal = owned(db, m.DesignProposal, proposal_id, user)
    if proposal.project_id != project.id:
        raise HTTPException(404, "方案不属于当前项目")
    caps = ensure_company_capabilities(db, project.organization_id)
    policy: m.OrganizationPricingPolicy = caps["policy"]

    res = approve_and_apply_proposal(db, user=user, project=project, proposal=proposal)
    audit(
        db,
        user,
        "approve_apply_proposal",
        proposal,
        {
            "project_id": project.id,
            "variant_key": proposal.variant_key,
            "style_code": proposal.style_code,
        },
    )
    db.commit()
    return {
        "proposal": serialize_proposal_for_role(proposal, policy, user.role),
        "spatial_plan": res["spatial_plan"],
        "validation": res["validation"],
    }


@router.post("/projects/{project_id}/proposals/{proposal_id}/release-price")
def release_project_proposal_price(
    project_id: str,
    proposal_id: str,
    body: ReleasePriceIn,
    user: CurrentUser = Depends(require_staff),
    db: Session = Depends(get_db),
):
    project = owned(db, m.Project, project_id, user)
    proposal = owned(db, m.DesignProposal, proposal_id, user)
    if proposal.project_id != project.id:
        raise HTTPException(404, "方案不属于当前项目")
    caps = ensure_company_capabilities(db, project.organization_id)
    policy: m.OrganizationPricingPolicy = caps["policy"]

    updated = release_proposal_price(
        db,
        user=user,
        policy=policy,
        proposal=proposal,
        released_price_yuan=body.released_price_yuan,
        note=body.note,
    )
    audit(
        db,
        user,
        "release_proposal_price",
        updated,
        {
            "project_id": project.id,
            "released_price_yuan": updated.released_price_yuan,
            "estimated_margin_pct": updated.estimated_margin_pct,
            "margin_escalation_required": updated.margin_escalation_required,
        },
    )
    db.commit()
    return {"proposal": serialize_proposal_for_role(updated, policy, user.role)}


@router.post("/projects/{project_id}/renders/{render_id}/audit")
def run_project_render_audit(
    project_id: str,
    render_id: str,
    user: CurrentUser = Depends(require_staff),
    db: Session = Depends(get_db),
):
    project = owned(db, m.Project, project_id, user)
    render = owned(db, m.RoomRender, render_id, user)
    if render.project_id != project.id:
        raise HTTPException(404, "效果图不属于当前项目")

    room_dict = None
    if isinstance(project.spatial_plan_json, dict):
        for r in project.spatial_plan_json.get("rooms") or []:
            if isinstance(r, dict) and str(r.get("id")) == render.room_id:
                room_dict = r
                break

    report = audit_room_render(db, user, render, room_dict=room_dict)
    audit(
        db,
        user,
        "audit_room_render",
        render,
        {
            "project_id": project.id,
            "overall_score": report["overall_score"],
            "audit_status": report["audit_status"],
            "geometry_lock_status": report["geometry_lock_status"],
        },
    )
    db.commit()
    return report

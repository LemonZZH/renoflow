"""Project budget ledger & payment milestones router."""
from __future__ import annotations

import re

from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import models as m, schemas as s
from ..deps import PREFIX, CurrentUser, audit, get_current_user, get_db, owned, require_staff
from ..services.spatial import get_project_spatial_plan

router = APIRouter(prefix=PREFIX, tags=["budget"])

_AMOUNT_RE = re.compile(r"([+-]?\s*(?:¥|￥)?\s*\d[\d,]*(?:\.\d+)?)\s*(万|元)?")


def parse_change_delta_yuan(change: m.ChangeRequest) -> int:
    """Return structured cost delta, falling back to parsing numeric amounts in impact text."""
    if change.cost_delta_yuan is not None:
        return int(change.cost_delta_yuan)
    text = (change.impact or "").strip()
    if not text:
        return 0
    neg = any(tok in text for tok in ("减项", "优惠", "扣减", "减少", "-¥", "-￥"))
    match = _AMOUNT_RE.search(text)
    if not match:
        return 0
    raw_num = re.sub(r"[¥￥,\s+]", "", match.group(1))
    unit = match.group(2) or ""
    try:
        val = float(raw_num)
    except ValueError:
        return 0
    if unit == "万":
        val *= 10000.0
    amount = int(round(abs(val)))
    if neg or raw_num.startswith("-"):
        return -amount
    return amount


@router.get("/projects/{project_id}/budget")
def get_project_budget(
    project_id: str,
    user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    project = owned(db, m.Project, project_id, user)
    plan = get_project_spatial_plan(db, project, include_draft_changes=user.role != "customer")
    room_estimates = [
        {
            "room_id": r.id,
            "room_name": r.name,
            "area_sqm": r.area_sqm,
            "phase": r.phase,
            "budget_estimate_yuan": int(r.budget_estimate_yuan or 0),
        }
        for r in plan.rooms
    ]
    spatial_estimate_yuan = sum(item["budget_estimate_yuan"] for item in room_estimates)

    milestones = db.scalars(
        select(m.BudgetMilestone)
        .where(m.BudgetMilestone.project_id == project.id)
        .order_by(m.BudgetMilestone.sort_order.asc(), m.BudgetMilestone.created_at.asc())
    ).all()

    change_rows = db.scalars(
        select(m.ChangeRequest)
        .where(m.ChangeRequest.project_id == project.id)
        .order_by(m.ChangeRequest.created_at.desc())
    ).all()
    visible_changes = [
        c for c in change_rows if user.role != "customer" or c.status != "draft"
    ]

    confirmed_delta = 0
    pending_delta = 0
    changes_out = []
    for ch in visible_changes:
        delta = parse_change_delta_yuan(ch)
        if ch.status == "confirmed":
            confirmed_delta += delta
        elif ch.status == "awaiting_customer":
            pending_delta += delta
        changes_out.append({
            "id": ch.id,
            "title": ch.title,
            "impact": ch.impact,
            "status": ch.status,
            "cost_delta_yuan": delta,
            "created_at": ch.created_at.isoformat() if ch.created_at else None,
        })

    has_contract = project.contract_budget_yuan is not None and project.contract_budget_yuan > 0
    base_yuan = int(project.contract_budget_yuan) if has_contract else spatial_estimate_yuan
    current_total_yuan = max(0, base_yuan + confirmed_delta)
    paid_yuan = sum(int(ms.amount_yuan or 0) for ms in milestones if ms.status == "paid")
    pending_yuan = max(0, current_total_yuan - paid_yuan)
    paid_pct = round((paid_yuan / current_total_yuan) * 100, 1) if current_total_yuan > 0 else 0.0

    return {
        "project_id": project.id,
        "project_name": project.name,
        "project_status": project.status,
        "has_contract_budget": has_contract,
        "contract_budget_yuan": int(project.contract_budget_yuan) if has_contract else None,
        "spatial_estimate_yuan": spatial_estimate_yuan,
        "base_budget_yuan": base_yuan,
        "confirmed_changes_delta_yuan": confirmed_delta,
        "pending_changes_delta_yuan": pending_delta,
        "current_total_yuan": current_total_yuan,
        "paid_yuan": paid_yuan,
        "pending_yuan": pending_yuan,
        "paid_pct": min(100.0, paid_pct),
        "milestones": [s.BudgetMilestoneOut.model_validate(ms).model_dump(mode="json") for ms in milestones],
        "changes": changes_out,
        "room_estimates": room_estimates,
    }


@router.patch("/projects/{project_id}/budget/contract")
@router.post("/projects/{project_id}/budget/contract")
def update_contract_budget(
    project_id: str,
    body: s.ContractBudgetUpdate,
    user: CurrentUser = Depends(require_staff),
    db: Session = Depends(get_db),
):
    project = owned(db, m.Project, project_id, user)
    project.contract_budget_yuan = body.contract_budget_yuan
    audit(db, user, "update_contract_budget", project, {"contract_budget_yuan": body.contract_budget_yuan})
    db.commit()
    return {"project_id": project.id, "contract_budget_yuan": project.contract_budget_yuan}


@router.post("/projects/{project_id}/budget/milestones", response_model=s.BudgetMilestoneOut, status_code=201)
def create_budget_milestone(
    project_id: str,
    body: s.BudgetMilestoneCreate,
    user: CurrentUser = Depends(require_staff),
    db: Session = Depends(get_db),
):
    project = owned(db, m.Project, project_id, user)
    ms = m.BudgetMilestone(
        organization_id=user.organization_id,
        project_id=project.id,
        title=body.title,
        stage_key=body.stage_key,
        ratio_pct=body.ratio_pct,
        amount_yuan=body.amount_yuan,
        status=body.status,
        due_date=body.due_date,
        paid_at=m.now() if body.status == "paid" else None,
        sort_order=body.sort_order,
        note=body.note,
    )
    db.add(ms)
    db.flush()
    audit(db, user, "create_budget_milestone", ms, {"project_id": project.id, "amount_yuan": ms.amount_yuan})
    db.commit()
    db.refresh(ms)
    return ms


@router.patch("/budget/milestones/{milestone_id}", response_model=s.BudgetMilestoneOut)
@router.post("/budget/milestones/{milestone_id}", response_model=s.BudgetMilestoneOut)
def update_budget_milestone(
    milestone_id: str,
    body: s.BudgetMilestoneUpdate,
    user: CurrentUser = Depends(require_staff),
    db: Session = Depends(get_db),
):
    ms = owned(db, m.BudgetMilestone, milestone_id, user)
    if body.title is not None:
        ms.title = body.title
    if body.amount_yuan is not None:
        ms.amount_yuan = body.amount_yuan
    if body.due_date is not None:
        ms.due_date = body.due_date
    if body.note is not None:
        ms.note = body.note
    if body.status is not None:
        ms.status = body.status
        if body.status == "paid" and ms.paid_at is None:
            ms.paid_at = m.now()
        elif body.status != "paid":
            ms.paid_at = None
    audit(db, user, "update_budget_milestone", ms, {"status": ms.status, "amount_yuan": ms.amount_yuan})
    db.commit()
    db.refresh(ms)
    return ms

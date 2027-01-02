"""Acceptance punch-list & rectification loop (Snag List) router."""
from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import models as m, schemas as s
from ..deps import PREFIX, CurrentUser, audit, get_current_user, get_db, owned
from ..services.spatial import get_project_spatial_plan

router = APIRouter(prefix=PREFIX, tags=["snags"])


@router.get("/projects/{project_id}/snags")
def list_project_snags(
    project_id: str,
    status: str | None = None,
    room_id: str | None = None,
    user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    project = owned(db, m.Project, project_id, user)
    rows = db.scalars(
        select(m.SnagItem)
        .where(m.SnagItem.project_id == project.id)
        .order_by(m.SnagItem.created_at.desc())
    ).all()

    counts = {
        "all": len(rows),
        "open": sum(1 for r in rows if r.status == "open"),
        "rectified": sum(1 for r in rows if r.status == "rectified"),
        "verified": sum(1 for r in rows if r.status == "verified"),
    }

    filtered = [
        r for r in rows
        if (not status or status == "all" or r.status == status)
        and (not room_id or r.room_id == room_id)
    ]

    plan = get_project_spatial_plan(db, project, include_draft_changes=user.role != "customer")
    rooms = [{"id": rm.id, "name": rm.name} for rm in plan.rooms]

    return {
        "project_id": project.id,
        "project_name": project.name,
        "counts": counts,
        "rooms": rooms,
        "items": [s.SnagOut.model_validate(item).model_dump(mode="json") for item in filtered],
    }


@router.post("/projects/{project_id}/snags", response_model=s.SnagOut, status_code=201)
def create_project_snag(
    project_id: str,
    body: s.SnagCreate,
    user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    project = owned(db, m.Project, project_id, user)
    if body.asset_id:
        owned(db, m.Asset, body.asset_id, user)
    if body.inspection_id:
        insp = owned(db, m.SiteInspection, body.inspection_id, user)
        if insp.project_id != project.id:
            raise HTTPException(400, "巡检记录不属于当前项目")

    plan = get_project_spatial_plan(db, project, include_draft_changes=user.role != "customer")
    room_lookup = {rm.id: rm.name for rm in plan.rooms}
    room_name = (body.room_name or "").strip() or room_lookup.get(body.room_id) or body.room_id

    is_customer = user.role == "customer"
    snag = m.SnagItem(
        organization_id=user.organization_id,
        project_id=project.id,
        inspection_id=None if is_customer else body.inspection_id,
        room_id=body.room_id,
        room_name=room_name,
        title=body.title,
        description=body.description,
        severity="warning" if is_customer else body.severity,
        source="customer_report" if is_customer else body.source,
        status="open",
        asset_id=body.asset_id,
        due_date=None if is_customer else body.due_date,
        created_by=user.id,
    )
    db.add(snag)
    db.flush()
    audit(db, user, "create_snag", snag, {
        "project_id": project.id,
        "room_id": snag.room_id,
        "source": snag.source,
    })
    db.commit()
    db.refresh(snag)
    return snag


@router.patch("/snags/{snag_id}", response_model=s.SnagOut)
@router.post("/snags/{snag_id}", response_model=s.SnagOut)
def update_snag_status(
    snag_id: str,
    body: s.SnagUpdate,
    user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    snag = owned(db, m.SnagItem, snag_id, user)
    if body.asset_id:
        owned(db, m.Asset, body.asset_id, user)

    is_customer = user.role == "customer"
    prev_status = snag.status
    next_status = body.status

    if is_customer:
        if prev_status != "rectified" or next_status not in {"verified", "open"}:
            raise HTTPException(403, "仅待复验的整改单可由业主确认通过或退回重改")
        snag.status = next_status
        if body.customer_note is not None:
            snag.customer_note = body.customer_note
        if next_status == "verified":
            snag.verified_at = m.now()
    else:
        if prev_status == "verified" and next_status != "open":
            raise HTTPException(409, "已销项整改单不可重复提交")
        if next_status == "verified":
            raise HTTPException(403, "销项确认需由业主完成复验签收")
        snag.status = next_status
        if body.resolution_note is not None:
            snag.resolution_note = body.resolution_note
        if body.due_date is not None:
            snag.due_date = body.due_date
        if body.asset_id is not None:
            snag.asset_id = body.asset_id

    snag.updated_at = m.now()
    audit(db, user, "update_snag", snag, {
        "from_status": prev_status,
        "to_status": snag.status,
    })
    db.commit()
    db.refresh(snag)
    return snag

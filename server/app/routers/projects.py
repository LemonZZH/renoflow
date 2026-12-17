from fastapi import APIRouter, Body, Depends, HTTPException, Request
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from .. import models as m, schemas as s
from ..deps import (
    PREFIX,
    CurrentUser,
    approved_facts,
    audit,
    check_demo_analysis_quota,
    check_demo_rate_limit,
    create_intake,
    get_current_user,
    get_db,
    get_provider,
    materialize,
    owned,
    require_staff,
    run_analysis,
)
from ..services.agent import generate_client_update
from ..services.handover import build_handover_dossier
from ..services.showcase import seed_flagship_showcase
from ..services.spatial import get_project_spatial_plan, save_project_spatial_plan
from ..services.spatial_validator import validate_spatial_plan

router = APIRouter(prefix=PREFIX, tags=["projects"])


@router.post("/leads/{lead_id}/convert-project", response_model=s.ProjectOut)
def convert(
    lead_id: str,
    body: s.ProjectCreate,
    user: CurrentUser = Depends(require_staff),
    db: Session = Depends(get_db),
):
    lead = owned(db, m.Lead, lead_id, user)
    existing = db.scalar(select(m.Project).where(m.Project.lead_id == lead.id))
    if existing:
        return existing
    project = m.Project(organization_id=user.organization_id, lead_id=lead.id, **body.model_dump())
    db.add(project)
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        return db.scalar(select(m.Project).where(m.Project.lead_id == lead_id))
    lead.status = "converted"
    intakes = db.scalars(select(m.Intake).where(m.Intake.lead_id == lead.id)).all()
    for intake in intakes:
        intake.project_id = project.id
    for asset in db.scalars(select(m.Asset).where(m.Asset.lead_id == lead.id)):
        asset.project_id = project.id
    for doc in db.scalars(select(m.KnowledgeDocument).where(m.KnowledgeDocument.lead_id == lead.id)):
        doc.project_id = project.id
    for run in db.scalars(select(m.AnalysisRun).where(m.AnalysisRun.intake_id.in_([i.id for i in intakes]))):
        run.project_id = project.id
        materialize(db, run)
    audit(db, user, "convert_project", project)
    db.commit()
    return project


@router.post("/projects/seed-showcase", status_code=201)
def seed_showcase(
    user: CurrentUser = Depends(require_staff),
    db: Session = Depends(get_db),
):
    """Idempotently seed the 108㎡ flagship showcase project (renders, inspections, tasks, change order)."""
    result = seed_flagship_showcase(db, organization_id=user.organization_id, staff_user=user)
    return {
        key: result[key]
        for key in (
            "project_id", "project_name", "created", "renders_count",
            "inspections_count", "tasks_count", "changes_count",
        )
    }


@router.get("/projects", response_model=list[s.ProjectOut])
def projects(user: CurrentUser = Depends(get_current_user), db: Session = Depends(get_db)):
    query = select(m.Project).where(m.Project.organization_id == user.organization_id)
    if user.role == "customer":
        query = query.join(m.Lead).where(m.Lead.customer_user_id == user.id)
    return db.scalars(query.order_by(m.Project.created_at.desc())).all()


@router.get("/projects/{project_id}")
def project_detail(
    project_id: str,
    user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    project = owned(db, m.Project, project_id, user)
    staff = user.role != "customer"
    tasks = db.scalars(select(m.Task).where(m.Task.project_id == project.id)).all()
    changes = db.scalars(select(m.ChangeRequest).where(m.ChangeRequest.project_id == project.id)).all()
    updates = db.scalars(
        select(m.ClientUpdate)
        .where(m.ClientUpdate.project_id == project.id)
        .order_by(m.ClientUpdate.created_at.desc())
    ).all()
    return {
        "project": s.ProjectOut.model_validate(project),
        "lead": s.LeadOut.model_validate(db.get(m.Lead, project.lead_id)),
        "tasks": [s.TaskOut.model_validate(t) for t in tasks],
        "changes": [s.ChangeRequestOut.model_validate(c) for c in changes if staff or c.status != "draft"],
        "intakes": [
            s.IntakeOut.model_validate(i)
            for i in db.scalars(select(m.Intake).where(m.Intake.project_id == project.id).order_by(m.Intake.created_at.desc()))
        ] if staff else [],
        "assets": [
            s.UploadOut.model_validate(a)
            for a in db.scalars(select(m.Asset).where(m.Asset.project_id == project.id))
        ] if staff else [],
        "analyses": [
            s.AnalysisOut.model_validate(r)
            for r in db.scalars(select(m.AnalysisRun).where(m.AnalysisRun.project_id == project.id).order_by(m.AnalysisRun.created_at.desc()))
        ] if staff else [],
        "marketing_drafts": [
            s.MarketingDraftOut.model_validate(d)
            for d in db.scalars(select(m.MarketingDraft).where(m.MarketingDraft.project_id == project.id))
        ] if staff else [],
        "updates": [
            {"id": u.id, "body": u.body, "status": u.status, "created_at": u.created_at}
            for u in updates
            if staff or u.status == "published"
        ],
    }


@router.patch("/projects/{project_id}", response_model=s.ProjectOut)
def update_project(
    project_id: str,
    body: s.ProjectCreate,
    user: CurrentUser = Depends(require_staff),
    db: Session = Depends(get_db),
):
    project = owned(db, m.Project, project_id, user)
    project.name, project.address = body.name, body.address
    audit(db, user, "update_project", project)
    db.commit()
    return project


@router.post("/projects/{project_id}/analyze", response_model=s.AnalysisOut)
def analyze_project(
    project_id: str,
    body: s.IntakeCreate,
    request: Request,
    user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
    provider=Depends(get_provider),
):
    owned(db, m.Project, project_id, user)
    if body.lead_id or (body.project_id and body.project_id != project_id):
        raise HTTPException(422, "资料目标与项目不一致")
    intake = create_intake(body.model_copy(update={"project_id": project_id}), user, db)
    cached = db.scalar(select(m.AnalysisRun).where(
        m.AnalysisRun.intake_id == intake.id,
        m.AnalysisRun.status.in_(["completed", "approved"]),
    ))
    if not cached:
        check_demo_rate_limit(request, "analyze")
        check_demo_analysis_quota(db, user)
    return run_analysis(intake, user, db, provider)


@router.patch("/tasks/{task_id}", response_model=s.TaskOut)
def update_task(
    task_id: str,
    body: s.TaskUpdate,
    user: CurrentUser = Depends(require_staff),
    db: Session = Depends(get_db),
):
    task = owned(db, m.Task, task_id, user)
    for key, value in body.model_dump(exclude_unset=True).items():
        if key == "status" and value is None:
            raise HTTPException(422, "任务状态不能为空")
        setattr(task, key, value)
    audit(db, user, "update_task", task)
    db.commit()
    return task


@router.post("/projects/{project_id}/change-requests", response_model=s.ChangeRequestOut, status_code=201)
def create_change(
    project_id: str,
    body: s.ChangeRequestCreate,
    user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    owned(db, m.Project, project_id, user)
    change = m.ChangeRequest(
        organization_id=user.organization_id,
        project_id=project_id,
        status="requested" if user.role == "customer" else "draft",
        **body.model_dump(),
    )
    db.add(change)
    db.flush()
    audit(db, user, "draft_change_order", change)
    db.commit()
    return change


@router.post("/change-requests/{change_id}", response_model=s.ChangeRequestOut)
@router.patch("/change-requests/{change_id}", response_model=s.ChangeRequestOut)
def update_change(
    change_id: str,
    body: s.ChangeUpdate,
    user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    change = owned(db, m.ChangeRequest, change_id, user)
    if user.role == "customer":
        if (
            change.status != "awaiting_customer"
            or body.status not in {"confirmed", "rejected"}
            or body.description is not None
            or body.impact is not None
        ):
            raise HTTPException(403, "客户只能确认或拒绝待确认变更")
    elif body.status not in {"draft", "awaiting_customer", "rejected"} or change.status == "confirmed":
        raise HTTPException(409, "最终确认由客户完成；已确认变更请重新发起申请")
    for key, value in body.model_dump(exclude_unset=True).items():
        if value is not None:
            setattr(change, key, value)
    audit(db, user, "update_change", change, {"status": change.status})
    db.commit()
    return change


@router.post("/projects/{project_id}/client-updates", status_code=201)
def draft_update(
    project_id: str,
    user: CurrentUser = Depends(require_staff),
    db: Session = Depends(get_db),
):
    project = owned(db, m.Project, project_id, user)
    facts = approved_facts(db, project)
    tasks = db.scalars(select(m.Task).where(m.Task.project_id == project.id)).all()
    changes = db.scalars(select(m.ChangeRequest).where(m.ChangeRequest.project_id == project.id)).all()
    report = m.ClientUpdate(
        organization_id=user.organization_id,
        project_id=project.id,
        body=generate_client_update(facts, tasks, changes),
    )
    db.add(report)
    db.flush()
    audit(db, user, "generate_client_update", report)
    db.commit()
    return {"id": report.id, "body": report.body, "status": report.status}


@router.patch("/client-updates/{update_id}")
def publish_update(
    update_id: str,
    body: s.UpdateEdit,
    user: CurrentUser = Depends(require_staff),
    db: Session = Depends(get_db),
):
    report = owned(db, m.ClientUpdate, update_id, user)
    report.body, report.status = body.body, body.status
    audit(db, user, "update_client_report", report, {"status": body.status})
    db.commit()
    return {"id": report.id, "body": report.body, "status": report.status}


@router.get("/projects/{project_id}/spatial-plan", response_model=s.SpatialPlanOut)
def read_spatial_plan(
    project_id: str,
    user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    project = owned(db, m.Project, project_id, user)
    return get_project_spatial_plan(db, project, include_draft_changes=user.role != "customer")


@router.put("/projects/{project_id}/spatial-plan", response_model=s.SpatialPlanOut)
def update_spatial_plan(
    project_id: str,
    body: s.SpatialPlanUpdate,
    user: CurrentUser = Depends(require_staff),
    db: Session = Depends(get_db),
):
    project = owned(db, m.Project, project_id, user)
    plan = save_project_spatial_plan(project, body)
    audit(db, user, "update_spatial_plan", project, {
        "version": plan.version,
        "rooms": len(plan.rooms),
        "overall_progress_pct": plan.summary.get("overall_progress_pct"),
    })
    db.commit()
    return plan


@router.post("/projects/{project_id}/spatial-plan/validate")
def validate_project_spatial_plan(
    project_id: str,
    body: s.SpatialPlanUpdate | None = Body(default=None),
    user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    project = owned(db, m.Project, project_id, user)
    if body is not None:
        return validate_spatial_plan({"rooms": [r.model_dump(mode="json") for r in body.rooms]})
    plan = get_project_spatial_plan(db, project, include_draft_changes=user.role != "customer")
    return validate_spatial_plan({"rooms": [r.model_dump(mode="json") for r in plan.rooms]})


@router.get("/projects/{project_id}/handover-dossier")
def read_handover_dossier(
    project_id: str,
    user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    project = owned(db, m.Project, project_id, user)
    return build_handover_dossier(db, project, user)

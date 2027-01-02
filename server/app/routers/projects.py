from fastapi import APIRouter, Body, Depends, File, Form, HTTPException, Request, UploadFile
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
from ..services.floorplan_importer import import_floorplan_image
from ..services.handover import build_handover_dossier
from ..services.showcase import seed_flagship_showcase
from ..services.spatial import (
    apply_project_spatial_template,
    get_project_spatial_plan,
    save_project_spatial_plan,
)
from ..services.spatial_templates import list_spatial_templates
from ..services.spatial_copilot import execute_spatial_ai_command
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


@router.get("/projects/details")
def project_details_batch(
    user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Batch-fetch project details in constant SQL queries to eliminate client N+1 storms."""
    query = select(m.Project).where(m.Project.organization_id == user.organization_id)
    if user.role == "customer":
        query = query.join(m.Lead).where(m.Lead.customer_user_id == user.id)
    proj_list = db.scalars(query.order_by(m.Project.created_at.desc())).all()
    if not proj_list:
        return []
    staff = user.role != "customer"
    proj_ids = [p.id for p in proj_list]
    lead_ids = [p.lead_id for p in proj_list]

    leads_by_id = {
        lead.id: lead
        for lead in db.scalars(select(m.Lead).where(m.Lead.id.in_(lead_ids))).all()
    }
    tasks_by_proj: dict[str, list[m.Task]] = {pid: [] for pid in proj_ids}
    for task in db.scalars(select(m.Task).where(m.Task.project_id.in_(proj_ids))).all():
        tasks_by_proj[task.project_id].append(task)

    changes_by_proj: dict[str, list[m.ChangeRequest]] = {pid: [] for pid in proj_ids}
    for change in db.scalars(select(m.ChangeRequest).where(m.ChangeRequest.project_id.in_(proj_ids))).all():
        if staff or change.status != "draft":
            changes_by_proj[change.project_id].append(change)

    updates_by_proj: dict[str, list[m.ClientUpdate]] = {pid: [] for pid in proj_ids}
    for upd in db.scalars(
        select(m.ClientUpdate)
        .where(m.ClientUpdate.project_id.in_(proj_ids))
        .order_by(m.ClientUpdate.created_at.desc())
    ).all():
        updates_by_proj[upd.project_id].append(upd)

    intakes_by_proj: dict[str, list[m.Intake]] = {pid: [] for pid in proj_ids}
    assets_by_proj: dict[str, list[m.Asset]] = {pid: [] for pid in proj_ids}
    analyses_by_proj: dict[str, list[m.AnalysisRun]] = {pid: [] for pid in proj_ids}
    if staff:
        for intake in db.scalars(
            select(m.Intake).where(m.Intake.project_id.in_(proj_ids)).order_by(m.Intake.created_at.desc())
        ).all():
            intakes_by_proj[intake.project_id].append(intake)
        for asset in db.scalars(select(m.Asset).where(m.Asset.project_id.in_(proj_ids))).all():
            assets_by_proj[asset.project_id].append(asset)
        for run in db.scalars(
            select(m.AnalysisRun).where(m.AnalysisRun.project_id.in_(proj_ids)).order_by(m.AnalysisRun.created_at.desc())
        ).all():
            analyses_by_proj[run.project_id].append(run)

    return [
        {
            "project": s.ProjectOut.model_validate(p),
            "lead": s.LeadOut.model_validate(leads_by_id[p.lead_id]) if p.lead_id in leads_by_id else None,
            "tasks": [s.TaskOut.model_validate(t) for t in tasks_by_proj[p.id]],
            "changes": [s.ChangeRequestOut.model_validate(c) for c in changes_by_proj[p.id]],
            "intakes": [s.IntakeOut.model_validate(i) for i in intakes_by_proj[p.id]],
            "assets": [s.UploadOut.model_validate(a) for a in assets_by_proj[p.id]],
            "analyses": [s.AnalysisOut.model_validate(r) for r in analyses_by_proj[p.id]],
            "updates": [
                {"id": u.id, "body": u.body, "status": u.status}
                for u in updates_by_proj[p.id]
            ],
        }
        for p in proj_list
    ]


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
        "demolished_walls": len(plan.demolished_walls),
        "overall_progress_pct": plan.summary.get("overall_progress_pct"),
    })
    db.commit()
    return plan


@router.get("/spatial/templates")
def get_spatial_templates(
    _user: CurrentUser = Depends(get_current_user),
):
    templates = list_spatial_templates()
    return {"templates": templates, "total": len(templates)}


@router.post("/projects/{project_id}/spatial-plan/apply-template", response_model=s.SpatialPlanOut)
def apply_spatial_template_endpoint(
    project_id: str,
    body: s.SpatialTemplateApplyIn,
    user: CurrentUser = Depends(require_staff),
    db: Session = Depends(get_db),
):
    project = owned(db, m.Project, project_id, user)
    try:
        plan = apply_project_spatial_template(project, body.template_id, style=body.style)
    except ValueError as exc:
        raise HTTPException(404, str(exc)) from exc
    audit(db, user, "apply_spatial_template", project, {
        "template_id": plan.template_id,
        "floors_count": plan.floors_count,
        "rooms": len(plan.rooms),
        "doors": len(plan.doors),
        "total_area_sqm": plan.total_area_sqm,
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
        return validate_spatial_plan({
            "rooms": [r.model_dump(mode="json") for r in body.rooms],
            "doors": [d.model_dump(mode="json") for d in (body.doors or [])],
            "demolished_walls": body.demolished_walls,
        })
    plan = get_project_spatial_plan(db, project, include_draft_changes=user.role != "customer")
    return validate_spatial_plan({
        "rooms": [r.model_dump(mode="json") for r in plan.rooms],
        "doors": [d.model_dump(mode="json") for d in plan.doors],
        "demolished_walls": plan.demolished_walls,
    })


@router.post("/projects/{project_id}/spatial-plan/ai-command", response_model=s.SpatialAiCommandOut)
def run_spatial_ai_command(
    project_id: str,
    body: s.SpatialAiCommandIn,
    user: CurrentUser = Depends(require_staff),
    db: Session = Depends(get_db),
):
    project = owned(db, m.Project, project_id, user)
    base_plan = get_project_spatial_plan(db, project, include_draft_changes=True)
    rooms_in = body.rooms if body.rooms is not None else base_plan.rooms
    walls_in = body.demolished_walls if body.demolished_walls is not None else base_plan.demolished_walls
    result = execute_spatial_ai_command(
        body.command,
        rooms_in,
        walls_in,
        provider=get_provider(),
    )
    if body.apply and result["understood"]:
        save_project_spatial_plan(
            project,
            s.SpatialPlanUpdate(
                style=body.style or base_plan.style,
                unit=base_plan.unit,
                rooms=result["rooms"],
                demolished_walls=result["demolished_walls"],
            ),
        )
        audit(db, user, "spatial_ai_command", project, {
            "command": body.command[:160],
            "actions": len(result["actions"]),
            "budget_delta_yuan": result["budget_delta_yuan"],
        })
        db.commit()
    return s.SpatialAiCommandOut(**result)


@router.post("/projects/{project_id}/spatial-plan/import-floorplan", response_model=s.FloorplanImportOut)
async def import_project_floorplan_image(
    project_id: str,
    file: UploadFile = File(...),
    target_area_sqm: float | None = Form(default=None),
    style: str = Form(default="现代原木简约"),
    apply: bool = Form(default=False),
    user: CurrentUser = Depends(require_staff),
    db: Session = Depends(get_db),
):
    project = owned(db, m.Project, project_id, user)
    raw_bytes = await file.read()
    try:
        parsed = import_floorplan_image(
            raw_bytes,
            file.filename or "floorplan.png",
            target_area_sqm=target_area_sqm,
            style=style,
            provider=get_provider(),
        )
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from exc

    applied = False
    if apply:
        save_project_spatial_plan(
            project,
            s.SpatialPlanUpdate(
                style=parsed["style"],
                unit="m",
                total_area_sqm=parsed["total_area_sqm"],
                rooms=parsed["rooms"],
                doors=parsed.get("doors") or [],
                demolished_walls=[],
            ),
        )
        audit(db, user, "import_floorplan_image", project, {
            "extraction_mode": parsed["extraction_mode"],
            "template_name": parsed["template_name"],
            "rooms": len(parsed["rooms"]),
            "doors": len(parsed.get("doors") or []),
            "total_area_sqm": parsed["total_area_sqm"],
        })
        db.commit()
        applied = True

    return s.FloorplanImportOut(**parsed, applied=applied)


@router.get("/projects/{project_id}/handover-dossier")
def read_handover_dossier(
    project_id: str,
    user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    project = owned(db, m.Project, project_id, user)
    return build_handover_dossier(db, project, user)

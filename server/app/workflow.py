from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from . import models as m
from .security import CurrentUser
from .tracing import get_trace_id


def owned(db: Session, model, entity_id: str, user: CurrentUser):
    entity = db.get(model, entity_id)
    if entity is None or entity.organization_id != user.organization_id:
        raise HTTPException(404, "记录不存在")
    if user.role != "customer":
        return entity
    if isinstance(entity, m.Lead):
        allowed = entity.customer_user_id == user.id
    elif isinstance(entity, m.Asset):
        allowed = entity.uploaded_by == user.id
        if not allowed and entity.project_id:
            project = db.get(m.Project, entity.project_id)
            lead = db.get(m.Lead, project.lead_id) if project and project.lead_id else None
            if project and project.organization_id == user.organization_id and lead and lead.customer_user_id == user.id:
                allowed = (
                    db.scalar(select(m.SiteInspection.id).where(
                        m.SiteInspection.project_id == project.id,
                        m.SiteInspection.asset_id == entity.id,
                        m.SiteInspection.published_to_customer.is_(True),
                    )) is not None
                    or db.scalar(select(m.SnagItem.id).where(
                        m.SnagItem.project_id == project.id,
                        m.SnagItem.asset_id == entity.id,
                    )) is not None
                )
    elif isinstance(entity, m.Project):
        lead = db.get(m.Lead, entity.lead_id)
        allowed = lead is not None and lead.customer_user_id == user.id
    elif isinstance(entity, m.Intake):
        owned(db, m.Lead, entity.lead_id, user)
        allowed = db.scalar(select(m.AuditEvent.id).where(m.AuditEvent.entity_id == entity.id,
            m.AuditEvent.action == "create_intake", m.AuditEvent.actor_user_id == user.id)) is not None
    elif isinstance(entity, m.AnalysisRun):
        owned(db, m.Intake, entity.intake_id, user)
        allowed = True
    else:
        owned(db, m.Project, entity.project_id, user)
        allowed = True
    if not allowed:
        raise HTTPException(404, "记录不存在")
    return entity


def audit(db, user, action, entity, detail=None):
    payload = dict(detail or {})
    tid = get_trace_id()
    if tid and "trace_id" not in payload:
        payload["trace_id"] = tid
    db.add(m.AuditEvent(organization_id=user.organization_id, actor_user_id=user.id,
                        action=action, entity_type=entity.__tablename__, entity_id=entity.id,
                        detail_json=payload))


def create_task(db, run, item):
    exists = db.scalar(select(m.Task).where(m.Task.source_analysis_id == run.id, m.Task.title == item["title"]))
    if not exists:
        db.add(m.Task(organization_id=run.organization_id, project_id=run.project_id,
                      source_analysis_id=run.id, **item))


def draft_change_order(db, run, item):
    exists = db.scalar(select(m.ChangeRequest).where(m.ChangeRequest.source_analysis_id == run.id, m.ChangeRequest.title == item["title"]))
    if not exists:
        db.add(m.ChangeRequest(organization_id=run.organization_id, project_id=run.project_id,
                               source_analysis_id=run.id, **item))


def materialize(db, run):
    if not run.project_id or not run.approved_at:
        return
    for item in {v["title"]: v for v in run.result_json.get("tasks", [])}.values():
        create_task(db, run, item)
    for item in {v["title"]: v for v in run.result_json.get("changes", [])}.values():
        draft_change_order(db, run, item)


def approved_facts(db, project):
    runs = db.scalars(select(m.AnalysisRun).where(m.AnalysisRun.project_id == project.id,
                      m.AnalysisRun.status == "approved").order_by(m.AnalysisRun.created_at)).all()
    facts = list(dict.fromkeys(s for run in runs for s in
                              run.result_json.get("requirements", []) + run.result_json.get("decisions", [])))
    if not facts:
        raise HTTPException(409, "请先核对并确认项目资料，再生成内容")
    return facts

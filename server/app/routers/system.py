from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import Response
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from .. import models as m
from ..config import settings
from ..deps import (
    IS_POSTGRES,
    PREFIX,
    CurrentUser,
    audit,
    get_current_user,
    get_db,
    has_pgvector,
)
from ..services.rag import delete_documents_for_assets
from ..services.tools import list_tool_catalog

router = APIRouter(tags=["system"])


@router.get("/healthz")
def health():
    return {
        "status": "ok",
        "provider": settings.ai_provider,
        "model": settings.ai_model,
        "db_backend": "postgresql+pgvector" if has_pgvector() else ("postgresql" if IS_POSTGRES else "sqlite"),
        "embedding_provider": settings.ai_embedding_provider,
        "embedding_model": settings.ai_embedding_model,
        "demo_mode": settings.demo_mode,
        "demo_daily_limit": settings.demo_max_analyses_per_day if settings.demo_mode else None,
        "staff_auth": "demo" if settings.demo_mode else "password",
        "asr_enabled": bool(settings.ai_asr_base_url.strip()),
        "image_gen_enabled": bool(settings.ai_image_base_url.strip() and settings.ai_image_model.strip()),
        "rerank_enabled": bool(settings.ai_rerank_url.strip()),
        "semantic_guardrail_enabled": bool(settings.ai_semantic_guardrail),
    }


@router.get(PREFIX + "/agent/tools")
def agent_tools(_user: CurrentUser = Depends(get_current_user)):
    return list_tool_catalog()


@router.delete(PREFIX + "/me/data", status_code=204)
def delete_my_data(user: CurrentUser = Depends(get_current_user), db: Session = Depends(get_db)):
    if user.role != "customer":
        raise HTTPException(403, "该入口仅供客户删除自己提交的资料")
    lead_ids = list(db.scalars(select(m.Lead.id).where(m.Lead.customer_user_id == user.id)))
    project_ids = list(db.scalars(select(m.Project.id).where(m.Project.lead_id.in_(lead_ids))))
    intake_ids = list(db.scalars(select(m.Intake.id).where(m.Intake.lead_id.in_(lead_ids))))
    assets = db.scalars(select(m.Asset).where((m.Asset.lead_id.in_(lead_ids)) | (m.Asset.uploaded_by == user.id))).all()
    renders = db.scalars(select(m.RoomRender).where(m.RoomRender.project_id.in_(project_ids))).all() if project_ids else []
    paths = [a.path for a in assets] + [p for r in renders for p in (r.image_path, r.snapshot_path) if p]
    for model in (m.SiteInspection, m.RoomRender, m.MarketingDraft, m.ClientUpdate, m.Task, m.ChangeRequest):
        db.execute(delete(model).where(model.project_id.in_(project_ids)))
    delete_documents_for_assets(db, [a.id for a in assets], lead_ids, project_ids)
    db.execute(delete(m.KnowledgeMessage).where(m.KnowledgeMessage.user_id == user.id))
    db.execute(delete(m.KnowledgeSession).where(m.KnowledgeSession.user_id == user.id))
    db.execute(delete(m.AnalysisRun).where(m.AnalysisRun.intake_id.in_(intake_ids)))
    db.execute(delete(m.IntakeReceipt).where(m.IntakeReceipt.intake_id.in_(intake_ids)))
    db.execute(delete(m.Intake).where(m.Intake.id.in_(intake_ids)))
    for asset in assets:
        db.delete(asset)
    db.flush()
    db.execute(delete(m.Project).where(m.Project.id.in_(project_ids)))
    db.execute(delete(m.Lead).where(m.Lead.id.in_(lead_ids)))
    entity = db.get(m.User, user.id)
    audit(db, user, "delete_customer_data", entity)
    db.commit()
    for path in paths:
        Path(path).unlink(missing_ok=True)
    return Response(status_code=204)

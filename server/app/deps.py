from collections import deque
import hashlib
import json
import time

import httpx
from fastapi import HTTPException, Request
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from . import models as m
from .config import settings
from .db import IS_POSTGRES, SessionLocal, get_db, has_pgvector
from .security import (
    CurrentUser,
    ROLE_LABELS,
    STAFF_ROLES,
    can_view_profile,
    create_token,
    get_current_user,
    require_company_admin,
    require_staff,
    serialize_user_for_viewer,
)
from .services.agent import CallMetrics, get_provider, parse_analysis_with_metrics
from .services.tools import ToolExecutor
from .tracing import classify_error, get_trace_id
from .workflow import approved_facts, audit, materialize, owned

PREFIX = "/api/v1"
_demo_rate_buckets: dict[str, deque[float]] = {}

__all__ = [
    "PREFIX",
    "_demo_rate_buckets",
    "IS_POSTGRES",
    "SessionLocal",
    "get_db",
    "has_pgvector",
    "CurrentUser",
    "ROLE_LABELS",
    "STAFF_ROLES",
    "can_view_profile",
    "create_token",
    "get_current_user",
    "require_company_admin",
    "require_staff",
    "serialize_user_for_viewer",
    "CallMetrics",
    "get_provider",
    "approved_facts",
    "audit",
    "materialize",
    "owned",
    "check_demo_rate_limit",
    "check_demo_analysis_quota",
    "org_tokens_used_today",
    "check_org_token_budget",
    "failure_metrics",
    "sse_frame",
    "create_intake",
    "run_analysis",
]


def _client_ip(request: Request) -> str:
    forwarded = request.headers.get("X-Forwarded-For", "").split(",")[0].strip()
    if forwarded:
        return forwarded
    return request.client.host if request.client else "unknown"


def check_demo_rate_limit(request: Request, scope: str) -> None:
    if not settings.demo_mode or settings.demo_rate_limit_per_minute <= 0:
        return
    key = f"{scope}:{_client_ip(request)}"
    now_ts = time.monotonic()
    bucket = _demo_rate_buckets.setdefault(key, deque())
    while bucket and now_ts - bucket[0] > 60.0:
        bucket.popleft()
    if len(bucket) >= settings.demo_rate_limit_per_minute:
        raise HTTPException(429, "演示环境请求过于频繁，请 1 分钟后再试")
    bucket.append(now_ts)


def check_demo_analysis_quota(db: Session, user: CurrentUser) -> None:
    if not (settings.demo_mode or user.organization_id.startswith("demo-")):
        return
    if settings.demo_max_analyses_per_day <= 0:
        return
    day_start = m.now().replace(hour=0, minute=0, second=0, microsecond=0)
    used = db.scalar(select(func.count(m.AnalysisRun.id)).where(
        m.AnalysisRun.organization_id.like("demo-%"),
        m.AnalysisRun.created_at >= day_start,
    )) or 0
    if used >= settings.demo_max_analyses_per_day:
        raise HTTPException(
            429,
            f"今日公开演示 AI 分析额度（{settings.demo_max_analyses_per_day} 次）已用完，请明日再试或使用本地 Docker 体验",
        )


def org_tokens_used_today(db: Session, organization_id: str) -> int:
    """Total LLM tokens consumed by an organization since 00:00 UTC today."""
    day_start = m.now().replace(hour=0, minute=0, second=0, microsecond=0)
    rag_tokens = int(
        db.scalar(
            select(func.coalesce(func.sum(m.KnowledgeMessage.total_tokens), 0)).where(
                m.KnowledgeMessage.organization_id == organization_id,
                m.KnowledgeMessage.role == "assistant",
                m.KnowledgeMessage.created_at >= day_start,
            )
        )
        or 0
    )
    run_metas = db.scalars(
        select(m.AnalysisRun.meta_json).where(
            m.AnalysisRun.organization_id == organization_id,
            m.AnalysisRun.created_at >= day_start,
        )
    ).all()
    analysis_tokens = sum(int((meta or {}).get("total_tokens") or 0) for meta in run_metas)
    return rag_tokens + analysis_tokens


def check_org_token_budget(db: Session, user: CurrentUser) -> None:
    """Enforce hard daily per-org Token budget when DAILY_TOKEN_BUDGET_PER_ORG > 0."""
    limit = int(settings.daily_token_budget_per_org or 0)
    if limit <= 0:
        return
    used = org_tokens_used_today(db, user.organization_id)
    if used >= limit:
        actor = db.get(m.User, user.id)
        if actor is not None:
            audit(db, user, "token_budget_exceeded", actor, {"used_tokens": used, "daily_limit": limit})
            db.commit()
        raise HTTPException(
            429,
            f"今日组织 Token 预算已用尽（已用 {used} / 限额 {limit}），请明日再试或调整 DAILY_TOKEN_BUDGET_PER_ORG",
        )


def failure_metrics(provider, exc: Exception, started: float, *, streamed: bool = False) -> dict:
    existing = getattr(provider, "last_metrics", None)
    elapsed_ms = round((time.perf_counter() - started) * 1000)
    category = classify_error(exc)
    tid = get_trace_id()
    if isinstance(existing, CallMetrics):
        data = existing.to_dict()
        if not data.get("trace_id"):
            data["trace_id"] = tid
        if not data.get("latency_ms"):
            data["latency_ms"] = elapsed_ms
        data["streamed"] = bool(data.get("streamed") or streamed)
        data["error_type"] = type(exc).__name__
        data["error_category"] = data.get("error_category") or category
        timings = dict(data.get("stage_timings_ms") or {})
        timings.setdefault("total_ms", elapsed_ms)
        data["stage_timings_ms"] = timings
        return data
    return CallMetrics(
        provider=settings.ai_provider,
        model=settings.ai_model,
        trace_id=tid,
        latency_ms=elapsed_ms,
        attempts=1,
        streamed=streamed,
        stage_timings_ms={"total_ms": elapsed_ms},
        error_type=type(exc).__name__,
        error_category=category,
    ).to_dict()


def sse_frame(event: str, data: dict) -> str:
    return f"event: {event}\ndata: {json.dumps(data, ensure_ascii=False)}\n\n"


def create_intake(body, user: CurrentUser, db: Session):
    digest = hashlib.sha256(json.dumps(body.model_dump(), sort_keys=True, ensure_ascii=False).encode()).hexdigest()

    def previous():
        receipt = db.scalar(select(m.IntakeReceipt).where(
            m.IntakeReceipt.user_id == user.id,
            m.IntakeReceipt.request_id == body.request_id,
        ))
        if receipt:
            if receipt.digest != digest:
                raise HTTPException(409, "这次提交已接收，请查看原结果；修改内容请发起新提交")
            return owned(db, m.Intake, receipt.intake_id, user)

    if body.request_id:
        existing = previous()
        if existing:
            return existing
    project = owned(db, m.Project, body.project_id, user) if body.project_id else None
    lead_id = project.lead_id if project else body.lead_id
    lead = owned(db, m.Lead, lead_id, user) if lead_id else None
    assets = [owned(db, m.Asset, aid, user) for aid in body.asset_ids]
    if any(a.lead_id or a.project_id or a.uploaded_by != user.id for a in assets):
        raise HTTPException(409, "附件已被使用或不属于当前上传者，请重新上传")
    if lead is None:
        lead = m.Lead(
            organization_id=user.organization_id,
            customer_user_id=user.id,
            customer_name=body.customer_name,
            contact=body.contact,
            source="mini_program" if user.role == "customer" else "staff_intake",
            marketing_consent=body.marketing_consent if user.role == "customer" else False,
            consent_at=m.now() if body.marketing_consent and user.role == "customer" else None,
        )
        db.add(lead)
        db.flush()
    intake = m.Intake(
        organization_id=user.organization_id,
        lead_id=lead.id,
        project_id=project.id if project else None,
        text=body.text,
        asset_ids=body.asset_ids,
    )
    db.add(intake)
    db.flush()
    for asset in assets:
        asset.lead_id = lead.id
        asset.project_id = intake.project_id
        for doc in db.scalars(select(m.KnowledgeDocument).where(m.KnowledgeDocument.asset_id == asset.id)):
            doc.lead_id = lead.id
            doc.project_id = intake.project_id
    audit(db, user, "create_intake", intake, {"processing_consent": True})
    if body.request_id:
        db.add(m.IntakeReceipt(user_id=user.id, request_id=body.request_id, intake_id=intake.id, digest=digest))
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        if body.request_id:
            existing = previous()
            if existing:
                return existing
        raise
    return intake


def run_analysis(intake, user: CurrentUser, db: Session, provider):
    existing = db.scalar(select(m.AnalysisRun).where(
        m.AnalysisRun.intake_id == intake.id,
        m.AnalysisRun.status.in_(["completed", "approved"]),
    ))
    if existing:
        return existing
    assets = [a for aid in intake.asset_ids if (a := db.get(m.Asset, aid)) is not None]
    text = "\n".join([intake.text] + [a.extracted_text for a in assets if a.extracted_text])
    run = m.AnalysisRun(
        organization_id=user.organization_id,
        intake_id=intake.id,
        project_id=intake.project_id,
        provider=settings.ai_provider,
    )
    started = time.perf_counter()
    if hasattr(provider, "last_metrics"):
        provider.last_metrics = None
    tool_executor = ToolExecutor(db=db, user=user, intake=intake)
    try:
        if len(text) > 80000:
            raise ValueError("资料总文本过长，请拆成多次提交")
        result, metrics = parse_analysis_with_metrics(provider, text, assets, tool_executor=tool_executor)
        run.result_json = result.model_dump()
        run.meta_json = metrics.to_dict()
        run.status = "completed"
        intake.status = "analyzed"
    except (httpx.HTTPError, ValueError, TypeError, KeyError, IndexError, OSError) as exc:
        run.status = "needs_review"
        run.result_json = {}
        run.meta_json = failure_metrics(provider, exc, started, streamed=False)
        if tool_executor.trace:
            run.meta_json["tool_calls"] = list(tool_executor.trace)
        err_cat = run.meta_json.get("error_category")
        if err_cat in {"vision_disabled", "invalid_image"}:
            run.error = str(exc) + " 未生成任何任务。"
        elif err_cat == "vision_unsupported":
            run.error = "当前配置的模型不支持图片输入，请切换支持多模态视觉的模型或关闭 AI_VISION 并补充文字。未生成任何任务。"
        else:
            run.error = "模型调用或格式校验失败，请检查模型/视觉配置、缩短资料或手动填写分析。未生成任何任务。"
        intake.status = "needs_review"
    db.add(run)
    db.flush()
    audit(db, user, "extract_project_facts", run, {"status": run.status, "provider": settings.ai_provider, **run.meta_json})
    db.commit()
    return run

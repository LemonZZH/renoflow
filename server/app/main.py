from collections import Counter, deque
from contextlib import asynccontextmanager
from datetime import timedelta
import logging
from pathlib import Path
import statistics
from uuid import uuid4
import hashlib
import json
import time

import httpx
from fastapi import Depends, FastAPI, File, Form, HTTPException, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, Response, StreamingResponse
from sqlalchemy import delete, func, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from . import models as m, schemas as s
from .config import settings
from .db import Base, IS_POSTGRES, SessionLocal, engine, ensure_compat_schema, get_db, has_pgvector
from .security import (CurrentUser, ROLE_LABELS, STAFF_ROLES, can_view_profile,
                       create_token, get_current_user, require_company_admin,
                       require_staff, serialize_user_for_viewer)
from .services.agent import (CallMetrics, get_provider, parse_analysis_with_metrics,
                             stream_analysis, generate_marketing_copy,
                             generate_client_update, redact)
from .services.tools import ToolExecutor, list_tool_catalog
from .services.files import save_upload
from .services.parsers import parse_document_segments
from .services.passwords import hash_password, verify_password
from .services.rag import (answer_with_citations, build_retrieval_query,
                           delete_documents_for_assets, index_document,
                           permitted_documents, retrieve_chunks,
                           run_knowledge_chat_stream, seed_builtin_kb)
from .services.wechat import exchange_code, WechatLoginError
from .tracing import classify_error, get_trace_id, reset_trace_id, resolve_trace_id, set_trace_id
from .workflow import approved_facts, audit, materialize, owned

http_logger = logging.getLogger("renoflow.http")


@asynccontextmanager
async def lifespan(app):
    if settings.app_env != "development":
        if settings.secret_key in {"local-development-key", "change-me-in-production"} or len(settings.secret_key) < 32:
            raise RuntimeError("请配置至少 32 个字符的独立 SECRET_KEY 后运行非开发环境")
        if not settings.demo_mode and (not settings.wechat_app_id or not settings.wechat_app_secret):
            raise RuntimeError("非开发环境必须配置 WECHAT_APP_ID 和 WECHAT_APP_SECRET")
    Base.metadata.create_all(engine)
    ensure_compat_schema()
    with SessionLocal() as db:
        if not db.get(m.Organization, "default"):
            db.add(m.Organization(id="default", name="RenoFlow 家装工作室"))
            db.commit()
        bootstrap_staff(db)
    yield


app = FastAPI(title="RenoFlow Mini", version="0.1.0", lifespan=lifespan)
app.add_middleware(CORSMiddleware, allow_origins=settings.cors_origins.split(","),
                   allow_methods=["GET", "POST", "PATCH", "DELETE"],
                   allow_headers=["Authorization", "Content-Type", "X-Trace-Id"],
                   expose_headers=["X-Trace-Id"])


@app.middleware("http")
async def trace_middleware(request: Request, call_next):
    tid = resolve_trace_id(request.headers.get("X-Trace-Id"))
    token = set_trace_id(tid)
    started = time.perf_counter()
    try:
        response = await call_next(request)
    finally:
        reset_trace_id(token)
    response.headers["X-Trace-Id"] = tid
    if request.url.path.startswith(PREFIX):
        http_logger.info(json.dumps({
            "event": "http_request",
            "trace_id": tid,
            "method": request.method,
            "path": request.url.path,
            "status_code": response.status_code,
            "latency_ms": round((time.perf_counter() - started) * 1000),
        }, ensure_ascii=False))
    return response


PREFIX = "/api/v1"
_demo_rate_buckets: dict[str, deque[float]] = {}


def _client_ip(request: Request) -> str:
    forwarded = request.headers.get("X-Forwarded-For", "").split(",")[0].strip()
    if forwarded:
        return forwarded
    return request.client.host if request.client else "unknown"


def _check_demo_rate_limit(request: Request, scope: str) -> None:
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


def _check_demo_analysis_quota(db: Session, user: CurrentUser) -> None:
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


@app.get("/healthz")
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
    }


@app.post(PREFIX + "/auth/demo-login", response_model=s.DemoLoginResponse)
def demo_login(body: s.DemoLoginRequest, request: Request, db: Session = Depends(get_db)):
    if not settings.demo_mode:
        raise HTTPException(403, "公开演示模式未开启")
    _check_demo_rate_limit(request, "demo_login")
    if body.sandbox_id:
        sandbox_id = body.sandbox_id.strip()
        if not sandbox_id.startswith("demo-"):
            raise HTTPException(403, "只能加入公开演示沙箱")
        org = db.get(m.Organization, sandbox_id)
        if org is None:
            raise HTTPException(404, "演示沙箱不存在或已重置")
    else:
        sandbox_id = f"demo-{uuid4().hex[:10]}"
        org = m.Organization(id=sandbox_id, name=f"公开演示沙箱 {sandbox_id[-4:]}")
        db.add(org)
        db.flush()
    user = db.scalar(select(m.User).where(
        m.User.organization_id == sandbox_id,
        m.User.role == body.role,
        m.User.is_active.is_(True),
    ).order_by(m.User.created_at))
    if user is None:
        user = m.User(organization_id=sandbox_id, name=body.name, role=body.role)
        db.add(user)
        db.flush()
    else:
        user.name = body.name
    audit(db, CurrentUser(user.id, user.organization_id, user.name, user.role), "demo_login", user, {
        "sandbox_id": sandbox_id,
        "role": body.role,
    })
    db.commit()
    return {"access_token": create_token(user), "user": user, "sandbox_id": sandbox_id}


def bootstrap_staff(db: Session) -> None:
    if not settings.bootstrap_admin_login or not settings.bootstrap_admin_password:
        return
    existing = db.scalar(select(m.User).where(
        m.User.organization_id == "default",
        m.User.role.in_(STAFF_ROLES),
    ))
    if existing:
        return
    login_name = settings.bootstrap_admin_login.strip()
    if not login_name:
        raise RuntimeError("BOOTSTRAP_ADMIN_LOGIN 不能为空")
    user = m.User(
        organization_id="default",
        name="RenoFlow 管理员",
        real_name="周明远",
        job_title="工作室总负责人",
        phone="138-0013-8801",
        email="zhou.my@renoflow.studio",
        role="company_admin",
        login_name=login_name,
        password_hash=hash_password(settings.bootstrap_admin_password),
    )
    db.add(user)
    db.flush()
    audit(db, CurrentUser(user.id, user.organization_id, user.name, user.role), "bootstrap_admin_created", user)
    db.commit()


@app.post(PREFIX + "/auth/password-login", response_model=s.LoginResponse)
def password_login(body: s.PasswordLoginRequest, db: Session = Depends(get_db)):
    login_name = body.login.strip()
    user = db.scalar(select(m.User).where(
        m.User.organization_id == "default",
        m.User.login_name == login_name,
        m.User.role.in_(STAFF_ROLES),
        m.User.is_active.is_(True),
    ))
    if user is None or not verify_password(body.password, user.password_hash):
        raise HTTPException(401, "账号或密码错误")
    current = CurrentUser(user.id, user.organization_id, user.name, user.role, user.external_id)
    audit(db, current, "password_login", user)
    db.commit()
    return {"access_token": create_token(user), "user": user}


@app.post(PREFIX + "/auth/wechat-login", response_model=s.LoginResponse)
async def wechat_login(body: s.WechatLoginRequest, db: Session = Depends(get_db)):
    if not settings.wechat_app_id or not settings.wechat_app_secret:
        raise HTTPException(503, "尚未配置微信 AppID/AppSecret")
    try:
        exchanged = await exchange_code(
            code=body.code,
            app_id=settings.wechat_app_id,
            app_secret=settings.wechat_app_secret,
            base_url=settings.wechat_api_base_url,
            timeout_seconds=settings.wechat_timeout_seconds,
        )
    except WechatLoginError as exc:
        raise HTTPException(502, str(exc)) from exc

    external_id = "wechat:openid:" + exchanged["openid"]
    user = db.scalar(select(m.User).where(
        m.User.organization_id == "default",
        m.User.external_id == external_id,
    ))
    if user is None:
        user = m.User(organization_id="default", name="微信客户", role="customer", external_id=external_id)
        db.add(user)
        db.flush()
    current = CurrentUser(user.id, user.organization_id, user.name, user.role, user.external_id)
    audit(db, current, "wechat_login", user)
    db.commit()
    return {"access_token": create_token(user), "user": user}


@app.get(PREFIX + "/auth/me", response_model=s.UserOut)
def me(user: CurrentUser = Depends(get_current_user), db: Session = Depends(get_db)):
    row = db.get(m.User, user.id)
    return row if row is not None else user


@app.get(PREFIX + "/directory")
def list_directory(
    role: str | None = None,
    q: str | None = None,
    user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    stmt = (
        select(m.User)
        .where(m.User.organization_id == user.organization_id, m.User.is_active.is_(True))
        .order_by(m.User.created_at, m.User.name)
    )
    if role and role != "all":
        stmt = stmt.where(m.User.role == role)
    rows = db.scalars(stmt).all()
    needle = (q or "").strip().lower()
    items = []
    for row in rows:
        if not can_view_profile(user, row):
            continue
        serialized = serialize_user_for_viewer(user, row)
        if needle:
            haystack = " ".join(
                part for part in [
                    serialized["name"],
                    serialized.get("real_name") or "",
                    serialized.get("role_label") or "",
                    serialized.get("job_title") or "",
                ] if part
            ).lower()
            if needle not in haystack:
                continue
        items.append(serialized)
    return items


@app.get(PREFIX + "/users/{target_id}/profile")
def get_user_profile(
    target_id: str,
    user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    target = db.get(m.User, target_id)
    if target is None or target.organization_id != user.organization_id:
        raise HTTPException(404, "用户不存在")
    if not can_view_profile(user, target):
        raise HTTPException(403, "当前角色无权查看该用户档案")

    profile = serialize_user_for_viewer(user, target)
    if profile["access_scope"]["can_view_audit_logs"]:
        events = db.scalars(
            select(m.AuditEvent)
            .where(
                m.AuditEvent.organization_id == user.organization_id,
                (m.AuditEvent.actor_user_id == target.id) | (m.AuditEvent.entity_id == target.id),
            )
            .order_by(m.AuditEvent.created_at.desc())
            .limit(15)
        ).all()
        profile["recent_audits"] = [
            {
                "id": ev.id,
                "action": ev.action,
                "entity_type": ev.entity_type,
                "entity_id": ev.entity_id,
                "trace_id": (ev.detail_json or {}).get("trace_id"),
                "created_at": ev.created_at.isoformat(),
                "detail": ev.detail_json or {},
            }
            for ev in events
        ]
        profile["audit_restricted_reason"] = None
    else:
        profile["recent_audits"] = []
        profile["audit_restricted_reason"] = (
            f"当前身份（{ROLE_LABELS.get(user.role, user.role)}）无权查看该成员的操作记录"
        )
    return profile


@app.get(PREFIX + "/staff", response_model=list[s.StaffOut])
def list_staff(user: CurrentUser = Depends(require_company_admin), db: Session = Depends(get_db)):
    return db.scalars(
        select(m.User)
        .where(
            m.User.organization_id == user.organization_id,
            m.User.role.in_(STAFF_ROLES),
        )
        .order_by(m.User.created_at, m.User.name)
    ).all()


@app.post(PREFIX + "/staff", response_model=s.StaffOut, status_code=201)
def create_staff(body: s.StaffCreate, user: CurrentUser = Depends(require_company_admin),
                db: Session = Depends(get_db)):
    login_name = body.login.strip()
    if not login_name:
        raise HTTPException(422, "账号不能为空")
    existing = db.scalar(select(m.User).where(
        m.User.organization_id == user.organization_id,
        m.User.role.in_(STAFF_ROLES),
        func.lower(m.User.login_name) == login_name.lower(),
    ))
    if existing is not None:
        raise HTTPException(409, "员工账号已存在")
    try:
        password_hash = hash_password(body.password)
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc
    staff = m.User(
        organization_id=user.organization_id,
        name=body.name,
        real_name=body.real_name,
        job_title=body.job_title,
        phone=body.phone,
        email=body.email,
        role=body.role,
        login_name=login_name,
        password_hash=password_hash,
        is_active=True,
    )
    db.add(staff)
    db.flush()
    audit(db, user, "staff_created", staff, {
        "login_name": staff.login_name,
        "role": staff.role,
    })
    db.commit()
    db.refresh(staff)
    return staff


@app.patch(PREFIX + "/staff/{staff_id}/password", response_model=s.StaffOut)
def change_staff_password(staff_id: str, body: s.StaffPasswordUpdate,
                          user: CurrentUser = Depends(require_company_admin),
                          db: Session = Depends(get_db)):
    staff = db.get(m.User, staff_id)
    if staff is None or staff.organization_id != user.organization_id or staff.role not in STAFF_ROLES:
        raise HTTPException(404, "员工账号不存在")
    try:
        staff.password_hash = hash_password(body.password)
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc
    audit(db, user, "staff_password_changed", staff, {"login_name": staff.login_name})
    db.commit()
    db.refresh(staff)
    return staff


@app.patch(PREFIX + "/staff/{staff_id}/status", response_model=s.StaffOut)
def update_staff_status(staff_id: str, body: s.StaffStatusUpdate,
                        user: CurrentUser = Depends(require_company_admin),
                        db: Session = Depends(get_db)):
    staff = db.get(m.User, staff_id)
    if staff is None or staff.organization_id != user.organization_id or staff.role not in STAFF_ROLES:
        raise HTTPException(404, "员工账号不存在")
    if staff.id == user.id and not body.active:
        raise HTTPException(409, "不能停用当前登录账号")
    if staff.is_active == body.active:
        return staff
    previous = staff.is_active
    staff.is_active = body.active
    audit(db, user, "staff_activated" if body.active else "staff_deactivated", staff, {
        "login_name": staff.login_name,
        "previous_active": previous,
        "active": body.active,
    })
    db.commit()
    db.refresh(staff)
    return staff


@app.post(PREFIX + "/assets", response_model=s.UploadOut, status_code=201)
async def upload_asset(file: UploadFile = File(...), processing_consent: bool = Form(False),
                       original_filename: str | None = Form(None),
                       user: CurrentUser = Depends(get_current_user), db: Session = Depends(get_db)):
    if not processing_consent:
        raise HTTPException(422, "请先同意资料处理说明")
    if original_filename:
        file.filename = original_filename[:240]
    path, mime, size, text, note, segments = await save_upload(file)
    asset = m.Asset(organization_id=user.organization_id, uploaded_by=user.id,
                    filename=(file.filename or "附件")[:240], mime_type=mime, path=path,
                    size_bytes=size, extracted_text=text, parse_note=note)
    try:
        db.add(asset)
        db.flush()
        if segments:
            index_document(
                db,
                organization_id=user.organization_id,
                title=asset.filename,
                segments=segments,
                visibility="customer_private" if user.role == "customer" else "project_scoped",
                source_type="asset",
                asset_id=asset.id,
                uploaded_by=user.id,
            )
        audit(db, user, "upload_asset", asset, {"size_bytes": size})
        db.commit()
    except Exception:
        Path(path).unlink(missing_ok=True)
        raise
    return asset


@app.get(PREFIX + "/assets/{asset_id}/download")
def download_asset(asset_id: str, user: CurrentUser = Depends(get_current_user), db: Session = Depends(get_db)):
    asset = owned(db, m.Asset, asset_id, user)
    if not Path(asset.path).is_file():
        raise HTTPException(404, "附件文件不存在")
    return FileResponse(asset.path, media_type=asset.mime_type, filename=asset.filename)


def create_intake(body, user, db):
    digest = hashlib.sha256(json.dumps(body.model_dump(), sort_keys=True, ensure_ascii=False).encode()).hexdigest()
    def previous():
        receipt = db.scalar(select(m.IntakeReceipt).where(m.IntakeReceipt.user_id == user.id,
                            m.IntakeReceipt.request_id == body.request_id))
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
        lead = m.Lead(organization_id=user.organization_id, customer_user_id=user.id,
                      customer_name=body.customer_name, contact=body.contact,
                      source="mini_program" if user.role == "customer" else "staff_intake",
                      marketing_consent=body.marketing_consent if user.role == "customer" else False,
                      consent_at=m.now() if body.marketing_consent and user.role == "customer" else None)
        db.add(lead)
        db.flush()
    intake = m.Intake(organization_id=user.organization_id, lead_id=lead.id,
                      project_id=project.id if project else None, text=body.text, asset_ids=body.asset_ids)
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


@app.post(PREFIX + "/intakes", response_model=s.IntakeOut, status_code=201)
def submit_intake(body: s.IntakeCreate, user: CurrentUser = Depends(get_current_user), db: Session = Depends(get_db)):
    return create_intake(body, user, db)


@app.get(PREFIX + "/me/intakes", response_model=list[s.IntakeOut])
def my_intakes(user: CurrentUser = Depends(get_current_user), db: Session = Depends(get_db)):
    query = select(m.Intake).join(m.Lead).where(m.Intake.organization_id == user.organization_id,
             m.Lead.customer_user_id == user.id)
    query = query.where(m.Intake.id.in_(select(m.AuditEvent.entity_id).where(
        m.AuditEvent.action == "create_intake", m.AuditEvent.actor_user_id == user.id)))
    return db.scalars(query.order_by(m.Intake.created_at.desc())).all()


@app.get(PREFIX + "/intakes/{intake_id}")
def intake_detail(intake_id: str, user: CurrentUser = Depends(get_current_user), db: Session = Depends(get_db)):
    intake = owned(db, m.Intake, intake_id, user)
    return {"intake": s.IntakeOut.model_validate(intake),
            "lead": s.LeadOut.model_validate(owned(db, m.Lead, intake.lead_id, user)),
            "assets": [s.UploadOut.model_validate(owned(db, m.Asset, aid, user)) for aid in intake.asset_ids],
            "analyses": [s.AnalysisOut.model_validate(r) for r in db.scalars(select(m.AnalysisRun).where(m.AnalysisRun.intake_id == intake.id).order_by(m.AnalysisRun.created_at.desc()))]}


def _failure_metrics(provider, exc: Exception, started: float, *, streamed: bool = False) -> dict:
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


def _sse_frame(event: str, data: dict) -> str:
    return f"event: {event}\ndata: {json.dumps(data, ensure_ascii=False)}\n\n"


@app.get(PREFIX + "/agent/tools")
def agent_tools(_user: CurrentUser = Depends(get_current_user)):
    return list_tool_catalog()


@app.post(PREFIX + "/knowledge/documents", response_model=s.KnowledgeDocOut, status_code=201)
def create_knowledge_doc(body: s.KnowledgeDocCreate, user: CurrentUser = Depends(require_staff), db: Session = Depends(get_db)):
    if body.project_id:
        owned(db, m.Project, body.project_id, user)
    segments, _, _ = parse_document_segments(body.content.encode("utf-8"), ".md")
    doc = index_document(
        db,
        organization_id=user.organization_id,
        title=body.title,
        segments=segments,
        visibility=body.visibility,
        source_type="kb",
        project_id=body.project_id,
        uploaded_by=user.id,
    )
    if doc is None:
        raise HTTPException(422, "文档内容为空，无法建立索引")
    audit(db, user, "index_knowledge_doc", doc, {"chunks": doc.chunk_count, "visibility": doc.visibility})
    db.commit()
    db.refresh(doc)
    return doc


@app.post(PREFIX + "/knowledge/documents/upload", response_model=s.KnowledgeDocOut, status_code=201)
async def upload_knowledge_doc(
    file: UploadFile = File(...),
    title: str | None = Form(None),
    visibility: str = Form("org_shared"),
    project_id: str | None = Form(None),
    user: CurrentUser = Depends(require_staff),
    db: Session = Depends(get_db),
):
    if visibility not in {"org_shared", "project_scoped", "staff_internal"}:
        raise HTTPException(422, "不支持的可见范围")
    if project_id:
        owned(db, m.Project, project_id, user)
    suffix = Path(file.filename or "").suffix.lower()
    if suffix not in {".txt", ".md", ".pdf", ".docx"}:
        raise HTTPException(415, "知识库文档仅支持 TXT、MD、PDF、DOCX")
    data = await file.read(settings.max_upload_bytes + 1)
    if not data:
        raise HTTPException(400, "文件为空")
    if len(data) > settings.max_upload_bytes:
        raise HTTPException(413, "文件超过上传大小限制")
    try:
        segments, _, note = parse_document_segments(data, suffix)
    except Exception as exc:
        raise HTTPException(422, "文件损坏或无法解析，请确认文档格式正确") from exc
    if not segments:
        raise HTTPException(422, note or "未能从文档中提取有效文字，无法建立索引")
    doc_title = (title or "").strip() or Path(file.filename or "知识库文档").stem
    doc = index_document(
        db,
        organization_id=user.organization_id,
        title=doc_title[:240],
        segments=segments,
        visibility=visibility,
        source_type="kb",
        project_id=project_id or None,
        uploaded_by=user.id,
    )
    if doc is None:
        raise HTTPException(422, "未能从文档生成切片")
    audit(db, user, "upload_knowledge_doc", doc, {
        "filename": (file.filename or "")[:120],
        "chunks": doc.chunk_count,
        "visibility": doc.visibility,
    })
    db.commit()
    db.refresh(doc)
    return doc


@app.delete(PREFIX + "/knowledge/documents/{doc_id}", status_code=204)
def delete_knowledge_doc(doc_id: str, user: CurrentUser = Depends(require_staff), db: Session = Depends(get_db)):
    doc = db.get(m.KnowledgeDocument, doc_id)
    if doc is None or doc.organization_id != user.organization_id:
        raise HTTPException(404, "知识库文档不存在")
    if doc.source_type != "kb":
        raise HTTPException(409, "客户或项目附件索引随原资料管理，不能在此单独删除")
    db.execute(delete(m.KnowledgeChunk).where(m.KnowledgeChunk.document_id == doc.id))
    audit(db, user, "delete_knowledge_doc", doc, {"title": doc.title})
    db.delete(doc)
    db.commit()
    return Response(status_code=204)


@app.get(PREFIX + "/knowledge/documents", response_model=list[s.KnowledgeDocOut])
def list_knowledge_docs(project_id: str | None = None, user: CurrentUser = Depends(get_current_user), db: Session = Depends(get_db)):
    return permitted_documents(db, user, project_id=project_id)


@app.post(PREFIX + "/knowledge/seed", response_model=list[s.KnowledgeDocOut])
def seed_knowledge(user: CurrentUser = Depends(require_staff), db: Session = Depends(get_db)):
    docs = seed_builtin_kb(db, user.organization_id)
    for doc in docs:
        audit(db, user, "seed_knowledge_doc", doc, {"chunks": doc.chunk_count})
    db.commit()
    return docs


def _load_session_history(db: Session, user: CurrentUser, session_id: str | None) -> list[dict[str, str]]:
    if not session_id:
        return []
    sess = db.get(m.KnowledgeSession, session_id)
    if sess is None or sess.organization_id != user.organization_id:
        return []
    if sess.user_id != user.id and user.role != "company_admin":
        return []
    rows = db.scalars(
        select(m.KnowledgeMessage)
        .where(m.KnowledgeMessage.session_id == sess.id)
        .order_by(m.KnowledgeMessage.created_at.desc())
        .limit(6)
    ).all()
    return [
        {"role": r.role, "content": r.content}
        for r in reversed(rows)
        if r.role in {"user", "assistant"} and r.content.strip()
    ]


def _persist_knowledge_turn(
    db: Session,
    user: CurrentUser,
    body: s.KnowledgeQueryRequest,
    result: dict,
    *,
    streamed: bool = False,
) -> dict:
    usage = result.get("usage") or {}
    prompt_tok = int(usage.get("prompt_tokens") or 0)
    completion_tok = int(usage.get("completion_tokens") or 0)
    total_tok = int(usage.get("total_tokens") or 0)
    est_cost = round(float(usage.get("estimated_cost") or 0.0), 6)
    model_name = str(usage.get("model") or settings.ai_model or settings.ai_provider)
    tool_calls = result.get("tool_calls") or []
    trace_id = str(result.get("trace_id") or get_trace_id() or "")

    session: m.KnowledgeSession | None = None
    if body.save_history:
        if body.session_id:
            cand = db.get(m.KnowledgeSession, body.session_id)
            if cand is not None and cand.organization_id == user.organization_id and (
                cand.user_id == user.id or user.role == "company_admin"
            ):
                session = cand
        if session is None:
            raw_title = body.query.strip().replace("\n", " ")
            session = m.KnowledgeSession(
                organization_id=user.organization_id,
                user_id=user.id,
                title=raw_title[:60] + ("…" if len(raw_title) > 60 else ""),
            )
            db.add(session)
            db.flush()

        user_msg = m.KnowledgeMessage(
            organization_id=user.organization_id,
            session_id=session.id,
            user_id=user.id,
            role="user",
            content=body.query,
            trace_id=trace_id or None,
        )
        assistant_msg = m.KnowledgeMessage(
            organization_id=user.organization_id,
            session_id=session.id,
            user_id=user.id,
            role="assistant",
            content=str(result.get("answer") or ""),
            trace_id=trace_id or None,
            model=model_name,
            mode=str(result.get("mode") or body.mode),
            answer_mode=str(result.get("answer_mode") or ""),
            latency_ms=int(result.get("latency_ms") or 0),
            prompt_tokens=prompt_tok,
            completion_tokens=completion_tok,
            total_tokens=total_tok,
            estimated_cost=est_cost,
            tool_calls_count=len(tool_calls),
            meta_json={
                "query": body.query,
                "retrieval_query": result.get("retrieval_query"),
                "reranked": bool(result.get("reranked")),
                "backend": result.get("backend"),
                "embedding_model": result.get("embedding_model"),
                "steps": result.get("steps") or [],
                "tool_calls": tool_calls,
                "hits": result.get("hits") or [],
                "citations": result.get("citations") or [],
                "mentioned_user_ids": [u["id"] for u in (result.get("mentioned_users") or []) if u.get("id")],
                "streamed": streamed,
            },
        )
        db.add_all([user_msg, assistant_msg])
        session.message_count = int(session.message_count or 0) + 2
        session.total_prompt_tokens = int(session.total_prompt_tokens or 0) + prompt_tok
        session.total_completion_tokens = int(session.total_completion_tokens or 0) + completion_tok
        session.total_tokens = int(session.total_tokens or 0) + total_tok
        session.total_estimated_cost = round(float(session.total_estimated_cost or 0.0) + est_cost, 6)
        session.total_tool_calls = int(session.total_tool_calls or 0) + len(tool_calls)
        session.updated_at = m.now()
        db.flush()
        result = {
            **result,
            "session_id": session.id,
            "session_title": session.title,
            "session_totals": {
                "message_count": session.message_count,
                "total_tokens": session.total_tokens,
                "total_estimated_cost": session.total_estimated_cost,
                "total_tool_calls": session.total_tool_calls,
            },
        }

    actor_entity = db.get(m.User, user.id)
    if actor_entity is not None:
        audit(db, user, "rag_query", actor_entity, {
            "mode": body.mode,
            "reranked": body.use_rerank,
            "backend": result["backend"],
            "hits": len(result["hits"]),
            "tool_calls": [t["name"] for t in tool_calls],
            "latency_ms": result["latency_ms"],
            "model": model_name,
            "prompt_tokens": prompt_tok,
            "completion_tokens": completion_tok,
            "total_tokens": total_tok,
            "estimated_cost": est_cost,
            "session_id": session.id if session is not None else None,
            "history_turns": len(body.history),
            "streamed": streamed,
        })
    db.commit()
    return result


@app.get(PREFIX + "/knowledge/sessions")
def list_knowledge_sessions(
    scope: str = "mine",
    user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    stmt = select(m.KnowledgeSession).where(m.KnowledgeSession.organization_id == user.organization_id)
    if scope != "all" or user.role != "company_admin":
        stmt = stmt.where(m.KnowledgeSession.user_id == user.id)
    rows = db.scalars(stmt.order_by(m.KnowledgeSession.updated_at.desc()).limit(50)).all()
    user_ids = {r.user_id for r in rows}
    users_map = {
        u.id: u for u in db.scalars(select(m.User).where(m.User.id.in_(user_ids))).all()
    } if user_ids else {}
    return [
        {
            **s.KnowledgeSessionOut.model_validate(r).model_dump(mode="json"),
            "owner_name": users_map[r.user_id].name if r.user_id in users_map else None,
        }
        for r in rows
    ]


@app.get(PREFIX + "/knowledge/sessions/{session_id}")
def get_knowledge_session(
    session_id: str,
    user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    sess = db.get(m.KnowledgeSession, session_id)
    if sess is None or sess.organization_id != user.organization_id:
        raise HTTPException(404, "历史对话不存在")
    if sess.user_id != user.id and user.role != "company_admin":
        raise HTTPException(403, "无权查看该历史对话")
    msgs = db.scalars(
        select(m.KnowledgeMessage)
        .where(m.KnowledgeMessage.session_id == sess.id)
        .order_by(m.KnowledgeMessage.created_at.asc())
    ).all()

    # Re-serialize mentioned users under current viewer's RBAC permissions
    all_mentioned_ids = {
        uid
        for msg in msgs
        for uid in ((msg.meta_json or {}).get("mentioned_user_ids") or [])
    }
    mentioned_map: dict[str, dict] = {}
    if all_mentioned_ids:
        for u_row in db.scalars(select(m.User).where(m.User.id.in_(all_mentioned_ids))).all():
            if can_view_profile(user, u_row):
                mentioned_map[u_row.id] = serialize_user_for_viewer(user, u_row)

    out_msgs = []
    for msg in msgs:
        meta = msg.meta_json or {}
        mentioned = [
            mentioned_map[uid]
            for uid in (meta.get("mentioned_user_ids") or [])
            if uid in mentioned_map
        ]
        out_msgs.append({
            "id": msg.id,
            "role": msg.role,
            "content": msg.content,
            "trace_id": msg.trace_id,
            "model": msg.model,
            "mode": msg.mode,
            "answer_mode": msg.answer_mode,
            "latency_ms": msg.latency_ms,
            "prompt_tokens": msg.prompt_tokens,
            "completion_tokens": msg.completion_tokens,
            "total_tokens": msg.total_tokens,
            "estimated_cost": msg.estimated_cost,
            "tool_calls_count": msg.tool_calls_count,
            "steps": meta.get("steps") or [],
            "tool_calls": meta.get("tool_calls") or [],
            "hits": meta.get("hits") or [],
            "citations": meta.get("citations") or [],
            "mentioned_users": mentioned,
            "retrieval_query": meta.get("retrieval_query"),
            "reranked": bool(meta.get("reranked")),
            "backend": meta.get("backend"),
            "embedding_model": meta.get("embedding_model"),
            "created_at": msg.created_at,
        })
    return {
        "session": s.KnowledgeSessionOut.model_validate(sess).model_dump(mode="json"),
        "messages": out_msgs,
    }


@app.delete(PREFIX + "/knowledge/sessions/{session_id}", status_code=204)
def delete_knowledge_session(
    session_id: str,
    user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    sess = db.get(m.KnowledgeSession, session_id)
    if sess is None or sess.organization_id != user.organization_id:
        raise HTTPException(404, "历史对话不存在")
    if sess.user_id != user.id and user.role != "company_admin":
        raise HTTPException(403, "无权删除该历史对话")
    db.execute(delete(m.KnowledgeMessage).where(m.KnowledgeMessage.session_id == sess.id))
    audit(db, user, "delete_knowledge_session", sess, {"title": sess.title})
    db.delete(sess)
    db.commit()
    return Response(status_code=204)


@app.post(PREFIX + "/knowledge/query")
def query_knowledge(
    body: s.KnowledgeQueryRequest,
    user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
    provider=Depends(get_provider),
):
    history_dicts = [turn.model_dump() for turn in body.history] or _load_session_history(db, user, body.session_id)
    trace_id = get_trace_id()
    result: dict | None = None
    for event_type, payload in run_knowledge_chat_stream(
        db,
        user,
        provider,
        query=body.query,
        top_k=body.top_k,
        mode=body.mode,
        use_rerank=body.use_rerank,
        generate_answer=body.generate_answer,
        use_tools=body.use_tools,
        project_id=body.project_id,
        history=history_dicts,
        trace_id=trace_id,
    ):
        if event_type == "result":
            result = payload
    assert result is not None
    return _persist_knowledge_turn(db, user, body, result, streamed=False)


@app.post(PREFIX + "/knowledge/query/stream")
def query_knowledge_stream(
    body: s.KnowledgeQueryRequest,
    user: CurrentUser = Depends(get_current_user),
    provider=Depends(get_provider),
):
    stream_trace_id = get_trace_id()

    def event_stream():
        set_trace_id(stream_trace_id)
        try:
            with SessionLocal() as stream_db:
                history_dicts = [turn.model_dump() for turn in body.history] or _load_session_history(
                    stream_db, user, body.session_id
                )
                final_result: dict | None = None
                for event_type, payload in run_knowledge_chat_stream(
                    stream_db,
                    user,
                    provider,
                    query=body.query,
                    top_k=body.top_k,
                    mode=body.mode,
                    use_rerank=body.use_rerank,
                    generate_answer=body.generate_answer,
                    use_tools=body.use_tools,
                    project_id=body.project_id,
                    history=history_dicts,
                    trace_id=stream_trace_id,
                ):
                    if event_type == "step":
                        yield _sse_frame("step", payload)
                    elif event_type == "delta":
                        yield _sse_frame("delta", payload)
                    elif event_type == "result":
                        final_result = payload
                if final_result is not None:
                    persisted = _persist_knowledge_turn(stream_db, user, body, final_result, streamed=True)
                    yield _sse_frame("result", persisted)
                yield _sse_frame("done", {"trace_id": stream_trace_id})
        except HTTPException as exc:
            yield _sse_frame("error", {"detail": exc.detail, "trace_id": stream_trace_id})
        except Exception as exc:
            yield _sse_frame("error", {"detail": f"知识库对话检索失败：{exc}", "trace_id": stream_trace_id})
        finally:
            set_trace_id("")

    return StreamingResponse(
        event_stream(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache, no-transform",
            "Content-Encoding": "identity",
            "X-Accel-Buffering": "no",
            "X-Trace-Id": stream_trace_id,
        },
    )


def run_analysis(intake, user, db, provider):
    existing = db.scalar(select(m.AnalysisRun).where(m.AnalysisRun.intake_id == intake.id,
                         m.AnalysisRun.status.in_(["completed", "approved"])))
    if existing:
        return existing
    assets = [a for aid in intake.asset_ids if (a := db.get(m.Asset, aid)) is not None]
    text = "\n".join([intake.text] + [a.extracted_text for a in assets if a.extracted_text])
    run = m.AnalysisRun(organization_id=user.organization_id, intake_id=intake.id,
                        project_id=intake.project_id, provider=settings.ai_provider)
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
        run.meta_json = _failure_metrics(provider, exc, started, streamed=False)
        if tool_executor.trace:
            run.meta_json["tool_calls"] = list(tool_executor.trace)
        run.error = "模型调用或格式校验失败，请检查模型/视觉配置、缩短资料或手动填写分析。未生成任何任务。"
        intake.status = "needs_review"
    db.add(run)
    db.flush()
    audit(db, user, "extract_project_facts", run, {"status": run.status, "provider": settings.ai_provider, **run.meta_json})
    db.commit()
    return run


@app.post(PREFIX + "/intakes/{intake_id}/analyze", response_model=s.AnalysisOut)
def analyze_intake(intake_id: str, request: Request, user: CurrentUser = Depends(get_current_user),
                   db: Session = Depends(get_db), provider=Depends(get_provider)):
    intake = owned(db, m.Intake, intake_id, user)
    cached = db.scalar(select(m.AnalysisRun).where(
        m.AnalysisRun.intake_id == intake.id,
        m.AnalysisRun.status.in_(["completed", "approved"]),
    ))
    if not cached:
        _check_demo_rate_limit(request, "analyze")
        _check_demo_analysis_quota(db, user)
    return run_analysis(intake, user, db, provider)


@app.post(PREFIX + "/intakes/{intake_id}/analyze/stream")
def analyze_intake_stream(intake_id: str, request: Request, user: CurrentUser = Depends(get_current_user),
                          db: Session = Depends(get_db), provider=Depends(get_provider)):
    intake = owned(db, m.Intake, intake_id, user)
    cached = db.scalar(select(m.AnalysisRun).where(
        m.AnalysisRun.intake_id == intake.id,
        m.AnalysisRun.status.in_(["completed", "approved"]),
    ))
    if not cached:
        _check_demo_rate_limit(request, "analyze")
        _check_demo_analysis_quota(db, user)

    stream_trace_id = get_trace_id()

    def event_stream():
        # Starlette iterates sync generators via anyio.to_thread.run_sync, where each
        # next() runs in a fresh copy of the parent Context; avoid ContextVar.reset()
        # across yield boundaries and re-bind stream_trace_id when resuming work.
        set_trace_id(stream_trace_id)
        try:
            with SessionLocal() as stream_db:
                intake = stream_db.get(m.Intake, intake_id)
                if intake is None:
                    yield _sse_frame("error", {"detail": "记录不存在", "trace_id": stream_trace_id})
                    return
                existing = stream_db.scalar(select(m.AnalysisRun).where(
                    m.AnalysisRun.intake_id == intake.id,
                    m.AnalysisRun.status.in_(["completed", "approved"]),
                ))
                if existing:
                    yield _sse_frame("stage", {"stage": "cached", "provider": existing.provider})
                    payload = s.AnalysisOut.model_validate(existing).model_dump(mode="json")
                    yield _sse_frame("result", payload)
                    yield _sse_frame("done", {"status": existing.status, "analysis_id": existing.id, "trace_id": stream_trace_id})
                    return
                assets = [a for aid in intake.asset_ids if (a := stream_db.get(m.Asset, aid)) is not None]
                text = "\n".join([intake.text] + [a.extracted_text for a in assets if a.extracted_text])
                run = m.AnalysisRun(organization_id=user.organization_id, intake_id=intake.id,
                                    project_id=intake.project_id, provider=settings.ai_provider)
                started = time.perf_counter()
                if hasattr(provider, "last_metrics"):
                    provider.last_metrics = None
                tool_executor = ToolExecutor(db=stream_db, user=user, intake=intake)
                model_name = settings.ai_model
                yield _sse_frame("stage", {"stage": "preparing", "provider": settings.ai_provider, "model": model_name, "trace_id": stream_trace_id})
                set_trace_id(stream_trace_id)
                try:
                    if len(text) > 80000:
                        raise ValueError("资料总文本过长，请拆成多次提交")
                    yield _sse_frame("stage", {"stage": "generating", "provider": settings.ai_provider, "model": model_name})
                    set_trace_id(stream_trace_id)
                    final_result = None
                    final_metrics = None
                    for kind, item in stream_analysis(provider, text, assets, tool_executor=tool_executor):
                        set_trace_id(stream_trace_id)
                        if kind == "delta":
                            yield _sse_frame("delta", {"delta": item})
                        elif kind == "tool_call":
                            yield _sse_frame("tool_call", item)
                        elif kind == "stage":
                            yield _sse_frame("stage", {"stage": item})
                        elif kind == "done":
                            final_result, final_metrics = item
                        set_trace_id(stream_trace_id)
                    if final_result is None or final_metrics is None:
                        raise ValueError("流式响应未返回有效结果")
                    if not final_metrics.trace_id:
                        final_metrics.trace_id = stream_trace_id
                    run.result_json = final_result.model_dump()
                    run.meta_json = final_metrics.to_dict()
                    run.status = "completed"
                    intake.status = "analyzed"
                except (httpx.HTTPError, ValueError, TypeError, KeyError, IndexError, OSError) as exc:
                    set_trace_id(stream_trace_id)
                    run.status = "needs_review"
                    run.result_json = {}
                    run.meta_json = _failure_metrics(provider, exc, started, streamed=True)
                    if tool_executor.trace:
                        run.meta_json["tool_calls"] = list(tool_executor.trace)
                    run.error = "模型调用或格式校验失败，请检查模型/视觉配置、缩短资料或手动填写分析。未生成任何任务。"
                    intake.status = "needs_review"
                set_trace_id(stream_trace_id)
                stream_db.add(run)
                stream_db.flush()
                audit(stream_db, user, "extract_project_facts", run, {
                    "status": run.status, "provider": settings.ai_provider, **run.meta_json,
                })
                stream_db.commit()
                stream_db.refresh(run)
                payload = s.AnalysisOut.model_validate(run).model_dump(mode="json")
                yield _sse_frame("result", payload)
                yield _sse_frame("done", {"status": run.status, "analysis_id": run.id, "trace_id": stream_trace_id})
        finally:
            set_trace_id("")

    return StreamingResponse(
        event_stream(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


@app.get(PREFIX + "/leads", response_model=list[s.LeadOut])
def leads(user: CurrentUser = Depends(require_staff), db: Session = Depends(get_db)):
    return db.scalars(select(m.Lead).where(m.Lead.organization_id == user.organization_id).order_by(m.Lead.created_at.desc())).all()


@app.get(PREFIX + "/leads/{lead_id}")
def lead_detail(lead_id: str, user: CurrentUser = Depends(require_staff), db: Session = Depends(get_db)):
    lead = owned(db, m.Lead, lead_id, user)
    intakes = db.scalars(select(m.Intake).where(m.Intake.lead_id == lead.id).order_by(m.Intake.created_at.desc())).all()
    runs = db.scalars(select(m.AnalysisRun).where(m.AnalysisRun.intake_id.in_([i.id for i in intakes])).order_by(m.AnalysisRun.created_at.desc())).all()
    project = db.scalar(select(m.Project).where(m.Project.lead_id == lead.id))
    return {"lead": s.LeadOut.model_validate(lead), "intakes": [s.IntakeOut.model_validate(i) for i in intakes],
            "assets": [s.UploadOut.model_validate(a) for a in db.scalars(select(m.Asset).where(m.Asset.lead_id == lead.id))],
            "analyses": [s.AnalysisOut.model_validate(r) for r in runs], "project_id": project.id if project else None}


@app.post(PREFIX + "/leads/{lead_id}/consent", response_model=s.LeadOut)
@app.patch(PREFIX + "/leads/{lead_id}/consent", response_model=s.LeadOut)
def consent(lead_id: str, body: s.ConsentUpdate, user: CurrentUser = Depends(get_current_user), db: Session = Depends(get_db)):
    lead = owned(db, m.Lead, lead_id, user)
    if user.role != "customer" or lead.customer_user_id != user.id:
        raise HTTPException(403, "营销授权必须由客户本人操作")
    lead.marketing_consent = body.marketing_consent
    lead.consent_at = m.now() if body.marketing_consent else None
    if not body.marketing_consent:
        projects = select(m.Project.id).where(m.Project.lead_id == lead.id)
        db.execute(delete(m.MarketingDraft).where(m.MarketingDraft.project_id.in_(projects)))
    audit(db, user, "marketing_consent", lead, {"granted": body.marketing_consent})
    db.commit()
    return lead


@app.post(PREFIX + "/leads/{lead_id}/convert-project", response_model=s.ProjectOut)
def convert(lead_id: str, body: s.ProjectCreate, user: CurrentUser = Depends(require_staff), db: Session = Depends(get_db)):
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


@app.post(PREFIX + "/analyses/{run_id}/approve", response_model=s.AnalysisOut)
def approve(run_id: str, body: s.Approval, user: CurrentUser = Depends(require_staff), db: Session = Depends(get_db)):
    run = owned(db, m.AnalysisRun, run_id, user)
    if run.approved_at:
        return run
    result = body.result
    if result is None:
        if run.status != "completed":
            raise HTTPException(409, "请先补充有效的人工分析结果")
        result = s.AnalysisResult.model_validate(run.result_json)
    changed = db.execute(update(m.AnalysisRun).where(m.AnalysisRun.id == run.id, m.AnalysisRun.approved_at.is_(None)).values(
        approved_at=m.now(), status="approved", result_json=result.model_dump(), error=None))
    if changed.rowcount:
        db.refresh(run)
        intake = db.get(m.Intake, run.intake_id)
        lead = db.get(m.Lead, intake.lead_id)
        lead.profile_json = {**lead.profile_json, **result.lead_profile}
        if lead.status != "converted":
            lead.status = "qualified"
        intake.status = "approved"
        materialize(db, run)
        audit(db, user, "approve_analysis", run, {"edited": body.result is not None})
    db.commit()
    return run


@app.get(PREFIX + "/projects", response_model=list[s.ProjectOut])
def projects(user: CurrentUser = Depends(get_current_user), db: Session = Depends(get_db)):
    query = select(m.Project).where(m.Project.organization_id == user.organization_id)
    if user.role == "customer":
        query = query.join(m.Lead).where(m.Lead.customer_user_id == user.id)
    return db.scalars(query.order_by(m.Project.created_at.desc())).all()


@app.get(PREFIX + "/projects/{project_id}")
def project_detail(project_id: str, user: CurrentUser = Depends(get_current_user), db: Session = Depends(get_db)):
    project = owned(db, m.Project, project_id, user)
    staff = user.role != "customer"
    tasks = db.scalars(select(m.Task).where(m.Task.project_id == project.id)).all()
    changes = db.scalars(select(m.ChangeRequest).where(m.ChangeRequest.project_id == project.id)).all()
    updates = db.scalars(select(m.ClientUpdate).where(m.ClientUpdate.project_id == project.id).order_by(m.ClientUpdate.created_at.desc())).all()
    return {"project": s.ProjectOut.model_validate(project), "lead": s.LeadOut.model_validate(db.get(m.Lead, project.lead_id)),
            "tasks": [s.TaskOut.model_validate(t) for t in tasks],
            "changes": [s.ChangeRequestOut.model_validate(c) for c in changes if staff or c.status != "draft"],
            "intakes": [s.IntakeOut.model_validate(i) for i in db.scalars(select(m.Intake).where(m.Intake.project_id == project.id).order_by(m.Intake.created_at.desc()))] if staff else [],
            "assets": [s.UploadOut.model_validate(a) for a in db.scalars(select(m.Asset).where(m.Asset.project_id == project.id))] if staff else [],
            "analyses": [s.AnalysisOut.model_validate(r) for r in db.scalars(select(m.AnalysisRun).where(m.AnalysisRun.project_id == project.id).order_by(m.AnalysisRun.created_at.desc()))] if staff else [],
            "marketing_drafts": [s.MarketingDraftOut.model_validate(d) for d in db.scalars(select(m.MarketingDraft).where(m.MarketingDraft.project_id == project.id))] if staff else [],
            "updates": [{"id": u.id, "body": u.body, "status": u.status, "created_at": u.created_at} for u in updates if staff or u.status == "published"]}


@app.patch(PREFIX + "/projects/{project_id}", response_model=s.ProjectOut)
def update_project(project_id: str, body: s.ProjectCreate, user: CurrentUser = Depends(require_staff), db: Session = Depends(get_db)):
    project = owned(db, m.Project, project_id, user)
    project.name, project.address = body.name, body.address
    audit(db, user, "update_project", project)
    db.commit()
    return project


@app.post(PREFIX + "/projects/{project_id}/analyze", response_model=s.AnalysisOut)
def analyze_project(project_id: str, body: s.IntakeCreate, request: Request, user: CurrentUser = Depends(get_current_user),
                    db: Session = Depends(get_db), provider=Depends(get_provider)):
    owned(db, m.Project, project_id, user)
    if body.lead_id or (body.project_id and body.project_id != project_id):
        raise HTTPException(422, "资料目标与项目不一致")
    intake = create_intake(body.model_copy(update={"project_id": project_id}), user, db)
    cached = db.scalar(select(m.AnalysisRun).where(
        m.AnalysisRun.intake_id == intake.id,
        m.AnalysisRun.status.in_(["completed", "approved"]),
    ))
    if not cached:
        _check_demo_rate_limit(request, "analyze")
        _check_demo_analysis_quota(db, user)
    return run_analysis(intake, user, db, provider)


@app.patch(PREFIX + "/tasks/{task_id}", response_model=s.TaskOut)
def update_task(task_id: str, body: s.TaskUpdate, user: CurrentUser = Depends(require_staff), db: Session = Depends(get_db)):
    task = owned(db, m.Task, task_id, user)
    for key, value in body.model_dump(exclude_unset=True).items():
        if key == "status" and value is None:
            raise HTTPException(422, "任务状态不能为空")
        setattr(task, key, value)
    audit(db, user, "update_task", task)
    db.commit()
    return task


@app.post(PREFIX + "/projects/{project_id}/change-requests", response_model=s.ChangeRequestOut, status_code=201)
def create_change(project_id: str, body: s.ChangeRequestCreate, user: CurrentUser = Depends(get_current_user), db: Session = Depends(get_db)):
    owned(db, m.Project, project_id, user)
    change = m.ChangeRequest(organization_id=user.organization_id, project_id=project_id,
                             status="requested" if user.role == "customer" else "draft", **body.model_dump())
    db.add(change)
    db.flush()
    audit(db, user, "draft_change_order", change)
    db.commit()
    return change


@app.post(PREFIX + "/change-requests/{change_id}", response_model=s.ChangeRequestOut)
@app.patch(PREFIX + "/change-requests/{change_id}", response_model=s.ChangeRequestOut)
def update_change(change_id: str, body: s.ChangeUpdate, user: CurrentUser = Depends(get_current_user), db: Session = Depends(get_db)):
    change = owned(db, m.ChangeRequest, change_id, user)
    if user.role == "customer":
        if change.status != "awaiting_customer" or body.status not in {"confirmed", "rejected"} or body.description is not None or body.impact is not None:
            raise HTTPException(403, "客户只能确认或拒绝待确认变更")
    elif body.status not in {"draft", "awaiting_customer", "rejected"} or change.status == "confirmed":
        raise HTTPException(409, "最终确认由客户完成；已确认变更请重新发起申请")
    for key, value in body.model_dump(exclude_unset=True).items():
        if value is not None:
            setattr(change, key, value)
    audit(db, user, "update_change", change, {"status": change.status})
    db.commit()
    return change


@app.post(PREFIX + "/projects/{project_id}/client-updates", status_code=201)
def draft_update(project_id: str, user: CurrentUser = Depends(require_staff), db: Session = Depends(get_db)):
    project = owned(db, m.Project, project_id, user)
    facts = approved_facts(db, project)
    tasks = db.scalars(select(m.Task).where(m.Task.project_id == project.id)).all()
    changes = db.scalars(select(m.ChangeRequest).where(m.ChangeRequest.project_id == project.id)).all()
    report = m.ClientUpdate(organization_id=user.organization_id, project_id=project.id,
                           body=generate_client_update(facts, tasks, changes))
    db.add(report)
    db.flush()
    audit(db, user, "generate_client_update", report)
    db.commit()
    return {"id": report.id, "body": report.body, "status": report.status}


@app.patch(PREFIX + "/client-updates/{update_id}")
def publish_update(update_id: str, body: s.UpdateEdit, user: CurrentUser = Depends(require_staff), db: Session = Depends(get_db)):
    report = owned(db, m.ClientUpdate, update_id, user)
    report.body, report.status = body.body, body.status
    audit(db, user, "update_client_report", report, {"status": body.status})
    db.commit()
    return {"id": report.id, "body": report.body, "status": report.status}


@app.post(PREFIX + "/projects/{project_id}/marketing-drafts", response_model=s.MarketingDraftOut, status_code=201)
def marketing(project_id: str, body: s.MarketingDraftCreate, user: CurrentUser = Depends(require_staff),
              db: Session = Depends(get_db), provider=Depends(get_provider)):
    project = owned(db, m.Project, project_id, user)
    lead = db.get(m.Lead, project.lead_id)
    if not lead.marketing_consent:
        raise HTTPException(403, "客户尚未授权使用资料进行营销")
    facts = approved_facts(db, project)
    private = [lead.customer_name, lead.contact, project.address, project.name]
    context = redact("\n".join(facts), private)
    try:
        result = generate_marketing_copy(provider, context, body.draft_type)
    except (httpx.HTTPError, ValueError, TypeError, KeyError, IndexError):
        audit(db, user, "marketing_failed", project)
        db.commit()
        raise HTTPException(502, "模型未返回有效文案，请重试或检查模型配置")
    # Consent may be withdrawn while the model request is in flight.
    db.refresh(lead)
    if not lead.marketing_consent:
        raise HTTPException(403, "客户已撤回营销授权")
    draft = m.MarketingDraft(organization_id=user.organization_id, project_id=project.id,
                             draft_type=body.draft_type, title=redact(result.title, private),
                             body=redact(result.body, private), tags_json=[redact(t, private) for t in result.tags])
    db.add(draft)
    db.flush()
    audit(db, user, "generate_marketing_copy", draft, {"type": body.draft_type})
    db.commit()
    return draft


@app.get(PREFIX + "/marketing-drafts", response_model=list[s.MarketingDraftOut])
def drafts(user: CurrentUser = Depends(require_staff), db: Session = Depends(get_db)):
    return db.scalars(select(m.MarketingDraft).where(m.MarketingDraft.organization_id == user.organization_id).order_by(m.MarketingDraft.created_at.desc())).all()


@app.patch(PREFIX + "/marketing-drafts/{draft_id}", response_model=s.MarketingDraftOut)
def edit_draft(draft_id: str, body: s.MarketingEdit, user: CurrentUser = Depends(require_staff), db: Session = Depends(get_db)):
    draft = owned(db, m.MarketingDraft, draft_id, user)
    project = db.get(m.Project, draft.project_id)
    lead = db.get(m.Lead, project.lead_id)
    if not lead.marketing_consent:
        raise HTTPException(403, "客户已撤回授权")
    private = [lead.customer_name, lead.contact, project.address, project.name]
    draft.title, draft.body = redact(body.title, private), redact(body.body, private)
    audit(db, user, "edit_marketing_copy", draft)
    db.commit()
    return draft


@app.get(PREFIX + "/audit-events")
def events(user: CurrentUser = Depends(require_staff), db: Session = Depends(get_db)):
    rows = db.scalars(select(m.AuditEvent).where(m.AuditEvent.organization_id == user.organization_id).order_by(m.AuditEvent.created_at.desc()).limit(200))
    events = list(rows)
    actor_ids = {e.actor_user_id for e in events if e.actor_user_id}
    actors = {actor.id: actor.name for actor in db.scalars(select(m.User).where(m.User.id.in_(actor_ids))).all()} if actor_ids else {}
    return [{"id": e.id, "action": e.action, "entity_type": e.entity_type, "entity_id": e.entity_id,
             "actor_user_id": e.actor_user_id, "actor_name": actors.get(e.actor_user_id),
             "trace_id": (e.detail_json or {}).get("trace_id"),
             "detail": e.detail_json, "created_at": e.created_at} for e in events]


@app.get(PREFIX + "/observability/summary")
def observability_summary(days: int = 30, user: CurrentUser = Depends(require_staff), db: Session = Depends(get_db)):
    days = max(1, min(days, 365))
    since = m.now() - timedelta(days=days)
    runs = list(db.scalars(
        select(m.AnalysisRun)
        .where(m.AnalysisRun.organization_id == user.organization_id, m.AnalysisRun.created_at >= since)
        .order_by(m.AnalysisRun.created_at.desc())
        .limit(500)
    ).all())
    rag_msgs = list(db.scalars(
        select(m.KnowledgeMessage)
        .where(
            m.KnowledgeMessage.organization_id == user.organization_id,
            m.KnowledgeMessage.role == "assistant",
            m.KnowledgeMessage.created_at >= since,
        )
        .order_by(m.KnowledgeMessage.created_at.desc())
        .limit(500)
    ).all())
    session_count = int(db.scalar(
        select(func.count(m.KnowledgeSession.id)).where(
            m.KnowledgeSession.organization_id == user.organization_id,
            m.KnowledgeSession.updated_at >= since,
        )
    ) or 0)

    latencies: list[int] = []
    errors: Counter[str] = Counter()
    total_prompt = total_completion = total_reasoning = total_tokens = 0
    total_cost = 0.0
    repaired_runs = streamed_runs = tool_runs = 0
    completed_runs = approved_runs = needs_review_runs = 0
    recent_traces: list[dict] = []

    for run in runs:
        if run.status == "completed":
            completed_runs += 1
        elif run.status == "approved":
            approved_runs += 1
        elif run.status == "needs_review":
            needs_review_runs += 1
        meta = run.meta_json or {}
        lat = int((meta.get("stage_timings_ms") or {}).get("total_ms") or meta.get("latency_ms") or 0)
        if lat > 0:
            latencies.append(lat)
        total_prompt += int(meta.get("prompt_tokens") or 0)
        total_completion += int(meta.get("completion_tokens") or 0)
        total_reasoning += int(meta.get("reasoning_tokens") or 0)
        total_tokens += int(meta.get("total_tokens") or 0)
        total_cost += float(meta.get("estimated_cost") or 0.0)
        if meta.get("repaired"):
            repaired_runs += 1
        if meta.get("streamed"):
            streamed_runs += 1
        tcs = meta.get("tool_calls") or []
        if tcs:
            tool_runs += 1
        err_cat = meta.get("error_category") or (classify_error(meta.get("error_type")) if meta.get("error_type") else None)
        if run.status == "needs_review":
            errors[err_cat or "unknown_error"] += 1
        recent_traces.append({
            "kind": "analysis",
            "trace_id": meta.get("trace_id") or "",
            "analysis_id": run.id,
            "intake_id": run.intake_id,
            "status": run.status,
            "provider": run.provider,
            "model": meta.get("model") or run.provider,
            "latency_ms": lat,
            "stage_timings_ms": meta.get("stage_timings_ms") or {},
            "total_tokens": int(meta.get("total_tokens") or 0),
            "estimated_cost": round(float(meta.get("estimated_cost") or 0.0), 6),
            "attempts": int(meta.get("attempts") or 1),
            "repaired": bool(meta.get("repaired")),
            "streamed": bool(meta.get("streamed")),
            "tool_calls_count": len(tcs),
            "error_category": err_cat,
            "created_at": run.created_at,
        })

    for msg in rag_msgs:
        completed_runs += 1
        lat = int(msg.latency_ms or 0)
        if lat > 0:
            latencies.append(lat)
        total_prompt += int(msg.prompt_tokens or 0)
        total_completion += int(msg.completion_tokens or 0)
        total_tokens += int(msg.total_tokens or 0)
        total_cost += float(msg.estimated_cost or 0.0)
        if (msg.meta_json or {}).get("streamed"):
            streamed_runs += 1
        if int(msg.tool_calls_count or 0) > 0:
            tool_runs += 1
        recent_traces.append({
            "kind": "rag_chat",
            "trace_id": msg.trace_id or "",
            "analysis_id": msg.id,
            "intake_id": msg.session_id,
            "status": "completed",
            "provider": settings.ai_provider,
            "model": msg.model or settings.ai_model,
            "latency_ms": lat,
            "stage_timings_ms": {},
            "total_tokens": int(msg.total_tokens or 0),
            "estimated_cost": round(float(msg.estimated_cost or 0.0), 6),
            "attempts": 1,
            "repaired": False,
            "streamed": bool((msg.meta_json or {}).get("streamed")),
            "tool_calls_count": int(msg.tool_calls_count or 0),
            "error_category": None,
            "created_at": msg.created_at,
        })

    recent_traces.sort(key=lambda item: item["created_at"], reverse=True)
    recent_traces = recent_traces[:20]

    sorted_lat = sorted(latencies)
    p50 = round(statistics.median(sorted_lat)) if sorted_lat else 0
    p95 = sorted_lat[min(len(sorted_lat) - 1, max(0, int((len(sorted_lat) * 95 + 99) // 100) - 1))] if sorted_lat else 0
    avg_lat = round(statistics.mean(sorted_lat)) if sorted_lat else 0
    total = len(runs) + len(rag_msgs)
    ok_count = completed_runs + approved_runs
    return {
        "window_days": days,
        "total_runs": total,
        "analysis_runs_count": len(runs),
        "rag_chat_runs_count": len(rag_msgs),
        "knowledge_sessions_count": session_count,
        "completed_runs": completed_runs,
        "approved_runs": approved_runs,
        "needs_review_runs": needs_review_runs,
        "completion_rate": round(ok_count / total, 4) if total else 0.0,
        "repaired_runs": repaired_runs,
        "streamed_runs": streamed_runs,
        "tool_assisted_runs": tool_runs,
        "total_prompt_tokens": total_prompt,
        "total_completion_tokens": total_completion,
        "total_reasoning_tokens": total_reasoning,
        "total_tokens": total_tokens,
        "total_estimated_cost": round(total_cost, 6),
        "latency_ms": {"avg": avg_lat, "p50": p50, "p95": p95, "max": max(sorted_lat) if sorted_lat else 0},
        "error_breakdown": dict(errors),
        "recent_traces": recent_traces,
    }


@app.get(PREFIX + "/observability/traces/{trace_id}")
def trace_detail(trace_id: str, user: CurrentUser = Depends(require_staff), db: Session = Depends(get_db)):
    tid = trace_id.strip()
    if not tid:
        raise HTTPException(422, "trace_id 不能为空")
    all_events = db.scalars(
        select(m.AuditEvent)
        .where(m.AuditEvent.organization_id == user.organization_id)
        .order_by(m.AuditEvent.created_at.desc())
        .limit(1000)
    ).all()
    matched_events = list(reversed([e for e in all_events if (e.detail_json or {}).get("trace_id") == tid]))
    all_runs = db.scalars(
        select(m.AnalysisRun)
        .where(m.AnalysisRun.organization_id == user.organization_id)
        .order_by(m.AnalysisRun.created_at.desc())
        .limit(500)
    ).all()
    matched_runs = list(reversed([r for r in all_runs if (r.meta_json or {}).get("trace_id") == tid]))
    matched_rag = list(db.scalars(
        select(m.KnowledgeMessage)
        .where(
            m.KnowledgeMessage.organization_id == user.organization_id,
            m.KnowledgeMessage.trace_id == tid,
            m.KnowledgeMessage.role == "assistant",
        )
        .order_by(m.KnowledgeMessage.created_at.asc())
    ).all())
    if not matched_events and not matched_runs and not matched_rag:
        raise HTTPException(404, "未找到该 trace_id 的记录")
    actor_ids = {e.actor_user_id for e in matched_events if e.actor_user_id} | {r.user_id for r in matched_rag}
    actors = {a.id: a.name for a in db.scalars(select(m.User).where(m.User.id.in_(actor_ids))).all()} if actor_ids else {}
    return {
        "trace_id": tid,
        "events": [
            {
                "id": e.id,
                "action": e.action,
                "entity_type": e.entity_type,
                "entity_id": e.entity_id,
                "actor_name": actors.get(e.actor_user_id),
                "detail": e.detail_json,
                "created_at": e.created_at,
            }
            for e in matched_events
        ],
        "analyses": [s.AnalysisOut.model_validate(r) for r in matched_runs],
        "rag_messages": [
            {
                "id": rm.id,
                "session_id": rm.session_id,
                "actor_name": actors.get(rm.user_id),
                "query": (rm.meta_json or {}).get("query") or "",
                "answer_preview": rm.content[:320],
                "model": rm.model,
                "mode": rm.mode,
                "answer_mode": rm.answer_mode,
                "latency_ms": rm.latency_ms,
                "prompt_tokens": rm.prompt_tokens,
                "completion_tokens": rm.completion_tokens,
                "total_tokens": rm.total_tokens,
                "estimated_cost": rm.estimated_cost,
                "tool_calls": (rm.meta_json or {}).get("tool_calls") or [],
                "citations": (rm.meta_json or {}).get("citations") or [],
                "created_at": rm.created_at,
            }
            for rm in matched_rag
        ],
    }


@app.delete(PREFIX + "/me/data", status_code=204)
def delete_my_data(user: CurrentUser = Depends(get_current_user), db: Session = Depends(get_db)):
    if user.role != "customer":
        raise HTTPException(403, "该入口仅供客户删除自己提交的资料")
    lead_ids = list(db.scalars(select(m.Lead.id).where(m.Lead.customer_user_id == user.id)))
    project_ids = list(db.scalars(select(m.Project.id).where(m.Project.lead_id.in_(lead_ids))))
    intake_ids = list(db.scalars(select(m.Intake.id).where(m.Intake.lead_id.in_(lead_ids))))
    assets = db.scalars(select(m.Asset).where((m.Asset.lead_id.in_(lead_ids)) | (m.Asset.uploaded_by == user.id))).all()
    paths = [a.path for a in assets]
    for model in (m.MarketingDraft, m.ClientUpdate, m.Task, m.ChangeRequest):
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

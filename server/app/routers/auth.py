import sys
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .. import models as m, schemas as s
from ..config import settings
from ..deps import (
    PREFIX,
    ROLE_LABELS,
    STAFF_ROLES,
    CurrentUser,
    audit,
    can_view_profile,
    check_demo_rate_limit,
    create_token,
    get_current_user,
    get_db,
    require_company_admin,
    serialize_user_for_viewer,
)
from ..services import wechat as wechat_service
from ..services.showcase import SHOWCASE_CUSTOMER_NAME, seed_flagship_showcase
from ..services.passwords import hash_password, verify_password
from ..services.wechat import WechatLoginError

_ORIG_EXCHANGE_CODE = wechat_service.exchange_code

router = APIRouter(prefix=PREFIX, tags=["auth"])


def _resolve_exchange_code():
    """Respect monkeypatching on either app.main.exchange_code or app.services.wechat.exchange_code."""
    main_mod = sys.modules.get("app.main")
    main_fn = getattr(main_mod, "exchange_code", None) if main_mod is not None else None
    if main_fn is not None and main_fn is not _ORIG_EXCHANGE_CODE:
        return main_fn
    return wechat_service.exchange_code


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


def _ensure_sandbox_user(db: Session, sandbox_id: str, role: str, name: str) -> m.User:
    found = db.scalar(select(m.User).where(
        m.User.organization_id == sandbox_id,
        m.User.role == role,
        m.User.is_active.is_(True),
    ).order_by(m.User.created_at))
    if found is None:
        found = m.User(organization_id=sandbox_id, name=name, role=role)
        db.add(found)
        db.flush()
    return found


def _seed_showcase_for_sandbox(db: Session, sandbox_id: str, login_user: m.User) -> None:
    """Opt-in: make sure both a company_admin and a customer exist, then seed the flagship project idempotently."""
    staff = login_user if login_user.role == "company_admin" else _ensure_sandbox_user(
        db, sandbox_id, "company_admin", "演示店长")
    customer = login_user if login_user.role == "customer" else _ensure_sandbox_user(
        db, sandbox_id, "customer", SHOWCASE_CUSTOMER_NAME)
    seed_flagship_showcase(
        db,
        organization_id=sandbox_id,
        staff_user=CurrentUser(staff.id, staff.organization_id, staff.name, staff.role),
        customer_user=customer,
    )


@router.post("/auth/demo-login", response_model=s.DemoLoginResponse)
def demo_login(body: s.DemoLoginRequest, request: Request, db: Session = Depends(get_db)):
    if not settings.demo_mode:
        raise HTTPException(403, "公开演示模式未开启")
    check_demo_rate_limit(request, "demo_login")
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
    if body.seed_showcase:
        _seed_showcase_for_sandbox(db, sandbox_id, user)
    return {"access_token": create_token(user), "user": user, "sandbox_id": sandbox_id}


@router.post("/auth/password-login", response_model=s.LoginResponse)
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


@router.post("/auth/wechat-login", response_model=s.LoginResponse)
async def wechat_login(body: s.WechatLoginRequest, db: Session = Depends(get_db)):
    if not settings.wechat_app_id or not settings.wechat_app_secret:
        raise HTTPException(503, "尚未配置微信 AppID/AppSecret")
    try:
        exchange_fn = _resolve_exchange_code()
        exchanged = await exchange_fn(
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


@router.get("/auth/me", response_model=s.UserOut)
def me(user: CurrentUser = Depends(get_current_user), db: Session = Depends(get_db)):
    row = db.get(m.User, user.id)
    return row if row is not None else user


@router.get("/directory")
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


@router.get("/users/{target_id}/profile")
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


@router.get("/staff", response_model=list[s.StaffOut])
def list_staff(user: CurrentUser = Depends(require_company_admin), db: Session = Depends(get_db)):
    return db.scalars(
        select(m.User)
        .where(
            m.User.organization_id == user.organization_id,
            m.User.role.in_(STAFF_ROLES),
        )
        .order_by(m.User.created_at, m.User.name)
    ).all()


@router.post("/staff", response_model=s.StaffOut, status_code=201)
def create_staff(
    body: s.StaffCreate,
    user: CurrentUser = Depends(require_company_admin),
    db: Session = Depends(get_db),
):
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


@router.patch("/staff/{staff_id}/password", response_model=s.StaffOut)
def change_staff_password(
    staff_id: str,
    body: s.StaffPasswordUpdate,
    user: CurrentUser = Depends(require_company_admin),
    db: Session = Depends(get_db),
):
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


@router.patch("/staff/{staff_id}/status", response_model=s.StaffOut)
def update_staff_status(
    staff_id: str,
    body: s.StaffStatusUpdate,
    user: CurrentUser = Depends(require_company_admin),
    db: Session = Depends(get_db),
):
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

from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
import re
from typing import Any

import jwt
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session

from .config import settings
from .db import get_db
from .models import User

STAFF_ROLES = frozenset({"company_admin", "project_manager", "designer", "staff"})
ALL_ROLES = frozenset({"company_admin", "project_manager", "designer", "staff", "customer"})

ROLE_LABELS: dict[str, str] = {
    "company_admin": "企业管理员",
    "project_manager": "项目经理",
    "designer": "主案设计师",
    "staff": "工程/客服顾问",
    "customer": "客户",
}

ROLE_PERMISSION_ITEMS: dict[str, list[dict[str, Any]]] = {
    "company_admin": [
        {"key": "manage_staff", "label": "管理团队账号与角色", "allowed": True},
        {"key": "view_real_name", "label": "查看全员真实姓名", "allowed": True},
        {"key": "view_full_contact", "label": "查看全员完整联系方式", "allowed": True},
        {"key": "view_all_audit_logs", "label": "查看全员操作记录", "allowed": True},
        {"key": "approve_high_value_change", "label": "终审超 15,000 元变更/特批", "allowed": True},
        {"key": "access_internal_kb", "label": "检索企业内部知识库", "allowed": True},
    ],
    "project_manager": [
        {"key": "manage_staff", "label": "管理团队账号与角色", "allowed": False},
        {"key": "view_real_name", "label": "查看团队真实姓名", "allowed": True},
        {"key": "view_full_contact", "label": "查看团队完整联系方式", "allowed": True},
        {"key": "view_all_audit_logs", "label": "查看团队业务操作记录", "allowed": True},
        {"key": "approve_high_value_change", "label": "终审超 15,000 元变更/特批", "allowed": False},
        {"key": "access_internal_kb", "label": "检索企业内部知识库", "allowed": True},
    ],
    "designer": [
        {"key": "manage_staff", "label": "管理团队账号与角色", "allowed": False},
        {"key": "view_real_name", "label": "查看团队真实姓名", "allowed": True},
        {"key": "view_full_contact", "label": "查看全员完整联系方式", "allowed": False},
        {"key": "view_all_audit_logs", "label": "查看他人操作记录", "allowed": False},
        {"key": "approve_high_value_change", "label": "终审超 15,000 元变更/特批", "allowed": False},
        {"key": "access_internal_kb", "label": "检索企业内部知识库", "allowed": True},
    ],
    "staff": [
        {"key": "manage_staff", "label": "管理团队账号与角色", "allowed": False},
        {"key": "view_real_name", "label": "查看他人真实姓名", "allowed": False},
        {"key": "view_full_contact", "label": "查看他人完整联系方式", "allowed": False},
        {"key": "view_all_audit_logs", "label": "查看他人操作记录", "allowed": False},
        {"key": "approve_high_value_change", "label": "终审超 15,000 元变更/特批", "allowed": False},
        {"key": "access_internal_kb", "label": "检索企业内部知识库", "allowed": True},
    ],
    "customer": [
        {"key": "manage_staff", "label": "管理团队账号与角色", "allowed": False},
        {"key": "view_real_name", "label": "查看员工真实姓名", "allowed": False},
        {"key": "view_full_contact", "label": "查看员工私人联系方式", "allowed": False},
        {"key": "view_all_audit_logs", "label": "查看团队操作记录", "allowed": False},
        {"key": "approve_high_value_change", "label": "确认本人项目变更", "allowed": True},
        {"key": "access_internal_kb", "label": "检索企业内部知识库", "allowed": False},
    ],
}


@dataclass
class CurrentUser:
    id: str
    organization_id: str
    name: str
    role: str
    external_id: str | None = None


bearer = HTTPBearer(auto_error=False)


def create_token(user: User) -> str:
    payload = {
        "sub": user.id,
        "org": user.organization_id,
        "role": user.role,
        "name": user.name,
        "exp": datetime.now(timezone.utc) + timedelta(days=7),
    }
    return jwt.encode(payload, settings.secret_key, algorithm="HS256")


def get_current_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer),
    db: Session = Depends(get_db),
) -> CurrentUser:
    if credentials is None:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="请先登录")
    try:
        payload = jwt.decode(credentials.credentials, settings.secret_key, algorithms=["HS256"])
        user_id = str(payload["sub"])
    except (jwt.PyJWTError, KeyError, TypeError) as exc:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="登录已失效") from exc
    user = db.get(User, user_id)
    if user is None or user.is_active is False:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="用户不存在")
    return CurrentUser(
        id=user.id,
        organization_id=user.organization_id,
        name=user.name,
        role=user.role,
        external_id=user.external_id,
    )


def require_staff(user: CurrentUser = Depends(get_current_user)) -> CurrentUser:
    if user.role not in STAFF_ROLES:
        raise HTTPException(status_code=403, detail="需要企业成员权限")
    return user


def require_company_admin(user: CurrentUser = Depends(get_current_user)) -> CurrentUser:
    if user.role != "company_admin":
        raise HTTPException(status_code=403, detail="需要企业管理员权限")
    return user


def mask_phone(phone: str | None) -> str | None:
    if not phone:
        return None
    digits = re.sub(r"\D", "", phone)
    if len(digits) >= 7:
        return f"{digits[:3]}****{digits[-4:]}"
    return "***"


def mask_email(email: str | None) -> str | None:
    if not email or "@" not in email:
        return None
    local, domain = email.split("@", 1)
    prefix = local[:2] if len(local) >= 2 else local[:1]
    return f"{prefix}***@{domain}"


def can_view_profile(viewer: CurrentUser, target: User) -> bool:
    if target.organization_id != viewer.organization_id:
        return False
    if viewer.id == target.id:
        return True
    if viewer.role in STAFF_ROLES:
        return True
    # Customers may only view studio staff cards (with redacted fields), never other customers.
    return target.role in STAFF_ROLES


def can_view_real_name(viewer: CurrentUser, target: User) -> bool:
    if viewer.id == target.id:
        return True
    return viewer.role in {"company_admin", "project_manager", "designer"}


def can_view_full_contact(viewer: CurrentUser, target: User) -> bool:
    if viewer.id == target.id:
        return True
    return viewer.role in {"company_admin", "project_manager"}


def can_view_user_audits(viewer: CurrentUser, target: User) -> bool:
    if viewer.id == target.id:
        return True
    if viewer.role == "company_admin":
        return True
    if viewer.role == "project_manager" and target.role != "company_admin":
        return True
    return False


def role_permissions(role: str) -> list[dict[str, Any]]:
    return list(ROLE_PERMISSION_ITEMS.get(role, ROLE_PERMISSION_ITEMS["staff"]))


def serialize_user_for_viewer(viewer: CurrentUser, target: User) -> dict[str, Any]:
    """Serialize a user profile with strict server-side RBAC field filtering."""
    show_real = can_view_real_name(viewer, target)
    show_full_contact = can_view_full_contact(viewer, target)
    show_audits = can_view_user_audits(viewer, target)

    if viewer.role == "customer" and viewer.id != target.id:
        phone = None
        email = None
        contact_access = "hidden"
    elif show_full_contact:
        phone = target.phone
        email = target.email
        contact_access = "full"
    else:
        phone = mask_phone(target.phone)
        email = mask_email(target.email)
        contact_access = "masked" if (phone or email) else "hidden"

    return {
        "id": target.id,
        "name": target.name,
        "real_name": target.real_name if show_real else None,
        "role": target.role,
        "role_label": ROLE_LABELS.get(target.role, target.role),
        "job_title": target.job_title,
        "phone": phone,
        "email": email,
        "is_active": target.is_active,
        "created_at": target.created_at.isoformat() if target.created_at else None,
        "permissions": role_permissions(target.role),
        "access_scope": {
            "viewer_role": viewer.role,
            "viewer_role_label": ROLE_LABELS.get(viewer.role, viewer.role),
            "can_view_real_name": show_real,
            "contact_access": contact_access,
            "can_view_audit_logs": show_audits,
        },
    }

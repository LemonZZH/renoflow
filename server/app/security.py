from dataclasses import dataclass
from datetime import datetime, timedelta, timezone

import jwt
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session

from .config import settings
from .db import get_db
from .models import User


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
    if user.role not in {"company_admin", "staff"}:
        raise HTTPException(status_code=403, detail="需要企业成员权限")
    return user


def require_company_admin(user: CurrentUser = Depends(get_current_user)) -> CurrentUser:
    if user.role != "company_admin":
        raise HTTPException(status_code=403, detail="需要企业管理员权限")
    return user

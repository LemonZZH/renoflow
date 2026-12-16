"""Standalone stdio MCP Server entrypoint: `PYTHONPATH=. python -m app.mcp_stdio`."""
from __future__ import annotations

import json
import os
import sys

import jwt
from sqlalchemy import select

from . import models as m
from .config import settings
from .db import Base, SessionLocal, engine, ensure_compat_schema
from .security import CurrentUser, STAFF_ROLES
from .services.mcp_server import dispatch_mcp_request


def _resolve_stdio_user(db) -> CurrentUser:
    token = os.environ.get("RENOFLOW_MCP_TOKEN", "").strip()
    if token:
        payload = jwt.decode(token, settings.secret_key, algorithms=["HS256"])
        user = db.get(m.User, str(payload["sub"]))
        if user is None or not user.is_active:
            raise RuntimeError("RENOFLOW_MCP_TOKEN 对应用户不存在或已停用")
        return CurrentUser(user.id, user.organization_id, user.name, user.role, user.external_id)

    login_name = os.environ.get("RENOFLOW_MCP_LOGIN", "").strip()
    org_id = os.environ.get("RENOFLOW_MCP_ORG", "default").strip() or "default"
    if login_name:
        user = db.scalar(
            select(m.User).where(
                m.User.organization_id == org_id,
                m.User.login_name == login_name,
                m.User.is_active.is_(True),
            )
        )
        if user is None:
            raise RuntimeError(f"未找到账号 RENOFLOW_MCP_LOGIN={login_name}")
        return CurrentUser(user.id, user.organization_id, user.name, user.role, user.external_id)

    fallback = db.scalar(
        select(m.User)
        .where(
            m.User.organization_id == org_id,
            m.User.role.in_(STAFF_ROLES),
            m.User.is_active.is_(True),
        )
        .order_by(m.User.created_at)
        .limit(1)
    )
    if fallback is None:
        raise RuntimeError("请设置 RENOFLOW_MCP_TOKEN 或 RENOFLOW_MCP_LOGIN 以指定 MCP 调用身份")
    return CurrentUser(fallback.id, fallback.organization_id, fallback.name, fallback.role, fallback.external_id)


def main() -> None:
    Base.metadata.create_all(engine)
    ensure_compat_schema()
    with SessionLocal() as db:
        user = _resolve_stdio_user(db)
        for raw_line in sys.stdin:
            line = raw_line.strip()
            if not line:
                continue
            try:
                body = json.loads(line)
            except json.JSONDecodeError:
                out = {"jsonrpc": "2.0", "id": None, "error": {"code": -32700, "message": "Parse error"}}
            else:
                out = dispatch_mcp_request(db, user, body)
            if out is not None:
                sys.stdout.write(json.dumps(out, ensure_ascii=False) + "\n")
                sys.stdout.flush()


if __name__ == "__main__":
    main()

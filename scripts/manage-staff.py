#!/usr/bin/env python3
"""Create, rotate or deactivate RenoFlow company staff accounts."""

from __future__ import annotations

import argparse
import getpass
import sys
from pathlib import Path

from sqlalchemy import select

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

try:
    from server.app.db import Base, SessionLocal, engine, ensure_compat_schema
    from server.app import models as m
    from server.app.services.passwords import hash_password
except ModuleNotFoundError:
    from app.db import Base, SessionLocal, engine, ensure_compat_schema
    from app import models as m
    from app.services.passwords import hash_password


def password_value(value: str | None) -> str:
    password = value or getpass.getpass("Password (min 12 chars): ")
    if len(password) < 12:
        raise SystemExit("密码至少需要 12 个字符")
    return password


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="command", required=True)

    create = sub.add_parser("create", help="创建员工账号")
    create.add_argument("--login", required=True)
    create.add_argument("--name", required=True)
    create.add_argument("--role", choices=["company_admin", "staff"], default="staff")
    create.add_argument("--password")

    rotate = sub.add_parser("password", help="修改员工密码")
    rotate.add_argument("--login", required=True)
    rotate.add_argument("--password")

    deactivate = sub.add_parser("deactivate", help="停用员工账号")
    deactivate.add_argument("--login", required=True)

    args = parser.parse_args()
    Base.metadata.create_all(engine)
    ensure_compat_schema()
    with SessionLocal() as db:
        organization = db.get(m.Organization, "default")
        if organization is None:
            db.add(m.Organization(id="default", name="RenoFlow 家装工作室"))
            db.flush()
        user = db.scalar(select(m.User).where(
            m.User.organization_id == "default",
            m.User.login_name == args.login,
        ))
        if args.command == "create":
            if user:
                raise SystemExit("员工账号已存在")
            user = m.User(
                organization_id="default",
                name=args.name,
                role=args.role,
                login_name=args.login.strip(),
                password_hash=hash_password(password_value(args.password)),
                is_active=True,
            )
            db.add(user)
            db.commit()
            print(f"已创建员工账号：{args.login}")
            return 0
        if user is None or user.role not in {"company_admin", "staff"}:
            raise SystemExit("员工账号不存在")
        if args.command == "password":
            user.password_hash = hash_password(password_value(args.password))
            db.commit()
            print(f"已更新员工密码：{args.login}")
        else:
            user.is_active = False
            db.commit()
            print(f"已停用员工账号：{args.login}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

#!/usr/bin/env python3
"""Exercise the local production auth and core workflow over HTTP."""

from __future__ import annotations

import argparse
import json
from urllib.error import HTTPError
from urllib.request import Request, urlopen


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--base-url", default="http://127.0.0.1:18188")
    parser.add_argument("--staff-login", default="local-admin")
    parser.add_argument("--staff-password", default="local-production-password-123")
    args = parser.parse_args()
    base = args.base_url.rstrip("/")

    def call(path: str, token: str = "", body=None, method: str | None = None, expected: int = 200):
        request = Request(
            base + "/api/v1" + path,
            method=method or ("POST" if body is not None else "GET"),
            data=json.dumps(body, ensure_ascii=False).encode() if body is not None else None,
            headers={"Content-Type": "application/json", **({"Authorization": "Bearer " + token} if token else {})},
        )
        try:
            with urlopen(request, timeout=30) as response:
                assert response.status == expected, (path, response.status)
                raw = response.read()
                return json.loads(raw) if raw else None
        except HTTPError as error:
            if error.code == expected:
                return None
            raise AssertionError(f"{path}: {error.code} {error.read().decode()}") from error

    health_request = Request(base + "/healthz")
    with urlopen(health_request, timeout=10) as response:
        health = json.loads(response.read())
    assert health["staff_auth"] == "password" and health["mock_login"] is False

    staff = call("/auth/password-login", body={"login": args.staff_login, "password": args.staff_password})["access_token"]
    staff_rows = call("/staff", staff)
    assert any(row["login_name"] == args.staff_login for row in staff_rows)
    created_staff = call("/staff", staff, {
        "login": "smoke-staff",
        "name": "本地烟测员工",
        "password": "first-smoke-password",
        "role": "staff",
    }, expected=201)
    employee = call("/auth/password-login", body={
        "login": "smoke-staff", "password": "first-smoke-password",
    })["access_token"]
    call("/staff", employee, expected=403)
    call(f"/staff/{created_staff['id']}/password", staff, {
        "password": "second-smoke-password",
    }, method="PATCH")
    call("/auth/password-login", body={
        "login": "smoke-staff", "password": "first-smoke-password",
    }, expected=401)
    call("/auth/password-login", body={
        "login": "smoke-staff", "password": "second-smoke-password",
    })
    call(f"/staff/{created_staff['id']}/status", staff, {"active": False}, method="PATCH")
    call("/auth/password-login", body={
        "login": "smoke-staff", "password": "second-smoke-password",
    }, expected=401)
    call(f"/staff/{created_staff['id']}/status", staff, {"active": True}, method="PATCH")
    audit_actions = {row["action"] for row in call("/audit-events", staff)}
    assert {"staff_created", "staff_password_changed", "staff_deactivated", "staff_activated"}.issubset(audit_actions)
    customer = call("/auth/wechat-login", body={"code": "smoke-customer"})["access_token"]
    intake = call("/intakes", customer, {
        "request_id": "production-smoke-intake",
        "customer_name": "本地 production 客户",
        "text": "虚构联调：89平米两居室，厨房增加收纳，喜欢原木风。",
        "processing_consent": True,
        "marketing_consent": True,
    }, expected=201)
    run = call(f"/intakes/{intake['id']}/analyze", customer, {})
    assert run["status"] == "completed"
    project = call(f"/leads/{intake['lead_id']}/convert-project", staff, {"name": "本地 production 联调项目"})
    call(f"/analyses/{run['id']}/approve", staff, {})
    detail = call(f"/projects/{project['id']}", staff)
    assert detail["tasks"]
    call(f"/tasks/{detail['tasks'][0]['id']}", staff, {"status": "done"}, method="PATCH")
    report = call(f"/projects/{project['id']}/client-updates", staff, {}, expected=201)
    call(f"/client-updates/{report['id']}", staff, {"body": report["body"], "status": "published"}, method="PATCH")
    draft = call(f"/projects/{project['id']}/marketing-drafts", staff, {"draft_type": "moments"}, expected=201)
    assert draft["title"]
    customer_view = call(f"/projects/{project['id']}", customer)
    assert customer_view["updates"] and not customer_view["marketing_drafts"]
    print(json.dumps({"result": "PASS", "staff_auth": "password", "customer_auth": "wechat", "project_id": project["id"]}, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

from io import BytesIO
from pathlib import Path
import json

import pytest
from docx import Document
from PIL import Image
from pypdf import PdfWriter
from sqlalchemy import select

from app import models as m
from app.config import settings
from app.db import SessionLocal
from app.main import app
from app.security import create_token
from app.services.agent import (get_provider, OpenAICompatibleProvider,
                               calibrate_confidence, extract_project_facts)
from app.services.passwords import hash_password
from tests.conftest import FakeLLMProvider

P = "/api/v1"


def login(c, role="customer", name="林女士"):
    with SessionLocal() as db:
        user = m.User(organization_id="default", name=name, role=role)
        db.add(user)
        db.commit()
        db.refresh(user)
        token = create_token(user)
    return {"Authorization": "Bearer " + token}


def submit(c, customer, consent=False, assets=None):
    r = c.post(P + "/intakes", headers=customer, json={"customer_name": "林女士", "contact": "13812345678",
        "text": "89平米两居室，喜欢原木风。厨房台面想换成岩板，颜色未确认，可能影响工期。预算20到25万元。",
        "marketing_consent": consent, "processing_consent": True, "asset_ids": assets or []})
    assert r.status_code == 201, r.text
    return r.json()


def project(c, consent=False):
    customer, staff = login(c), login(c, "company_admin", "项目经理")
    intake = submit(c, customer, consent)
    run = c.post(f'{P}/intakes/{intake["id"]}/analyze', headers=customer).json()
    result = c.post(f'{P}/leads/{intake["lead_id"]}/convert-project', headers=staff, json={"name": "林女士的家", "address": "幸福路123号"})
    assert result.status_code == 200, result.text
    return customer, staff, intake, run, result.json()


def test_full_workflow_and_idempotency(client):
    c, staff, intake, run, p = project(client, True)
    assert run["status"] == "completed"
    assert run["result_json"]["risks"] and run["result_json"]["changes"]
    before = client.get(f'{P}/projects/{p["id"]}', headers=staff).json()
    assert before["tasks"] == []  # AI suggestions do not execute before approval.
    for _ in range(2):
        approval = client.post(f'{P}/analyses/{run["id"]}/approve', headers=staff, json={})
        assert approval.status_code == 200, approval.text
    detail = client.get(f'{P}/projects/{p["id"]}', headers=staff).json()
    assert len(detail["tasks"]) == 1 and len(detail["changes"]) >= 1
    assert client.patch(f'{P}/tasks/{detail["tasks"][0]["id"]}', headers=staff, json={"status": "done"}).status_code == 200
    for kind in ("moments", "case_study", "follow_up"):
        draft = client.post(f'{P}/projects/{p["id"]}/marketing-drafts', headers=staff, json={"draft_type": kind})
        assert draft.status_code == 201, draft.text
        assert "13812345678" not in draft.json()["body"]
    report = client.post(f'{P}/projects/{p["id"]}/client-updates', headers=staff).json()
    assert client.get(f'{P}/projects/{p["id"]}', headers=c).json()["updates"] == []
    assert client.patch(f'{P}/client-updates/{report["id"]}', headers=staff, json={"body": report["body"], "status": "published"}).status_code == 200
    customer_view = client.get(f'{P}/projects/{p["id"]}', headers=c).json()
    assert customer_view["updates"] and not customer_view["marketing_drafts"] and not customer_view["analyses"] and not customer_view["intakes"] and not customer_view["assets"]
    assert client.get(P + "/audit-events", headers=staff).json()


def test_approval_before_conversion_preserves_tasks(client):
    c, staff = login(client), login(client, "staff")
    intake = submit(client, c)
    run = client.post(f'{P}/intakes/{intake["id"]}/analyze', headers=c).json()
    client.post(f'{P}/analyses/{run["id"]}/approve', headers=staff, json={})
    url = f'{P}/leads/{intake["lead_id"]}/convert-project'
    p = client.post(url, headers=staff, json={"name": "测试项目"}).json()
    same = client.post(url, headers=staff, json={"name": "第二次"}).json()
    assert p["id"] == same["id"]
    assert len(client.get(f'{P}/projects/{p["id"]}', headers=staff).json()["tasks"]) == 1


def test_cross_customer_and_tenant_access(client):
    c, staff, intake, run, p = project(client)
    stranger = login(client, name="另一客户")
    assert client.get(P + "/projects", headers=stranger).json() == []
    for url in (f'/projects/{p["id"]}', f'/intakes/{intake["id"]}'):
        assert client.get(P + url, headers=stranger).status_code == 404
    assert client.post(f'{P}/intakes/{intake["id"]}/analyze', headers=stranger).status_code == 404
    assert client.post(f'{P}/analyses/{run["id"]}/approve', headers=c, json={}).status_code == 403
    assert client.get(P + "/leads", headers=c).status_code == 403
    assert client.post(P + "/intakes", headers=stranger, json={"lead_id": intake["lead_id"], "text": "插入", "processing_consent": True}).status_code == 404
    with SessionLocal() as db:
        db.add(m.Organization(id="another", name="Other"))
        db.flush()
        other = m.User(organization_id="another", name="Other", role="company_admin")
        db.add(other)
        db.commit()
        headers = {"Authorization": "Bearer " + create_token(other)}
    assert client.get(f'{P}/projects/{p["id"]}', headers=headers).status_code == 404
    assert client.get(P + "/leads", headers=headers).json() == []


def test_marketing_requires_consent_and_confirmed_facts(client):
    c, staff, intake, run, p = project(client)
    url = f'{P}/projects/{p["id"]}/marketing-drafts'
    assert client.post(url, headers=staff, json={}).status_code == 403
    consent_url = f'{P}/leads/{intake["lead_id"]}/consent'
    assert client.patch(consent_url, headers=staff, json={"marketing_consent": True}).status_code == 403
    client.patch(consent_url, headers=c, json={"marketing_consent": True})
    assert client.post(url, headers=staff, json={}).status_code == 409
    client.post(f'{P}/analyses/{run["id"]}/approve', headers=staff, json={})
    draft = client.post(url, headers=staff, json={}).json()
    assert draft["id"]
    client.patch(consent_url, headers=c, json={"marketing_consent": False})
    assert client.get(P + "/marketing-drafts", headers=staff).json() == []
    assert client.post(url, headers=staff, json={}).status_code == 403


def test_change_requires_customer_confirmation(client):
    c, staff, _, _, p = project(client)
    change = client.post(f'{P}/projects/{p["id"]}/change-requests', headers=c, json={"title": "台面换成岩板"}).json()
    assert change["status"] == "requested"
    url = f'{P}/change-requests/{change["id"]}'
    assert client.patch(url, headers=staff, json={"status": "confirmed"}).status_code == 409
    assert client.patch(url, headers=staff, json={"status": "awaiting_customer", "impact": "价格和工期待现场核对"}).status_code == 200
    assert client.patch(url, headers=c, json={"status": "confirmed"}).status_code == 200
    assert client.patch(url, headers=staff, json={"status": "draft"}).status_code == 409


@pytest.mark.parametrize("kind", ["txt", "md", "png", "pdf", "docx"])
def test_files_parsed_and_access_scoped(client, kind):
    c = login(client)
    data = BytesIO()
    if kind in {"txt", "md"}:
        data.write("厨房增加收纳".encode())
    elif kind == "png":
        Image.new("RGB", (20, 20), "white").save(data, format="PNG")
    elif kind == "pdf":
        pdf = PdfWriter()
        pdf.add_blank_page(width=200, height=200)
        pdf.write(data)
    else:
        doc = Document()
        doc.add_paragraph("厨房增加收纳")
        doc.add_table(rows=1, cols=1).cell(0, 0).text = "表格内容"
        doc.save(data)
    uploaded = client.post(P + "/assets", headers=c, data={"processing_consent": "true"}, files={"file": (f"资料.{kind}", data.getvalue(), "application/octet-stream")})
    assert uploaded.status_code == 201, uploaded.text
    asset = uploaded.json()
    assert "path" not in asset
    stranger = login(client)
    assert client.get(f'{P}/assets/{asset["id"]}/download', headers=stranger).status_code == 404
    assert client.get(f'{P}/assets/{asset["id"]}/download', headers=c).status_code == 200
    assert client.post(P + "/intakes", headers=stranger, json={"text": "引用他人附件", "processing_consent": True, "asset_ids": [asset["id"]]}).status_code == 404
    intake = submit(client, c, assets=[asset["id"]])
    assert client.post(f'{P}/intakes/{intake["id"]}/analyze', headers=c).json()["status"] == "completed"
    with SessionLocal() as db:
        stored = db.get(m.Asset, asset["id"])
        if kind == "docx":
            assert "表格内容" in stored.extracted_text
        if kind == "png":
            assert "Mock" in stored.parse_note and stored.extracted_text == ""


def test_file_errors_and_required_consent(client, monkeypatch):
    c = login(client)
    for filename, data, code in [("bad.exe", b"exec", 415), ("bad.png", b"not an image", 422), ("empty.txt", b"", 400)]:
        assert client.post(P + "/assets", headers=c, data={"processing_consent": "true"}, files={"file": (filename, data)}).status_code == code
    assert client.post(P + "/assets", headers=c, files={"file": ("x.txt", b"test")}).status_code == 422
    monkeypatch.setattr(settings, "max_upload_bytes", 10)
    assert client.post(P + "/assets", headers=c, data={"processing_consent": "true"}, files={"file": ("x.txt", b"x" * 11)}).status_code == 413
    assert client.post(P + "/intakes", headers=c, json={"text": "需求"}).status_code == 422
    assert client.post(P + "/intakes", headers=c, json={"text": " ", "processing_consent": True}).status_code == 422


@pytest.mark.parametrize("fixed", [True, False])
def test_malformed_model_repair_and_manual_fallback(client, fixed):
    class Broken(FakeLLMProvider):
        repairs = 0
        def analyze(self, text, images):
            return "{broken JSON"
        def repair(self, raw, error, schema):
            self.repairs += 1
            return extract_project_facts("厨房希望增加收纳") if fixed else {"summary": "still invalid"}
    provider = Broken()
    app.dependency_overrides[get_provider] = lambda: provider
    c, staff = login(client), login(client, "staff")
    intake = submit(client, c)
    run = client.post(f'{P}/intakes/{intake["id"]}/analyze', headers=c).json()
    assert provider.repairs == 1
    assert run["status"] == ("completed" if fixed else "needs_review")
    if not fixed:
        assert client.post(f'{P}/analyses/{run["id"]}/approve', headers=staff, json={}).status_code == 409
        body = {"result": extract_project_facts("人工确认：厨房增加收纳")}
        assert client.post(f'{P}/analyses/{run["id"]}/approve', headers=staff, json=body).json()["status"] == "approved"


def test_provider_timeout_is_visible(client):
    import httpx
    class Timeout(FakeLLMProvider):
        def analyze(self, text, images):
            raise httpx.ReadTimeout("timeout")
    app.dependency_overrides[get_provider] = Timeout
    c = login(client)
    intake = submit(client, c)
    run = client.post(f'{P}/intakes/{intake["id"]}/analyze', headers=c).json()
    assert run["status"] == "needs_review" and run["error"]


def test_openai_compatible_wire_format(monkeypatch):
    captured = []
    def post(url, **kwargs):
        import httpx
        captured.append((url, kwargs))
        return httpx.Response(200, request=httpx.Request("POST", url), json={"choices": [{"message": {"content": json.dumps(extract_project_facts("厨房收纳"), ensure_ascii=False)}}]})
    monkeypatch.setattr("app.services.agent.httpx.post", post)
    monkeypatch.setattr(settings, "ai_base_url", "http://localhost:11434/v1")
    provider = OpenAICompatibleProvider()
    assert "summary" in json.loads(provider.analyze("厨房收纳", []))
    assert captured[0][0].endswith("/v1/chat/completions")
    assert captured[0][1]["json"]["messages"][1]["content"] == "厨房收纳"


def test_delete_data_removes_project_and_file(client):
    c, staff, intake, run, p = project(client, True)
    asset = client.post(P + "/assets", headers=c, data={"processing_consent": "true"}, files={"file": ("a.txt", b"demo")}).json()
    with SessionLocal() as db:
        path = db.get(m.Asset, asset["id"]).path
    bound = client.post(P + "/intakes", headers=c, json={"project_id": p["id"], "text": "补充资料", "asset_ids": [asset["id"]], "processing_consent": True})
    assert bound.status_code == 201
    internal_asset = client.post(P + "/assets", headers=staff, data={"processing_consent": "true"}, files={"file": ("internal.txt", b"project file")}).json()
    with SessionLocal() as db:
        internal_path = db.get(m.Asset, internal_asset["id"]).path
    assert client.post(P + "/intakes", headers=staff, json={"project_id": p["id"], "text": "企业补充", "asset_ids": [internal_asset["id"]], "processing_consent": True}).status_code == 201
    client.post(f'{P}/analyses/{run["id"]}/approve', headers=staff, json={})
    client.post(f'{P}/projects/{p["id"]}/marketing-drafts', headers=staff, json={})
    assert client.delete(P + "/me/data", headers=c).status_code == 204
    assert client.get(f'{P}/projects/{p["id"]}', headers=staff).status_code == 404
    assert not Path(path).exists() and not Path(internal_path).exists()
    assert client.get(f'{P}/assets/{internal_asset["id"]}/download', headers=staff).status_code == 404
    assert client.get(P + "/me/intakes", headers=c).json() == []


def test_auth_and_production_mock_guard(client, monkeypatch):
    assert client.get(P + "/projects").status_code == 401
    assert client.get(P + "/projects", headers={"Authorization": "Bearer invalid"}).status_code == 401
    monkeypatch.setattr(settings, "app_env", "production")
    monkeypatch.setattr(settings, "wechat_app_id", "")
    monkeypatch.setattr(settings, "wechat_app_secret", "")
    assert client.post(P + "/auth/mock-login", json={}).status_code == 404
    assert client.post(P + "/auth/wechat-login", json={"code": "fake"}).status_code == 503


def test_password_login_requires_active_staff_account(client):
    with SessionLocal() as db:
        user = m.User(
            organization_id="default",
            name="本地管理员",
            role="company_admin",
            login_name="admin",
            password_hash=hash_password("a-secure-local-password"),
        )
        db.add(user)
        db.commit()
    assert client.post(P + "/auth/password-login", json={"login": "admin", "password": "wrong"}).status_code == 401
    logged_in = client.post(P + "/auth/password-login", json={"login": "admin", "password": "a-secure-local-password"})
    assert logged_in.status_code == 200, logged_in.text
    assert logged_in.json()["user"]["role"] == "company_admin"
    with SessionLocal() as db:
        user = db.scalar(select(m.User).where(m.User.login_name == "admin"))
        user.is_active = False
        db.commit()
    assert client.post(P + "/auth/password-login", json={"login": "admin", "password": "a-secure-local-password"}).status_code == 401


def test_wechat_login_maps_openid_to_stable_customer(client, monkeypatch):
    async def fake_exchange(**kwargs):
        assert kwargs["app_id"] == "wx-test-app"
        assert kwargs["app_secret"] == "wx-test-secret"
        return {"openid": "openid-123"}

    monkeypatch.setattr(settings, "app_env", "development")
    monkeypatch.setattr(settings, "wechat_app_id", "wx-test-app")
    monkeypatch.setattr(settings, "wechat_app_secret", "wx-test-secret")
    monkeypatch.setattr("app.main.exchange_code", fake_exchange)
    first = client.post(P + "/auth/wechat-login", json={"code": "one"})
    second = client.post(P + "/auth/wechat-login", json={"code": "two"})
    assert first.status_code == 200, first.text
    assert second.status_code == 200, second.text
    assert first.json()["user"]["id"] == second.json()["user"]["id"]
    assert first.json()["user"]["role"] == "customer"
    me = client.get(P + "/auth/me", headers={"Authorization": "Bearer " + first.json()["access_token"]})
    assert me.status_code == 200 and me.json()["name"] == "微信客户"


def test_retry_receipt_my_intakes_and_internal_materials(client):
    c, staff = login(client), login(client, "staff")
    body = {"request_id": "stable-request-1", "customer_name": "客户", "text": "厨房收纳", "processing_consent": True}
    first = client.post(P + "/intakes", headers=c, json=body).json()
    again = client.post(P + "/intakes", headers=c, json=body).json()
    assert first["id"] == again["id"]
    assert len(client.get(P + "/leads", headers=staff).json()) == 1
    assert client.post(P + "/intakes", headers=c, json={**body, "text": "修改"}).status_code == 409
    assert [i["id"] for i in client.get(P + "/me/intakes", headers=c).json()] == [first["id"]]
    stranger = login(client)
    assert client.get(P + "/me/intakes", headers=stranger).json() == []
    assert client.get(P + "/me/intakes?customer_id=" + first["lead_id"], headers=stranger).json() == []
    internal = client.post(P + "/intakes", headers=staff, json={"lead_id": first["lead_id"], "text": "内部尚未发布的沟通", "processing_consent": True}).json()
    assert client.get(f'{P}/intakes/{internal["id"]}', headers=c).status_code == 404
    assert len(client.get(P + "/me/intakes", headers=c).json()) == 1
    assert client.delete(P + "/me/data", headers=c).status_code == 204
    assert client.get(P + "/me/intakes", headers=c).json() == []


def test_attachment_reuse_original_filename_and_six_limit(client):
    c, staff, intake, run, p = project(client)
    asset = client.post(P + "/assets", headers=c, data={"processing_consent": "true", "original_filename": "聊天需求.txt"}, files={"file": ("wx-temporary", "需求".encode())}).json()
    assert asset["filename"] == "聊天需求.txt"
    body = {"request_id": "project-upload", "project_id": p["id"], "text": "补充厨房需求", "processing_consent": True, "asset_ids": [asset["id"]]}
    added = client.post(P + "/intakes", headers=c, json=body)
    assert added.status_code == 201
    assert client.post(P + "/intakes", headers=c, json=body).json()["id"] == added.json()["id"]
    assert client.post(P + "/intakes", headers=c, json={**body, "request_id": "another"}).status_code == 409
    assert client.post(P + "/intakes", headers=c, json={**body, "asset_ids": ["x"] * 7}).status_code == 422
    assert client.post(P + "/intakes", headers=staff, json={**body, "request_id": "staff"}).status_code == 409
    detail = client.get(f'{P}/leads/{intake["lead_id"]}', headers=staff).json()
    assert detail["assets"][0]["filename"] == "聊天需求.txt"


def test_wechat_post_updates_keep_authorization(client):
    c, staff, intake, _, p = project(client)
    url = f'{P}/leads/{intake["lead_id"]}/consent'
    assert client.post(url, headers=staff, json={"marketing_consent": True}).status_code == 403
    assert client.post(url, headers=c, json={"marketing_consent": True}).json()["marketing_consent"]
    change = client.post(f'{P}/projects/{p["id"]}/change-requests', headers=staff, json={"title": "内部草稿"}).json()
    assert client.get(f'{P}/projects/{p["id"]}', headers=c).json()["changes"] == []
    url = f'{P}/change-requests/{change["id"]}'
    assert client.post(url, headers=c, json={"status": "confirmed"}).status_code == 403
    assert client.post(url, headers=staff, json={"status": "awaiting_customer"}).status_code == 200
    assert client.post(url, headers=c, json={"status": "rejected"}).json()["status"] == "rejected"


def test_document_bounds_and_image_mismatch(client):
    from zipfile import ZipFile, ZIP_DEFLATED
    c = login(client)
    long_pdf = BytesIO()
    pdf = PdfWriter()
    for _ in range(51):
        pdf.add_blank_page(width=10, height=10)
    pdf.write(long_pdf)
    zip_bomb = BytesIO()
    with ZipFile(zip_bomb, "w", ZIP_DEFLATED) as z:
        z.writestr("word/document.xml", b" " * (50 * 1024 * 1024 + 1))
    png = BytesIO()
    Image.new("RGB", (10, 10)).save(png, format="PNG")
    for name, content in [("too-long.pdf", long_pdf.getvalue()), ("bad.docx", b"bad"), ("large.docx", zip_bomb.getvalue()), ("wrong.jpg", png.getvalue())]:
        r = client.post(P + "/assets", headers=c, data={"processing_consent": "true"}, files={"file": (name, content)})
        assert r.status_code == 422, r.text


def test_vision_disabled_and_ollama_adapter(client, monkeypatch):
    monkeypatch.setattr(settings, "ai_provider", "ollama")
    monkeypatch.setattr(settings, "ai_vision", False)
    provider = OpenAICompatibleProvider()
    with pytest.raises(ValueError, match="AI_VISION"):
        provider.analyze("图片", [{"type": "image_url"}])
    captured = []
    def post(url, **kwargs):
        import httpx
        captured.append(kwargs)
        return httpx.Response(200, request=httpx.Request("POST", url), json={"choices": [{"message": {"content": json.dumps(extract_project_facts("需求"))}}]})
    monkeypatch.setattr("app.services.agent.httpx.post", post)
    monkeypatch.setattr(settings, "ai_api_key", "")
    monkeypatch.setattr(settings, "ai_vision", True)
    assert json.loads(provider.analyze("需求", [{"type": "image_url", "image_url": {"url": "data:image/png;base64,AA=="}}]))
    assert "Authorization" not in captured[0]["headers"]
    assert captured[0]["json"]["messages"][1]["content"][1]["type"] == "image_url"


def test_unexpected_model_envelope_keeps_manual_recovery(client):
    class EmptyResponse(FakeLLMProvider):
        def analyze(self, text, images):
            raise IndexError('empty model choices')
    app.dependency_overrides[get_provider] = EmptyResponse
    c = login(client)
    intake = submit(client, c)
    run = client.post(f'{P}/intakes/{intake["id"]}/analyze', headers=c).json()
    assert run['status'] == 'needs_review'
    assert run['error']


def test_company_admin_manages_staff_accounts_and_audits(client):
    admin = login(client, "company_admin", "管理员")
    staff = login(client, "staff", "项目经理")

    assert client.get(P + "/staff", headers=staff).status_code == 403
    listed = client.get(P + "/staff", headers=admin)
    assert listed.status_code == 200, listed.text
    assert {row["role"] for row in listed.json()} == {"company_admin", "staff"}

    created = client.post(P + "/staff", headers=admin, json={
        "login": "floor-manager",
        "name": "现场经理",
        "password": "first-secure-password",
        "role": "staff",
    })
    assert created.status_code == 201, created.text
    account = created.json()
    assert account["login_name"] == "floor-manager" and account["is_active"] is True
    assert client.post(P + "/staff", headers=admin, json={
        "login": " FLOOR-MANAGER ",
        "name": "重复账号",
        "password": "another-secure-password",
    }).status_code == 409
    assert client.post(P + "/staff", headers=staff, json={
        "login": "blocked-staff",
        "name": "无权创建",
        "password": "another-secure-password",
    }).status_code == 403

    old_login = client.post(P + "/auth/password-login", json={
        "login": "floor-manager", "password": "first-secure-password",
    })
    assert old_login.status_code == 200, old_login.text
    employee_headers = {"Authorization": "Bearer " + old_login.json()["access_token"]}
    changed = client.patch(P + f"/staff/{account['id']}/password", headers=admin, json={
        "password": "second-secure-password",
    })
    assert changed.status_code == 200, changed.text
    assert client.post(P + "/auth/password-login", json={
        "login": "floor-manager", "password": "first-secure-password",
    }).status_code == 401
    assert client.post(P + "/auth/password-login", json={
        "login": "floor-manager", "password": "second-secure-password",
    }).status_code == 200

    disabled = client.patch(P + f"/staff/{account['id']}/status", headers=admin, json={"active": False})
    assert disabled.status_code == 200 and disabled.json()["is_active"] is False
    assert client.get(P + "/auth/me", headers=employee_headers).status_code == 401
    assert client.post(P + "/auth/password-login", json={
        "login": "floor-manager", "password": "second-secure-password",
    }).status_code == 401
    enabled = client.patch(P + f"/staff/{account['id']}/status", headers=admin, json={"active": True})
    assert enabled.status_code == 200 and enabled.json()["is_active"] is True
    assert client.patch(P + f"/staff/{account['id']}/status", headers=admin, json={"active": True}).status_code == 200
    with SessionLocal() as db:
        admin_user = db.scalar(select(m.User).where(m.User.name == "管理员", m.User.role == "company_admin"))
        assert admin_user is not None
        admin_id = admin_user.id
    assert client.patch(P + f"/staff/{admin_id}/status", headers=admin, json={"active": False}).status_code == 409

    actions = {event["action"] for event in client.get(P + "/audit-events", headers=admin).json()}
    assert {"staff_created", "staff_password_changed", "staff_deactivated", "staff_activated"}.issubset(actions)


def test_openai_reasoning_effort_max_tokens_and_truncation_guard(client, monkeypatch):
    import httpx

    captured = []

    def fake_post(url, **kwargs):
        captured.append(kwargs)
        return httpx.Response(
            200,
            request=httpx.Request("POST", url),
            json={"choices": [{"finish_reason": "stop", "message": {"content": json.dumps(extract_project_facts("92平米现代简约预算18万"))}}]},
        )

    monkeypatch.setattr("app.services.agent.httpx.post", fake_post)
    monkeypatch.setattr(settings, "ai_max_tokens", 4096)
    monkeypatch.setattr(settings, "ai_timeout", 180.0)
    monkeypatch.setattr(settings, "ai_reasoning_effort", "   ")
    provider = OpenAICompatibleProvider()
    provider.analyze("92平米现代简约预算18万", [])
    assert "reasoning_effort" not in captured[-1]["json"]
    assert captured[-1]["json"]["max_tokens"] == 4096
    assert captured[-1]["timeout"] == 180.0

    monkeypatch.setattr(settings, "ai_reasoning_effort", "none")
    provider.analyze("92平米现代简约预算18万", [])
    assert captured[-1]["json"]["reasoning_effort"] == "none"

    def truncated_post(url, **kwargs):
        return httpx.Response(
            200,
            request=httpx.Request("POST", url),
            json={"choices": [{"finish_reason": "length", "message": {"content": '{"summary": "half'}}]},
        )

    monkeypatch.setattr("app.services.agent.httpx.post", truncated_post)
    monkeypatch.setattr(settings, "ai_provider", "openai")
    with pytest.raises(ValueError, match="finish_reason=length"):
        provider.analyze("长文本需求", [])

    c = login(client)
    intake = submit(client, c)
    run = client.post(f'{P}/intakes/{intake["id"]}/analyze', headers=c).json()
    assert run["status"] == "needs_review"
    assert run["result_json"] == {}
    assert run["error"]


@pytest.mark.parametrize(
    "text,lead_profile,requirements,decisions,changes,raw_conf,expected_max",
    [
        ("客户明天上午来店里聊聊，具体需求还没说。", {"status": "待面谈"}, [], [], [], 0.95, 0.3),
        ("你好", {}, [], [], [], 0.9, 0.3),
        ("老房子翻新，看着弄吧。", {"intent": "老房子翻新"}, ["对现有老房进行翻新改造"], [], [], 0.85, 0.3),
        ("我发几张现场照片给你看看，你帮我分析下要怎么改。", {}, [], [], [], 0.8, 0.3),
        ("房子120平米，风格和预算都还没定，先做个初步沟通。", {"area_size_sqm": "120"}, ["初步沟通"], [], [], 0.9, 0.55),
        ("只做厨房局部改造，6平米，把原来的门板换成浅木色，台面先不动。预算这块我还没算。", {"area_size": "6 sqm"}, ["更换厨房门板"], [], [{"title": "更换门板", "description": "浅木色", "impact": "待核对"}], 0.9, 0.7),
        ("客户一开始说面积85平米，后来又说是120平米，我也没弄清到底是哪个。预算说20万左右。", {"status": "待确认"}, ["确认面积"], [], [], 0.9, 0.5),
        ("92平米三居室，现代简约风格，预算18万元。厨房增加收纳柜。", {"area_sqm": "92", "style": "现代简约", "budget_cny": "180000"}, ["厨房增加收纳柜"], ["水电不改"], [], 0.95, 0.95),
    ],
)
def test_confidence_calibration_across_fact_completeness(
    client, text, lead_profile, requirements, decisions, changes, raw_conf, expected_max
):
    payload = {
        "summary": "测试摘要",
        "lead_profile": lead_profile,
        "requirements": requirements,
        "decisions": decisions,
        "tasks": [{"title": "跟进核对", "owner_role": "设计师", "due_date": None}],
        "risks": [],
        "questions": [],
        "changes": changes,
        "confidence": raw_conf,
        "requires_human_review": True,
    }

    class InflatedProvider(FakeLLMProvider):
        def analyze(self, _text, _images):
            return payload

    app.dependency_overrides[get_provider] = InflatedProvider
    c = login(client)
    intake = client.post(
        P + "/intakes",
        headers=c,
        json={"customer_name": "测试客户", "text": text, "processing_consent": True},
    ).json()
    run = client.post(f'{P}/intakes/{intake["id"]}/analyze', headers=c).json()
    assert run["status"] == "completed"
    calibrated = run["result_json"]["confidence"]
    assert calibrated <= expected_max
    if expected_max == 0.95:
        assert calibrated == 0.95
    if "只做厨房局部改造" in text:
        assert calibrated >= 0.5


def test_mock_provider_and_vision_confidence_calibration():
    assert extract_project_facts("客户明天上午来店里聊聊，具体需求还没说。")["confidence"] <= 0.3
    assert extract_project_facts("你好")["confidence"] <= 0.3
    assert extract_project_facts("房子120平米，风格和预算都还没定，先做个初步沟通。")["confidence"] <= 0.55
    assert extract_project_facts("只做厨房局部改造，6平米，把原来的门板换成浅木色，台面先不动。预算这块我还没算。")["confidence"] >= 0.5
    assert extract_project_facts("92平米三居室，现代简约风格，预算18万元。厨房增加收纳柜。")["confidence"] >= 0.7

    from app.schemas import AnalysisResult
    vision_result = AnalysisResult.model_validate({
        "summary": "从户型图提取面积、风格与预算需求",
        "lead_profile": {"area_sqm": "98", "style": "现代简约", "budget_cny": "220000"},
        "requirements": ["厨房增设高柜"],
        "decisions": [],
        "tasks": [],
        "risks": [],
        "questions": [],
        "changes": [],
        "confidence": 0.9,
        "requires_human_review": True,
    })
    assert calibrate_confidence(vision_result, "", image_count=1).confidence == 0.9
    empty_vision = vision_result.model_copy(update={"lead_profile": {}, "requirements": []})
    assert calibrate_confidence(empty_vision, "", image_count=1).confidence <= 0.3


def _parse_sse(body: str) -> list[tuple[str, dict]]:
    events = []
    for block in body.strip().split("\n\n"):
        if not block.strip():
            continue
        event_name = "message"
        data_lines = []
        for line in block.splitlines():
            if line.startswith("event:"):
                event_name = line[6:].strip()
            elif line.startswith("data:"):
                data_lines.append(line[5:].strip())
        if data_lines:
            events.append((event_name, json.loads("\n".join(data_lines))))
    return events


def test_openai_retry_backoff_usage_cost_and_non_retryable(client, monkeypatch):
    import httpx

    sleeps = []
    calls = {"n": 0}
    sample_payload = extract_project_facts("92平米三居室，现代简约风格，预算18万元。厨房增加收纳柜。")

    def flaky_post(url, **kwargs):
        calls["n"] += 1
        req = httpx.Request("POST", url)
        if calls["n"] == 1:
            return httpx.Response(429, request=req, headers={"Retry-After": "0.25"}, json={"error": "rate_limit"})
        if calls["n"] == 2:
            raise httpx.ReadTimeout("transient timeout")
        return httpx.Response(
            200,
            request=req,
            json={
                "choices": [{"finish_reason": "stop", "message": {"content": json.dumps(sample_payload, ensure_ascii=False)}}],
                "usage": {
                    "prompt_tokens": 1000,
                    "completion_tokens": 500,
                    "total_tokens": 1500,
                    "completion_tokens_details": {"reasoning_tokens": 120},
                },
            },
        )

    monkeypatch.setattr("app.services.agent.httpx.post", flaky_post)
    monkeypatch.setattr("app.services.agent.time.sleep", lambda s: sleeps.append(s))
    monkeypatch.setattr(settings, "ai_provider", "openai")
    monkeypatch.setattr(settings, "ai_model", "test-cloud-model")
    monkeypatch.setattr(settings, "ai_max_retries", 2)
    monkeypatch.setattr(settings, "ai_retry_backoff_seconds", 0.5)
    monkeypatch.setattr(settings, "ai_input_cost_per_1m", 2.0)
    monkeypatch.setattr(settings, "ai_output_cost_per_1m", 8.0)

    c, staff = login(client), login(client, "company_admin", "管理员")
    intake = submit(client, c)
    run = client.post(f'{P}/intakes/{intake["id"]}/analyze', headers=c).json()
    assert run["status"] == "completed"
    assert calls["n"] == 3
    assert sleeps == [0.25, 1.0]
    meta = run["meta_json"]
    assert meta["model"] == "test-cloud-model"
    assert meta["attempts"] == 3
    assert meta["prompt_tokens"] == 1000
    assert meta["completion_tokens"] == 500
    assert meta["reasoning_tokens"] == 120
    assert meta["total_tokens"] == 1500
    assert meta["estimated_cost"] == 0.006
    assert meta["repaired"] is False

    audits = client.get(P + "/audit-events", headers=staff).json()
    extract_event = next(e for e in audits if e["action"] == "extract_project_facts")
    assert extract_event["detail"]["total_tokens"] == 1500
    assert extract_event["detail"]["attempts"] == 3

    # Non-retryable 401 fails on first attempt without sleeping
    auth_calls = {"n": 0}
    sleeps.clear()

    def unauth_post(url, **kwargs):
        auth_calls["n"] += 1
        return httpx.Response(401, request=httpx.Request("POST", url), json={"error": "bad_key"})

    monkeypatch.setattr("app.services.agent.httpx.post", unauth_post)
    intake2 = submit(client, c)
    run2 = client.post(f'{P}/intakes/{intake2["id"]}/analyze', headers=c).json()
    assert run2["status"] == "needs_review"
    assert auth_calls["n"] == 1
    assert sleeps == []
    assert run2["meta_json"]["error_type"] == "HTTPStatusError"


def test_analyze_stream_sse_mock_cached_and_openai_wire(client, monkeypatch):
    import httpx
    from contextlib import contextmanager

    c = login(client)
    stranger = login(client, name="陌生客户")
    intake = submit(client, c)
    assert client.post(f'{P}/intakes/{intake["id"]}/analyze/stream').status_code == 401
    assert client.post(f'{P}/intakes/{intake["id"]}/analyze/stream', headers=stranger).status_code == 404

    resp = client.post(f'{P}/intakes/{intake["id"]}/analyze/stream', headers=c)
    assert resp.status_code == 200
    assert "text/event-stream" in resp.headers["content-type"]
    events = _parse_sse(resp.text)
    names = [name for name, _ in events]
    assert "delta" in names and "result" in names and names[-1] == "done"
    result_payload = next(data for name, data in events if name == "result")
    assert result_payload["status"] == "completed"
    assert result_payload["meta_json"]["streamed"] is True

    # Cached replay does not re-run provider
    cached_resp = client.post(f'{P}/intakes/{intake["id"]}/analyze/stream', headers=c)
    cached_events = _parse_sse(cached_resp.text)
    assert cached_events[0] == ("stage", {"stage": "cached", "provider": "openai"})
    assert next(d for n, d in cached_events if n == "result")["id"] == result_payload["id"]

    # Real OpenAI SSE chunk parsing + usage + confidence calibration
    full_json = json.dumps({
        **extract_project_facts("客户明天上午来店里聊聊，具体需求还没说。"),
        "confidence": 0.95,
    }, ensure_ascii=False)
    half = len(full_json) // 2
    sse_lines = [
        "data: " + json.dumps({"choices": [{"delta": {"content": full_json[:half]}, "finish_reason": None}]}),
        "data: " + json.dumps({"choices": [{"delta": {"content": full_json[half:]}, "finish_reason": "stop"}]}),
        "data: " + json.dumps({"choices": [], "usage": {"prompt_tokens": 200, "completion_tokens": 100, "total_tokens": 300}}),
        "data: [DONE]",
    ]

    class FakeStreamResp:
        status_code = 200
        headers = {}

        def raise_for_status(self):
            return None

        def iter_lines(self):
            return iter(sse_lines)

    @contextmanager
    def fake_stream(method, url, **kwargs):
        assert kwargs["json"]["stream"] is True
        yield FakeStreamResp()

    monkeypatch.setattr("app.services.agent.httpx.stream", fake_stream)
    monkeypatch.setattr(settings, "ai_provider", "openai")
    monkeypatch.setattr(settings, "ai_model", "stream-test-model")
    intake2 = client.post(
        P + "/intakes",
        headers=c,
        json={"customer_name": "测试客户", "text": "客户明天上午来店里聊聊，具体需求还没说。", "processing_consent": True},
    ).json()
    resp2 = client.post(f'{P}/intakes/{intake2["id"]}/analyze/stream', headers=c)
    events2 = _parse_sse(resp2.text)
    deltas = [d["delta"] for n, d in events2 if n == "delta"]
    assert "".join(deltas) == full_json
    res2 = next(d for n, d in events2 if n == "result")
    assert res2["status"] == "completed"
    assert res2["result_json"]["confidence"] <= 0.3
    assert res2["meta_json"]["streamed"] is True
    assert res2["meta_json"]["total_tokens"] == 300


def test_public_demo_mode_sandbox_isolation_and_quotas(client, monkeypatch):
    # Disabled by default
    assert client.post(P + "/auth/demo-login", json={"name": "面试官", "role": "customer"}).status_code == 403

    monkeypatch.setattr(settings, "app_env", "production")
    monkeypatch.setattr(settings, "demo_mode", True)
    monkeypatch.setattr(settings, "demo_max_analyses_per_day", 1)
    monkeypatch.setattr(settings, "demo_rate_limit_per_minute", 20)

    health_resp = client.get("/healthz").json()
    assert health_resp["demo_mode"] is True
    assert health_resp["staff_auth"] == "demo"
    assert health_resp["demo_daily_limit"] == 1
    assert client.post(P + "/auth/mock-login", json={}).status_code == 404

    # Visitor A creates sandbox as customer and joins same sandbox as company_admin
    vis_a_cust = client.post(P + "/auth/demo-login", json={"name": "面试官A", "role": "customer"})
    assert vis_a_cust.status_code == 200, vis_a_cust.text
    sandbox_a = vis_a_cust.json()["sandbox_id"]
    assert sandbox_a.startswith("demo-")
    headers_a_cust = {"Authorization": "Bearer " + vis_a_cust.json()["access_token"]}

    # Rejects joining non-demo org
    assert client.post(P + "/auth/demo-login", json={"name": "越权", "role": "company_admin", "sandbox_id": "default"}).status_code == 403

    vis_a_admin = client.post(P + "/auth/demo-login", json={"name": "面试官A", "role": "company_admin", "sandbox_id": sandbox_a})
    assert vis_a_admin.status_code == 200
    headers_a_admin = {"Authorization": "Bearer " + vis_a_admin.json()["access_token"]}

    # Visitor B gets separate isolated sandbox
    vis_b_admin = client.post(P + "/auth/demo-login", json={"name": "面试官B", "role": "company_admin"})
    assert vis_b_admin.status_code == 200
    assert vis_b_admin.json()["sandbox_id"] != sandbox_a
    headers_b_admin = {"Authorization": "Bearer " + vis_b_admin.json()["access_token"]}

    intake_a = submit(client, headers_a_cust)
    assert len(client.get(P + "/leads", headers=headers_a_admin).json()) == 1
    assert client.get(P + "/leads", headers=headers_b_admin).json() == []
    assert client.get(f'{P}/leads/{intake_a["lead_id"]}', headers=headers_b_admin).status_code == 404

    # First analysis consumes daily quota=1; cached replay still allowed; second new intake hits 429
    first_run = client.post(f'{P}/intakes/{intake_a["id"]}/analyze', headers=headers_a_cust)
    assert first_run.status_code == 200 and first_run.json()["status"] == "completed"
    cached_run = client.post(f'{P}/intakes/{intake_a["id"]}/analyze', headers=headers_a_cust)
    assert cached_run.status_code == 200 and cached_run.json()["id"] == first_run.json()["id"]

    intake_a2 = submit(client, headers_a_cust)
    assert client.post(f'{P}/intakes/{intake_a2["id"]}/analyze', headers=headers_a_cust).status_code == 429
    assert client.post(f'{P}/intakes/{intake_a2["id"]}/analyze/stream', headers=headers_a_cust).status_code == 429

    # Rate limit check on demo-login
    monkeypatch.setattr(settings, "demo_rate_limit_per_minute", 1)
    assert client.post(P + "/auth/demo-login", json={"name": "限流测试", "role": "customer"}).status_code == 429


def test_tool_executor_four_failure_categories_and_catalog(client):
    from app.security import CurrentUser
    from app.services.tools import ToolExecutor

    c1, staff, intake1, _, p1 = project(client)
    c2 = login(client, name="另一客户B")
    intake2 = submit(client, c2)

    catalog = client.get(P + "/agent/tools", headers=staff)
    assert catalog.status_code == 200
    tools_by_name = {t["name"]: t for t in catalog.json()}
    assert tools_by_name["query_project_history"]["mode"] == "read"
    assert tools_by_name["query_project_history"]["requires_approval"] is False
    assert tools_by_name["lookup_renovation_standard"]["mode"] == "read"
    assert tools_by_name["propose_approval_action"]["mode"] == "write_proposal"
    assert tools_by_name["propose_approval_action"]["requires_approval"] is True
    from app.services.tools import get_openai_tool_schemas
    openai_tools = {t["function"]["name"]: t["function"]["parameters"] for t in get_openai_tool_schemas()}
    propose_props = openai_tools["propose_approval_action"]["properties"]
    assert "title" in propose_props and "title" not in propose_props["title"]

    with SessionLocal() as db:
        u1 = db.get(m.User, db.get(m.Lead, intake1["lead_id"]).customer_user_id)
        u2 = db.get(m.User, db.get(m.Lead, intake2["lead_id"]).customer_user_id)
        in1 = db.get(m.Intake, intake1["id"])
        ex = ToolExecutor(db, CurrentUser(u1.id, u1.organization_id, u1.name, u1.role), in1)

        # 1. Missing required fields
        r_missing_1 = ex.execute("lookup_renovation_standard", {})
        assert r_missing_1["ok"] is False and r_missing_1["error_code"] == "validation_error"
        r_missing_2 = ex.execute("propose_approval_action", {"action_type": "task", "title": "缺幂等键"})
        assert r_missing_2["ok"] is False and r_missing_2["error_code"] == "validation_error"

        # 2. Wrong types / unknown fields / invalid JSON
        r_type_1 = ex.execute("lookup_renovation_standard", {"topic": 12345})
        assert r_type_1["ok"] is False and r_type_1["error_code"] == "validation_error"
        r_type_2 = ex.execute("propose_approval_action", {
            "action_type": "delete_project", "idempotency_key": "k-bad", "title": "非法动作",
        })
        assert r_type_2["ok"] is False and r_type_2["error_code"] == "validation_error"
        r_extra = ex.execute("propose_approval_action", {
            "action_type": "task", "idempotency_key": "k-extra", "title": "带多余字段", "force_approve": True,
        })
        assert r_extra["ok"] is False and r_extra["error_code"] == "validation_error"
        r_json = ex.execute("lookup_renovation_standard", "{not-json")
        assert r_json["ok"] is False and r_json["error_code"] == "invalid_json"

        # 3. Duplicate execution / idempotency protection
        first_prop = ex.execute("propose_approval_action", {
            "action_type": "task", "idempotency_key": "dup-key-1", "title": "核对防水闭水验收",
        })
        dup_by_key = ex.execute("propose_approval_action", {
            "action_type": "task", "idempotency_key": "dup-key-1", "title": "核对防水闭水验收",
        })
        dup_by_title = ex.execute("propose_approval_action", {
            "action_type": "task", "idempotency_key": "dup-key-2", "title": "核对防水闭水验收",
        })
        assert first_prop["ok"] is True and first_prop["deduplicated"] is False
        assert dup_by_key["ok"] is True and dup_by_key["deduplicated"] is True
        assert dup_by_title["ok"] is True and dup_by_title["deduplicated"] is True
        assert len(ex.pending_tasks) == 1

        # 4. Unauthorized access (cross-customer & cross-tenant)
        r_cross_cust = ex.execute("query_project_history", {"lead_id": intake2["lead_id"]})
        assert r_cross_cust["ok"] is False and r_cross_cust["error_code"] == "unauthorized_or_not_found"

        db.add(m.Organization(id="other-org", name="Other"))
        db.flush()
        other_admin = m.User(organization_id="other-org", name="OtherAdmin", role="company_admin")
        db.add(other_admin)
        db.flush()
        ex_other = ToolExecutor(db, CurrentUser(other_admin.id, other_admin.organization_id, other_admin.name, other_admin.role), in1)
        r_cross_tenant = ex_other.execute("query_project_history", {"project_id": p1["id"]})
        assert r_cross_tenant["ok"] is False and r_cross_tenant["error_code"] == "unauthorized_or_not_found"
        db.commit()

        # Verify valid read-only lookup works
        r_std = ex.execute("lookup_renovation_standard", {"topic": "防水"})
        assert r_std["ok"] is True and any("防水" in item["trade"] for item in r_std["matches"])


def test_openai_function_calling_loop_and_approval_handoff(client, monkeypatch):
    import httpx

    c, staff = login(client), login(client, "company_admin", "审批经理")
    intake = submit(client, c)
    proj = client.post(
        f'{P}/leads/{intake["lead_id"]}/convert-project',
        headers=staff,
        json={"name": "工具审批测试项目"},
    ).json()

    # Add a follow-up intake on the project and run OpenAI Function Calling
    intake2 = client.post(
        P + "/intakes",
        headers=c,
        json={
            "project_id": proj["id"],
            "customer_name": "林女士",
            "text": "厨房台面决定从石英石升级为岩板，请评估风险和工期。",
            "processing_consent": True,
        },
    ).json()

    round_payloads = []

    def tool_loop_post(url, **kwargs):
        round_payloads.append(kwargs["json"])
        req = httpx.Request("POST", url)
        if len(round_payloads) == 1:
            assert kwargs["json"]["tool_choice"] == "auto"
            assert len(kwargs["json"]["tools"]) == 4
            return httpx.Response(200, request=req, json={
                "choices": [{
                    "finish_reason": "tool_calls",
                    "message": {
                        "role": "assistant",
                        "content": "",
                        "tool_calls": [
                            {
                                "id": "call_1",
                                "type": "function",
                                "function": {"name": "lookup_renovation_standard", "arguments": json.dumps({"topic": "岩板台面"}, ensure_ascii=False)},
                            },
                            {
                                "id": "call_2",
                                "type": "function",
                                "function": {"name": "query_project_history", "arguments": "{}"},
                            },
                            {
                                "id": "call_3",
                                "type": "function",
                                "function": {
                                    "name": "propose_approval_action",
                                    "arguments": json.dumps({
                                        "action_type": "task",
                                        "idempotency_key": "rock-slab-check",
                                        "title": "现场复核岩板承重与开孔尺寸",
                                        "owner_role": "设计师",
                                    }, ensure_ascii=False),
                                },
                            },
                            {
                                "id": "call_4",
                                "type": "function",
                                "function": {
                                    "name": "propose_approval_action",
                                    "arguments": json.dumps({
                                        "action_type": "task",
                                        "idempotency_key": "rock-slab-check",
                                        "title": "现场复核岩板承重与开孔尺寸",
                                        "owner_role": "设计师",
                                    }, ensure_ascii=False),
                                },
                            },
                            {
                                "id": "call_5",
                                "type": "function",
                                "function": {
                                    "name": "propose_approval_action",
                                    "arguments": json.dumps({
                                        "action_type": "change_request",
                                        "idempotency_key": "rock-slab-change",
                                        "title": "厨房台面升级为岩板",
                                        "description": "原石英石台面替换为岩板",
                                        "impact": "费用与7-12天加工工期影响待人工核对",
                                    }, ensure_ascii=False),
                                },
                            },
                        ],
                    },
                }],
                "usage": {"prompt_tokens": 500, "completion_tokens": 120, "total_tokens": 620},
            })
        # Round 2 receives tool results and returns final AnalysisResult JSON
        tool_msgs = [msg for msg in kwargs["json"]["messages"] if msg.get("role") == "tool"]
        assert len(tool_msgs) == 5
        assert "岩板" in tool_msgs[0]["content"]
        assert '"deduplicated": true' in tool_msgs[3]["content"]
        final_analysis = {
            "summary": "客户提出将厨房台面从石英石升级为岩板，需复核柜体承重并确认加工周期与报价。",
            "lead_profile": {},
            "requirements": ["厨房台面升级为岩板"],
            "decisions": [],
            "tasks": [],
            "risks": [{"description": "岩板脆性高，需确认柜体垫板支撑与开孔工艺", "severity": "high"}],
            "questions": ["请确认岩板品牌、厚度与报价调整"],
            "changes": [],
            "confidence": 0.65,
            "requires_human_review": True,
        }
        return httpx.Response(200, request=req, json={
            "choices": [{"finish_reason": "stop", "message": {"role": "assistant", "content": json.dumps(final_analysis, ensure_ascii=False)}}],
            "usage": {"prompt_tokens": 900, "completion_tokens": 200, "total_tokens": 1100},
        })

    monkeypatch.setattr("app.services.agent.httpx.post", tool_loop_post)
    monkeypatch.setattr(settings, "ai_provider", "openai")
    monkeypatch.setattr(settings, "ai_model", "fc-test-model")
    monkeypatch.setattr(settings, "ai_enable_tools", True)

    run = client.post(f'{P}/intakes/{intake2["id"]}/analyze', headers=c).json()
    assert run["status"] == "completed"
    assert len(round_payloads) == 2
    assert run["meta_json"]["tool_rounds"] == 1
    assert len(run["meta_json"]["tool_calls"]) == 5
    assert run["meta_json"]["total_tokens"] == 1720
    # Proposals merged into AnalysisResult awaiting approval, NOT yet materialized in formal tables!
    assert any(t["title"] == "现场复核岩板承重与开孔尺寸" for t in run["result_json"]["tasks"])
    assert any(ch["title"] == "厨房台面升级为岩板" for ch in run["result_json"]["changes"])
    before = client.get(f'{P}/projects/{proj["id"]}', headers=staff).json()
    assert before["tasks"] == [] and before["changes"] == []

    # After staff approves twice (idempotent), exactly 1 task and 1 draft change are materialized
    for _ in range(2):
        assert client.post(f'{P}/analyses/{run["id"]}/approve', headers=staff, json={}).status_code == 200
    after = client.get(f'{P}/projects/{proj["id"]}', headers=staff).json()
    assert [t["title"] for t in after["tasks"]] == ["现场复核岩板承重与开孔尺寸"]
    assert [ch["title"] for ch in after["changes"]] == ["厨房台面升级为岩板"]
    assert after["changes"][0]["status"] == "draft"


def test_rag_pipeline_citations_hybrid_rerank_and_permission_isolation(client, monkeypatch):
    import httpx
    from app.security import CurrentUser
    from app.services.tools import ToolExecutor

    c1, staff = login(client, name="客户A"), login(client, "company_admin", "管理员")
    c2 = login(client, name="客户B")

    # Seed built-in KB idempotently
    seeded = client.post(P + "/knowledge/seed", headers=staff)
    assert seeded.status_code == 200 and len(seeded.json()) >= 3
    seeded_again = client.post(P + "/knowledge/seed", headers=staff)
    assert len(seeded_again.json()) == len(seeded.json())

    # Staff creates an internal-only document
    internal_doc = client.post(P + "/knowledge/documents", headers=staff, json={
        "title": "内部底价与利润测算表",
        "content": "# 内部成本底线\n岩板进货内部底价密钥 INTERNAL_MARGIN_8848 严禁对外公开。",
        "visibility": "staff_internal",
    })
    assert internal_doc.status_code == 201 and internal_doc.json()["chunk_count"] >= 1

    # Customer A and Customer B upload private assets (auto-indexed into RAG)
    asset_a = client.post(
        P + "/assets", headers=c1, data={"processing_consent": "true"},
        files={"file": ("客户A户型备注.txt", "客厅承重柱私有尺寸 PRIVATE_A_320MM".encode())},
    )
    assert asset_a.status_code == 201
    asset_b = client.post(
        P + "/assets", headers=c2, data={"processing_consent": "true"},
        files={"file": ("客户B私密方案.txt", "主卧隐藏门加密备注 PRIVATE_B_777MM".encode())},
    )
    assert asset_b.status_code == 201

    # Customer A can search shared KB and get explicit [doc p.X] citations
    for mode in ("bm25", "vector", "hybrid"):
        q = client.post(P + "/knowledge/query", headers=c1, json={
            "query": "卫生间防水闭水试验要做多少小时",
            "mode": mode,
            "use_rerank": True,
            "top_k": 3,
        })
        assert q.status_code == 200, q.text
        data = q.json()
        assert data["hits"] and "48" in data["hits"][0]["content"]
        assert data["citations"] and "p." in data["citations"][0]["citation"]
        assert data["citations"][0]["citation"] in data["answer"]

    # Permission isolation: Customer A sees own asset, NEVER sees Customer B or staff_internal
    q_own = client.post(P + "/knowledge/query", headers=c1, json={"query": "PRIVATE_A_320MM", "mode": "hybrid"})
    assert any("PRIVATE_A_320MM" in h["content"] for h in q_own.json()["hits"])

    q_b_from_a = client.post(P + "/knowledge/query", headers=c1, json={"query": "PRIVATE_B_777MM", "mode": "hybrid"})
    assert not any("PRIVATE_B_777MM" in h["content"] for h in q_b_from_a.json()["hits"])

    q_internal_from_a = client.post(P + "/knowledge/query", headers=c1, json={"query": "INTERNAL_MARGIN_8848", "mode": "hybrid"})
    assert not any("INTERNAL_MARGIN_8848" in h["content"] for h in q_internal_from_a.json()["hits"])

    # Staff CAN query internal doc
    q_internal_staff = client.post(P + "/knowledge/query", headers=staff, json={"query": "INTERNAL_MARGIN_8848", "mode": "hybrid"})
    assert any("INTERNAL_MARGIN_8848" in h["content"] for h in q_internal_staff.json()["hits"])

    # Cross-tenant isolation: another org sees zero docs from default org
    with SessionLocal() as db:
        db.add(m.Organization(id="org-rag-other", name="OtherOrg"))
        db.flush()
        other_admin = m.User(organization_id="org-rag-other", name="Other", role="company_admin")
        db.add(other_admin)
        db.commit()
        other_headers = {"Authorization": "Bearer " + create_token(other_admin)}
    assert client.get(P + "/knowledge/documents", headers=other_headers).json() == []
    q_other = client.post(P + "/knowledge/query", headers=other_headers, json={"query": "闭水试验"})
    assert q_other.json()["hits"] == []

    # OpenAI-compatible /embeddings wire format check
    embed_calls = []

    def fake_embed_post(url, **kwargs):
        embed_calls.append((url, kwargs["json"]))
        vecs = [{"index": i, "embedding": [0.1] * 8} for i, _ in enumerate(kwargs["json"]["input"])]
        return httpx.Response(200, request=httpx.Request("POST", url), json={"data": vecs})

    monkeypatch.setattr("app.services.rag.httpx.post", fake_embed_post)
    monkeypatch.setattr(settings, "ai_embedding_provider", "openai")
    monkeypatch.setattr(settings, "ai_embedding_base_url", "http://localhost:12345/v1")
    monkeypatch.setattr(settings, "ai_embedding_model", "nomic-embed-test")
    monkeypatch.setattr(settings, "ai_embedding_dim", 64)
    q_oai = client.post(P + "/knowledge/query", headers=staff, json={"query": "防水验收", "mode": "vector"})
    assert q_oai.status_code == 200
    assert embed_calls and embed_calls[0][0].endswith("/v1/embeddings")
    assert embed_calls[0][1]["model"] == "nomic-embed-test"

    # Function calling tool search_knowledge_base returns cited excerpts
    monkeypatch.setattr(settings, "ai_embedding_provider", "hash")
    intake_a = submit(client, c1, assets=[asset_a.json()["id"]])
    with SessionLocal() as db:
        in_row = db.get(m.Intake, intake_a["id"])
        u_row = db.get(m.User, db.get(m.Lead, intake_a["lead_id"]).customer_user_id)
        ex = ToolExecutor(db, CurrentUser(u_row.id, u_row.organization_id, u_row.name, u_row.role), in_row)
        t_res = ex.execute("search_knowledge_base", {"query": "闭水试验", "top_k": 2})
        assert t_res["ok"] is True and t_res["hits"] and "p." in t_res["hits"][0]["citation"]

    # Deleting customer A's data removes their private knowledge docs & chunks cleanly
    assert client.delete(P + "/me/data", headers=c1).status_code == 204
    q_after_del = client.post(P + "/knowledge/query", headers=staff, json={"query": "PRIVATE_A_320MM", "mode": "bm25"})
    assert not any("PRIVATE_A_320MM" in h["content"] for h in q_after_del.json()["hits"])

    # Staff uploads a real Markdown file into KB, queries it, then deletes it (customer forbidden)
    up_doc = client.post(
        P + "/knowledge/documents/upload",
        headers=staff,
        data={"visibility": "org_shared", "title": "深圳交付验收补充手册"},
        files={"file": ("handover.md", "# 竣工验收\n空气质量检测须在通风 7 天后进行，甲醛限值 0.08mg/m3。".encode())},
    )
    assert up_doc.status_code == 201, up_doc.text
    doc_id = up_doc.json()["id"]
    assert client.post(
        P + "/knowledge/documents/upload",
        headers=c2,
        data={"visibility": "org_shared"},
        files={"file": ("denied.md", b"# test")},
    ).status_code == 403
    assert client.post(
        P + "/knowledge/documents/upload",
        headers=staff,
        data={"visibility": "org_shared"},
        files={"file": ("bad.png", b"not-supported")},
    ).status_code == 415
    q_up = client.post(P + "/knowledge/query", headers=c2, json={"query": "竣工验收甲醛限值", "mode": "hybrid"})
    assert any("0.08mg/m3" in h["content"] for h in q_up.json()["hits"])
    # Multi-turn follow-up query enriches short prompt with previous user turn
    q_followup = client.post(P + "/knowledge/query", headers=c2, json={
        "query": "那要通风几天？",
        "mode": "hybrid",
        "history": [
            {"role": "user", "content": "竣工验收甲醛限值是多少？"},
            {"role": "assistant", "content": "限值为 0.08mg/m3。"},
        ],
    })
    assert q_followup.status_code == 200, q_followup.text
    fu_data = q_followup.json()
    assert fu_data["query"] == "那要通风几天？"
    assert "甲醛限值" in fu_data["retrieval_query"]
    assert any("7 天" in h["content"] for h in fu_data["hits"])
    assert fu_data["steps"] and fu_data["steps"][0]["kind"] == "prepare"

    # SSE stream endpoint emits live step + tool_call + result frames with real Function Calling provider
    class ToolChatProvider:
        def __init__(self):
            self.calls = 0

        def _request_message(self, messages, **kwargs):
            from app.services.agent import CallMetrics
            self.calls += 1
            if self.calls == 1:
                return {
                    "role": "assistant",
                    "content": "",
                    "tool_calls": [
                        {
                            "id": "call_kb_1",
                            "type": "function",
                            "function": {
                                "name": "search_knowledge_base",
                                "arguments": '{"query": "防水闭水试验", "top_k": 2}',
                            },
                        },
                        {
                            "id": "call_std_1",
                            "type": "function",
                            "function": {
                                "name": "lookup_renovation_standard",
                                "arguments": '{"topic": "防水"}',
                            },
                        },
                    ],
                }, CallMetrics(provider="openai", model="tool-test", prompt_tokens=120, completion_tokens=30, total_tokens=150)
            return {
                "role": "assistant",
                "content": "闭水试验需满 48 小时 [01-施工工艺与验收规范 p.3]，标准周期约 3–4 天。",
            }, CallMetrics(provider="openai", model="tool-test", prompt_tokens=240, completion_tokens=60, total_tokens=300)

    from app.main import app as fastapi_app
    from app.services.agent import get_provider as dep_get_provider
    tool_provider = ToolChatProvider()
    fastapi_app.dependency_overrides[dep_get_provider] = lambda: tool_provider
    try:
        r_stream = client.post(
            P + "/knowledge/query/stream",
            headers={**staff, "X-Trace-Id": "tr-kb-tool-stream"},
            json={"query": "防水闭水做多久？标准工期几天？", "mode": "hybrid", "use_tools": True},
        )
        assert r_stream.status_code == 200, r_stream.text
        assert r_stream.headers["X-Trace-Id"] == "tr-kb-tool-stream"
        body_text = r_stream.text
        assert "event: step" in body_text and "event: result" in body_text and "event: done" in body_text
        # Parse final result frame
        result_lines = [
            line[len("data: "):]
            for block in body_text.split("\n\n")
            if block.startswith("event: result")
            for line in block.splitlines()
            if line.startswith("data: ")
        ]
        assert result_lines
        s_data = json.loads(result_lines[0])
        assert [t["name"] for t in s_data["tool_calls"]] == ["search_knowledge_base", "lookup_renovation_standard"]
        assert any(st["kind"] == "tool_call" and st["tool_name"] == "search_knowledge_base" for st in s_data["steps"])
        assert s_data["usage"]["total_tokens"] == 450
        assert s_data["trace_id"] == "tr-kb-tool-stream"
        assert s_data.get("session_id")
        sess_id = s_data["session_id"]

        # Verify persisted session list, detail, token aggregation in observability, and trace detail
        sessions_r = client.get(P + "/knowledge/sessions", headers=staff)
        assert sessions_r.status_code == 200
        assert any(item["id"] == sess_id and item["total_tokens"] == 450 and item["total_tool_calls"] == 2 for item in sessions_r.json())

        detail_r = client.get(f"{P}/knowledge/sessions/{sess_id}", headers=staff)
        assert detail_r.status_code == 200
        assert len(detail_r.json()["messages"]) == 2
        assert detail_r.json()["messages"][1]["total_tokens"] == 450
        assert len(detail_r.json()["messages"][1]["tool_calls"]) == 2

        # Another non-admin user cannot read or delete this session
        assert client.get(f"{P}/knowledge/sessions/{sess_id}", headers=c2).status_code == 403
        assert client.delete(f"{P}/knowledge/sessions/{sess_id}", headers=c2).status_code == 403

        # Observability summary and trace detail include RAG token usage and rag_messages
        obs_r = client.get(P + "/observability/summary?days=7", headers=staff)
        assert obs_r.status_code == 200
        assert obs_r.json()["total_tokens"] >= 450
        assert obs_r.json()["rag_chat_runs_count"] >= 1

        tr_r = client.get(f"{P}/observability/traces/tr-kb-tool-stream", headers=staff)
        assert tr_r.status_code == 200
        assert tr_r.json()["rag_messages"] and tr_r.json()["rag_messages"][0]["total_tokens"] == 450

        # Delete session cleanly
        assert client.delete(f"{P}/knowledge/sessions/{sess_id}", headers=staff).status_code == 204
        assert client.get(f"{P}/knowledge/sessions/{sess_id}", headers=staff).status_code == 404
    finally:
        fastapi_app.dependency_overrides.pop(dep_get_provider, None)

    assert client.delete(f"{P}/knowledge/documents/{doc_id}", headers=staff).status_code == 204
    q_up_after = client.post(P + "/knowledge/query", headers=staff, json={"query": "0.08mg/m3", "mode": "bm25"})
    assert not any("0.08mg/m3" in h["content"] for h in q_up_after.json()["hits"])


def test_multi_role_directory_and_profile_rbac(client):
    from app.security import create_token

    with SessionLocal() as db:
        admin_u = m.User(
            organization_id="default",
            name="星辰总控",
            real_name="周明远",
            job_title="工作室总负责人",
            phone="138-0013-8801",
            email="zhou.my@renoflow.studio",
            role="company_admin",
        )
        pm_u = m.User(
            organization_id="default",
            name="筑匠工长",
            real_name="陈志强",
            job_title="高级工程项目经理",
            phone="139-2210-6602",
            email="chen.zq@renoflow.studio",
            role="project_manager",
        )
        des_u = m.User(
            organization_id="default",
            name="蓝图主案",
            real_name="林知微",
            job_title="首席空间设计师",
            phone="137-8820-4403",
            email="lin.zw@renoflow.studio",
            role="designer",
        )
        staff_u = m.User(
            organization_id="default",
            name="暖居顾问",
            real_name="苏婉晴",
            job_title="客户成功顾问",
            phone="136-5510-2204",
            email="su.wq@renoflow.studio",
            role="staff",
        )
        cust1_u = m.User(
            organization_id="default",
            name="南山业主林女士",
            real_name="林晓琳",
            job_title="业主",
            phone="135-1100-9901",
            email="lin.xl@example.com",
            role="customer",
        )
        cust2_u = m.User(
            organization_id="default",
            name="福田业主张先生",
            real_name="张伟峰",
            job_title="业主",
            phone="135-1100-9902",
            email="zhang.wf@example.com",
            role="customer",
        )
        db.add_all([admin_u, pm_u, des_u, staff_u, cust1_u, cust2_u])
        db.flush()
        db.add(m.AuditEvent(
            organization_id="default",
            actor_user_id=pm_u.id,
            action="update_task",
            entity_type="tasks",
            entity_id="task-rbac-1",
            detail_json={"status": "done", "trace_id": "tr-pm-audit-1"},
        ))
        db.commit()
        admin_h = {"Authorization": "Bearer " + create_token(admin_u)}
        pm_h = {"Authorization": "Bearer " + create_token(pm_u)}
        des_h = {"Authorization": "Bearer " + create_token(des_u)}
        staff_h = {"Authorization": "Bearer " + create_token(staff_u)}
        cust1_h = {"Authorization": "Bearer " + create_token(cust1_u)}
        ids = {
            "admin": admin_u.id,
            "pm": pm_u.id,
            "des": des_u.id,
            "staff": staff_u.id,
            "cust1": cust1_u.id,
            "cust2": cust2_u.id,
        }

    # 1. Admin sees full real_name, full contact, and audit logs of PM
    r_admin = client.get(f"{P}/users/{ids['pm']}/profile", headers=admin_h)
    assert r_admin.status_code == 200
    d_admin = r_admin.json()
    assert d_admin["real_name"] == "陈志强"
    assert d_admin["phone"] == "139-2210-6602"
    assert d_admin["access_scope"]["can_view_audit_logs"] is True
    assert any(a["trace_id"] == "tr-pm-audit-1" for a in d_admin["recent_audits"])

    # 2. PM sees designer real_name + full contact + audits, but CANNOT view admin audits or manage /staff
    r_pm_des = client.get(f"{P}/users/{ids['des']}/profile", headers=pm_h)
    assert r_pm_des.status_code == 200
    assert r_pm_des.json()["real_name"] == "林知微"
    assert r_pm_des.json()["phone"] == "137-8820-4403"
    assert r_pm_des.json()["access_scope"]["can_view_audit_logs"] is True
    r_pm_admin = client.get(f"{P}/users/{ids['admin']}/profile", headers=pm_h)
    assert r_pm_admin.status_code == 200
    assert r_pm_admin.json()["access_scope"]["can_view_audit_logs"] is False
    assert r_pm_admin.json()["recent_audits"] == []
    assert client.get(f"{P}/staff", headers=pm_h).status_code == 403

    # 3. Designer sees real_name, ONLY masked phone/email, NO other-user audit logs
    r_des = client.get(f"{P}/users/{ids['pm']}/profile", headers=des_h)
    assert r_des.status_code == 200
    assert r_des.json()["real_name"] == "陈志强"
    assert r_des.json()["phone"] == "139****6602"
    assert r_des.json()["email"] == "ch***@renoflow.studio"
    assert r_des.json()["access_scope"]["can_view_audit_logs"] is False
    assert r_des.json()["recent_audits"] == []

    # 4. Staff cannot see others' real_name, gets masked contact, NO others' audits
    r_staff = client.get(f"{P}/users/{ids['pm']}/profile", headers=staff_h)
    assert r_staff.status_code == 200
    assert r_staff.json()["real_name"] is None
    assert r_staff.json()["phone"] == "139****6602"
    assert r_staff.json()["recent_audits"] == []

    # 5. Customer NEVER sees staff real_name or contact or audits, and gets 403 on other customer
    r_cust_pm = client.get(f"{P}/users/{ids['pm']}/profile", headers=cust1_h)
    assert r_cust_pm.status_code == 200
    assert r_cust_pm.json()["real_name"] is None
    assert r_cust_pm.json()["phone"] is None
    assert r_cust_pm.json()["email"] is None
    assert r_cust_pm.json()["access_scope"]["contact_access"] == "hidden"
    assert r_cust_pm.json()["recent_audits"] == []
    assert client.get(f"{P}/users/{ids['cust2']}/profile", headers=cust1_h).status_code == 403

    # 6. Directory listing & RAG mentioned_users obey viewer RBAC
    cust_dir = client.get(f"{P}/directory", headers=cust1_h).json()
    assert all(u["id"] != ids["cust2"] for u in cust_dir)
    assert all(u["real_name"] is None for u in cust_dir if u["id"] != ids["cust1"])
    q_role = client.post(f"{P}/knowledge/query", headers=admin_h, json={"query": "项目经理和管理员怎么分工？"})
    assert q_role.status_code == 200
    m_users = q_role.json().get("mentioned_users", [])
    assert any(u["name"] == "筑匠工长" and u["real_name"] == "陈志强" for u in m_users)


def test_trace_id_propagation_stage_timings_and_sse(client):
    c = login(client)
    staff = login(client, "company_admin", "观测管理员")

    # 1. Auto-generated X-Trace-Id and sanitization of unsafe values
    r_auto = client.get("/healthz")
    assert r_auto.status_code == 200
    assert r_auto.headers["X-Trace-Id"].startswith("tr-")

    r_unsafe = client.get("/healthz", headers={"X-Trace-Id": "../../bad header!"})
    assert r_unsafe.status_code == 200
    assert r_unsafe.headers["X-Trace-Id"].startswith("tr-")

    # 2. Explicit valid X-Trace-Id propagates to sync analyze, AnalysisRun.meta_json & AuditEvent
    intake = submit(client, c)
    sync_tid = "tr-sync-check-001"
    r_sync = client.post(
        f'{P}/intakes/{intake["id"]}/analyze',
        headers={**c, "X-Trace-Id": sync_tid},
    )
    assert r_sync.status_code == 200
    assert r_sync.headers["X-Trace-Id"] == sync_tid
    meta = r_sync.json()["meta_json"]
    assert meta["trace_id"] == sync_tid
    assert meta["error_category"] is None
    timings = meta["stage_timings_ms"]
    for key in ("prepare_ms", "llm_ms", "tool_ms", "validate_ms", "total_ms"):
        assert key in timings and isinstance(timings[key], int) and timings[key] >= 0

    audits = client.get(P + "/audit-events", headers=staff).json()
    assert any(a["trace_id"] == sync_tid and a["action"] == "extract_project_facts" for a in audits)

    # 3. Explicit valid X-Trace-Id propagates through SSE streaming endpoint
    intake2 = submit(client, c)
    sse_tid = "tr-sse-check-002"
    r_sse = client.post(
        f'{P}/intakes/{intake2["id"]}/analyze/stream',
        headers={**c, "X-Trace-Id": sse_tid},
    )
    assert r_sse.status_code == 200
    assert r_sse.headers["X-Trace-Id"] == sse_tid
    frames = _parse_sse(r_sse.text)
    done_frame = next(data for ev, data in frames if ev == "done")
    result_frame = next(data for ev, data in frames if ev == "result")
    assert done_frame["trace_id"] == sse_tid
    assert result_frame["meta_json"]["trace_id"] == sse_tid
    assert "total_ms" in result_frame["meta_json"]["stage_timings_ms"]

    tr_detail = client.get(f"{P}/observability/traces/{sse_tid}", headers=staff)
    assert tr_detail.status_code == 200
    body = tr_detail.json()
    assert body["trace_id"] == sse_tid
    assert len(body["analyses"]) == 1
    assert any(ev["action"] == "extract_project_facts" for ev in body["events"])


def test_error_category_classification_and_observability_apis(client, monkeypatch):
    import httpx
    from app.tracing import classify_error

    # Unit checks for error taxonomy
    assert classify_error(httpx.ReadTimeout("read timed out")) == "timeout"
    req = httpx.Request("POST", "http://example.test/v1/chat/completions")
    assert classify_error(httpx.HTTPStatusError("429", request=req, response=httpx.Response(429, request=req))) == "rate_limit"
    assert classify_error(httpx.HTTPStatusError("401", request=req, response=httpx.Response(401, request=req))) == "upstream_auth"
    assert classify_error(httpx.HTTPStatusError("503", request=req, response=httpx.Response(503, request=req))) == "upstream_5xx"
    assert classify_error(ValueError("模型输出被截断（finish_reason=length）")) == "output_truncated"
    assert classify_error(ValueError("JSON 字段缺失")) == "schema_validation"

    c = login(client)
    staff = login(client, "company_admin", "可观测管理员")
    # One successful run
    intake_ok = submit(client, c)
    ok_tid = "tr-obs-ok-001"
    assert client.post(f'{P}/intakes/{intake_ok["id"]}/analyze', headers={**c, "X-Trace-Id": ok_tid}).status_code == 200

    # One failed run degraded to needs_review with timeout error_category
    intake_fail = submit(client, c)
    monkeypatch.setattr(settings, "ai_provider", "openai")
    monkeypatch.setattr(settings, "ai_base_url", "http://mock-obs.local/v1")
    monkeypatch.setattr(settings, "ai_model", "test-obs-model")
    monkeypatch.setattr(settings, "ai_max_retries", 0)
    monkeypatch.setattr(settings, "ai_enable_tools", False)

    def fake_timeout(*args, **kwargs):
        raise httpx.ReadTimeout("upstream timed out")

    monkeypatch.setattr(httpx, "post", fake_timeout)
    fail_tid = "tr-obs-timeout-002"
    r_fail = client.post(f'{P}/intakes/{intake_fail["id"]}/analyze', headers={**c, "X-Trace-Id": fail_tid})
    assert r_fail.status_code == 200
    assert r_fail.json()["status"] == "needs_review"
    assert r_fail.json()["meta_json"]["error_category"] == "timeout"
    assert r_fail.json()["meta_json"]["trace_id"] == fail_tid

    # Customer cannot access observability endpoints
    assert client.get(P + "/observability/summary", headers=c).status_code == 403
    assert client.get(f"{P}/observability/traces/{fail_tid}", headers=c).status_code == 403

    # Staff summary aggregates metrics and error breakdown accurately
    summary = client.get(P + "/observability/summary?days=7", headers=staff)
    assert summary.status_code == 200
    s_data = summary.json()
    assert s_data["total_runs"] >= 2
    assert s_data["needs_review_runs"] >= 1
    assert s_data["error_breakdown"].get("timeout", 0) >= 1
    assert 0.0 <= s_data["completion_rate"] <= 1.0
    assert set(s_data["latency_ms"].keys()) == {"avg", "p50", "p95", "max"}
    assert any(item["trace_id"] == fail_tid and item["error_category"] == "timeout" for item in s_data["recent_traces"])

    # Trace detail lookup + 404 on unknown + tenant isolation
    detail = client.get(f"{P}/observability/traces/{fail_tid}", headers=staff)
    assert detail.status_code == 200
    assert detail.json()["analyses"][0]["meta_json"]["error_category"] == "timeout"
    assert client.get(f"{P}/observability/traces/tr-nonexistent-999", headers=staff).status_code == 404

    monkeypatch.setattr(settings, "demo_mode", True)
    demo_staff = client.post(P + "/auth/demo-login", json={"role": "company_admin"}).json()
    demo_headers = {"Authorization": f'Bearer {demo_staff["access_token"]}'}
    assert client.get(f"{P}/observability/traces/{fail_tid}", headers=demo_headers).status_code == 404
    assert client.get(P + "/observability/summary", headers=demo_headers).json()["total_runs"] == 0


def test_rag_rerank_calibration_and_1024_dim_embedding(client, monkeypatch):
    import httpx
    from app.config import settings
    from app.services.rag import _embedding_input, _rerank_candidates, tokenize

    # Stopword filtering removes Chinese structural particles while retaining informative terms
    toks = tokenize("卫生间防水怎么做闭水试验48小时")
    assert "的" not in toks and "怎" not in toks and "么" not in toks
    assert "防水" in toks and "闭水" in toks and "48" in toks

    # Contextual embedding input strips numeric prefix and includes title + section
    ctx_text = _embedding_input("05-厨卫阳台防水细节与防渗漏治理", "门槛石止水墩与管根节点加强", "现浇素混凝土止水坎")
    assert ctx_text.startswith("厨卫阳台防水细节与防渗漏治理｜门槛石止水墩与管根节点加强\n")

    # Calibrated reranker must preserve a #1 BM25 + #1 Vector consensus winner over a noisy secondary hit
    cands = [
        {
            "chunk_id": "winner",
            "document_title": "02-主材选型与变更报价说明",
            "section": "变更审批与超预算处置规则",
            "content": "材料替换或报价超支时 AI 仅生成待人工核对的变更草稿，严禁自动调整合同总价。",
            "bm25_score": 38.0,
            "vector_score": 0.71,
            "rrf_score": 0.032787,
        },
        {
            "chunk_id": "runner_up",
            "document_title": "15-装修合同报价审核与增项避坑清单",
            "section": "甲供主材配合界限与工期违约条款",
            "content": "半包模式或部分自购主材须提前约定配合管理费与总价违约条款。",
            "bm25_score": 28.0,
            "vector_score": 0.62,
            "rrf_score": 0.032258,
        },
    ]
    ranked = _rerank_candidates("半路换贵了主材超预算软件会自动改总价吗", cands)
    assert ranked[0]["chunk_id"] == "winner"

    # Built-in KB seeds all 18 structured documents and supports 1024-dim OpenAI embeddings
    staff = login(client, "company_admin", "管理员")
    seeded = client.post(P + "/knowledge/seed", headers=staff)
    assert seeded.status_code == 200 and len(seeded.json()) >= 18

    def fake_embed_1024(url, **kwargs):
        vecs = [{"index": i, "embedding": [0.05] * 1024} for i, _ in enumerate(kwargs["json"]["input"])]
        return httpx.Response(200, request=httpx.Request("POST", url), json={"data": vecs})

    monkeypatch.setattr("app.services.rag.httpx.post", fake_embed_1024)
    monkeypatch.setattr(settings, "ai_embedding_provider", "openai")
    monkeypatch.setattr(settings, "ai_embedding_base_url", "http://192.168.1.253:12345/v1")
    monkeypatch.setattr(settings, "ai_embedding_model", "text-embedding-bge-m3")
    monkeypatch.setattr(settings, "ai_embedding_dim", 1024)
    q = client.post(P + "/knowledge/query", headers=staff, json={"query": "强弱电间距规范", "mode": "hybrid"})
    assert q.status_code == 200
    assert q.json()["embedding_model"] == "text-embedding-bge-m3"


def test_rag_embedding_upgrade_refreshes_existing_docs_in_place(client, monkeypatch, caplog):
    import httpx
    from app.services import rag as rag_mod

    staff = login(client, "company_admin", "向量升级管理员")

    # 1. Index built-in KB and a custom non-KB document under legacy hash-768 config
    monkeypatch.setattr(settings, "ai_embedding_provider", "hash")
    monkeypatch.setattr(settings, "ai_embedding_dim", 768)

    seeded_768 = client.post(P + "/knowledge/seed", headers=staff)
    assert seeded_768.status_code == 200 and len(seeded_768.json()) >= 18
    kb_ids_before = {d["title"]: d["id"] for d in seeded_768.json()}

    custom_content = "# 专属验收补充\n卫生间门槛石止水墩必须现浇素混凝土止水坎并刷两遍聚合物防水涂膜。"
    custom_resp = client.post(
        P + "/knowledge/documents",
        headers=staff,
        json={"title": "定制项目防水补充说明", "content": custom_content, "visibility": "org_shared"},
    )
    assert custom_resp.status_code == 201
    custom_doc_id = custom_resp.json()["id"]

    with SessionLocal() as db:
        all_chunks_before = list(db.scalars(select(m.KnowledgeChunk)).all())
        assert all_chunks_before
        assert all(c.embedding_dim == 768 and c.embedding_model == "hash-768" for c in all_chunks_before)
        assert all(len(c.embedding_json) == 768 for c in all_chunks_before)
        custom_chunk_ids_before = [
            c.id for c in db.scalars(
                select(m.KnowledgeChunk)
                .where(m.KnowledgeChunk.document_id == custom_doc_id)
                .order_by(m.KnowledgeChunk.chunk_index.asc())
            ).all()
        ]

    # 2. Switch to 1024-dim hash without reindexing -> SQLite cosine degrades to 0.0 and emits warning
    monkeypatch.setattr(settings, "ai_embedding_dim", 1024)
    with caplog.at_level("WARNING", logger="renoflow.rag"):
        stale_q = client.post(
            P + "/knowledge/query",
            headers=staff,
            json={"query": "卫生间防水闭水试验48小时", "mode": "vector", "use_rerank": False},
        )
    assert stale_q.status_code == 200
    assert all(hit["vector_score"] == 0.0 for hit in stale_q.json()["hits"])
    assert any("mismatched embedding dimensions" in rec.message for rec in caplog.records)

    # 3. Re-running seed_builtin_kb() preserves every doc.id and refreshes all built-in KB chunks to 1024-dim
    seeded_1024 = client.post(P + "/knowledge/seed", headers=staff)
    assert seeded_1024.status_code == 200
    kb_ids_after = {d["title"]: d["id"] for d in seeded_1024.json()}
    assert kb_ids_after == kb_ids_before

    with SessionLocal() as db:
        kb_doc_ids = set(kb_ids_before.values())
        kb_chunks_after = list(db.scalars(
            select(m.KnowledgeChunk).where(m.KnowledgeChunk.document_id.in_(kb_doc_ids))
        ).all())
        assert kb_chunks_after
        assert all(
            c.embedding_dim == 1024 and c.embedding_model == "hash-1024" and len(c.embedding_json) == 1024
            for c in kb_chunks_after
        )
        # Non-KB custom document is still stale (768-dim) before reindex_stale_documents()
        custom_chunks_mid = list(db.scalars(
            select(m.KnowledgeChunk).where(m.KnowledgeChunk.document_id == custom_doc_id)
        ).all())
        assert all(c.embedding_dim == 768 and c.embedding_model == "hash-768" for c in custom_chunks_mid)

        # 4. reindex_stale_documents() refreshes only the stale custom doc in-place (doc.id & chunk.id preserved)
        summary = rag_mod.reindex_stale_documents(db, organization_id="default")
        db.commit()
        assert summary["refreshed_documents"] == 1
        assert summary["refreshed_chunks"] == len(custom_chunk_ids_before)
        assert summary["skipped_documents"] == len(kb_ids_before)

        # Second call is a no-op
        summary_noop = rag_mod.reindex_stale_documents(db, organization_id="default")
        assert summary_noop["refreshed_documents"] == 0

        custom_chunks_after = list(db.scalars(
            select(m.KnowledgeChunk)
            .where(m.KnowledgeChunk.document_id == custom_doc_id)
            .order_by(m.KnowledgeChunk.chunk_index.asc())
        ).all())
        assert [c.id for c in custom_chunks_after] == custom_chunk_ids_before
        assert all(
            c.embedding_dim == 1024 and c.embedding_model == "hash-1024" and len(c.embedding_json) == 1024
            for c in custom_chunks_after
        )

    refreshed_q = client.post(
        P + "/knowledge/query",
        headers=staff,
        json={"query": "卫生间防水闭水试验48小时", "mode": "vector", "use_rerank": False},
    )
    assert refreshed_q.status_code == 200
    assert refreshed_q.json()["hits"]
    assert refreshed_q.json()["hits"][0]["vector_score"] > 0.0

    # 5. Switch model at same 1024 dim (hash-1024 -> openai text-embedding-bge-m3): index_document & reindex_stale_documents refresh in-place
    def fake_bge_embed(url, **kwargs):
        inputs = kwargs["json"]["input"]
        data = []
        for idx, text_in in enumerate(inputs):
            vec = [0.0] * 1024
            vec[0] = 1.0 if "止水坎" in text_in or "防水" in text_in else 0.1
            vec[1] = 0.0 if "止水坎" in text_in or "防水" in text_in else 0.99
            data.append({"index": idx, "embedding": vec})
        return httpx.Response(200, request=httpx.Request("POST", url), json={"data": data})

    monkeypatch.setattr("app.services.rag.httpx.post", fake_bge_embed)
    monkeypatch.setattr(settings, "ai_embedding_provider", "openai")
    monkeypatch.setattr(settings, "ai_embedding_base_url", "http://mock-bge.local/v1")
    monkeypatch.setattr(settings, "ai_embedding_model", "text-embedding-bge-m3")
    monkeypatch.setattr(settings, "ai_embedding_dim", 1024)

    # Re-indexing same custom doc via API keeps doc.id identical and updates model/vector
    reindexed_custom = client.post(
        P + "/knowledge/documents",
        headers=staff,
        json={"title": "定制项目防水补充说明", "content": custom_content, "visibility": "org_shared"},
    )
    assert reindexed_custom.status_code == 201
    assert reindexed_custom.json()["id"] == custom_doc_id

    with SessionLocal() as db:
        custom_bge_chunks = list(db.scalars(
            select(m.KnowledgeChunk).where(m.KnowledgeChunk.document_id == custom_doc_id)
        ).all())
        assert all(
            c.embedding_model == "text-embedding-bge-m3" and c.embedding_dim == 1024 and c.embedding_json[0] > 0.9
            for c in custom_bge_chunks
        )

        # Global reindex_stale_documents(db) upgrades remaining hash-1024 KB docs to text-embedding-bge-m3
        global_summary = rag_mod.reindex_stale_documents(db)
        db.commit()
        assert global_summary["refreshed_documents"] == len(kb_ids_before)
        assert global_summary["embedding_model"] == "text-embedding-bge-m3"

        # Verify pgvector NULL-embedding check triggers reembed even if model & dim metadata match
        monkeypatch.setattr(rag_mod, "has_pgvector", lambda: True)

        class _NullResult:
            def scalar(self):
                return 1

        orig_execute = db.execute

        def fake_execute(stmt, params=None, *a, **kw):
            if "embedding IS NULL" in str(stmt):
                return _NullResult()
            return orig_execute(stmt, params, *a, **kw)

        monkeypatch.setattr(db, "execute", fake_execute)
        assert rag_mod._chunks_need_reembed(db, custom_doc_id, custom_bge_chunks, "text-embedding-bge-m3", 1024) is True

    monkeypatch.setattr(rag_mod, "has_pgvector", lambda: False)
    bge_q = client.post(
        P + "/knowledge/query",
        headers=staff,
        json={"query": "卫生间止水坎防水做法", "mode": "vector", "use_rerank": False},
    )
    assert bge_q.status_code == 200
    assert bge_q.json()["embedding_model"] == "text-embedding-bge-m3"
    assert bge_q.json()["hits"][0]["vector_score"] > 0.9


def test_pgvector_schema_reconcile_and_migration_resets_embedding_dim_and_warns(monkeypatch, caplog):
    from contextlib import contextmanager
    import importlib.util
    from types import SimpleNamespace
    from app import db as db_mod

    class _FakeResult:
        def __init__(self, scalar_val=None, rowcount=0):
            self._scalar = scalar_val
            self.rowcount = rowcount

        def scalar(self):
            return self._scalar

    class _FakePGConn:
        def __init__(self, col_type="vector(768)", rowcount=5, fail_extension=False):
            self.col_type = col_type
            self.rowcount = rowcount
            self.fail_extension = fail_extension
            self.dialect = SimpleNamespace(name="postgresql")
            self.statements: list[str] = []
            self.nested_entered = 0

        @contextmanager
        def begin_nested(self):
            self.nested_entered += 1
            yield self

        def execute(self, stmt, *args, **kwargs):
            sql = str(stmt)
            self.statements.append(sql)
            if "CREATE EXTENSION IF NOT EXISTS vector" in sql and self.fail_extension:
                raise RuntimeError('extension "vector" is not available')
            if "pg_attribute" in sql:
                return _FakeResult(scalar_val=self.col_type)
            if sql.startswith("UPDATE knowledge_chunks"):
                return _FakeResult(rowcount=self.rowcount)
            return _FakeResult()

    class _FakeEngine:
        def __init__(self, conn):
            self.conn = conn

        @contextmanager
        def begin(self):
            yield self.conn

    class _FakeInspector:
        def get_table_names(self):
            return ["knowledge_chunks"]

    # 1. Verify ensure_compat_schema() resets embedding_dim = 0 and logs WARNING on dimension change
    fake_conn = _FakePGConn(col_type="vector(768)", rowcount=12)
    monkeypatch.setattr(db_mod, "IS_SQLITE", False)
    monkeypatch.setattr(db_mod, "IS_POSTGRES", True)
    monkeypatch.setattr(db_mod, "PGVECTOR_ENABLED", False)
    monkeypatch.setattr(db_mod, "engine", _FakeEngine(fake_conn))
    monkeypatch.setattr(db_mod, "inspect", lambda _eng: _FakeInspector())
    monkeypatch.setattr(settings, "ai_embedding_dim", 1024)

    with caplog.at_level("WARNING", logger="renoflow.db"):
        db_mod.ensure_compat_schema()

    assert db_mod.PGVECTOR_ENABLED is True
    assert any("CREATE EXTENSION IF NOT EXISTS vector" in s for s in fake_conn.statements)
    assert any("UPDATE knowledge_chunks SET embedding = NULL, embedding_dim = 0" in s for s in fake_conn.statements)
    assert any("ALTER COLUMN embedding TYPE vector(1024)" in s for s in fake_conn.statements)
    assert any("embedding_dim = 0" in r.message and "12" in r.message for r in caplog.records)

    # 2. Verify Alembic migration 20261216_0002 with pgvector enabled
    mig_path = Path(__file__).resolve().parents[1] / "alembic" / "versions" / "20261216_0002_embedding_dim_compat.py"
    spec = importlib.util.spec_from_file_location("mig_20261216_0002", mig_path)
    assert spec and spec.loader
    mig = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mig)

    caplog.clear()
    mig_conn = _FakePGConn(col_type="vector(768)", rowcount=7, fail_extension=False)
    monkeypatch.setattr(mig.op, "get_bind", lambda: mig_conn)
    with caplog.at_level("WARNING", logger="renoflow.alembic.20261216_0002"):
        mig._reconcile_vector_dim(1024)

    assert mig_conn.nested_entered == 1
    assert any("CREATE EXTENSION IF NOT EXISTS vector" in s for s in mig_conn.statements)
    assert any("UPDATE knowledge_chunks SET embedding = NULL, embedding_dim = 0" in s for s in mig_conn.statements)
    assert any("ALTER COLUMN embedding TYPE vector(1024)" in s for s in mig_conn.statements)
    assert any("ix_knowledge_chunks_embedding_hnsw" in s and "CREATE INDEX" in s for s in mig_conn.statements)
    assert any("embedding_dim = 0" in r.message and "7" in r.message for r in caplog.records)

    # 3. Verify Alembic migration 20261216_0002 gracefully degrades on plain PostgreSQL without pgvector
    caplog.clear()
    no_vec_conn = _FakePGConn(col_type=None, rowcount=0, fail_extension=True)
    monkeypatch.setattr(mig.op, "get_bind", lambda: no_vec_conn)
    with caplog.at_level("WARNING", logger="renoflow.alembic.20261216_0002"):
        mig._reconcile_vector_dim(1024)

    assert no_vec_conn.nested_entered == 1
    assert not any("ALTER TABLE" in s or "CREATE INDEX" in s for s in no_vec_conn.statements)
    assert any("pgvector extension unavailable" in r.message for r in caplog.records)

"""Tests for Mini Program v2 P0 features: Budget Ledger, Snag Rectification Loop, Showcase Seed & Handover."""
from fastapi.testclient import TestClient

from app.config import settings


def _auth(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def test_budget_ledger_and_change_rollup(client: TestClient, monkeypatch):
    monkeypatch.setattr(settings, "demo_mode", True)
    monkeypatch.setattr(settings, "demo_rate_limit_per_minute", 100)
    staff = client.post(
        "/api/v1/auth/demo-login",
        json={"name": "预算测试管理员", "role": "company_admin"},
    ).json()
    sb = staff["sandbox_id"]
    cust = client.post(
        "/api/v1/auth/demo-login",
        json={"name": "预算测试业主", "role": "customer", "sandbox_id": sb},
    ).json()
    other_cust = client.post(
        "/api/v1/auth/demo-login",
        json={"name": "陌生业主", "role": "customer"},
    ).json()

    # Customer submits intake -> staff converts to project
    intake = client.post(
        "/api/v1/intakes",
        headers=_auth(cust["access_token"]),
        json={
            "customer_name": "林女士",
            "text": "108㎡三居现代原木奶油风装修",
            "processing_consent": True,
        },
    ).json()
    proj = client.post(
        f"/api/v1/leads/{intake['lead_id']}/convert-project",
        headers=_auth(staff["access_token"]),
        json={"name": "海岸城 108㎡", "address": "南山海岸城 3 栋"},
    ).json()
    pid = proj["id"]

    # Before contract budget is set, falls back to spatial estimate
    b0 = client.get(f"/api/v1/projects/{pid}/budget", headers=_auth(cust["access_token"]))
    assert b0.status_code == 200
    assert b0.json()["has_contract_budget"] is False
    assert b0.json()["spatial_estimate_yuan"] > 0

    # Staff sets contract budget & 2 milestones (using POST alias for Mini Program compat)
    assert client.post(
        f"/api/v1/projects/{pid}/budget/contract",
        headers=_auth(staff["access_token"]),
        json={"contract_budget_yuan": 200000},
    ).status_code == 200

    ms1 = client.post(
        f"/api/v1/projects/{pid}/budget/milestones",
        headers=_auth(staff["access_token"]),
        json={"title": "开工首付款 30%", "stage_key": "deposit", "ratio_pct": 30, "amount_yuan": 60000, "status": "paid"},
    ).json()
    ms2 = client.post(
        f"/api/v1/projects/{pid}/budget/milestones",
        headers=_auth(staff["access_token"]),
        json={"title": "水电验收款 35%", "stage_key": "mep", "ratio_pct": 35, "amount_yuan": 70000, "status": "awaiting_acceptance"},
    ).json()

    # Add 1 draft change (must be hidden from customer) + 1 confirmed change (+5000)
    ch_draft = client.post(
        f"/api/v1/projects/{pid}/change-requests",
        headers=_auth(staff["access_token"]),
        json={"title": "内部草稿估算", "description": "仅内部可见", "impact": "预计增项 ¥9,000"},
    ).json()
    assert ch_draft["status"] == "draft"

    ch_real = client.post(
        f"/api/v1/projects/{pid}/change-requests",
        headers=_auth(staff["access_token"]),
        json={"title": "厨房升级岩板台面", "description": "20mm 进口岩板", "impact": "增项 ¥5,000，工期 +2 天"},
    ).json()
    client.patch(
        f"/api/v1/change-requests/{ch_real['id']}",
        headers=_auth(staff["access_token"]),
        json={"status": "awaiting_customer"},
    )
    client.patch(
        f"/api/v1/change-requests/{ch_real['id']}",
        headers=_auth(cust["access_token"]),
        json={"status": "confirmed"},
    )

    # Customer reads budget: contract 200k + confirmed 5k = 205k, paid 60k, pending 145k, draft hidden
    b1 = client.get(f"/api/v1/projects/{pid}/budget", headers=_auth(cust["access_token"])).json()
    assert b1["has_contract_budget"] is True
    assert b1["contract_budget_yuan"] == 200000
    assert b1["confirmed_changes_delta_yuan"] == 5000
    assert b1["current_total_yuan"] == 205000
    assert b1["paid_yuan"] == 60000
    assert b1["pending_yuan"] == 145000
    assert len(b1["milestones"]) == 2
    assert all(c["status"] != "draft" for c in b1["changes"])

    # Staff marks ms2 paid via POST alias -> paid becomes 130k
    up = client.post(
        f"/api/v1/budget/milestones/{ms2['id']}",
        headers=_auth(staff["access_token"]),
        json={"status": "paid"},
    )
    assert up.status_code == 200
    b2 = client.get(f"/api/v1/projects/{pid}/budget", headers=_auth(cust["access_token"])).json()
    assert b2["paid_yuan"] == 130000

    # Customer cannot mutate contract budget or milestones, and other customer gets 404
    assert client.post(
        f"/api/v1/projects/{pid}/budget/contract",
        headers=_auth(cust["access_token"]),
        json={"contract_budget_yuan": 1},
    ).status_code == 403
    assert client.get(
        f"/api/v1/projects/{pid}/budget",
        headers=_auth(other_cust["access_token"]),
    ).status_code == 404
    assert ms1["id"] != ms2["id"]


def test_snag_rectification_state_machine_and_rbac(client: TestClient, monkeypatch):
    monkeypatch.setattr(settings, "demo_mode", True)
    monkeypatch.setattr(settings, "demo_rate_limit_per_minute", 100)
    staff = client.post(
        "/api/v1/auth/demo-login",
        json={"name": "验收测试管理员", "role": "company_admin"},
    ).json()
    sb = staff["sandbox_id"]
    cust = client.post(
        "/api/v1/auth/demo-login",
        json={"name": "验收测试业主", "role": "customer", "sandbox_id": sb},
    ).json()
    other_cust = client.post(
        "/api/v1/auth/demo-login",
        json={"name": "陌生业主2", "role": "customer"},
    ).json()

    intake = client.post(
        "/api/v1/intakes",
        headers=_auth(cust["access_token"]),
        json={"customer_name": "陈先生", "text": "旧房翻新", "processing_consent": True},
    ).json()
    proj = client.post(
        f"/api/v1/leads/{intake['lead_id']}/convert-project",
        headers=_auth(staff["access_token"]),
        json={"name": "福田 95㎡ 翻新"},
    ).json()
    pid = proj["id"]

    # Customer self-reports a site issue -> forced source=customer_report, status=open
    c_snag = client.post(
        f"/api/v1/projects/{pid}/snags",
        headers=_auth(cust["access_token"]),
        json={
            "room_id": "kitchen",
            "title": "厨房水槽下方冷热水管未贴标签",
            "description": "现场查看发现冷热标识不清",
            "source": "ai_vision",  # must be overridden to customer_report
        },
    )
    assert c_snag.status_code == 201
    snag = c_snag.json()
    assert snag["source"] == "customer_report"
    assert snag["status"] == "open"

    # Customer CANNOT directly verify an open snag before staff rectifies it
    assert client.post(
        f"/api/v1/snags/{snag['id']}",
        headers=_auth(cust["access_token"]),
        json={"status": "verified"},
    ).status_code == 403

    # Staff CANNOT bypass customer to directly mark verified
    assert client.post(
        f"/api/v1/snags/{snag['id']}",
        headers=_auth(staff["access_token"]),
        json={"status": "verified"},
    ).status_code == 403

    # Staff rectifies -> status=rectified
    rect = client.post(
        f"/api/v1/snags/{snag['id']}",
        headers=_auth(staff["access_token"]),
        json={"status": "rectified", "resolution_note": "已补齐冷热水管红蓝标签"},
    )
    assert rect.status_code == 200
    assert rect.json()["status"] == "rectified"

    # Customer rejects back to open -> then staff rectifies again -> customer verifies
    rej = client.post(
        f"/api/v1/snags/{snag['id']}",
        headers=_auth(cust["access_token"]),
        json={"status": "open", "customer_note": "热水管标签模糊请重贴"},
    )
    assert rej.status_code == 200
    assert rej.json()["status"] == "open"

    client.post(
        f"/api/v1/snags/{snag['id']}",
        headers=_auth(staff["access_token"]),
        json={"status": "rectified", "resolution_note": "已更换耐水打印标签"},
    )
    ver = client.post(
        f"/api/v1/snags/{snag['id']}",
        headers=_auth(cust["access_token"]),
        json={"status": "verified", "customer_note": "现场核对清晰，确认通过"},
    )
    assert ver.status_code == 200
    assert ver.json()["status"] == "verified"
    assert ver.json()["verified_at"] is not None

    # List & counts work + cross-customer isolation enforced
    listed = client.get(f"/api/v1/projects/{pid}/snags", headers=_auth(cust["access_token"])).json()
    assert listed["counts"] == {"all": 1, "open": 0, "rectified": 0, "verified": 1}
    assert client.get(f"/api/v1/projects/{pid}/snags", headers=_auth(other_cust["access_token"])).status_code == 404


def test_showcase_seeds_budget_and_snags_and_handover(client: TestClient, monkeypatch):
    monkeypatch.setattr(settings, "demo_mode", True)
    monkeypatch.setattr(settings, "demo_rate_limit_per_minute", 100)
    staff = client.post(
        "/api/v1/auth/demo-login",
        json={"name": "样板管理员", "role": "company_admin", "seed_showcase": True},
    ).json()
    projects = client.get("/api/v1/projects", headers=_auth(staff["access_token"])).json()
    pid = projects[0]["id"]

    budget = client.get(f"/api/v1/projects/{pid}/budget", headers=_auth(staff["access_token"])).json()
    assert budget["contract_budget_yuan"] == 198000
    assert budget["confirmed_changes_delta_yuan"] == 0
    assert budget["pending_changes_delta_yuan"] == 4200
    assert budget["current_total_yuan"] == 198000
    assert budget["paid_yuan"] == 128700
    assert len(budget["milestones"]) == 4

    snags = client.get(f"/api/v1/projects/{pid}/snags", headers=_auth(staff["access_token"])).json()
    assert snags["counts"] == {"all": 3, "open": 1, "rectified": 1, "verified": 1}

    dossier = client.get(f"/api/v1/projects/{pid}/handover-dossier", headers=_auth(staff["access_token"])).json()
    assert dossier["archive_code"].startswith("RF-DOC-")
    assert dossier["concealed_summary"]["total"] > 0
    assert len(dossier["warranty_terms"]) >= 3

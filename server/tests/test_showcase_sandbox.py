"""Flagship 108㎡ showcase seeder: endpoint, idempotency, RBAC and opt-in demo sandbox seeding."""
from __future__ import annotations

from sqlalchemy import func, select

from app import models as m
from app.config import settings
from app.db import SessionLocal
from app.security import create_token
from app.services.showcase import SHOWCASE_PROJECT_NAME

P = "/api/v1"


def _headers(user_id: str, org: str, name: str, role: str) -> dict[str, str]:
    user = m.User(id=user_id, organization_id=org, name=name, role=role)
    return {"Authorization": "Bearer " + create_token(user)}


def _seed_org(org_id: str) -> tuple[dict[str, str], dict[str, str]]:
    with SessionLocal() as db:
        db.add(m.Organization(id=org_id, name="旗舰样板工作室"))
        db.flush()
        staff = m.User(organization_id=org_id, name="周店长", role="company_admin")
        cust = m.User(organization_id=org_id, name="某客户", role="customer")
        db.add_all([staff, cust])
        db.commit()
        return (
            {"Authorization": "Bearer " + create_token(staff)},
            {"Authorization": "Bearer " + create_token(cust)},
        )


def test_seed_showcase_endpoint_idempotent_and_rbac(client):
    staff_h, cust_h = _seed_org("org-showcase")

    assert client.post(P + "/projects/seed-showcase", headers=cust_h).status_code == 403

    first = client.post(P + "/projects/seed-showcase", headers=staff_h)
    assert first.status_code == 201, first.text
    body = first.json()
    assert body["created"] is True
    assert body["project_name"] == SHOWCASE_PROJECT_NAME
    assert body["renders_count"] == 6
    assert body["inspections_count"] == 3
    assert body["tasks_count"] == 5
    assert body["changes_count"] == 1
    pid = body["project_id"]

    second = client.post(P + "/projects/seed-showcase", headers=staff_h)
    assert second.status_code == 201
    assert second.json()["created"] is False
    assert second.json()["project_id"] == pid
    assert second.json()["renders_count"] == 6

    with SessionLocal() as db:
        assert db.scalar(select(func.count()).select_from(m.Project).where(
            m.Project.organization_id == "org-showcase")) == 1
        project = db.get(m.Project, pid)
        assert project.service_tier == "vip_patrol" and project.status == "in_progress"
        assert db.scalar(select(func.count()).select_from(m.AuditEvent).where(
            m.AuditEvent.action == "seed_showcase_project")) == 1
        assert db.scalar(select(func.count()).select_from(m.KnowledgeDocument).where(
            m.KnowledgeDocument.organization_id == "org-showcase")) > 0

    plan = client.get(f"{P}/projects/{pid}/spatial-plan", headers=staff_h).json()
    assert plan["source"] == "custom"
    assert len(plan["rooms"]) == 6
    assert sum(len(r["catalog_items"]) for r in plan["rooms"]) >= 20
    assert all(r["hard_finish"] for r in plan["rooms"])
    assert sum(len(r["concealed_systems"]) for r in plan["rooms"]) >= 6

    detail = client.get(f"{P}/projects/{pid}", headers=staff_h).json()
    statuses = sorted(t["status"] for t in detail["tasks"])
    assert statuses == ["done", "done", "done", "in_progress", "todo"]
    assert [c["status"] for c in detail["changes"]] == ["awaiting_customer"]
    assert detail["analyses"][0]["status"] == "approved"
    assert detail["analyses"][0]["result_json"]["confidence"] == 0.92
    assert detail["updates"][0]["status"] == "published"
    assert "第 2 周施工进度播报" in detail["updates"][0]["body"]

    renders = client.get(f"{P}/projects/{pid}/renders", headers=staff_h).json()
    assert {r["room_id"]: r["status"] for r in renders} == {
        "living-dining": "approved", "kitchen": "published",
        "bedroom-master": "published", "balcony": "published",
    }
    assert all(r["prompt_zh"] and r["prompt_en"] for r in renders)

    inspections = client.get(f"{P}/projects/{pid}/inspections", headers=staff_h).json()
    by_room = {i["room_id"]: i for i in inspections}
    assert by_room["living-dining"]["pass_status"] == "warning"
    assert by_room["living-dining"]["phase"] == "mep"
    assert by_room["bathroom-master"]["pass_status"] == "pass"
    assert by_room["kitchen"]["pass_status"] == "pass"
    assert all(i["published_to_customer"] for i in inspections)


def test_demo_login_seed_showcase_both_roles_see_project_and_images(client, monkeypatch):
    monkeypatch.setattr(settings, "app_env", "production")
    monkeypatch.setattr(settings, "demo_mode", True)
    monkeypatch.setattr(settings, "demo_rate_limit_per_minute", 50)

    # Default (opt-out) keeps sandbox empty.
    plain = client.post(P + "/auth/demo-login", json={"name": "普通体验", "role": "company_admin"})
    assert plain.status_code == 200
    plain_h = {"Authorization": "Bearer " + plain.json()["access_token"]}
    assert client.get(P + "/projects", headers=plain_h).json() == []

    staff = client.post(P + "/auth/demo-login", json={
        "name": "面试官", "role": "company_admin", "seed_showcase": True})
    assert staff.status_code == 200, staff.text
    sandbox = staff.json()["sandbox_id"]
    staff_h = {"Authorization": "Bearer " + staff.json()["access_token"]}

    cust = client.post(P + "/auth/demo-login", json={
        "name": "面试官业主", "role": "customer", "sandbox_id": sandbox, "seed_showcase": True})
    assert cust.status_code == 200, cust.text
    cust_h = {"Authorization": "Bearer " + cust.json()["access_token"]}

    staff_projects = client.get(P + "/projects", headers=staff_h).json()
    cust_projects = client.get(P + "/projects", headers=cust_h).json()
    assert [p["name"] for p in staff_projects] == [SHOWCASE_PROJECT_NAME]
    assert [p["id"] for p in cust_projects] == [staff_projects[0]["id"]]
    pid = staff_projects[0]["id"]
    assert cust_projects[0]["service_tier"] == "vip_patrol"

    with SessionLocal() as db:
        assert db.scalar(select(func.count()).select_from(m.Project).where(
            m.Project.organization_id == sandbox)) == 1

    renders = client.get(f"{P}/projects/{pid}/renders", headers=cust_h).json()
    assert len(renders) == 6
    assert sum(1 for r in renders if r["projection_mode"] == "equirectangular_360") == 2
    inspections = client.get(f"{P}/projects/{pid}/inspections", headers=cust_h).json()
    assert len(inspections) == 3
    assert all(i["published_to_customer"] for i in inspections)

    # Repo sample images are bundled in a source checkout; customers must be able to download them.
    with_image = [r for r in renders if r["has_image"]]
    for r in with_image:
        res = client.get(r["image_url"], headers=cust_h)
        assert res.status_code == 200 and res.headers["content-type"].startswith("image/")
        assert client.get(r["image_url"], headers=staff_h).status_code == 200
    with_asset = [i for i in inspections if i["asset_id"]]
    for i in with_asset:
        res = client.get(f"{P}/assets/{i['asset_id']}/download", headers=cust_h)
        assert res.status_code == 200 and res.headers["content-type"].startswith("image/")
        assert i["ai_vision_json"]["ai_mode"] == "vision_vlm"
    from app.services import showcase
    if showcase._RENDER_SAMPLE_DIR.is_dir() and showcase._INSPECTION_SAMPLE_DIR.is_dir():
        assert len(with_image) == 6
        assert len(with_asset) == 3

    # Customer sees the awaiting_customer change and can approve a render.
    detail = client.get(f"{P}/projects/{pid}", headers=cust_h).json()
    assert [c["status"] for c in detail["changes"]] == ["awaiting_customer"]
    assert detail["analyses"] == []

    # Re-seeding the same sandbox is idempotent.
    again = client.post(P + "/auth/demo-login", json={
        "name": "面试官", "role": "company_admin", "sandbox_id": sandbox, "seed_showcase": True})
    assert again.status_code == 200
    assert len(client.get(P + "/projects", headers=staff_h).json()) == 1
    assert len(client.get(f"{P}/projects/{pid}/renders", headers=staff_h).json()) == 6

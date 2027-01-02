"""Tests for 3D Spatial Renovation Twin API (/api/v1/projects/{project_id}/spatial-plan) and core layer."""
from __future__ import annotations

from app import core, models as m
from app.db import SessionLocal
from app.security import create_token


def _seed_spatial_fixture():
    with SessionLocal() as db:
        org = db.get(m.Organization, "org-spatial")
        if not org:
            org = m.Organization(id="org-spatial", name="空间沙盘工作室")
            db.add(org)
        other_org = db.get(m.Organization, "org-spatial-other")
        if not other_org:
            other_org = m.Organization(id="org-spatial-other", name="其他工作室")
            db.add(other_org)
        db.flush()

        staff = m.User(organization_id="org-spatial", name="林项目经理", role="project_manager")
        cust_owner = m.User(organization_id="org-spatial", name="业主陈女士", role="customer")
        cust_other = m.User(organization_id="org-spatial", name="其他业主周先生", role="customer")
        other_staff = m.User(organization_id="org-spatial-other", name="外部员工", role="company_admin")
        db.add_all([staff, cust_owner, cust_other, other_staff])
        db.flush()

        lead = m.Lead(
            organization_id="org-spatial",
            customer_user_id=cust_owner.id,
            customer_name="业主陈女士",
            status="converted",
            profile_json={"area": "108平米", "budget": "28万", "style": "原木奶油风"},
        )
        db.add(lead)
        db.flush()

        project = m.Project(
            organization_id="org-spatial",
            lead_id=lead.id,
            name="云栖府 108㎡ 全屋精装",
            address="云栖府 3 栋 1202",
            status="construction",
        )
        db.add(project)
        db.flush()

        run = m.AnalysisRun(
            organization_id="org-spatial",
            project_id=project.id,
            status="approved",
            approved_at=m.now(),
            provider="openai",
            result_json={
                "summary": "108㎡ 原木奶油风全屋装修，需重点关注主卫防水和厨房岩板台面变更。",
                "lead_profile": {"area": "108平米", "budget": "28万", "style": "原木奶油风"},
                "requirements": ["主卫防水48小时闭水验收", "厨房更换岩板台面"],
                "decisions": ["客厅通铺柔光砖"],
                "tasks": [],
                "risks": [
                    {"description": "主卫门槛石止水墩需加强防渗漏处理", "severity": "high"},
                ],
                "questions": [],
                "changes": [],
                "confidence": 0.9,
                "requires_human_review": True,
            },
        )
        db.add(run)
        db.flush()

        db.add_all([
            m.Task(
                organization_id="org-spatial",
                project_id=project.id,
                title="主卫防水涂刷与48小时闭水试验",
                owner_role="项目经理",
                status="doing",
            ),
            m.Task(
                organization_id="org-spatial",
                project_id=project.id,
                title="主卧衣柜与木地板进场完成",
                owner_role="木工",
                status="done",
            ),
            m.ChangeRequest(
                organization_id="org-spatial",
                project_id=project.id,
                title="厨房台面升级为进口岩板",
                description="原石英石台面更换为岩板台面",
                impact="预计增加 4800 元，工期延后 3 天",
                status="awaiting_customer",
            ),
            m.ChangeRequest(
                organization_id="org-spatial",
                project_id=project.id,
                title="客厅隐形门内部草稿方案",
                description="尚未发给客户确认的内部草拟变更",
                impact="待报价",
                status="draft",
            ),
        ])
        db.commit()

        return {
            "project_id": project.id,
            "staff_headers": {"Authorization": f"Bearer {create_token(staff)}"},
            "owner_headers": {"Authorization": f"Bearer {create_token(cust_owner)}"},
            "other_cust_headers": {"Authorization": f"Bearer {create_token(cust_other)}"},
            "other_org_headers": {"Authorization": f"Bearer {create_token(other_staff)}"},
        }


def test_spatial_plan_auto_generated_enrichment_and_customer_draft_filtering(client):
    ctx = _seed_spatial_fixture()

    staff_res = client.get(f"/api/v1/projects/{ctx['project_id']}/spatial-plan", headers=ctx["staff_headers"])
    assert staff_res.status_code == 200, staff_res.text
    plan = staff_res.json()

    assert plan["project_id"] == ctx["project_id"]
    assert plan["version"] == 1
    assert plan["source"] == "auto_generated"
    assert plan["unit"] == "m"
    assert abs(plan["total_area_sqm"] - 108.0) <= 0.5
    assert plan["style"] == "原木奶油风"
    assert len(plan["rooms"]) == 8

    rooms_by_id = {r["id"]: r for r in plan["rooms"]}
    assert set(rooms_by_id.keys()) == {
        "living-dining",
        "kitchen",
        "bathroom-master",
        "bathroom-public",
        "bedroom-master",
        "bedroom-second",
        "study-guest",
        "balcony",
    }

    # 主卫 should carry waterproof phase, checkpoint pin, and high risk pin
    bath = rooms_by_id["bathroom-master"]
    assert bath["phase"] == "waterproof"
    assert any(p["category"] == "checkpoint" and "闭水" in p["label"] for p in bath["pins"])
    assert any(p["category"] == "risk" and p["severity"] == "critical" for p in bath["pins"])

    # 主卧 task is done -> done phase with 100% progress
    master = rooms_by_id["bedroom-master"]
    assert master["phase"] == "done"
    assert master["progress_pct"] == 100

    # 厨房 should contain the awaiting_customer change pin with critical severity
    kitchen = rooms_by_id["kitchen"]
    assert any(
        p["category"] == "change" and p["severity"] == "critical" and "岩板" in p["label"]
        for p in kitchen["pins"]
    )

    # Staff sees draft change pin in living room; owning customer does NOT see draft change pin
    living_staff = rooms_by_id["living-dining"]
    assert any("隐形门" in p["label"] for p in living_staff["pins"])

    cust_res = client.get(f"/api/v1/projects/{ctx['project_id']}/spatial-plan", headers=ctx["owner_headers"])
    assert cust_res.status_code == 200, cust_res.text
    cust_plan = cust_res.json()
    cust_living = {r["id"]: r for r in cust_plan["rooms"]}["living-dining"]
    assert not any("隐形门" in p["label"] for p in cust_living["pins"])
    assert cust_plan["summary"]["total_rooms"] == 8
    assert cust_plan["summary"]["completed_rooms"] >= 1
    assert cust_plan["summary"]["pending_changes"] >= 1
    assert 0 <= cust_plan["summary"]["overall_progress_pct"] <= 100

    # Budget estimation enrichment: every room > 0, kitchen/bathroom unit cost > balcony, summary matches sum
    for room in plan["rooms"]:
        assert room["budget_estimate_yuan"] > 0
    kitchen_unit = rooms_by_id["kitchen"]["budget_estimate_yuan"] / rooms_by_id["kitchen"]["area_sqm"]
    balcony_unit = rooms_by_id["balcony"]["budget_estimate_yuan"] / rooms_by_id["balcony"]["area_sqm"]
    assert kitchen_unit > balcony_unit
    expected_total_budget = sum(r["budget_estimate_yuan"] for r in plan["rooms"])
    assert plan["summary"]["estimated_budget_yuan"] == expected_total_budget
    assert 250_000 <= expected_total_budget <= 310_000


def test_spatial_plan_staff_put_persistence_audit_and_rbac(client):
    ctx = _seed_spatial_fixture()

    initial = client.get(f"/api/v1/projects/{ctx['project_id']}/spatial-plan", headers=ctx["staff_headers"]).json()
    edited_rooms = initial["rooms"]
    for room in edited_rooms:
        if room["id"] == "kitchen":
            room["phase"] = "carpentry"
            room["progress_pct"] = 85
            room["material_note"] = "进口岩板台面已复尺完成"

    update_payload = {
        "unit": "m",
        "total_area_sqm": 108.0,
        "style": "原木奶油风",
        "rooms": edited_rooms,
    }

    # Customer PUT must be rejected with 403
    cust_put = client.put(
        f"/api/v1/projects/{ctx['project_id']}/spatial-plan",
        headers=ctx["owner_headers"],
        json=update_payload,
    )
    assert cust_put.status_code == 403

    # Cross-customer GET must be isolated with 404
    cross_cust = client.get(
        f"/api/v1/projects/{ctx['project_id']}/spatial-plan",
        headers=ctx["other_cust_headers"],
    )
    assert cross_cust.status_code == 404

    # Cross-org staff GET & PUT must be isolated with 404
    cross_org_get = client.get(
        f"/api/v1/projects/{ctx['project_id']}/spatial-plan",
        headers=ctx["other_org_headers"],
    )
    assert cross_org_get.status_code == 404
    cross_org_put = client.put(
        f"/api/v1/projects/{ctx['project_id']}/spatial-plan",
        headers=ctx["other_org_headers"],
        json=update_payload,
    )
    assert cross_org_put.status_code == 404

    # Staff PUT succeeds, persists custom plan, bumps version on second save, and writes audit event
    put_v1 = client.put(
        f"/api/v1/projects/{ctx['project_id']}/spatial-plan",
        headers=ctx["staff_headers"],
        json=update_payload,
    )
    assert put_v1.status_code == 200, put_v1.text
    saved = put_v1.json()
    assert saved["source"] == "custom"
    assert saved["version"] == 1
    saved_kitchen = {r["id"]: r for r in saved["rooms"]}["kitchen"]
    assert saved_kitchen["phase"] == "carpentry"
    assert saved_kitchen["progress_pct"] == 85
    assert saved_kitchen["material_note"] == "进口岩板台面已复尺完成"

    # Owning customer now reads the persisted custom spatial plan
    cust_after = client.get(f"/api/v1/projects/{ctx['project_id']}/spatial-plan", headers=ctx["owner_headers"])
    assert cust_after.status_code == 200
    assert cust_after.json()["source"] == "custom"
    assert cust_after.json()["version"] == 1

    # Second staff PUT without explicit version auto-increments version to 2,
    # and supports custom pin addition + omitting budget_estimate_yuan for backward compatibility
    custom_pin = {
        "id": "pin-custom-socket",
        "label": "岛台轨道插座复核点",
        "category": "material",
        "severity": "warning",
        "x": 3.1,
        "y": 1.15,
        "z": -2.0,
        "detail": "确认 16A 轨道插座与岩板开孔尺寸。",
    }
    rooms_with_pin = []
    for room in edited_rooms:
        copy_room = {k: v for k, v in room.items() if k != "budget_estimate_yuan"}
        if copy_room["id"] == "kitchen":
            copy_room["pins"] = [*copy_room["pins"], custom_pin]
        rooms_with_pin.append(copy_room)
    put_v2 = client.put(
        f"/api/v1/projects/{ctx['project_id']}/spatial-plan",
        headers=ctx["staff_headers"],
        json={**update_payload, "rooms": rooms_with_pin},
    )
    assert put_v2.status_code == 200, put_v2.text
    assert put_v2.json()["version"] == 2
    v2_kitchen = {r["id"]: r for r in put_v2.json()["rooms"]}["kitchen"]
    assert any(p["id"] == "pin-custom-socket" for p in v2_kitchen["pins"])

    # Verify custom pin removal persists on subsequent PUT + GET
    rooms_without_pin = []
    for room in put_v2.json()["rooms"]:
        copy_room = dict(room)
        if copy_room["id"] == "kitchen":
            copy_room["pins"] = [p for p in copy_room["pins"] if p["id"] != "pin-custom-socket"]
        rooms_without_pin.append(copy_room)
    put_v3 = client.put(
        f"/api/v1/projects/{ctx['project_id']}/spatial-plan",
        headers=ctx["staff_headers"],
        json={**update_payload, "rooms": rooms_without_pin},
    )
    assert put_v3.status_code == 200, put_v3.text
    assert put_v3.json()["version"] == 3
    after_remove = client.get(f"/api/v1/projects/{ctx['project_id']}/spatial-plan", headers=ctx["staff_headers"]).json()
    after_kitchen = {r["id"]: r for r in after_remove["rooms"]}["kitchen"]
    assert not any(p["id"] == "pin-custom-socket" for p in after_kitchen["pins"])

    audits = client.get("/api/v1/audit-events", headers=ctx["staff_headers"]).json()
    assert any(ev["action"] == "update_spatial_plan" and ev["entity_id"] == ctx["project_id"] for ev in audits)


def test_core_layer_exports_and_compat_schema_idempotent():
    assert core.settings is core.config.settings
    assert core.Base is core.db.Base
    assert callable(core.get_current_user)
    assert callable(core.get_trace_id)
    # Calling ensure_compat_schema repeatedly on SQLite must be a safe no-op
    core.ensure_compat_schema()

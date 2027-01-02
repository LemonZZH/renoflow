"""Tests for Natural-Language 3D Spatial Copilot and MCP Spatial BIM/BOQ tools."""
from __future__ import annotations

import json

from app import models as m
from app.db import SessionLocal
from app.security import create_token

P = "/api/v1"


def _seed_workspace(org_id: str = "org-spatial-copilot"):
    with SessionLocal() as db:
        db.add(m.Organization(id=org_id, name="RenoFlow 空间实验室"))
        db.flush()
        staff = m.User(organization_id=org_id, name="林主案", role="company_admin")
        owner = m.User(organization_id=org_id, name="业主陈先生", role="customer")
        stranger = m.User(organization_id=org_id, name="陌生人", role="customer")
        db.add_all([staff, owner, stranger])
        db.commit()
        return (
            {"Authorization": "Bearer " + create_token(staff)},
            {"Authorization": "Bearer " + create_token(owner)},
            {"Authorization": "Bearer " + create_token(stranger)},
        )


def test_spatial_ai_command_multi_clause_preview_apply_and_protection(client):
    staff_h, owner_h, _ = _seed_workspace("org-copilot-1")
    seed = client.post(f"{P}/projects/seed-showcase", headers=staff_h)
    assert seed.status_code == 201
    pid = seed.json()["project_id"]

    # Customer cannot mutate spatial plan via AI command
    denied = client.post(
        f"{P}/projects/{pid}/spatial-plan/ai-command",
        headers=owner_h,
        json={"command": "打通客厅和厨房"},
    )
    assert denied.status_code == 403

    # Compound preview command: demolish kitchen-living wall + swap master bedroom floor + add double fridge + block load-bearing
    res = client.post(
        f"{P}/projects/{pid}/spatial-plan/ai-command",
        headers=staff_h,
        json={
            "command": "打通客厅和厨房，主卧换成爵士白大理石地板，客厅加一台双开门冰箱，拆除承重墙",
            "apply": False,
        },
    )
    assert res.status_code == 200, res.text
    data = res.json()
    assert data["understood"] is True
    ops = [a["op"] for a in data["actions"]]
    assert "demolish_wall" in ops
    assert "set_floor_material" in ops
    assert "add_item" in ops
    assert "pair:kitchen|living-dining" in data["demolished_walls"]
    assert any("承重墙" in w for w in data["warnings"])
    assert data["budget_delta_yuan"] > 0
    assert data["validation"]["rules_checked"] == 8
    assert any(i["rule_code"] == "WALL_DEMOLITION_SAFETY" for i in data["validation"]["issues"])

    # Verify dry-run preview did NOT persist yet
    before_apply = client.get(f"{P}/projects/{pid}/spatial-plan", headers=staff_h).json()
    assert before_apply["demolished_walls"] == []

    # Now apply=True persists mutation cleanly
    applied = client.post(
        f"{P}/projects/{pid}/spatial-plan/ai-command",
        headers=staff_h,
        json={"command": "打通客厅和厨房，次卧调整为 3800x3600mm", "apply": True},
    )
    assert applied.status_code == 200, applied.text
    assert applied.json()["understood"] is True
    reloaded = client.get(f"{P}/projects/{pid}/spatial-plan", headers=staff_h).json()
    assert reloaded["demolished_walls"] == ["pair:kitchen|living-dining"]
    study = next(r for r in reloaded["rooms"] if r["id"] == "study-guest")
    assert study["width"] == 3.8
    assert study["depth"] == 3.6


def test_mcp_spatial_bom_and_compliance_tools_with_rbac(client):
    staff_h, _, stranger_h = _seed_workspace("org-mcp-spatial")
    seed = client.post(f"{P}/projects/seed-showcase", headers=staff_h)
    assert seed.status_code == 201
    pid = seed.json()["project_id"]

    # 1. inspect_spatial_plan_and_bom
    bom_res = client.post(
        f"{P}/mcp",
        headers=staff_h,
        json={
            "jsonrpc": "2.0",
            "id": 10,
            "method": "tools/call",
            "params": {
                "name": "inspect_spatial_plan_and_bom",
                "arguments": {"project_id": pid},
            },
        },
    )
    assert bom_res.status_code == 200
    bom_result = bom_res.json()["result"]
    assert bom_result["isError"] is False
    bom_payload = json.loads(bom_result["content"][0]["text"])
    assert bom_payload["ok"] is True
    assert bom_payload["estimated_total_yuan"] > 0
    assert len(bom_payload["rooms"]) == 8
    assert all("floor_area_with_5pct_waste_sqm" in r for r in bom_payload["rooms"])

    # 2. validate_spatial_compliance
    val_res = client.post(
        f"{P}/mcp",
        headers=staff_h,
        json={
            "jsonrpc": "2.0",
            "id": 11,
            "method": "tools/call",
            "params": {
                "name": "validate_spatial_compliance",
                "arguments": {"project_id": pid},
            },
        },
    )
    assert val_res.status_code == 200
    val_payload = json.loads(val_res.json()["result"]["content"][0]["text"])
    assert val_payload["ok"] is True
    assert val_payload["rules_checked"] == 8
    assert val_payload["score"] >= 85

    # 3. Unrelated customer blocked by RBAC
    denied_res = client.post(
        f"{P}/mcp",
        headers=stranger_h,
        json={
            "jsonrpc": "2.0",
            "id": 12,
            "method": "tools/call",
            "params": {
                "name": "inspect_spatial_plan_and_bom",
                "arguments": {"project_id": pid},
            },
        },
    )
    assert denied_res.status_code == 200
    assert denied_res.json()["result"]["isError"] is True


def test_floorplan_image_import_and_design_schemes_persistence(client):
    from io import BytesIO
    from PIL import Image

    staff_h, owner_h, _ = _seed_workspace("org-floorplan-import")
    seed = client.post(f"{P}/projects/seed-showcase", headers=staff_h)
    assert seed.status_code == 201
    pid = seed.json()["project_id"]

    # Create a valid real PNG floorplan sketch in memory (wide 1200x800 aspect ratio)
    buf = BytesIO()
    Image.new("RGB", (1200, 800), color=(246, 246, 247)).save(buf, format="PNG")
    png_bytes = buf.getvalue()

    # Customer cannot import floorplans
    denied = client.post(
        f"{P}/projects/{pid}/spatial-plan/import-floorplan",
        headers=owner_h,
        files={"file": ("plan.png", png_bytes, "image/png")},
        data={"target_area_sqm": "62", "style": "现代原木"},
    )
    assert denied.status_code == 403

    # Invalid non-image payload returns 400 cleanly
    bad = client.post(
        f"{P}/projects/{pid}/spatial-plan/import-floorplan",
        headers=staff_h,
        files={"file": ("not_image.png", b"hello-not-a-png", "image/png")},
    )
    assert bad.status_code == 400

    # Staff preview import with target_area_sqm=60 selects compact 1BR template scaled accurately
    preview = client.post(
        f"{P}/projects/{pid}/spatial-plan/import-floorplan",
        headers=staff_h,
        files={"file": ("apt_60.png", png_bytes, "image/png")},
        data={"target_area_sqm": "60", "style": "现代极简", "apply": "false"},
    )
    assert preview.status_code == 200, preview.text
    p_data = preview.json()
    assert p_data["extraction_mode"] in {"vision_vlm", "aspect_template_fallback"}
    assert p_data["image_width"] == 1200
    assert p_data["image_height"] == 800
    assert p_data["applied"] is False
    assert 52.0 <= p_data["total_area_sqm"] <= 68.0
    assert len(p_data["rooms"]) == 4
    assert p_data["validation"]["rules_checked"] == 8
    assert len(p_data["doors"]) == 4
    assert len(p_data["corrections"]) >= 1

    # Staff apply=true persists imported floorplan
    applied = client.post(
        f"{P}/projects/{pid}/spatial-plan/import-floorplan",
        headers=staff_h,
        files={"file": ("suite_132.png", png_bytes, "image/png")},
        data={"target_area_sqm": "132", "style": "大横厅极简", "apply": "true"},
    )
    assert applied.status_code == 200, applied.text
    a_data = applied.json()
    assert a_data["applied"] is True
    assert len(a_data["rooms"]) == 9
    assert len(a_data["doors"]) == 9

    # Persist Design Schemes A/B and confirm subsequent PUT without schemes preserves them
    cur_plan = client.get(f"{P}/projects/{pid}/spatial-plan", headers=staff_h).json()
    scheme_a = {
        "id": "scheme-a",
        "name": "方案 A · 保留隔墙标准版",
        "note": "封闭厨房，保留完整动静分区",
        "style": cur_plan["style"],
        "total_area_sqm": cur_plan["total_area_sqm"],
        "estimated_budget_yuan": 185000,
        "validation_score": cur_plan["validation"]["score"],
        "demolished_walls": [],
        "rooms": cur_plan["rooms"],
        "created_at": "2026-12-29T15:20:00Z",
    }
    scheme_b = {
        **scheme_a,
        "id": "scheme-b",
        "name": "方案 B · 开放式客餐厨版",
        "note": "打通客厅与厨房隔墙",
        "estimated_budget_yuan": 188500,
        "demolished_walls": ["pair:kitchen|living-dining"],
    }
    saved = client.put(
        f"{P}/projects/{pid}/spatial-plan",
        headers=staff_h,
        json={
            "style": cur_plan["style"],
            "rooms": cur_plan["rooms"],
            "demolished_walls": ["pair:kitchen|living-dining"],
            "schemes": [scheme_a, scheme_b],
        },
    )
    assert saved.status_code == 200, saved.text
    assert len(saved.json()["schemes"]) == 2

    # Subsequent PUT omitting `schemes` preserves previously saved A/B schemes
    saved2 = client.put(
        f"{P}/projects/{pid}/spatial-plan",
        headers=staff_h,
        json={
            "style": cur_plan["style"],
            "rooms": cur_plan["rooms"],
            "demolished_walls": [],
        },
    )
    assert saved2.status_code == 200
    assert len(saved2.json()["schemes"]) == 2
    assert {sc["id"] for sc in saved2.json()["schemes"]} == {"scheme-a", "scheme-b"}


def test_showcase_seeds_ab_schemes_and_3d_snapshots_and_copilot_llm_fallback(client):
    from app.services.spatial_copilot import execute_spatial_ai_command

    staff_h, _, _ = _seed_workspace("org-showcase-ab")
    seed = client.post(f"{P}/projects/seed-showcase", headers=staff_h)
    assert seed.status_code == 201
    pid = seed.json()["project_id"]

    # Showcase comes with 2 pre-seeded A/B schemes out of the box
    plan = client.get(f"{P}/projects/{pid}/spatial-plan", headers=staff_h).json()
    assert len(plan["schemes"]) == 2
    assert {sc["id"] for sc in plan["schemes"]} == {"scheme-a-standard", "scheme-b-openplan"}

    # Showcase perspective renders for living-dining & bedroom-master include 3D snapshots for Before/After slider
    renders = client.get(f"{P}/projects/{pid}/renders", headers=staff_h).json()
    with_snap = [r for r in renders if r.get("has_snapshot") and r.get("has_image")]
    assert len(with_snap) >= 2

    # Spatial Copilot LLM fallback with 1-shot JSON repair + deterministic safety gate
    class _StubRepairProvider:
        name = "openai"
        calls = 0

        def _request_message(self, messages, operation="chat", **kwargs):
            self.calls += 1
            if self.calls == 1:
                return {"content": "not valid json"}, None
            return {
                "content": (
                    '{"ops":['
                    '{"op":"set_floor_material","room_id":"bathroom-master","floor_material":"素面防水微水泥"},'
                    '{"op":"demolish_wall","room_a":"balcony","room_b":"kitchen"}'
                    ']}'
                )
            }, None

    from app import schemas as s

    rooms_models = [s.SpatialRoom.model_validate(r) for r in plan["rooms"]]
    out = execute_spatial_ai_command(
        "家里有老人容易滑倒，麻烦把卫浴区域处理得更防滑一些",
        rooms_models,
        [],
        provider=_StubRepairProvider(),
    )
    assert out["understood"] is True
    assert out["planner_mode"] == "llm_fallback"
    assert len(out["actions"]) == 1  # valid bathroom floor swap applied; invalid non-adjacent balcony|kitchen wall blocked!
    assert out["actions"][0]["op"] == "set_floor_material"
    assert out["demolished_walls"] == []

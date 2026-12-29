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
    assert data["validation"]["rules_checked"] == 6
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
    assert len(bom_payload["rooms"]) == 6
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
    assert val_payload["rules_checked"] == 6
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

"""Tests for multi-type floorplan templates (Studio/2BR/3BR/4BR/Duplex/Villa) and Rule #7 DOOR_CLEARANCE."""
from __future__ import annotations

from app.services.spatial_templates import instantiate_template_plan, list_spatial_templates
from app.services.spatial_validator import validate_spatial_plan

P = "/api/v1"


def test_all_six_templates_score_100_with_zero_door_collisions():
    templates = list_spatial_templates()
    ids = [t["id"] for t in templates]
    assert ids == [
        "studio-45",
        "flat-88-2br",
        "flat-108-3br",
        "flat-142-4br",
        "duplex-165-loft",
        "villa-260-3f",
    ]
    for tpl in templates:
        plan = instantiate_template_plan(tpl["id"])
        report = validate_spatial_plan(plan)
        assert report["rules_checked"] == 8
        assert report["score"] == 100, f"{tpl['id']} failed: {report['issues']}"
        assert report["total_issues"] == 0
        assert any(d["kind"] == "entry" for d in plan["doors"]), f"{tpl['id']} missing entry door"


def test_door_clearance_rule_detects_bookcase_blocking_door():
    plan = instantiate_template_plan("flat-108-3br")
    # Move study bookcase right into the West study doorway (x=2.6, z=-0.35)
    study = next(r for r in plan["rooms"] if r["id"] == "study-guest")
    bookcase = next(it for it in study["catalog_items"] if it["id"] == "item-study-bookcase")
    bookcase["x"] = 2.85
    bookcase["z"] = -0.35
    report = validate_spatial_plan(plan)
    door_issues = [i for i in report["issues"] if i["rule_code"] == "DOOR_CLEARANCE"]
    assert len(door_issues) >= 1
    assert door_issues[0]["severity"] == "error"
    assert "书房平开门" in door_issues[0]["title"]


def test_templates_endpoints_and_apply_duplex_villa(client):
    from tests.test_showcase_sandbox import _seed_org

    staff_h, cust_h = _seed_org("org-templates")
    seed = client.post(P + "/projects/seed-showcase", headers=staff_h)
    assert seed.status_code == 201
    pid = seed.json()["project_id"]

    # List templates (accessible to both staff and customer)
    res = client.get(P + "/spatial/templates", headers=staff_h)
    assert res.status_code == 200
    assert res.json()["total"] == 6

    # Customer cannot overwrite project floorplan template
    deny = client.post(
        f"{P}/projects/{pid}/spatial-plan/apply-template",
        json={"template_id": "duplex-165-loft"},
        headers=cust_h,
    )
    assert deny.status_code == 403

    # Staff applies 2F Duplex template
    applied_dup = client.post(
        f"{P}/projects/{pid}/spatial-plan/apply-template",
        json={"template_id": "duplex-165-loft"},
        headers=staff_h,
    )
    assert applied_dup.status_code == 200, applied_dup.text
    dup = applied_dup.json()
    assert dup["template_id"] == "duplex-165-loft"
    assert dup["floors_count"] == 2
    assert len(dup["rooms"]) == 10
    assert len(dup["doors"]) == 9
    assert dup["validation"]["score"] == 100

    # Staff applies 3F Villa template and persists across GET
    applied_villa = client.post(
        f"{P}/projects/{pid}/spatial-plan/apply-template",
        json={"template_id": "villa-260-3f"},
        headers=staff_h,
    )
    assert applied_villa.status_code == 200, applied_villa.text
    fetched = client.get(f"{P}/projects/{pid}/spatial-plan", headers=staff_h).json()
    assert fetched["template_id"] == "villa-260-3f"
    assert fetched["floors_count"] == 3
    assert len(fetched["rooms"]) == 14
    assert len(fetched["doors"]) == 12
    assert fetched["validation"]["score"] == 100


def test_rule_8_catches_oversized_kitchen_room_overlap_and_isolated_room():
    plan = instantiate_template_plan("flat-108-3br")
    # 1) Distort kitchen to 14.4㎡ (unrealistic oversized kitchen)
    kitchen = next(r for r in plan["rooms"] if r["id"] == "kitchen")
    kitchen["width"] = 4.0
    kitchen["depth"] = 3.6
    # 2) Push study into kitchen to create a room-to-room overlap
    study = next(r for r in plan["rooms"] if r["id"] == "study-guest")
    study["z"] = -2.2
    # 3) Remove public bathroom's door to create an isolated room
    plan["doors"] = [d for d in plan["doors"] if d["to_room_id"] != "bathroom-public"]

    report = validate_spatial_plan(plan)
    assert report["rules_checked"] == 8
    prop_issues = [i for i in report["issues"] if i["rule_code"] == "ROOM_PROPORTION_SANITY"]
    titles = " ".join(i["title"] for i in prop_issues)
    assert "面积比例偏大" in titles
    assert "轮廓重叠" in titles
    assert "缺少出入动线门洞" in titles
    assert report["error_count"] >= 1


def test_floorplan_vlm_geometry_sanitizer_and_auto_doors():
    from app.services.floorplan_importer import _sanitize_vlm_geometry, _synthesize_doors_for_rooms

    # Noisy VLM output: 0.4m overlap between living & kitchen, 0.25m floating gap to bedroom, wrong overall scale
    noisy = [
        {"id": "living", "name": "客餐厅", "room_type": "living", "x": 0.0, "z": 0.0, "width": 4.0, "depth": 6.0},
        {"id": "kitchen", "name": "厨房", "room_type": "kitchen", "x": 2.9, "z": -1.5, "width": 2.6, "depth": 2.4},
        {"id": "bed1", "name": "主卧", "room_type": "bedroom", "x": -3.95, "z": 0.5, "width": 3.4, "depth": 3.6},
        {"id": "bath1", "name": "卫浴", "room_type": "bathroom", "x": -3.0, "z": -2.3, "width": 2.0, "depth": 2.0},
    ]
    sanitized, corrections = _sanitize_vlm_geometry(noisy, target_area_sqm=68.0)
    doors = _synthesize_doors_for_rooms(sanitized)

    assert len(corrections) >= 2
    assert any(d["kind"] == "entry" for d in doors)
    assert len(doors) >= 3

    # Verify zero room overlap errors after sanitization
    report = validate_spatial_plan({"rooms": sanitized, "doors": doors, "demolished_walls": []})
    overlap_errors = [
        i for i in report["issues"]
        if i["rule_code"] == "ROOM_PROPORTION_SANITY" and i["severity"] == "error"
    ]
    assert overlap_errors == []


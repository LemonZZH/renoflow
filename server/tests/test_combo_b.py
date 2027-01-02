"""Tests for 3D Spatial Geometry Validator & 10-Year Concealed Works Handover Dossier (Combo B)."""
from __future__ import annotations

from copy import deepcopy

from app import models as m
from app.db import SessionLocal
from app.security import create_token
from app.services.spatial import _BASE_ROOMS, _build_room_catalog_items
from app.services.spatial_validator import validate_spatial_plan

P = "/api/v1"


def _seed_org_and_users(org_id: str):
    with SessionLocal() as db:
        db.add(m.Organization(id=org_id, name="南山旗舰精装工作室"))
        db.flush()
        staff = m.User(organization_id=org_id, name="陈工长", role="company_admin")
        owner = m.User(organization_id=org_id, name="南山业主林女士", role="customer")
        stranger = m.User(organization_id=org_id, name="无关业主王先生", role="customer")
        db.add_all([staff, owner, stranger])
        db.commit()
        return (
            {"Authorization": "Bearer " + create_token(staff)},
            {"Authorization": "Bearer " + create_token(owner)},
            {"Authorization": "Bearer " + create_token(stranger)},
        )


def _default_rooms_payload() -> list[dict]:
    rooms = []
    for base in _BASE_ROOMS:
        r = {
            "id": base["id"],
            "name": base["name"],
            "room_type": base["room_type"],
            "x": base["x"],
            "z": base["z"],
            "width": base["width"],
            "depth": base["depth"],
            "height": base["height"],
            "area_sqm": base["base_area"],
            "catalog_items": _build_room_catalog_items(base.get("default_catalog", ())),
            "concealed_systems": [dict(c) for c in base.get("default_concealed", ())],
        }
        rooms.append(r)
    return rooms


# ---------------------------------------------------------------------------
# 1. Unit tests for all 5 spatial validator rules + clean default pass
# ---------------------------------------------------------------------------

def test_spatial_validator_default_showcase_passes_cleanly():
    report = validate_spatial_plan({"rooms": _default_rooms_payload()})
    assert report["rules_checked"] == 7
    assert report["error_count"] == 0
    assert report["score"] >= 85
    assert report["status"] in {"pass", "warning"}
    assert report["total_issues"] == report["error_count"] + report["warning_count"]


def test_spatial_validator_out_of_bounds():
    rooms = _default_rooms_payload()
    living = next(r for r in rooms if r["id"] == "living-dining")
    # Push sofa far outside living room east wall (x bounds: [-1.6, 5.2])
    living["catalog_items"][0]["x"] = 6.5
    report = validate_spatial_plan({"rooms": rooms})
    oob = [i for i in report["issues"] if i["rule_code"] == "OUT_OF_BOUNDS"]
    assert len(oob) >= 1
    assert oob[0]["severity"] == "error"
    assert oob[0]["room_id"] == "living-dining"
    assert report["status"] == "fail"
    assert report["score"] <= 85


def test_spatial_validator_item_overlap():
    rooms = _default_rooms_payload()
    living = next(r for r in rooms if r["id"] == "living-dining")
    sofa = next(it for it in living["catalog_items"] if it["id"] == "item-living-sofa")
    coffee = next(it for it in living["catalog_items"] if it["id"] == "item-living-coffee")
    # Place coffee table directly on top of sofa
    coffee["x"] = sofa["x"]
    coffee["z"] = sofa["z"]
    report = validate_spatial_plan({"rooms": rooms})
    overlaps = [i for i in report["issues"] if i["rule_code"] == "ITEM_OVERLAP"]
    assert len(overlaps) >= 1
    assert overlaps[0]["severity"] == "error"
    assert set(overlaps[0]["item_ids"]) == {"item-living-sofa", "item-living-coffee"}
    assert report["status"] == "fail"


def test_spatial_validator_walkway_clearance():
    # Small 2.0m x 2.0m room packed with two large beds -> coverage > 68% and narrow passage
    tight_room = {
        "id": "tiny-room",
        "name": "紧凑次卧",
        "room_type": "bedroom",
        "x": 0.0,
        "z": 0.0,
        "width": 2.4,
        "depth": 2.4,
        "catalog_items": [
            {
                "id": "big-bed",
                "sku_id": "bed-180",
                "name": "1.8m 双人床",
                "category": "furniture",
                "glb_model": "bed_double",
                "quantity": 1,
                "width_m": 1.92,
                "depth_m": 2.15,
                "x": 0.0,
                "z": 0.0,
                "rotation_y": 0.0,
            }
        ],
        "concealed_systems": [],
    }
    report = validate_spatial_plan({"rooms": [tight_room]})
    walk = [i for i in report["issues"] if i["rule_code"] == "WALKWAY_CLEARANCE"]
    assert len(walk) == 1
    assert walk[0]["severity"] == "warning"
    assert report["status"] == "warning"
    assert report["score"] == 94


def test_spatial_validator_appliance_clearance_fridge_wardrobe_and_washer():
    room = {
        "id": "utility-room",
        "name": "紧凑家政间",
        "room_type": "balcony",
        "x": 0.0,
        "z": 0.0,
        "width": 3.0,
        "depth": 1.1,
        "catalog_items": [
            {
                "id": "fridge-tight",
                "sku_id": "fridge-double",
                "name": "双开门零嵌冰箱",
                "category": "appliance",
                "glb_model": "fridge",
                "quantity": 1,
                "width_m": 0.91,
                "depth_m": 0.65,
                "x": -0.9,
                "z": -0.2,
                "rotation_y": 0.0,  # front faces +z -> wall at z=+0.55, fridge front at +0.125 -> 0.425m < 0.65m
            },
            {
                "id": "wardrobe-tight",
                "sku_id": "cab-wardrobe-full",
                "name": "通顶衣柜",
                "category": "fixed_cabinetry",
                "glb_model": "bookcase",
                "quantity": 1,
                "width_m": 1.0,
                "depth_m": 0.60,
                "x": 0.2,
                "z": -0.2,
                "rotation_y": 0.0,  # front at +0.10 -> 0.45m < 0.60m
            },
            {
                "id": "washer-no-plumbing",
                "sku_id": "washer-tower",
                "name": "滚筒洗烘一体塔",
                "category": "appliance",
                "glb_model": "washer",
                "quantity": 1,
                "width_m": 0.62,
                "depth_m": 0.64,
                "x": 1.1,
                "z": 0.0,
                "rotation_y": 0.0,
            },
        ],
        "concealed_systems": [],  # missing water_supply + drainage for washer-tower
    }
    report = validate_spatial_plan({"rooms": [room]})
    app_issues = [i for i in report["issues"] if i["rule_code"] == "APPLIANCE_CLEARANCE"]
    flagged_ids = {item_id for issue in app_issues for item_id in issue["item_ids"]}
    assert {"fridge-tight", "wardrobe-tight", "washer-no-plumbing"}.issubset(flagged_ids)
    assert all(i["severity"] == "warning" for i in app_issues)


def test_spatial_validator_gas_safety_redline():
    # Case A: gas concealed system with un-negated "暗埋" -> error
    rooms_a = _default_rooms_payload()
    kitchen_a = next(r for r in rooms_a if r["id"] == "kitchen")
    gas_a = next(c for c in kitchen_a["concealed_systems"] if c["system_type"] == "gas")
    gas_a["spec"] = "燃气立管暗埋入墙内并用木柜封死"
    rep_a = validate_spatial_plan({"rooms": rooms_a})
    gas_errs = [i for i in rep_a["issues"] if i["rule_code"] == "GAS_SAFETY_REDLINE" and i["severity"] == "error"]
    assert len(gas_errs) == 1
    assert rep_a["status"] == "fail"

    # Case B: kitchen has gas-stove-set but no gas concealed system -> warning
    rooms_b = _default_rooms_payload()
    kitchen_b = next(r for r in rooms_b if r["id"] == "kitchen")
    kitchen_b["concealed_systems"] = [c for c in kitchen_b["concealed_systems"] if c["system_type"] != "gas"]
    rep_b = validate_spatial_plan({"rooms": rooms_b})
    gas_warns = [i for i in rep_b["issues"] if i["rule_code"] == "GAS_SAFETY_REDLINE" and i["severity"] == "warning"]
    assert len(gas_warns) == 1
    assert rep_b["status"] == "warning"


# ---------------------------------------------------------------------------
# 2. API tests: /spatial-plan, /spatial-plan/validate, /handover-dossier
# ---------------------------------------------------------------------------

def test_spatial_plan_validate_and_handover_dossier_end_to_end(client):
    staff_h, owner_h, stranger_h = _seed_org_and_users("org-combo-b")

    seed = client.post(f"{P}/projects/seed-showcase", headers=staff_h)
    assert seed.status_code == 201, seed.text
    pid = seed.json()["project_id"]

    # GET /spatial-plan automatically includes live validation report
    plan_resp = client.get(f"{P}/projects/{pid}/spatial-plan", headers=staff_h)
    assert plan_resp.status_code == 200, plan_resp.text
    plan = plan_resp.json()
    assert "validation" in plan
    assert plan["validation"]["rules_checked"] == 7
    assert plan["validation"]["error_count"] == 0
    assert plan["validation"]["score"] >= 85

    # POST /spatial-plan/validate without body validates persisted plan (staff & owning customer)
    val_saved = client.post(f"{P}/projects/{pid}/spatial-plan/validate", headers=staff_h)
    assert val_saved.status_code == 200, val_saved.text
    assert val_saved.json()["score"] >= 85
    assert val_saved.json()["error_count"] == 0

    val_owner = client.post(f"{P}/projects/{pid}/spatial-plan/validate", headers=owner_h)
    assert val_owner.status_code == 200

    # Unrelated customer gets 404
    assert client.post(f"{P}/projects/{pid}/spatial-plan/validate", headers=stranger_h).status_code == 404

    # POST /spatial-plan/validate with modified draft payload detects injected violations without persisting
    draft_rooms = deepcopy(plan["rooms"])
    draft_living = next(r for r in draft_rooms if r["id"] == "living-dining")
    draft_living["catalog_items"][0]["x"] = 9.5  # OUT_OF_BOUNDS
    val_draft = client.post(
        f"{P}/projects/{pid}/spatial-plan/validate",
        headers=staff_h,
        json={"rooms": draft_rooms, "style": plan["style"]},
    )
    assert val_draft.status_code == 200, val_draft.text
    draft_rep = val_draft.json()
    assert draft_rep["status"] == "fail"
    assert draft_rep["error_count"] >= 1
    assert any(i["rule_code"] == "OUT_OF_BOUNDS" for i in draft_rep["issues"])

    # GET /handover-dossier — staff & owning customer 200, unrelated customer 404
    dossier_resp = client.get(f"{P}/projects/{pid}/handover-dossier", headers=staff_h)
    assert dossier_resp.status_code == 200, dossier_resp.text
    dossier = dossier_resp.json()

    assert dossier["archive_code"] == f"RF-DOC-{pid[:8].upper()}"
    assert dossier["generated_at"]
    assert dossier["project"]["id"] == pid
    assert dossier["project"]["service_tier"] == "vip_patrol"
    assert dossier["project"]["service_tier_label"] == "VIP 每日云监理"
    assert dossier["project"]["organization_name"] == "南山旗舰精装工作室"
    assert dossier["project"]["total_area_sqm"] > 90
    assert dossier["customer"]["name"] == "南山业主林女士"
    assert dossier["customer"]["marketing_consent"] is True

    # Budget BOM totals
    bom = dossier["budget_bom"]
    assert bom["estimated_total_yuan"] > 0
    assert bom["total_budget_yuan"] == bom["estimated_total_yuan"]
    assert bom["hard_finish_yuan"] > 0
    assert bom["catalog_items_yuan"] > 0
    assert len(bom["rooms"]) == 6
    assert len(bom["sku_summary"]) > 0

    # Spatial validation embedded
    assert dossier["spatial_validation"]["rules_checked"] == 7
    assert dossier["spatial_validation"]["score"] >= 85

    # Concealed archive + maintenance tips + summary
    archive = dossier["concealed_archive"]
    assert len(archive) >= 6
    assert all(item["maintenance_tip"] and item["system_label"] for item in archive)
    csum = dossier["concealed_summary"]
    assert csum["total"] == len(archive)
    assert csum["verified"] + csum["in_progress"] + csum["planned"] + csum["issue"] == csum["total"]
    assert len(dossier["concealed_rooms"]) >= 4

    # 4 seeded renders & 3 seeded published inspections
    assert len(dossier["renders"]) == 6
    assert all(r["status"] in {"published", "approved", "revision_requested"} for r in dossier["renders"])
    assert len(dossier["inspections"]) == 3
    assert all(i["inspector_name"] for i in dossier["inspections"])

    # Tasks & changes & warranty terms
    assert dossier["tasks_summary"]["total"] == 5
    assert dossier["tasks_summary"]["done"] == 3
    assert dossier["tasks_summary"]["in_progress"] == 1
    assert dossier["tasks_summary"]["todo"] == 1
    assert dossier["tasks_summary"]["completion_pct"] == 60
    assert len(dossier["changes"]) == 1
    assert dossier["changes"][0]["status"] == "awaiting_customer"
    assert len(dossier["warranty_terms"]) == 4

    # Owning customer gets 200; unrelated customer gets 404
    owner_dossier = client.get(f"{P}/projects/{pid}/handover-dossier", headers=owner_h)
    assert owner_dossier.status_code == 200
    assert owner_dossier.json()["archive_code"] == dossier["archive_code"]

    stranger_dossier = client.get(f"{P}/projects/{pid}/handover-dossier", headers=stranger_h)
    assert stranger_dossier.status_code == 404


def test_spatial_validator_wall_demolition_safety_and_persistence(client):
    """Rule 6: demolished kitchen/bathroom interior walls trigger domain safety warnings and persist cleanly."""
    rooms = _default_rooms_payload()
    # Unit test: kitchen <-> living-dining open-plan demolition emits open-kitchen gas warning
    rep_kitchen = validate_spatial_plan({
        "rooms": rooms,
        "demolished_walls": ["pair:living-dining|kitchen"],
    })
    assert rep_kitchen["rules_checked"] == 7
    demo_issues = [i for i in rep_kitchen["issues"] if i["rule_code"] == "WALL_DEMOLITION_SAFETY"]
    assert len(demo_issues) == 1
    assert demo_issues[0]["room_id"] == "kitchen"
    assert demo_issues[0]["severity"] == "warning"

    # Unit test: bathroom-master <-> bedroom-master demolition emits waterproofing warning; non-adjacent pair ignored
    rep_bath = validate_spatial_plan({
        "rooms": rooms,
        "demolished_walls": ["pair:bathroom-master|bedroom-master", "pair:balcony|kitchen"],
    })
    bath_issues = [i for i in rep_bath["issues"] if i["rule_code"] == "WALL_DEMOLITION_SAFETY"]
    assert len(bath_issues) == 1
    assert bath_issues[0]["room_id"] == "bathroom-master"

    # API round-trip: PUT persists canonicalized demolished_walls, GET & POST /validate reflect them
    staff_h, _, _ = _seed_org_and_users("org-wall-demo")
    seed = client.post(f"{P}/projects/seed-showcase", headers=staff_h)
    assert seed.status_code == 201
    pid = seed.json()["project_id"]

    plan = client.get(f"{P}/projects/{pid}/spatial-plan", headers=staff_h).json()
    assert plan["demolished_walls"] == []

    put_resp = client.put(
        f"{P}/projects/{pid}/spatial-plan",
        headers=staff_h,
        json={
            "rooms": plan["rooms"],
            "style": plan["style"],
            "demolished_walls": ["pair:living-dining|kitchen", "pair:unknown|kitchen", "kitchen|living-dining"],
        },
    )
    assert put_resp.status_code == 200, put_resp.text
    saved = put_resp.json()
    assert saved["demolished_walls"] == ["pair:kitchen|living-dining"]
    assert any(i["rule_code"] == "WALL_DEMOLITION_SAFETY" for i in saved["validation"]["issues"])

    reloaded = client.get(f"{P}/projects/{pid}/spatial-plan", headers=staff_h).json()
    assert reloaded["demolished_walls"] == ["pair:kitchen|living-dining"]

    val_resp = client.post(f"{P}/projects/{pid}/spatial-plan/validate", headers=staff_h)
    assert val_resp.status_code == 200
    assert any(i["rule_code"] == "WALL_DEMOLITION_SAFETY" for i in val_resp.json()["issues"])

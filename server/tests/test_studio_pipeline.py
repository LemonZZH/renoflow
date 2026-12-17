"""End-to-end tests for Router #9 (studio): Catalog, Concealed Systems, AI Room Render Studio, and AI Vision Site Inspections."""
from __future__ import annotations

import base64
from io import BytesIO
import json

import httpx
from PIL import Image, ImageDraw

from app import models as m
from app import schemas as s
from app.config import settings
from app.db import SessionLocal
from app.security import create_token
from app.services.catalog import get_catalog_item

P = "/api/v1"


def _make_png_bytes(width: int = 240, height: int = 160, color=(235, 224, 210)) -> bytes:
    img = Image.new("RGB", (width, height), color)
    draw = ImageDraw.Draw(img)
    draw.rectangle([16, 16, width - 16, height - 16], outline=(80, 110, 95), width=4)
    buf = BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


def _seed_studio_fixture():
    with SessionLocal() as db:
        for oid, oname in (("org-studio", "智筑云监理工作室"), ("org-studio-other", "外部对比工作室")):
            if not db.get(m.Organization, oid):
                db.add(m.Organization(id=oid, name=oname))
        db.flush()

        staff = m.User(organization_id="org-studio", name="陈监理", role="project_manager")
        cust_owner = m.User(organization_id="org-studio", name="林业主", role="customer")
        cust_other = m.User(organization_id="org-studio", name="王业主", role="customer")
        other_staff = m.User(organization_id="org-studio-other", name="外部员工", role="company_admin")
        db.add_all([staff, cust_owner, cust_other, other_staff])
        db.flush()

        lead = m.Lead(
            organization_id="org-studio",
            customer_user_id=cust_owner.id,
            customer_name="林业主",
            status="converted",
            profile_json={"area": "108平米", "budget": "28万", "style": "现代原木奶油风"},
        )
        db.add(lead)
        db.flush()

        project = m.Project(
            organization_id="org-studio",
            lead_id=lead.id,
            name="云栖府 108㎡ 全屋精装",
            address="云栖府 5 栋 1802",
            status="construction",
        )
        db.add(project)
        db.commit()

        return {
            "project_id": project.id,
            "staff_headers": {"Authorization": f"Bearer {create_token(staff)}"},
            "owner_headers": {"Authorization": f"Bearer {create_token(cust_owner)}"},
            "other_cust_headers": {"Authorization": f"Bearer {create_token(cust_other)}"},
            "other_org_headers": {"Authorization": f"Bearer {create_token(other_staff)}"},
        }


def test_catalog_items_filtering_and_curated_skus(client):
    ctx = _seed_studio_fixture()

    # Unauthenticated blocked
    assert client.get(f"{P}/catalog/items").status_code == 401

    all_res = client.get(f"{P}/catalog/items", headers=ctx["staff_headers"])
    assert all_res.status_code == 200, all_res.text
    payload = all_res.json()
    assert payload["total"] >= 28
    assert set(payload["categories"]) == {"appliance", "furniture", "fixed_cabinetry", "hard_finish"}

    sku_ids = {item["sku_id"] for item in payload["items"]}
    for required_sku in (
        "fridge-double",
        "fridge-single",
        "washer-tower",
        "sofa-3seat",
        "rocking-chair",
        "plant-fiddle",
        "cab-kitchen-l",
        "cab-wardrobe-full",
        "finish-warm-wood-cream",
        "finish-wet-microcement",
    ):
        assert required_sku in sku_ids

    # Category + query filters
    fridge_res = client.get(f"{P}/catalog/items?category=appliance&q=冰箱", headers=ctx["owner_headers"])
    assert fridge_res.status_code == 200
    fridge_ids = {item["sku_id"] for item in fridge_res.json()["items"]}
    assert fridge_ids == {"fridge-double", "fridge-single"}

    hf_res = client.get(f"{P}/catalog/items?category=hard_finish", headers=ctx["staff_headers"])
    assert hf_res.status_code == 200
    hf_items = hf_res.json()["items"]
    assert len(hf_items) == 4
    for preset in hf_items:
        assert preset["floor_material"]
        assert preset["wall_finish"]
        assert preset["ceiling_type"]
        assert preset["style_palette"]
        assert preset["unit_price_per_sqm"] > 0

    bath_res = client.get(f"{P}/catalog/items?room_type=bathroom", headers=ctx["staff_headers"])
    assert bath_res.status_code == 200
    assert any(it["sku_id"] == "smart-toilet" for it in bath_res.json()["items"])


def test_spatial_plan_concealed_systems_and_catalog_budget_recompute(client):
    ctx = _seed_studio_fixture()

    res = client.get(f"/api/v1/projects/{ctx['project_id']}/spatial-plan", headers=ctx["staff_headers"])
    assert res.status_code == 200, res.text
    plan = res.json()
    rooms_by_id = {r["id"]: r for r in plan["rooms"]}

    # Verify concealed systems populated per room
    bath_cs = {c["system_type"] for c in rooms_by_id["bathroom-master"]["concealed_systems"]}
    assert {"waterproofing", "water_supply", "drainage", "electrical"}.issubset(bath_cs)
    kitchen_cs = {c["system_type"] for c in rooms_by_id["kitchen"]["concealed_systems"]}
    assert {"gas", "water_supply", "electrical", "fixed_cabinetry"}.issubset(kitchen_cs)
    balcony_cs = {c["system_type"] for c in rooms_by_id["balcony"]["concealed_systems"]}
    assert {"water_supply", "drainage", "waterproofing"}.issubset(balcony_cs)

    assert plan["summary"]["concealed_total_count"] >= 15
    assert plan["summary"]["concealed_verified_count"] >= 1
    assert plan["summary"]["catalog_item_count"] >= 20

    # Swap fridge-double -> fridge-single in kitchen and mark a concealed system verified
    single_fridge = get_catalog_item("fridge-single")
    assert single_fridge is not None
    edited_rooms = plan["rooms"]
    for r in edited_rooms:
        if r["id"] == "kitchen":
            for idx, it in enumerate(r["catalog_items"]):
                if it["sku_id"] == "fridge-double":
                    r["catalog_items"][idx] = {
                        **it,
                        "sku_id": single_fridge["sku_id"],
                        "name": single_fridge["name"],
                        "variant": single_fridge["variant"],
                        "unit_price_yuan": single_fridge["unit_price_yuan"],
                        "width_m": single_fridge["width_m"],
                    }
            for cs in r["concealed_systems"]:
                if cs["system_type"] == "water_supply":
                    cs["status"] = "verified"

    put_res = client.put(
        f"/api/v1/projects/{ctx['project_id']}/spatial-plan",
        headers=ctx["staff_headers"],
        json={
            "unit": plan["unit"],
            "total_area_sqm": plan["total_area_sqm"],
            "style": plan["style"],
            "rooms": edited_rooms,
        },
    )
    assert put_res.status_code == 200, put_res.text
    saved = put_res.json()
    saved_kitchen = {r["id"]: r for r in saved["rooms"]}["kitchen"]
    # Recomputed kitchen budget must match exact hard_finish + updated catalog_items sum
    expected_catalog_sum = sum(it["unit_price_yuan"] * it["quantity"] for it in saved_kitchen["catalog_items"])
    expected_hard = saved_kitchen["area_sqm"] * saved_kitchen["hard_finish"]["unit_price_per_sqm"]
    expected_kitchen_budget = int(round((expected_hard + expected_catalog_sum) / 100.0) * 100)
    assert saved_kitchen["budget_estimate_yuan"] == expected_kitchen_budget
    assert saved["summary"]["concealed_verified_count"] == plan["summary"]["concealed_verified_count"] + 1


def test_service_package_vip_toggle_and_rbac(client):
    ctx = _seed_studio_fixture()

    pkg0 = client.get(f"{P}/projects/{ctx['project_id']}/service-package", headers=ctx["owner_headers"])
    assert pkg0.status_code == 200
    assert pkg0.json()["service_tier"] == "standard"

    # Customer cannot change service tier
    cust_patch = client.patch(
        f"{P}/projects/{ctx['project_id']}/service-package",
        headers=ctx["owner_headers"],
        json={"service_tier": "vip_patrol"},
    )
    assert cust_patch.status_code == 403

    # Cross-customer / cross-org isolated with 404
    assert client.get(f"{P}/projects/{ctx['project_id']}/service-package", headers=ctx["other_cust_headers"]).status_code == 404
    assert client.get(f"{P}/projects/{ctx['project_id']}/service-package", headers=ctx["other_org_headers"]).status_code == 404

    # Staff upgrades to vip_patrol
    upgraded = client.patch(
        f"{P}/projects/{ctx['project_id']}/service-package",
        headers=ctx["staff_headers"],
        json={"service_tier": "vip_patrol"},
    )
    assert upgraded.status_code == 200
    assert upgraded.json()["service_tier"] == "vip_patrol"
    assert "VIP" in upgraded.json()["label"]

    # Reflected in project detail as well
    detail = client.get(f"{P}/projects/{ctx['project_id']}", headers=ctx["owner_headers"]).json()
    assert detail["project"]["service_tier"] == "vip_patrol"


def test_room_render_prompt_ready_ai_generated_upload_and_customer_review(client, monkeypatch):
    ctx = _seed_studio_fixture()
    snap_png = _make_png_bytes(320, 200, color=(215, 205, 190))
    snap_b64 = "data:image/png;base64," + base64.b64encode(snap_png).decode("ascii")

    # 1) Unconfigured AI_IMAGE_BASE_URL -> honest prompt_ready with saved 3D snapshot
    gen_draft = client.post(
        f"{P}/projects/{ctx['project_id']}/renders/generate",
        headers=ctx["staff_headers"],
        json={
            "room_id": "kitchen",
            "extra_notes": "强调奶油白零嵌双开门冰箱与岩板台面无缝衔接",
            "snapshot_b64": snap_b64,
            "publish_to_customer": False,
        },
    )
    assert gen_draft.status_code == 201, gen_draft.text
    r1 = gen_draft.json()
    assert r1["source"] == "prompt_ready"
    assert r1["status"] == "draft"
    assert r1["has_image"] is False
    assert r1["has_snapshot"] is True
    assert "双开门零嵌冰箱" in r1["prompt_zh"]
    assert "French refrigerator" in r1["prompt_en"]

    # Staff can fetch snapshot; draft render hidden from customer
    snap_resp = client.get(f"{P}/renders/{r1['id']}/image?kind=snapshot", headers=ctx["staff_headers"])
    assert snap_resp.status_code == 200
    assert snap_resp.headers["content-type"].startswith("image/png")
    assert client.get(f"{P}/renders/{r1['id']}/image", headers=ctx["staff_headers"]).status_code == 404
    assert client.get(f"{P}/projects/{ctx['project_id']}/renders", headers=ctx["owner_headers"]).json() == []
    assert client.get(f"{P}/renders/{r1['id']}/image?kind=snapshot", headers=ctx["owner_headers"]).status_code == 404

    # 2) Configured AI_IMAGE_BASE_URL -> real OpenAI /images/generations call (monkeypatched httpx.post)
    ai_png = _make_png_bytes(512, 340, color=(240, 232, 220))
    captured_img_calls = []

    def fake_img_post(url, **kwargs):
        captured_img_calls.append((url, kwargs["json"]))
        return httpx.Response(
            200,
            request=httpx.Request("POST", url),
            json={"data": [{"b64_json": base64.b64encode(ai_png).decode("ascii")}]},
        )

    monkeypatch.setattr(settings, "ai_image_base_url", "http://fake-image-api.local/v1")
    monkeypatch.setattr(settings, "ai_image_model", "gpt-image-1")
    monkeypatch.setattr("app.services.render_studio.httpx.post", fake_img_post)

    gen_ai = client.post(
        f"{P}/projects/{ctx['project_id']}/renders/generate",
        headers=ctx["staff_headers"],
        json={
            "room_id": "living-dining",
            "style": "现代原木奶油风",
            "publish_to_customer": True,
        },
    )
    assert gen_ai.status_code == 201, gen_ai.text
    r2 = gen_ai.json()
    assert r2["source"] == "ai_generated"
    assert r2["status"] == "published"
    assert r2["has_image"] is True
    assert r2["model"] == "gpt-image-1"
    assert len(captured_img_calls) == 1
    assert captured_img_calls[0][0] == "http://fake-image-api.local/v1/images/generations"
    assert captured_img_calls[0][1]["model"] == "gpt-image-1"

    # Owning customer sees published render and can download its image
    cust_list = client.get(f"{P}/projects/{ctx['project_id']}/renders", headers=ctx["owner_headers"]).json()
    assert len(cust_list) == 1 and cust_list[0]["id"] == r2["id"]
    img_resp = client.get(f"{P}/renders/{r2['id']}/image", headers=ctx["owner_headers"])
    assert img_resp.status_code == 200
    assert img_resp.content[:8] == b"\x89PNG\r\n\x1a\n"

    # Customer cannot edit prompt_en (403), but CAN approve via POST (WeChat alias) and request revision via PATCH
    bad_edit = client.patch(
        f"{P}/renders/{r2['id']}",
        headers=ctx["owner_headers"],
        json={"status": "approved", "prompt_en": "hacked"},
    )
    assert bad_edit.status_code == 403

    approve_wx = client.post(
        f"{P}/renders/{r2['id']}",
        headers=ctx["owner_headers"],
        json={"status": "approved", "customer_feedback": "客厅原木奶油色调与沙发尺寸非常满意！"},
    )
    assert approve_wx.status_code == 200, approve_wx.text
    assert approve_wx.json()["status"] == "approved"
    assert "非常满意" in approve_wx.json()["customer_feedback"]

    # 3) Designer manual upload
    up_res = client.post(
        f"{P}/projects/{ctx['project_id']}/renders/upload",
        headers=ctx["staff_headers"],
        data={"room_id": "bathroom-master", "notes": "设计师 V-Ray 精修版", "publish_to_customer": "true"},
        files={"file": ("bath_vray.png", _make_png_bytes(400, 300), "image/png")},
    )
    assert up_res.status_code == 201, up_res.text
    r3 = up_res.json()
    assert r3["source"] == "uploaded_render"
    assert r3["status"] == "published"
    assert r3["has_image"] is True

    # Cross-customer & cross-org isolation on renders
    assert client.get(f"{P}/projects/{ctx['project_id']}/renders", headers=ctx["other_cust_headers"]).status_code == 404
    assert client.get(f"{P}/renders/{r2['id']}/image", headers=ctx["other_cust_headers"]).status_code == 404
    assert client.post(
        f"{P}/renders/{r2['id']}",
        headers=ctx["other_cust_headers"],
        json={"status": "revision_requested"},
    ).status_code == 404
    assert client.get(f"{P}/renders/{r2['id']}/image", headers=ctx["other_org_headers"]).status_code == 404


def test_site_inspection_fallback_vlm_spatial_sync_and_customer_photo_access(client, monkeypatch):
    ctx = _seed_studio_fixture()

    # Upload a site photo as staff
    up = client.post(
        f"{P}/assets",
        headers=ctx["staff_headers"],
        data={"processing_consent": "true"},
        files={"file": ("bath_waterproof_day1.png", _make_png_bytes(480, 360), "image/png")},
    )
    assert up.status_code == 201, up.text
    asset_id = up.json()["id"]

    # 1) With AI_VISION=False -> honest checklist_fallback, unpublished hidden from customer
    monkeypatch.setattr(settings, "ai_vision", False)
    insp1 = client.post(
        f"{P}/projects/{ctx['project_id']}/inspections",
        headers=ctx["staff_headers"],
        json={
            "room_id": "bathroom-master",
            "phase": "waterproof",
            "asset_id": asset_id,
            "notes": "今日已涂刷第二遍防水，待蓄水闭水试验",
            "run_ai_vision": True,
            "publish_to_customer": False,
            "sync_spatial_plan": False,
        },
    )
    assert insp1.status_code == 201, insp1.text
    i1 = insp1.json()
    assert i1["ai_vision_json"]["ai_mode"] == "checklist_fallback"
    assert "AI_VISION" in (i1["ai_vision_json"]["notice"] or "")
    assert len(i1["ai_vision_json"]["checklist_items"]) >= 3

    # Unpublished inspection and its photo are NOT visible to owning customer yet
    assert client.get(f"{P}/projects/{ctx['project_id']}/inspections", headers=ctx["owner_headers"]).json() == []
    assert client.get(f"{P}/assets/{asset_id}/download", headers=ctx["owner_headers"]).status_code == 404

    # 2) With AI_VISION=True + monkeypatched VLM + sync_spatial_plan=True -> auto-pins defect & updates concealed status
    monkeypatch.setattr(settings, "ai_vision", True)
    captured_vlm = []

    def fake_vlm_post(url, **kwargs):
        captured_vlm.append(kwargs["json"])
        vlm_out = {
            "ai_mode": "vision_vlm",
            "detected_phase": "waterproof",
            "estimated_progress_pct": 72,
            "pass_status": "warning",
            "summary": "主卫墙地防水已涂刷至 1.8m，但门口门槛石处止水墩边缘存在局部漏刷需补刷。",
            "checklist_items": [
                {"item": "淋浴区墙面防水高度 ≥1800mm", "status": "pass", "note": "现场蓝色涂膜高度达标"},
                {"item": "门槛石止水墩加强涂刷", "status": "warning", "note": "门洞右侧管根附近存在微小露底"},
            ],
            "detected_defects": [
                {
                    "title": "门槛石右侧防水局部露底",
                    "severity": "critical",
                    "detail": "建议在闭水试验前对门槛石止水墩右侧补刷两遍柔韧型防水并待干透。",
                }
            ],
            "concealed_findings": [
                {
                    "system_type": "waterproofing",
                    "status": "issue",
                    "note": "AI 视觉质检发现门槛石边缘防水需补刷后再行 48h 闭水试验。",
                }
            ],
        }
        return httpx.Response(
            200,
            request=httpx.Request("POST", url),
            json={
                "choices": [{"finish_reason": "stop", "message": {"role": "assistant", "content": json.dumps(vlm_out, ensure_ascii=False)}}],
                "usage": {"prompt_tokens": 410, "completion_tokens": 190, "total_tokens": 600},
            },
        )

    monkeypatch.setattr("app.services.agent.client.httpx.post", fake_vlm_post)
    monkeypatch.setattr("app.services.agent.httpx.post", fake_vlm_post)
    monkeypatch.setattr("httpx.post", fake_vlm_post)

    insp2 = client.post(
        f"{P}/projects/{ctx['project_id']}/inspections",
        headers=ctx["staff_headers"],
        json={
            "room_id": "bathroom-master",
            "phase": "waterproof",
            "asset_id": asset_id,
            "notes": "AI 巡检复核门槛石和墙面防水",
            "run_ai_vision": True,
            "publish_to_customer": False,
            "sync_spatial_plan": True,
        },
    )
    assert insp2.status_code == 201, insp2.text
    i2 = insp2.json()
    assert i2["ai_vision_json"]["ai_mode"] == "vision_vlm"
    assert i2["pass_status"] == "warning"
    assert len(captured_vlm) == 1
    assert any(part.get("type") == "image_url" for part in captured_vlm[0]["messages"][1]["content"])

    # Verify 3D spatial plan received updated progress, risk pin, and concealed status="issue"
    plan_after = client.get(f"{P}/projects/{ctx['project_id']}/spatial-plan", headers=ctx["staff_headers"]).json()
    assert plan_after["source"] == "custom"
    bath = {r["id"]: r for r in plan_after["rooms"]}["bathroom-master"]
    # VLM claimed 72% but the deterministic waterproof-phase ceiling clamps it to 70%
    assert 70 >= bath["progress_pct"] >= 58
    assert any(p["category"] == "risk" and "门槛石右侧防水局部露底" in p["label"] for p in bath["pins"])
    wp_cs = next(cs for cs in bath["concealed_systems"] if cs["system_type"] == "waterproofing")
    assert wp_cs["status"] == "issue"
    assert plan_after["summary"]["concealed_issue_count"] >= 1

    # Staff publishes insp2 -> owning customer sees it AND can download the site photo!
    pub = client.patch(
        f"{P}/inspections/{i2['id']}",
        headers=ctx["staff_headers"],
        json={"published_to_customer": True},
    )
    assert pub.status_code == 200
    assert pub.json()["published_to_customer"] is True

    cust_insps = client.get(f"{P}/projects/{ctx['project_id']}/inspections", headers=ctx["owner_headers"]).json()
    assert len(cust_insps) == 1 and cust_insps[0]["id"] == i2["id"]
    photo_dl = client.get(f"{P}/assets/{asset_id}/download", headers=ctx["owner_headers"])
    assert photo_dl.status_code == 200

    # Cross-customer & cross-org isolation
    assert client.get(f"{P}/projects/{ctx['project_id']}/inspections", headers=ctx["other_cust_headers"]).status_code == 404
    assert client.get(f"{P}/assets/{asset_id}/download", headers=ctx["other_cust_headers"]).status_code == 404
    assert client.patch(
        f"{P}/inspections/{i2['id']}",
        headers=ctx["other_org_headers"],
        json={"published_to_customer": False},
    ).status_code == 404
    # Customer cannot PATCH inspection
    assert client.patch(
        f"{P}/inspections/{i2['id']}",
        headers=ctx["owner_headers"],
        json={"published_to_customer": False},
    ).status_code == 403


def _vlm_payload(**over) -> dict:
    base = {
        "ai_mode": "vision_vlm",
        "detected_phase": "waterproof",
        "estimated_progress_pct": 100,
        "pass_status": "pass",
        "summary": "主卫防水涂刷完成，待闭水试验。",
        "checklist_items": [],
        "detected_defects": [],
        "concealed_findings": [],
    }
    base.update(over)
    return base


def test_inspect_site_photo_one_shot_repair_recovers_malformed_vlm_json(tmp_path, monkeypatch):
    from app.services.vision_inspector import inspect_site_photo

    img = tmp_path / "site.png"
    img.write_bytes(_make_png_bytes(480, 360))
    monkeypatch.setattr(settings, "ai_vision", True)

    calls: list[dict] = []

    class FlakyProvider:
        def _request_message(self, messages, *, operation="chat", **kw):
            calls.append({"op": operation, "messages": messages})
            if operation == "site_inspection_vision":
                # estimated_progress_pct out of range -> ValidationError
                bad = _vlm_payload(estimated_progress_pct=180)
                return {"content": json.dumps(bad, ensure_ascii=False)}, None
            return {"content": json.dumps(_vlm_payload(estimated_progress_pct=60), ensure_ascii=False)}, None

    res = inspect_site_photo(FlakyProvider(), img, "主卫", "waterproof", "")
    assert res.ai_mode == "vision_vlm"
    assert res.estimated_progress_pct == 60
    assert [c["op"] for c in calls] == ["site_inspection_vision", "site_inspection_repair"]
    # Repair request is text-only (no image payload)
    assert all(isinstance(m_["content"], str) for m_ in calls[1]["messages"])
    assert res.model_dump(mode="json")["repaired"] is True

    # Clean first attempt: no repair call, repaired=False
    calls.clear()

    class GoodProvider:
        def _request_message(self, messages, *, operation="chat", **kw):
            calls.append(operation)
            return {"content": json.dumps(_vlm_payload(estimated_progress_pct=60))}, None

    ok = inspect_site_photo(GoodProvider(), img, "主卫", "waterproof", "")
    assert calls == ["site_inspection_vision"]
    assert ok.model_dump(mode="json")["repaired"] is False

    # Repair output still carries an out-of-enum concealed status -> invalid element pruned, not invented
    class StubbornProvider:
        def _request_message(self, messages, *, operation="chat", **kw):
            findings = [
                {"system_type": "water_supply", "status": "in_progress", "note": "ok"},
                {"system_type": "gas", "status": "not_visible", "note": "无法确认"},
            ]
            if operation == "site_inspection_vision":
                return {"content": json.dumps(_vlm_payload(concealed_findings=findings, estimated_progress_pct=180))}, None
            return {"content": json.dumps(_vlm_payload(concealed_findings=findings))}, None

    pr = inspect_site_photo(StubbornProvider(), img, "主卫", "waterproof", "")
    assert pr.ai_mode == "vision_vlm" and pr.model_dump(mode="json")["repaired"] is True
    assert [f.system_type for f in pr.concealed_findings] == ["water_supply"]

    # Repair also fails -> honest checklist_fallback
    class BrokenProvider:
        def _request_message(self, messages, *, operation="chat", **kw):
            return {"content": "not json at all"}, None

    fb = inspect_site_photo(BrokenProvider(), img, "主卫", "waterproof", "")
    assert fb.ai_mode == "checklist_fallback"


def _run_sync(monkeypatch, room, ai_result):
    from app.services import vision_inspector as vi

    plan = s.SpatialPlanOut(
        project_id="p1", source="custom", total_area_sqm=10, style="现代", rooms=[room]
    )
    saved: list[s.SpatialPlanUpdate] = []
    monkeypatch.setattr(vi, "get_project_spatial_plan", lambda *a, **k: plan)
    monkeypatch.setattr(vi, "save_project_spatial_plan", lambda proj, upd: saved.append(upd))
    assert vi.sync_inspection_to_spatial_plan(
        None, None, room_id=room.id, ai_result=ai_result, inspection_id="insp12345678"
    )
    return saved[0].rooms[0]


def _room(**over) -> s.SpatialRoom:
    data = dict(
        id="bath", name="主卫", room_type="bathroom", x=0, z=0, width=2.0, depth=2.0, area_sqm=4.0,
        phase="waterproof", progress_pct=40,
        concealed_systems=[
            {"id": "cs1", "system_type": "waterproofing", "status": "in_progress", "checkpoint_note": "原备注"},
            {"id": "cs2", "system_type": "electrical", "status": "verified", "checkpoint_note": ""},
        ],
    )
    data.update(over)
    return s.SpatialRoom(**data)


def test_sync_clamps_progress_to_phase_ceiling_and_never_regresses(monkeypatch):
    # VLM claims 100% during waterproof phase -> capped at 70
    out = _run_sync(monkeypatch, _room(), s.SiteInspectionAIResult(**_vlm_payload(estimated_progress_pct=100)))
    assert out.progress_pct == 70
    # Low VLM estimate never lowers existing progress
    out = _run_sync(monkeypatch, _room(progress_pct=65), s.SiteInspectionAIResult(**_vlm_payload(estimated_progress_pct=30)))
    assert out.progress_pct == 65
    # mep ceiling 55
    out = _run_sync(
        monkeypatch, _room(phase="mep", progress_pct=10),
        s.SiteInspectionAIResult(**_vlm_payload(detected_phase="mep", estimated_progress_pct=99)),
    )
    assert out.progress_pct == 55


def test_sync_concealed_status_is_monotonic_but_issue_surfaces(monkeypatch):
    findings = [
        {"system_type": "waterproofing", "status": "planned", "note": "VLM 误判为计划中"},
        {"system_type": "electrical", "status": "in_progress", "note": "回退尝试"},
    ]
    out = _run_sync(monkeypatch, _room(), s.SiteInspectionAIResult(**_vlm_payload(concealed_findings=findings)))
    by_type = {cs["system_type"]: cs for cs in out.concealed_systems}
    assert by_type["waterproofing"]["status"] == "in_progress"  # not regressed to planned
    assert by_type["electrical"]["status"] == "verified"  # not regressed to in_progress

    # Forward progress is allowed
    fwd = [{"system_type": "waterproofing", "status": "verified", "note": "闭水通过"}]
    out = _run_sync(monkeypatch, _room(), s.SiteInspectionAIResult(**_vlm_payload(concealed_findings=fwd)))
    assert {cs["system_type"]: cs for cs in out.concealed_systems}["waterproofing"]["status"] == "verified"

    # `issue` always overrides, even over verified
    iss = [{"system_type": "electrical", "status": "issue", "note": "强弱电间距不足"}]
    out = _run_sync(monkeypatch, _room(), s.SiteInspectionAIResult(**_vlm_payload(concealed_findings=iss)))
    assert {cs["system_type"]: cs for cs in out.concealed_systems}["electrical"]["status"] == "issue"


def test_delete_my_data_succeeds_with_renders_and_inspections(client):
    ctx = _seed_studio_fixture()
    r = client.post(
        f"{P}/projects/{ctx['project_id']}/renders/generate",
        headers=ctx["staff_headers"],
        json={"room_id": "living-dining"},
    )
    assert r.status_code == 201
    i = client.post(
        f"{P}/projects/{ctx['project_id']}/inspections",
        headers=ctx["staff_headers"],
        json={"room_id": "living-dining", "run_ai_vision": False},
    )
    assert i.status_code == 201

    del_res = client.delete(f"{P}/me/data", headers=ctx["owner_headers"])
    assert del_res.status_code == 204

"""End-to-end tests for Company Design Gene, Reference Image Translation, Zero-LLM Pricing Governance & Render Audit."""
from __future__ import annotations

from io import BytesIO
from PIL import Image

from app.config import settings
from app.services.pricing_engine import calculate_deterministic_boq
from app import models as m


def _demo_login(client, role: str, name: str, sandbox_id: str | None = None) -> tuple[dict[str, str], str]:
    payload: dict[str, str] = {"role": role, "name": name}
    if sandbox_id:
        payload["sandbox_id"] = sandbox_id
    res = client.post("/api/v1/auth/demo-login", json=payload)
    assert res.status_code == 200, res.text
    data = res.json()
    return {"Authorization": f"Bearer {data['access_token']}"}, data["sandbox_id"]


def _seed_project(client, headers: dict[str, str]) -> str:
    res = client.post("/api/v1/projects/seed-showcase", headers=headers)
    assert res.status_code == 201, res.text
    return res.json()["project_id"]


def _upload_sample_image(client, headers: dict[str, str], filename: str = "xhs_cream_ref.png") -> str:
    buf = BytesIO()
    Image.new("RGB", (320, 240), color=(244, 236, 224)).save(buf, format="PNG")
    res = client.post(
        "/api/v1/assets",
        headers=headers,
        data={"processing_consent": "true"},
        files={"file": (filename, buf.getvalue(), "image/png")},
    )
    assert res.status_code == 201, res.text
    return res.json()["id"]


def test_pricing_policy_defaults_and_admin_rbac(client, monkeypatch):
    monkeypatch.setattr(settings, "demo_mode", True)
    admin_h, sb = _demo_login(client, "company_admin", "周管理员")
    designer_h, _ = _demo_login(client, "designer", "林设计师", sandbox_id=sb)
    cust_h, _ = _demo_login(client, "customer", "陈业主", sandbox_id=sb)

    # Staff can read full policy; default mode MUST be manual_approval_only
    res = client.get("/api/v1/company/pricing-policy", headers=designer_h)
    assert res.status_code == 200
    body = res.json()
    assert body["price_display_mode"] == "manual_approval_only"
    assert body["floor_lite_yuan_sqm"] == 1600
    assert body["floor_standard_yuan_sqm"] == 2200
    assert body["floor_bespoke_yuan_sqm"] == 3200
    assert body["min_gross_margin_pct"] == 28.0
    assert body["can_edit"] is False

    # Customer cannot access staff pricing-policy endpoint
    assert client.get("/api/v1/company/pricing-policy", headers=cust_h).status_code == 403

    # Non-admin staff cannot modify company pricing policy
    r_forbid = client.put(
        "/api/v1/company/pricing-policy",
        headers=designer_h,
        json={"price_display_mode": "conservative_range_only"},
    )
    assert r_forbid.status_code == 403

    # Admin validation rejects inverted floor prices
    r_bad = client.put(
        "/api/v1/company/pricing-policy",
        headers=admin_h,
        json={"floor_lite_yuan_sqm": 3000, "floor_standard_yuan_sqm": 2200},
    )
    assert r_bad.status_code == 422

    # Admin can update pricing policy cleanly
    r_ok = client.put(
        "/api/v1/company/pricing-policy",
        headers=admin_h,
        json={"price_display_mode": "conservative_range_only", "range_buffer_min_pct": 5.0, "range_buffer_max_pct": 18.0},
    )
    assert r_ok.status_code == 200
    assert r_ok.json()["price_display_mode"] == "conservative_range_only"
    assert r_ok.json()["range_buffer_max_pct"] == 18.0

    # Customer capabilities hides internal margins/floors
    cap_cust = client.get("/api/v1/company/capabilities", headers=cust_h)
    assert cap_cust.status_code == 200
    cap_data = cap_cust.json()
    assert len(cap_data["stylebooks"]) == 5
    assert len(cap_data["crafts"]) == 8
    assert "min_gross_margin_pct" not in cap_data["policy"]
    assert "floor_lite_yuan_sqm" not in cap_data["policy"]


def test_deterministic_boq_floor_guard_prevents_lowball():
    policy = m.OrganizationPricingPolicy(
        organization_id="org-test",
        price_display_mode="manual_approval_only",
        floor_lite_yuan_sqm=1600,
        floor_standard_yuan_sqm=2200,
        floor_bespoke_yuan_sqm=3200,
        old_house_surcharge_yuan_sqm=220,
        concealed_base_yuan_sqm=260,
        management_fee_pct=8.0,
        tax_pct=3.3,
        min_gross_margin_pct=28.0,
        range_buffer_min_pct=0.0,
        range_buffer_max_pct=15.0,
        validity_days=30,
        disclaimer_text="测试免责声明",
    )
    # Artificially low-unit plan that would otherwise quote far below floor
    tiny_plan = {
        "total_area_sqm": 100.0,
        "rooms": [
            {
                "id": "r1",
                "name": "客厅",
                "room_type": "living",
                "area_sqm": 100.0,
                "hard_finish": {"unit_price_per_sqm": 600},
                "catalog_items": [],
            }
        ],
    }
    boq = calculate_deterministic_boq(
        spatial_plan=tiny_plan,
        policy=policy,
        budget_tier="standard",
        is_old_house=True,
        approved_crafts=[],
        target_budget_yuan=100000,
    )
    assert boq["llm_pricing_allowed"] is False
    assert boq["floor_guard_triggered"] is True
    assert "BELOW_FLOOR_GUARD" in boq["guard_flags"]
    assert "OLD_HOUSE_SURCHARGE_APPLIED" in boq["guard_flags"]
    assert boq["estimated_total_yuan"] >= 220_000
    assert boq["line_items"]["old_house_demolition_yuan"] == 22_000
    assert boq["line_items"]["concealed_base_yuan"] == 26_000
    assert boq["line_items"]["management_fee_yuan"] > 0
    assert boq["line_items"]["tax_yuan"] > 0


def test_reference_translation_three_pricing_modes_and_margin_escalation(client, monkeypatch):
    monkeypatch.setattr(settings, "demo_mode", True)
    admin_h, sb = _demo_login(client, "company_admin", "周管理员")
    designer_h, _ = _demo_login(client, "designer", "林设计师", sandbox_id=sb)
    cust_h, _ = _demo_login(client, "customer", "南山业主", sandbox_id=sb)
    stranger_h, _ = _demo_login(client, "customer", "陌生业主")

    # Customer submits intake -> staff converts to project so cust_h is the owning homeowner
    intake = client.post(
        "/api/v1/intakes",
        headers=cust_h,
        json={"text": "108㎡南山海岸城老房翻新，希望现代原木奶油风，有娃家庭", "processing_consent": True},
    )
    assert intake.status_code == 201, intake.text
    lead_id = intake.json()["lead_id"]
    conv = client.post(f"/api/v1/leads/{lead_id}/convert-project", headers=admin_h, json={"name": "海岸城翻新项目"})
    assert conv.status_code in (200, 201), conv.text
    project_id = conv.json()["id"]
    ref_asset_id = _upload_sample_image(client, admin_h, filename="xhs_microcement_cream.png")

    # Stranger customer from another org MUST NOT access proposals
    assert client.get(f"/api/v1/projects/{project_id}/proposals", headers=stranger_h).status_code == 404

    # 1. Analyze uploaded reference inspiration image
    ana = client.post(
        f"/api/v1/projects/{project_id}/proposals/analyze-reference",
        headers=designer_h,
        json={
            "reference_asset_ids": [ref_asset_id],
            "style_note": "想要小红书同款原木奶油风，全屋无缝微水泥地面，无主灯大平顶",
        },
    )
    assert ana.status_code == 200, ana.text
    dna = ana.json()["reference_dna"]
    assert dna["reference_count"] == 1
    assert "microcement_seamless" in dna["detected_crafts"]
    assert "flat_ceiling_no_main_light" in dna["detected_crafts"]

    # 2. Generate KB-grounded proposals with low ceiling (2.52m < 2.65m) + old house + child tag
    gen = client.post(
        f"/api/v1/projects/{project_id}/proposals/generate",
        headers=designer_h,
        json={
            "target_budget_yuan": 240000,
            "ceiling_height_m": 2.52,
            "is_old_house": True,
            "household_tags": ["有娃"],
            "style_note": "小红书奶油微水泥参考图，想要开放式厨房和无主灯大平顶",
            "reference_asset_ids": [ref_asset_id],
        },
    )
    assert gen.status_code == 201, gen.text
    gen_data = gen.json()
    proposals = gen_data["proposals"]
    assert len(proposals) == 3  # budget_faithful, premium_restore, family_safe

    p0 = proposals[0]
    interceptions = {c["craft_code"]: c for c in p0["craft_interceptions"]}
    assert interceptions["microcement_seamless"]["verdict"] == "blocked_translated"
    assert interceptions["flat_ceiling_no_main_light"]["verdict"] == "blocked_translated"
    assert "2.52m < 2.65m" in interceptions["flat_ceiling_no_main_light"]["verdict_label"]
    assert p0["estimated_total_yuan"] > 0
    assert p0["internal_cost_yuan"] > 0
    assert p0["boq"]["line_items"]["old_house_demolition_yuan"] > 0
    assert p0["citations"]

    # 3. Customer view under default `manual_approval_only`: MUST hide price & internal cost
    cust_list = client.get(f"/api/v1/projects/{project_id}/proposals", headers=cust_h)
    assert cust_list.status_code == 200, cust_list.text
    cp0 = cust_list.json()["proposals"][0]
    assert cp0["client_price_view"]["price_visible"] is False
    assert cp0["client_price_view"]["price_mode"] == "manual_approval_only"
    assert "internal_cost_yuan" not in cp0
    assert "estimated_margin_pct" not in cp0
    assert cp0["boq"] is None

    # 4. Switch company policy to `conservative_range_only`: customer sees buffered range only
    assert client.put(
        "/api/v1/company/pricing-policy",
        headers=admin_h,
        json={"price_display_mode": "conservative_range_only", "range_buffer_min_pct": 0.0, "range_buffer_max_pct": 15.0},
    ).status_code == 200
    cust_range = client.get(f"/api/v1/projects/{project_id}/proposals", headers=cust_h).json()["proposals"][0]
    assert cust_range["client_price_view"]["price_visible"] is True
    assert cust_range["client_price_view"]["price_mode"] == "conservative_range_only"
    assert cust_range["client_price_view"]["display_range_max_yuan"] > cust_range["client_price_view"]["display_range_min_yuan"]
    assert cust_range["boq"] is None
    assert "internal_cost_yuan" not in cust_range

    # 5. Switch to `rule_engine_itemized`: customer sees sanitized itemized BOQ (still zero internal cost)
    assert client.put(
        "/api/v1/company/pricing-policy",
        headers=admin_h,
        json={"price_display_mode": "rule_engine_itemized"},
    ).status_code == 200
    cust_item = client.get(f"/api/v1/projects/{project_id}/proposals", headers=cust_h).json()["proposals"][0]
    assert cust_item["client_price_view"]["price_mode"] == "rule_engine_itemized"
    assert cust_item["boq"] is not None
    assert "internal_cost_yuan" not in cust_item["boq"]
    assert "estimated_margin_pct" not in cust_item["boq"]

    # Switch back to manual_approval_only for release testing
    assert client.put(
        "/api/v1/company/pricing-policy",
        headers=admin_h,
        json={"price_display_mode": "manual_approval_only"},
    ).status_code == 200

    # 6. Designer attempting below-margin release (< 28%) MUST be blocked (403)
    low_price = int(p0["internal_cost_yuan"] * 1.10)  # ~9% margin < 28%
    r_low_designer = client.post(
        f"/api/v1/projects/{project_id}/proposals/{p0['id']}/release-price",
        headers=designer_h,
        json={"released_price_yuan": low_price, "note": "想给客户大折扣"},
    )
    assert r_low_designer.status_code == 403

    # 7. Admin CAN override/release official price, and customer now sees official released price
    r_admin_rel = client.post(
        f"/api/v1/projects/{project_id}/proposals/{p0['id']}/release-price",
        headers=admin_h,
        json={"released_price_yuan": p0["estimated_total_yuan"], "note": "公司核算放行，有效期 30 天"},
    )
    assert r_admin_rel.status_code == 200, r_admin_rel.text
    cust_after_rel = client.get(f"/api/v1/projects/{project_id}/proposals", headers=cust_h).json()["proposals"]
    matched = next(x for x in cust_after_rel if x["id"] == p0["id"])
    assert matched["client_price_view"]["price_visible"] is True
    assert matched["client_price_view"]["price_mode"] == "released_official"
    assert matched["client_price_view"]["display_price_yuan"] == p0["estimated_total_yuan"]

    # 8. Approve & apply proposal into project 3D spatial_plan
    app_res = client.post(
        f"/api/v1/projects/{project_id}/proposals/{p0['id']}/approve-and-apply",
        headers=designer_h,
    )
    assert app_res.status_code == 200, app_res.text
    assert app_res.json()["proposal"]["status"] == "applied"
    assert app_res.json()["spatial_plan"]["style"] == p0["style_name"]


def test_render_stylebook_negative_prompt_and_audit_log(client, monkeypatch):
    monkeypatch.setattr(settings, "demo_mode", True)
    admin_h, _ = _demo_login(client, "company_admin", "周管理员")
    project_id = _seed_project(client, admin_h)

    # Ensure stylebooks are seeded for org
    assert client.get("/api/v1/company/capabilities", headers=admin_h).status_code == 200

    sp = client.get(f"/api/v1/projects/{project_id}/spatial-plan", headers=admin_h).json()
    room_id = sp["rooms"][0]["id"]

    # Generate render with stylebook + tier + extra negative prompts
    ren = client.post(
        f"/api/v1/projects/{project_id}/renders/generate",
        headers=admin_h,
        json={
            "room_id": room_id,
            "style": "现代原木奶油风",
            "style_code": "warm_cream_wood",
            "budget_tier": "lite",
            "extra_negative_prompts": ["seamless poured microcement floor"],
        },
    )
    assert ren.status_code == 201, ren.text
    render_data = ren.json()
    assert render_data["spec_json"]["stylebook_code"] == "warm_cream_wood"
    assert "seamless poured microcement" in render_data["spec_json"]["negative_prompt_en"]
    assert render_data["spec_json"]["geometry_lock_status"] == "prompt_only"

    # Run Render-to-BOM & craft compliance audit
    aud = client.post(
        f"/api/v1/projects/{project_id}/renders/{render_data['id']}/audit",
        headers=admin_h,
    )
    assert aud.status_code == 200, aud.text
    report = aud.json()
    assert report["overall_score"] >= 70
    assert report["audit_status"] == "pass"
    assert report["geometry_lock_status"] == "prompt_only"

    # Confirm latest_audit is embedded back on render spec_json
    renders = client.get(f"/api/v1/projects/{project_id}/renders", headers=admin_h).json()
    found = next(r for r in renders if r["id"] == render_data["id"])
    assert found["spec_json"]["latest_audit"]["id"] == report["id"]

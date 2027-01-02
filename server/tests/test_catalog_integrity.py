"""Referential integrity & pricing consistency regression tests for catalog, floorplan importer, and spatial copilot."""
from __future__ import annotations

from io import BytesIO
from PIL import Image

from app.services.catalog import CATALOG_SKU_IDS, get_catalog_item, list_catalog
from app.services.floorplan_importer import (
    _DEFAULT_SKUS_BY_TYPE,
    _HARD_FINISH_PRESET_BY_TYPE,
    import_floorplan_image,
)
from app.services.spatial_copilot import _SKU_SYNONYMS, execute_spatial_ai_command


def test_catalog_referential_integrity_across_importer_and_copilot():
    for rtype, preset_id in _HARD_FINISH_PRESET_BY_TYPE.items():
        assert preset_id in CATALOG_SKU_IDS, f"Missing hard_finish preset {preset_id} for {rtype}"
        item = get_catalog_item(preset_id)
        assert item is not None and item["category"] == "hard_finish"

    for rtype, specs in _DEFAULT_SKUS_BY_TYPE.items():
        for sku_id, _, _ in specs:
            assert sku_id in CATALOG_SKU_IDS, f"Missing default SKU {sku_id} for {rtype}"

    for _, sku_id in _SKU_SYNONYMS:
        assert sku_id in CATALOG_SKU_IDS, f"Missing synonym SKU {sku_id} in spatial_copilot"

    # Verify supply-chain enrichment on all 31 SKUs
    all_items = list_catalog()
    assert len(all_items) >= 31
    for item in all_items:
        assert item["tier"] in {"lite", "standard", "bespoke"}
        assert item["brand"]
        assert item["cost_price_yuan"] >= 0
        assert item["lead_time_days"] > 0


def test_floorplan_import_hydrates_bedroom_study_bathroom_skus():
    buf = BytesIO()
    Image.new("RGB", (640, 480), color=(245, 245, 247)).save(buf, format="PNG")
    result = import_floorplan_image(buf.getvalue(), "plan.png", target_area_sqm=108.0, style="现代原木奶油风")
    rooms_by_type = {r.room_type: r for r in result["rooms"]}
    assert any(it["sku_id"] == "bed-180" for it in rooms_by_type["bedroom"].catalog_items)
    assert any(it["sku_id"] == "study-desk" for it in rooms_by_type["study"].catalog_items)
    assert any(it["sku_id"] == "cab-vanity" for it in rooms_by_type["bathroom"].catalog_items)


def test_copilot_floor_swap_updates_budget_and_add_item_avoids_overlap():
    buf = BytesIO()
    Image.new("RGB", (640, 480), color=(245, 245, 247)).save(buf, format="PNG")
    imported = import_floorplan_image(buf.getvalue(), "plan.png", target_area_sqm=108.0)
    rooms = imported["rooms"]
    living_before = next(r for r in rooms if r.room_type == "living")
    budget_before = living_before.budget_estimate_yuan

    swap_res = execute_spatial_ai_command("客厅地板换成爵士白大理石", rooms, [])
    assert swap_res["understood"] is True
    living_after = next(r for r in swap_res["rooms"] if r.room_type == "living")
    assert living_after.budget_estimate_yuan > budget_before
    assert living_after.hard_finish["floor_unit_price_yuan"] == 420

    add_res = execute_spatial_ai_command("客厅加一个摇椅", swap_res["rooms"], swap_res["demolished_walls"])
    assert add_res["understood"] is True
    living_with_chair = next(r for r in add_res["rooms"] if r.room_type == "living")
    assert any(it["sku_id"] == "rocking-chair" for it in living_with_chair.catalog_items)
    # Ensure non-overlapping placement did not trigger ITEM_OVERLAP error in living room
    overlap_errors = [
        issue for issue in add_res["validation"]["issues"]
        if issue["code"] == "ITEM_OVERLAP" and issue.get("room_id") == living_with_chair.id
    ]
    assert not overlap_errors

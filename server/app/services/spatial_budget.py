"""Spatial renovation budget, catalog BOM, and summary aggregation helpers."""
from __future__ import annotations

import re
from typing import Any

from .. import models as m, schemas as s
from .catalog import get_catalog_item
from .spatial_defaults import _BASE_ROOMS, _HARD_FINISH_UNIT_YUAN, _ROOM_UNIT_BUDGET_YUAN

_AREA_NUM_RE = re.compile(r"(\d+(?:\.\d+)?)\s*(?:平米|平方米|平方|㎡|sqm|m2|m²)", re.IGNORECASE)
_BUDGET_WAN_RANGE_RE = re.compile(r"(\d+(?:\.\d+)?)\s*[-~至到]\s*(\d+(?:\.\d+)?)\s*万")
_BUDGET_WAN_RE = re.compile(r"(\d+(?:\.\d+)?)\s*万")
_BUDGET_YUAN_RE = re.compile(r"(\d+(?:\.\d+)?)\s*(?:元|rmb|cny|块)?", re.IGNORECASE)

def _parse_budget_yuan(raw_budget: str) -> int | None:
    text = (raw_budget or "").strip().replace(",", "")
    if not text:
        return None
    if m_range := _BUDGET_WAN_RANGE_RE.search(text):
        lo, hi = float(m_range.group(1)), float(m_range.group(2))
        yuan = int(round(((lo + hi) / 2.0) * 10_000))
        return yuan if 20_000 <= yuan <= 20_000_000 else None
    if m_wan := _BUDGET_WAN_RE.search(text):
        yuan = int(round(float(m_wan.group(1)) * 10_000))
        return yuan if 20_000 <= yuan <= 20_000_000 else None
    if m_yuan := _BUDGET_YUAN_RE.search(text):
        val = float(m_yuan.group(1))
        yuan = int(round(val * 10_000)) if 5.0 <= val <= 500.0 else int(round(val))
        return yuan if 20_000 <= yuan <= 20_000_000 else None
    return None


def _estimate_room_budget(room_type: str, area_sqm: float, scale: float = 1.0) -> int:
    unit_cost = _ROOM_UNIT_BUDGET_YUAN.get(room_type, 1750)
    raw = max(1000.0, area_sqm * unit_cost * scale)
    return int(round(raw / 100.0) * 100)


def _build_hard_finish_dict(preset_id: str, *, unit_override: int | None = None) -> dict[str, Any]:
    preset = get_catalog_item(preset_id) or {}
    unit_price = int(unit_override if unit_override is not None else (preset.get("unit_price_per_sqm") or 1380))
    return {
        "preset_id": preset.get("sku_id", preset_id),
        "preset_name": preset.get("name", "现代原木奶油套装"),
        "floor_material": preset.get("floor_material", "柔光砖 / 实木复合地板"),
        "wall_finish": preset.get("wall_finish", "环保低 VOC 哑光乳胶漆"),
        "ceiling_type": preset.get("ceiling_type", "极简边吊 + 无主灯预留"),
        "style_palette": preset.get("style_palette", "奶油白 · 浅橡木 · 暖灰"),
        "unit_price_per_sqm": unit_price,
    }


def _build_room_catalog_items(entries: tuple[dict[str, Any], ...]) -> list[dict[str, Any]]:
    items: list[dict[str, Any]] = []
    for entry in entries:
        sku = get_catalog_item(entry["sku_id"])
        if not sku:
            continue
        items.append({
            "id": entry["id"],
            "sku_id": sku["sku_id"],
            "name": sku["name"],
            "category": sku["category"],
            "glb_model": sku.get("glb_model") or "sofa",
            "variant": sku.get("variant") or "",
            "quantity": int(entry.get("quantity") or 1),
            "unit_price_yuan": int(sku.get("unit_price_yuan") or 0),
            "width_m": float(entry.get("width_m") or sku.get("width_m") or 0.6),
            "depth_m": float(entry.get("depth_m") or sku.get("depth_m") or 0.6),
            "height_m": float(entry.get("height_m") or sku.get("height_m") or 0.8),
            "x": float(entry.get("x") or 0.0),
            "z": float(entry.get("z") or 0.0),
            "rotation_y": float(entry.get("rotation_y") or 0.0),
        })
    return items


def compute_room_budget_yuan(
    room_type: str,
    area_sqm: float,
    hard_finish: dict[str, Any] | None,
    catalog_items: list[dict[str, Any]] | None,
    *,
    scale: float = 1.0,
) -> int:
    """Compute room budget: hard-finish base (area * unit_price_per_sqm) + itemized catalog SKU sum."""
    if not catalog_items:
        return _estimate_room_budget(room_type, area_sqm, scale=scale)
    hf = hard_finish if isinstance(hard_finish, dict) else {}
    raw_unit = hf.get("unit_price_per_sqm")
    try:
        hard_unit = float(raw_unit) if raw_unit and float(raw_unit) > 0 else float(_HARD_FINISH_UNIT_YUAN.get(room_type, 1380))
    except (TypeError, ValueError):
        hard_unit = float(_HARD_FINISH_UNIT_YUAN.get(room_type, 1380))
    catalog_sum = 0
    for item in catalog_items:
        if not isinstance(item, dict):
            continue
        try:
            qty = max(1, int(item.get("quantity") or 1))
            price = max(0, int(item.get("unit_price_yuan") or 0))
            if price == 0 and item.get("sku_id"):
                sku = get_catalog_item(str(item["sku_id"]))
                if sku:
                    price = int(sku.get("unit_price_yuan") or 0)
            catalog_sum += qty * price
        except (TypeError, ValueError):
            continue
    raw = max(1000.0, area_sqm * hard_unit * scale + catalog_sum)
    return int(round(raw / 100.0) * 100)


def _extract_area_style_and_budget(
    lead: m.Lead | None,
    runs: list[m.AnalysisRun],
) -> tuple[float, str, int | None]:
    base_total = sum(r["base_area"] for r in _BASE_ROOMS)
    area_sqm: float | None = None
    style: str | None = None
    budget_yuan: int | None = None

    sources: list[dict[str, Any]] = []
    if lead and isinstance(lead.profile_json, dict):
        sources.append(lead.profile_json)
    for run in runs:
        res = run.result_json or {}
        lp = res.get("lead_profile")
        if isinstance(lp, dict):
            sources.append(lp)

    for profile in sources:
        if area_sqm is None:
            raw_area = str(profile.get("area") or profile.get("面积") or "")
            if m_area := _AREA_NUM_RE.search(raw_area):
                parsed = float(m_area.group(1))
                if 20.0 <= parsed <= 1000.0:
                    area_sqm = parsed
            elif raw_area:
                digits = re.search(r"(\d+(?:\.\d+)?)", raw_area)
                if digits:
                    parsed = float(digits.group(1))
                    if 20.0 <= parsed <= 1000.0:
                        area_sqm = parsed
        if style is None:
            raw_style = str(profile.get("style") or profile.get("风格") or "").strip()
            if raw_style and raw_style not in {"未定", "待定", "未知", "无"}:
                style = raw_style[:40]
        if budget_yuan is None:
            raw_budget = str(profile.get("budget") or profile.get("预算") or "")
            parsed_budget = _parse_budget_yuan(raw_budget)
            if parsed_budget is not None:
                budget_yuan = parsed_budget

    return round(area_sqm or base_total, 1), style or "现代原木简约", budget_yuan


def compute_spatial_summary(rooms: list[s.SpatialRoom]) -> dict[str, Any]:
    if not rooms:
        return {
            "overall_progress_pct": 0,
            "active_phase": "mep",
            "room_count": 0,
            "total_rooms": 0,
            "completed_rooms": 0,
            "pin_count": 0,
            "open_pins": 0,
            "change_count": 0,
            "pending_changes": 0,
            "risk_count": 0,
            "active_risks": 0,
            "estimated_budget_yuan": 0,
            "concealed_total_count": 0,
            "concealed_verified_count": 0,
            "concealed_issue_count": 0,
            "catalog_item_count": 0,
            "phase_counts": {},
        }
    total_area = sum(r.area_sqm for r in rooms) or 1.0
    weighted_progress = round(sum(r.progress_pct * r.area_sqm for r in rooms) / total_area)
    completed = sum(1 for r in rooms if r.phase == "done" or r.progress_pct >= 100)
    all_pins = [p for r in rooms for p in r.pins]
    pending_changes = sum(1 for p in all_pins if p.category == "change" and p.severity in {"warning", "critical"})
    all_changes = sum(1 for p in all_pins if p.category == "change")
    active_risks = sum(1 for p in all_pins if p.category == "risk")
    estimated_budget_yuan = int(sum(max(0, int(r.budget_estimate_yuan or 0)) for r in rooms))

    all_concealed = [cs for r in rooms for cs in (r.concealed_systems or []) if isinstance(cs, dict)]
    concealed_verified = sum(1 for cs in all_concealed if cs.get("status") == "verified")
    concealed_issues = sum(1 for cs in all_concealed if cs.get("status") == "issue")
    catalog_item_count = sum(
        max(1, int(it.get("quantity") or 1))
        for r in rooms
        for it in (r.catalog_items or [])
        if isinstance(it, dict)
    )

    phase_counts: dict[str, int] = {}
    for r in rooms:
        phase_counts[r.phase] = phase_counts.get(r.phase, 0) + 1
    non_done_phases = {k: v for k, v in phase_counts.items() if k != "done"}
    active_phase = (
        max(non_done_phases.items(), key=lambda kv: kv[1])[0]
        if non_done_phases
        else "done"
    )
    return {
        "overall_progress_pct": int(max(0, min(100, weighted_progress))),
        "active_phase": active_phase,
        "room_count": len(rooms),
        "total_rooms": len(rooms),
        "completed_rooms": completed,
        "pin_count": len(all_pins),
        "open_pins": len(all_pins),
        "change_count": all_changes,
        "pending_changes": pending_changes,
        "risk_count": active_risks,
        "active_risks": active_risks,
        "estimated_budget_yuan": estimated_budget_yuan,
        "concealed_total_count": len(all_concealed),
        "concealed_verified_count": concealed_verified,
        "concealed_issue_count": concealed_issues,
        "catalog_item_count": catalog_item_count,
        "phase_counts": phase_counts,
    }



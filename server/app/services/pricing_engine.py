"""Deterministic zero-LLM renovation pricing engine & 3-mode company pricing governance.

Hard commercial guardrails:
1. LLMs NEVER emit prices; all pricing is calculated deterministically from company catalog & policies.
2. Mandatory hidden/overhead items (concealed MEP base, old-house demolition/haul, waste, management fee, tax).
3. Floor Price Guard (prevents accidental low-ball quotes below company minimum yuan/sqm).
4. Gross Margin Redline Guard (escalates low-margin releases exclusively to `company_admin`).
5. Strict 3-mode client projection (`manual_approval_only` | `conservative_range_only` | `rule_engine_itemized`).
"""
from __future__ import annotations

from typing import Any

from .. import models as m
from .catalog import get_catalog_item

VALID_PRICE_DISPLAY_MODES = frozenset({
    "manual_approval_only",
    "conservative_range_only",
    "rule_engine_itemized",
})

_TIER_MULTIPLIER: dict[str, float] = {
    "lite": 0.86,
    "standard": 1.0,
    "bespoke": 1.32,
}


def floor_unit_price_for_tier(policy: m.OrganizationPricingPolicy, budget_tier: str) -> int:
    tier = (budget_tier or "standard").strip().lower()
    if tier == "lite":
        return int(policy.floor_lite_yuan_sqm)
    if tier == "bespoke":
        return int(policy.floor_bespoke_yuan_sqm)
    return int(policy.floor_standard_yuan_sqm)


def calculate_deterministic_boq(
    *,
    spatial_plan: dict[str, Any],
    policy: m.OrganizationPricingPolicy,
    budget_tier: str = "standard",
    is_old_house: bool = False,
    approved_crafts: list[dict[str, Any]] | None = None,
    target_budget_yuan: int | None = None,
) -> dict[str, Any]:
    """Deterministically compute full itemized BOQ, floor guard, and internal margin."""
    tier = (budget_tier or "standard").strip().lower()
    if tier not in _TIER_MULTIPLIER:
        tier = "standard"
    tier_mult = _TIER_MULTIPLIER[tier]

    rooms = list(spatial_plan.get("rooms") or [])
    total_area = float(spatial_plan.get("total_area_sqm") or 0.0)
    if total_area <= 0 and rooms:
        total_area = sum(float(r.get("area_sqm") or 0.0) for r in rooms)
    total_area = round(max(20.0, total_area), 1)

    hard_finish_yuan = 0
    hard_finish_cost = 0
    material_waste_yuan = 0
    catalog_sku_yuan = 0
    catalog_sku_cost = 0
    room_breakdown: list[dict[str, Any]] = []

    for room in rooms:
        area = max(1.0, float(room.get("area_sqm") or 10.0))
        hf = room.get("hard_finish") or {}
        preset_id = str(hf.get("preset_id") or "")
        preset_sku = get_catalog_item(preset_id) if preset_id else None
        base_unit = int(hf.get("unit_price_per_sqm") or (preset_sku.get("unit_price_per_sqm") if preset_sku else 1280) or 1280)
        eff_unit = int(round((base_unit * tier_mult) / 10.0) * 10)
        waste_pct = float((preset_sku or {}).get("waste_rate_pct") or (6.0 if room.get("room_type") in ("kitchen", "bathroom", "balcony") else 5.0))

        room_hard = int(round(area * eff_unit))
        room_waste = int(round(room_hard * (waste_pct / 100.0)))
        hard_finish_yuan += room_hard
        material_waste_yuan += room_waste
        hard_finish_cost += int(round((room_hard + room_waste) * 0.64))

        room_skus = 0
        for it in room.get("catalog_items") or []:
            qty = max(1, int(it.get("quantity") or 1))
            sku_ref = get_catalog_item(str(it.get("sku_id") or ""))
            retail_u = int((sku_ref or {}).get("unit_price_yuan") or it.get("unit_price_yuan") or 0)
            cost_u = int((sku_ref or {}).get("cost_price_yuan") or round(retail_u * 0.68))
            line_retail = int(round(retail_u * qty * (0.92 if tier == "lite" else (1.15 if tier == "bespoke" else 1.0))))
            line_cost = int(round(cost_u * qty * (0.92 if tier == "lite" else (1.12 if tier == "bespoke" else 1.0))))
            room_skus += line_retail
            catalog_sku_yuan += line_retail
            catalog_sku_cost += line_cost

        room_breakdown.append({
            "room_id": room.get("id"),
            "room_name": room.get("name"),
            "area_sqm": round(area, 1),
            "hard_finish_yuan": room_hard,
            "waste_yuan": room_waste,
            "catalog_sku_yuan": room_skus,
            "room_subtotal_yuan": room_hard + room_waste + room_skus,
        })

    concealed_base_yuan = int(round(total_area * int(policy.concealed_base_yuan_sqm)))
    old_house_demolition_yuan = int(round(total_area * int(policy.old_house_surcharge_yuan_sqm))) if is_old_house else 0

    craft_surcharge_yuan = 0
    craft_extra_days = 0
    craft_lines: list[dict[str, Any]] = []
    for c in approved_crafts or []:
        per_sqm = int(c.get("surcharge_per_sqm_yuan") or 0)
        flat = int(c.get("flat_surcharge_yuan") or 0)
        amt = int(round(total_area * per_sqm)) + flat
        if amt > 0:
            craft_surcharge_yuan += amt
            craft_extra_days += int(c.get("extra_days") or 0)
            craft_lines.append({
                "craft_code": c.get("craft_code"),
                "name": c.get("name"),
                "amount_yuan": amt,
                "extra_days": int(c.get("extra_days") or 0),
            })

    direct_subtotal_yuan = (
        hard_finish_yuan
        + material_waste_yuan
        + catalog_sku_yuan
        + concealed_base_yuan
        + old_house_demolition_yuan
        + craft_surcharge_yuan
    )
    management_fee_yuan = int(round(direct_subtotal_yuan * (float(policy.management_fee_pct) / 100.0)))
    tax_yuan = int(round((direct_subtotal_yuan + management_fee_yuan) * (float(policy.tax_pct) / 100.0)))
    raw_total_yuan = direct_subtotal_yuan + management_fee_yuan + tax_yuan

    # Floor Price Guard (prevents accidental severe under-quoting)
    floor_per_sqm = floor_unit_price_for_tier(policy, tier)
    floor_total_yuan = int(round(total_area * floor_per_sqm))
    floor_guard_triggered = raw_total_yuan < floor_total_yuan
    floor_adjustment_yuan = max(0, floor_total_yuan - raw_total_yuan)
    final_total_yuan = int(round((raw_total_yuan + floor_adjustment_yuan) / 100.0) * 100)

    # Internal procurement & labor cost (strictly staff-only!)
    internal_cost_yuan = (
        hard_finish_cost
        + catalog_sku_cost
        + int(round(concealed_base_yuan * 0.66))
        + int(round(old_house_demolition_yuan * 0.72))
        + int(round(craft_surcharge_yuan * 0.62))
        + int(round(management_fee_yuan * 0.45))
        + tax_yuan
    )
    estimated_margin_pct = round(
        ((final_total_yuan - internal_cost_yuan) / max(1, final_total_yuan)) * 100.0,
        1,
    )
    margin_escalation_required = estimated_margin_pct < float(policy.min_gross_margin_pct)

    guard_flags: list[str] = []
    if floor_guard_triggered:
        guard_flags.append("BELOW_FLOOR_GUARD")
    if is_old_house:
        guard_flags.append("OLD_HOUSE_SURCHARGE_APPLIED")
    if margin_escalation_required:
        guard_flags.append("MARGIN_ESCALATION_REQUIRED")
    if target_budget_yuan and final_total_yuan > int(target_budget_yuan * 1.12):
        guard_flags.append("OVER_TARGET_BUDGET")

    return {
        "pricing_engine": "deterministic_company_rule_engine_v1",
        "llm_pricing_allowed": False,
        "total_area_sqm": total_area,
        "budget_tier": tier,
        "is_old_house": bool(is_old_house),
        "floor_per_sqm_yuan": floor_per_sqm,
        "floor_total_yuan": floor_total_yuan,
        "floor_guard_triggered": floor_guard_triggered,
        "floor_adjustment_yuan": floor_adjustment_yuan,
        "line_items": {
            "hard_finish_yuan": hard_finish_yuan,
            "material_waste_yuan": material_waste_yuan,
            "catalog_sku_yuan": catalog_sku_yuan,
            "concealed_base_yuan": concealed_base_yuan,
            "old_house_demolition_yuan": old_house_demolition_yuan,
            "craft_surcharge_yuan": craft_surcharge_yuan,
            "management_fee_yuan": management_fee_yuan,
            "tax_yuan": tax_yuan,
            "floor_adjustment_yuan": floor_adjustment_yuan,
        },
        "craft_lines": craft_lines,
        "craft_extra_days": craft_extra_days,
        "room_breakdown": room_breakdown,
        "raw_total_yuan": raw_total_yuan,
        "estimated_total_yuan": final_total_yuan,
        "internal_cost_yuan": internal_cost_yuan,
        "estimated_margin_pct": estimated_margin_pct,
        "min_gross_margin_pct": float(policy.min_gross_margin_pct),
        "margin_escalation_required": margin_escalation_required,
        "guard_flags": guard_flags,
    }


def _format_wan(yuan: int) -> str:
    return f"¥{yuan / 10000:.1f}万"


def build_client_price_projection(
    proposal: m.DesignProposal,
    policy: m.OrganizationPricingPolicy,
) -> dict[str, Any]:
    """Compute the strictly policy-governed customer-facing price view (ZERO internal cost leak)."""
    if proposal.price_release_status == "released" and proposal.released_price_yuan:
        amt = int(proposal.released_price_yuan)
        return {
            "price_visible": True,
            "price_mode": "released_official",
            "display_price_yuan": amt,
            "display_range_min_yuan": None,
            "display_range_max_yuan": None,
            "display_price_label": f"¥{amt:,}（公司核定正式报价）",
            "boq_visible": True,
            "disclaimer": proposal.price_release_note or policy.disclaimer_text,
            "validity_days": int(policy.validity_days),
        }

    mode = policy.price_display_mode
    if mode == "manual_approval_only":
        return {
            "price_visible": False,
            "price_mode": "manual_approval_only",
            "display_price_yuan": None,
            "display_range_min_yuan": None,
            "display_range_max_yuan": None,
            "display_price_label": "方案已就绪 · 专属管家按公司标准核价后推送",
            "boq_visible": False,
            "disclaimer": "为避免 AI 误报低价或漏算隐蔽工程，正式报价由公司项目管家人工核价放行后呈现。",
            "validity_days": int(policy.validity_days),
        }

    base = int(proposal.estimated_total_yuan or 0)
    if mode == "conservative_range_only":
        lo = int(round((base * (1.0 + float(policy.range_buffer_min_pct) / 100.0)) / 1000.0) * 1000)
        hi = int(round((base * (1.0 + float(policy.range_buffer_max_pct) / 100.0)) / 1000.0) * 1000)
        hi = max(hi, lo + 5000)
        return {
            "price_visible": True,
            "price_mode": "conservative_range_only",
            "display_price_yuan": None,
            "display_range_min_yuan": lo,
            "display_range_max_yuan": hi,
            "display_price_label": f"保守参考区间 {_format_wan(lo)} – {_format_wan(hi)}",
            "boq_visible": False,
            "disclaimer": policy.disclaimer_text,
            "validity_days": int(policy.validity_days),
        }

    # rule_engine_itemized (explicitly enabled by company admin)
    return {
        "price_visible": True,
        "price_mode": "rule_engine_itemized",
        "display_price_yuan": base,
        "display_range_min_yuan": None,
        "display_range_max_yuan": None,
        "display_price_label": f"¥{base:,}（按公司价目表测算）",
        "boq_visible": True,
        "disclaimer": policy.disclaimer_text,
        "validity_days": int(policy.validity_days),
    }


def serialize_proposal_for_role(
    proposal: m.DesignProposal,
    policy: m.OrganizationPricingPolicy,
    role: str,
) -> dict[str, Any]:
    """Serialize DesignProposal with strict RBAC isolation between staff and customer."""
    client_price = build_client_price_projection(proposal, policy)
    is_customer = role == "customer"

    raw_boq = dict(proposal.boq_json or {})
    # Sanitize BOQ for customers: never expose internal procurement cost or gross margin
    safe_boq: dict[str, Any] | None = None
    if not is_customer:
        safe_boq = raw_boq
    elif client_price["boq_visible"]:
        safe_boq = {
            "total_area_sqm": raw_boq.get("total_area_sqm"),
            "budget_tier": raw_boq.get("budget_tier"),
            "is_old_house": raw_boq.get("is_old_house"),
            "line_items": raw_boq.get("line_items"),
            "craft_lines": raw_boq.get("craft_lines"),
            "room_breakdown": raw_boq.get("room_breakdown"),
            "estimated_total_yuan": proposal.released_price_yuan or raw_boq.get("estimated_total_yuan"),
        }

    payload: dict[str, Any] = {
        "id": proposal.id,
        "project_id": proposal.project_id,
        "variant_key": proposal.variant_key,
        "title": proposal.title,
        "summary": proposal.summary,
        "style_code": proposal.style_code,
        "style_name": proposal.style_name,
        "budget_tier": proposal.budget_tier,
        "target_budget_yuan": proposal.target_budget_yuan,
        "price_release_status": proposal.price_release_status,
        "client_price_view": client_price,
        "reference_asset_ids": list(proposal.reference_asset_ids_json or []),
        "reference_dna": dict(proposal.reference_dna_json or {}),
        "craft_interceptions": list(proposal.craft_interceptions_json or []),
        "citations": list(proposal.citations_json or []),
        "citation_status": proposal.citation_status,
        "compliance_score": int(proposal.compliance_score or 100),
        "status": proposal.status,
        "boq": safe_boq,
        "created_at": proposal.created_at.isoformat() if proposal.created_at else None,
        "updated_at": proposal.updated_at.isoformat() if proposal.updated_at else None,
    }

    if not is_customer:
        payload.update({
            "estimated_total_yuan": int(proposal.estimated_total_yuan or 0),
            "internal_cost_yuan": int(proposal.internal_cost_yuan or 0),
            "estimated_margin_pct": float(proposal.estimated_margin_pct or 0.0),
            "floor_guard_triggered": bool(proposal.floor_guard_triggered),
            "margin_escalation_required": bool(proposal.margin_escalation_required),
            "released_price_yuan": proposal.released_price_yuan,
            "price_release_note": proposal.price_release_note,
            "can_release_price": (role == "company_admin") or (not bool(proposal.margin_escalation_required)),
            "spatial_patch": dict(proposal.spatial_patch_json or {}),
        })

    return payload

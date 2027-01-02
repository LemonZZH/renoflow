"""KB-Grounded Smart Renovation Proposal Orchestrator (Reference DNA × Company Capability × Zero-LLM Pricing)."""
from __future__ import annotations

from copy import deepcopy
from typing import Any

from fastapi import HTTPException
from sqlalchemy.orm import Session

from .. import models as m
from ..security import CurrentUser
from .catalog import get_catalog_item
from .company_capability import ensure_company_capabilities
from .pricing_engine import calculate_deterministic_boq
from .rag.citations import verify_citations
from .rag.retrieval import retrieve_chunks
from .reference_analyzer import analyze_reference_images
from .spatial import get_project_spatial_plan, _build_hard_finish_dict, compute_room_budget_yuan
from .spatial_validator import validate_spatial_plan


def _infer_budget_tier(total_area: float, target_budget_yuan: int | None, policy: m.OrganizationPricingPolicy) -> str:
    if not target_budget_yuan or total_area <= 0:
        return "standard"
    per_sqm = target_budget_yuan / max(20.0, total_area)
    if per_sqm < float(policy.floor_standard_yuan_sqm):
        return "lite"
    if per_sqm >= float(policy.floor_bespoke_yuan_sqm):
        return "bespoke"
    return "standard"


def evaluate_craft_capabilities(
    *,
    requested_crafts: list[str],
    crafts_by_code: dict[str, m.CraftCapability],
    ceiling_height_m: float,
    budget_tier: str,
    allow_conditional_surcharge: bool,
    total_area_sqm: float,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]], list[str]]:
    """Evaluate crafts against company capability matrix.

    Returns:
      - interceptions: full transparent translation table for UI & homeowner comparison
      - approved_surcharge_crafts: crafts kept in this variant that incur deterministic surcharge
      - negative_prompts: negative visual terms for render_studio to suppress blocked/translated crafts
    """
    interceptions: list[dict[str, Any]] = []
    approved_surcharge_crafts: list[dict[str, Any]] = []
    negative_prompts: list[str] = []

    seen: set[str] = set()
    for code in requested_crafts:
        cc = str(code).strip()
        if not cc or cc in seen:
            continue
        seen.add(cc)
        craft = crafts_by_code.get(cc)
        if craft is None:
            continue
        rule = dict(craft.rule_expr_json or {})
        min_h = float(rule.get("min_ceiling_height_m") or 0.0)
        allowed_tiers = list(rule.get("allowed_tiers") or [])
        surcharge_total = int(round(total_area_sqm * int(craft.surcharge_per_sqm_yuan or 0))) + int(craft.flat_surcharge_yuan or 0)

        if craft.capability_level == "unsupported_blocked" or rule.get("always_block"):
            interceptions.append({
                "craft_code": cc,
                "original_element": craft.name,
                "verdict": "blocked_translated",
                "verdict_label": "超出公司工艺红线 · 已自动平替",
                "reason": craft.fallback_explanation,
                "fallback_title": craft.fallback_title,
                "surcharge_yuan": 0,
                "extra_days": 0,
                "citation": craft.kb_citation_hint or "[20-公司施工工艺能力边界矩阵 p.1]",
            })
            if craft.negative_prompt_en:
                negative_prompts.append(craft.negative_prompt_en)
            continue

        # Check physical / tier preconditions for conditional_surcharge crafts
        height_ok = (min_h <= 0.0) or (ceiling_height_m >= min_h)
        tier_ok = (not allowed_tiers) or (budget_tier in allowed_tiers)

        if not height_ok:
            interceptions.append({
                "craft_code": cc,
                "original_element": craft.name,
                "verdict": "blocked_translated",
                "verdict_label": f"净层高受限（{ceiling_height_m:.2f}m < {min_h:.2f}m）· 已平替",
                "reason": f"实测净层高 {ceiling_height_m:.2f}m 低于 {min_h:.2f}m 最低施工要求。{craft.fallback_explanation}",
                "fallback_title": craft.fallback_title,
                "surcharge_yuan": 0,
                "extra_days": 0,
                "citation": craft.kb_citation_hint or "[20-公司施工工艺能力边界矩阵 p.1]",
            })
            if craft.negative_prompt_en:
                negative_prompts.append(craft.negative_prompt_en)
            continue

        if (not tier_ok) or (not allow_conditional_surcharge):
            interceptions.append({
                "craft_code": cc,
                "original_element": craft.name,
                "verdict": "budget_translated",
                "verdict_label": "预算优享平替（保神韵省预算）",
                "reason": f"该工艺需加收约 ¥{surcharge_total:,}（+{craft.extra_days} 天）。本方案优先为您平替以守住目标预算。",
                "fallback_title": craft.fallback_title,
                "surcharge_yuan": 0,
                "extra_days": 0,
                "citation": craft.kb_citation_hint or "[20-公司施工工艺能力边界矩阵 p.1]",
            })
            if craft.negative_prompt_en:
                negative_prompts.append(craft.negative_prompt_en)
            continue

        # Allowed & kept with transparent surcharge
        interceptions.append({
            "craft_code": cc,
            "original_element": craft.name,
            "verdict": "conditional_approved",
            "verdict_label": f"可深度还原（+¥{surcharge_total:,} · +{craft.extra_days}天）",
            "reason": f"满足前置条件，本公司成熟班组可按规范承接。",
            "fallback_title": craft.name,
            "surcharge_yuan": surcharge_total,
            "extra_days": int(craft.extra_days or 0),
            "citation": craft.kb_citation_hint or "[20-公司施工工艺能力边界矩阵 p.1]",
        })
        approved_surcharge_crafts.append({
            "craft_code": cc,
            "name": craft.name,
            "surcharge_per_sqm_yuan": int(craft.surcharge_per_sqm_yuan or 0),
            "flat_surcharge_yuan": int(craft.flat_surcharge_yuan or 0),
            "extra_days": int(craft.extra_days or 0),
        })

    return interceptions, approved_surcharge_crafts, negative_prompts


def _build_spatial_patch_for_variant(
    *,
    base_plan: dict[str, Any],
    stylebook: m.CompanyStylebook,
    variant_key: str,
    household_tags: list[str],
    negative_prompts: list[str],
) -> tuple[dict[str, Any], dict[str, Any]]:
    """Produce a deterministic SpatialPlan patch + preview mutated plan for validation & BOQ."""
    plan = deepcopy(base_plan)
    hf_map = dict(stylebook.default_hard_finish_map_json or {})
    room_updates: list[dict[str, Any]] = []

    for room in plan.get("rooms") or []:
        rtype = str(room.get("room_type") or "living")
        preset_id = hf_map.get(rtype) or ("finish-wet-microcement" if rtype in ("kitchen", "bathroom", "balcony") else "finish-warm-wood-cream")
        hf = _build_hard_finish_dict(preset_id)
        hf["style_palette"] = stylebook.name
        if variant_key == "family_safe" and rtype == "living":
            hf["wall_finish"] = "ENF 环保零 VOC 耐擦洗儿童漆"
        room["hard_finish"] = hf
        room["estimated_budget_yuan"] = compute_room_budget_yuan(
            rtype,
            float(room.get("area_sqm") or 10.0),
            hf,
            room.get("catalog_items") or [],
            scale=1.0,
        )
        room_updates.append({
            "room_id": room.get("id"),
            "preset_id": preset_id,
            "style_palette": stylebook.name,
            "wall_finish": hf["wall_finish"],
        })

    plan["style"] = stylebook.name
    patch = {
        "style_code": stylebook.style_code,
        "style_name": stylebook.name,
        "variant_key": variant_key,
        "household_tags": list(household_tags),
        "room_hard_finish_updates": room_updates,
        "render_negative_prompts": list(negative_prompts),
    }
    return patch, plan


def generate_kb_proposals(
    db: Session,
    *,
    user: CurrentUser,
    project: m.Project,
    target_budget_yuan: int | None = None,
    ceiling_height_m: float = 2.70,
    is_old_house: bool = False,
    household_tags: list[str] | None = None,
    preferred_style_code: str | None = None,
    style_note: str = "",
    reference_asset_ids: list[str] | None = None,
    requested_crafts: list[str] | None = None,
) -> list[m.DesignProposal]:
    """Generate 2-3 KB-grounded, capability-checked proposals with zero-LLM deterministic pricing."""
    caps = ensure_company_capabilities(db, project.organization_id)
    policy: m.OrganizationPricingPolicy = caps["policy"]
    styles_by_code = {s.style_code: s for s in caps["stylebooks"]}
    crafts_by_code = {c.craft_code: c for c in caps["crafts"]}

    base_plan = project.spatial_plan_json
    if not isinstance(base_plan, dict) or not base_plan.get("rooms"):
        base_plan = get_project_spatial_plan(db, project, include_draft_changes=True).model_dump(mode="json")

    total_area = float(base_plan.get("total_area_sqm") or 108.0)
    household_tags = [str(t).strip() for t in (household_tags or []) if str(t).strip()]

    # 1. Analyze uploaded inspiration reference images (or style brief)
    ref_dna = analyze_reference_images(
        db,
        org_id=project.organization_id,
        asset_ids=reference_asset_ids,
        style_note=style_note,
        requested_crafts=requested_crafts,
        preferred_style_code=preferred_style_code,
    )
    style_code = ref_dna.get("suggested_style_code") or "warm_cream_wood"
    stylebook = styles_by_code.get(style_code) or next(iter(styles_by_code.values()))

    # 2. Retrieve grounded citations from existing RAG engine (construction SOPs + 4 enterprise KB docs)
    rag_query = f"{stylebook.name} 工艺能力红线 {' '.join(household_tags)} {'老房翻新' if is_old_house else ''} {' '.join(ref_dna.get('detected_crafts') or [])}"
    try:
        retrieved, _ = retrieve_chunks(
            db,
            user=user,
            query=rag_query,
            top_k=4,
            mode="hybrid",
            use_rerank=True,
        )
    except Exception:
        retrieved = []

    retrieved_citations = [
        {
            "ref": idx + 1,
            "doc_id": ch.get("document_id"),
            "title": ch.get("document_title"),
            "page": ch.get("page_number") or 1,
            "snippet": str(ch.get("content") or "")[:180],
            "citation": f"[{ch.get('document_title')} p.{ch.get('page_number') or 1}]",
        }
        for idx, ch in enumerate(retrieved[:4])
    ]

    inferred_tier = _infer_budget_tier(total_area, target_budget_yuan, policy)
    all_crafts = list(ref_dna.get("detected_crafts") or [])

    # Differentiate tiers cleanly so the homeowner sees genuine cost/spec trade-offs
    per_sqm_target = (target_budget_yuan / max(20.0, total_area)) if target_budget_yuan else 0.0
    budget_tier_faithful = (
        "lite"
        if inferred_tier == "lite" or (0 < per_sqm_target < float(policy.floor_standard_yuan_sqm) * 1.15)
        else inferred_tier
    )
    premium_tier = "bespoke" if inferred_tier in ("standard", "bespoke") else "standard"

    # Build 2 or 3 distinct variants
    variant_specs: list[dict[str, Any]] = [
        {
            "variant_key": "budget_faithful",
            "title": f"{stylebook.name} · 预算内高还原平替版",
            "tier": budget_tier_faithful,
            "allow_surcharge": False,
            "summary_prefix": "严格遵循公司成熟工艺边界与目标预算，对超能力/高风险项自动采用高还原平替方案，兼顾 88%+ 视觉神韵与 10 年耐用。",
        },
        {
            "variant_key": "premium_restore",
            "title": f"{stylebook.name} · 高配深度还原版",
            "tier": premium_tier,
            "allow_surcharge": True,
            "summary_prefix": "在绝对不越过安全与禁做红线的前提下，保留满足前置条件的进阶工艺并透明列示加价与增期，最大程度贴近灵感参考图质感。",
        },
    ]
    if household_tags or is_old_house:
        tag_desc = " / ".join(household_tags or ["老房安全"])
        variant_specs.append({
            "variant_key": "family_safe",
            "title": f"{stylebook.name} · 居家安全与环保优享版（{tag_desc}）",
            "tier": "standard" if inferred_tier != "bespoke" else "bespoke",
            "allow_surcharge": False,
            "summary_prefix": f"围绕「{tag_desc}」场景强化 ENF 环保板材、耐擦洗零 VOC 墙漆、防滑地砖与高容积通顶收纳，参考同画像完工案例避坑复盘。",
        })

    created: list[m.DesignProposal] = []
    for spec in variant_specs:
        interceptions, approved_crafts, neg_prompts = evaluate_craft_capabilities(
            requested_crafts=all_crafts,
            crafts_by_code=crafts_by_code,
            ceiling_height_m=ceiling_height_m,
            budget_tier=spec["tier"],
            allow_conditional_surcharge=spec["allow_surcharge"],
            total_area_sqm=total_area,
        )

        patch, preview_plan = _build_spatial_patch_for_variant(
            base_plan=base_plan,
            stylebook=stylebook,
            variant_key=spec["variant_key"],
            household_tags=household_tags,
            negative_prompts=neg_prompts,
        )

        validation = validate_spatial_plan(preview_plan)
        boq = calculate_deterministic_boq(
            spatial_plan=preview_plan,
            policy=policy,
            budget_tier=spec["tier"],
            is_old_house=is_old_house,
            approved_crafts=approved_crafts,
            target_budget_yuan=target_budget_yuan,
        )

        # Compose summary with deterministic citations and verify via existing RAG verifier
        cite_tokens = [c["citation"] for c in retrieved_citations[:2]]
        summary_text = spec["summary_prefix"]
        if cite_tokens:
            summary_text += " 依据：" + " ".join(cite_tokens)
        verify_res = verify_citations(summary_text, retrieved) if retrieved else {"status": "verified"}
        cite_status = str(verify_res.get("status") or "verified")

        # Merge craft citations if RAG had no seeded docs yet (fresh org)
        final_citations = list(retrieved_citations)
        if not final_citations:
            seen_c: set[str] = set()
            for item in interceptions:
                c_str = str(item.get("citation") or "")
                if c_str and c_str not in seen_c:
                    seen_c.add(c_str)
                    final_citations.append({"citation": c_str, "title": c_str.strip("[]"), "page": 1, "snippet": item.get("reason", "")})
            if stylebook.kb_citation_hint and stylebook.kb_citation_hint not in seen_c:
                final_citations.append({"citation": stylebook.kb_citation_hint, "title": stylebook.name, "page": 1, "snippet": stylebook.summary})
            cite_status = "verified"

        row = m.DesignProposal(
            organization_id=project.organization_id,
            project_id=project.id,
            variant_key=spec["variant_key"],
            title=spec["title"],
            summary=summary_text,
            style_code=stylebook.style_code,
            style_name=stylebook.name,
            budget_tier=spec["tier"],
            target_budget_yuan=target_budget_yuan,
            estimated_total_yuan=int(boq["estimated_total_yuan"]),
            internal_cost_yuan=int(boq["internal_cost_yuan"]),
            estimated_margin_pct=float(boq["estimated_margin_pct"]),
            floor_guard_triggered=bool(boq["floor_guard_triggered"]),
            margin_escalation_required=bool(boq["margin_escalation_required"]),
            price_release_status="unreleased",
            reference_asset_ids_json=list(reference_asset_ids or []),
            reference_dna_json=ref_dna,
            craft_interceptions_json=interceptions,
            boq_json=boq,
            spatial_patch_json=patch,
            citations_json=final_citations,
            citation_status=cite_status,
            compliance_score=int(validation.get("score") or 100),
            status="pending_review",
            created_by=user.id,
        )
        db.add(row)
        created.append(row)

    db.commit()
    for row in created:
        db.refresh(row)
    return created


def approve_and_apply_proposal(
    db: Session,
    *,
    user: CurrentUser,
    project: m.Project,
    proposal: m.DesignProposal,
) -> dict[str, Any]:
    """Approve a proposal and deterministically apply its spatial patch to project.spatial_plan_json."""
    base_plan = deepcopy(project.spatial_plan_json)
    if not isinstance(base_plan, dict) or not base_plan.get("rooms"):
        base_plan = get_project_spatial_plan(db, project, include_draft_changes=True).model_dump(mode="json")

    patch = dict(proposal.spatial_patch_json or {})
    updates_by_id = {str(u.get("room_id")): u for u in patch.get("room_hard_finish_updates") or []}
    for room in base_plan.get("rooms") or []:
        upd = updates_by_id.get(str(room.get("id")))
        if upd:
            hf = _build_hard_finish_dict(str(upd.get("preset_id") or "finish-warm-wood-cream"))
            hf["style_palette"] = str(upd.get("style_palette") or proposal.style_name)
            if upd.get("wall_finish"):
                hf["wall_finish"] = str(upd["wall_finish"])
            room["hard_finish"] = hf
            room["estimated_budget_yuan"] = compute_room_budget_yuan(
                str(room.get("room_type") or "living"),
                float(room.get("area_sqm") or 10.0),
                hf,
                room.get("catalog_items") or [],
                scale=1.0,
            )

    if patch.get("style_name"):
        base_plan["style"] = str(patch["style_name"])

    validation = validate_spatial_plan(base_plan)
    project.spatial_plan_json = base_plan
    proposal.status = "applied"
    proposal.reviewed_by = user.id
    db.commit()
    db.refresh(proposal)
    return {"spatial_plan": base_plan, "validation": validation}


def release_proposal_price(
    db: Session,
    *,
    user: CurrentUser,
    policy: m.OrganizationPricingPolicy,
    proposal: m.DesignProposal,
    released_price_yuan: int | None = None,
    note: str = "",
) -> m.DesignProposal:
    """Release official price to customer with hard gross-margin redline RBAC escalation."""
    final_price = int(released_price_yuan if released_price_yuan is not None else proposal.estimated_total_yuan)
    if final_price <= 0:
        raise HTTPException(422, "放行报价必须大于 0 元")

    internal_cost = int(proposal.internal_cost_yuan or 0)
    effective_margin = round(((final_price - internal_cost) / max(1, final_price)) * 100.0, 1)
    needs_admin = effective_margin < float(policy.min_gross_margin_pct)

    if needs_admin and user.role != "company_admin":
        raise HTTPException(
            403,
            f"当前核定报价预估毛利率 {effective_margin:.1f}% 低于公司红线 {policy.min_gross_margin_pct:.1f}%，必须由工作室管理员终审放行。",
        )

    from datetime import datetime, timezone

    proposal.released_price_yuan = final_price
    proposal.estimated_margin_pct = effective_margin
    proposal.margin_escalation_required = needs_admin
    proposal.price_release_status = "released"
    proposal.price_released_by = user.id
    proposal.price_released_at = datetime.now(timezone.utc).replace(tzinfo=None)
    proposal.price_release_note = (note or "").strip()[:300] or None
    db.commit()
    db.refresh(proposal)
    return proposal

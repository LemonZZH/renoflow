"""Company Design Stylebook, Craft Capability Matrix, and Pricing Policy bootstrapper."""
from __future__ import annotations

from typing import Any
from sqlalchemy.orm import Session

from .. import models as m

DEFAULT_STYLEBOOKS: tuple[dict[str, Any], ...] = (
    {
        "style_code": "warm_cream_wood",
        "name": "现代原木奶油风",
        "summary": "暖奶油白墙顶搭配浅白橡实木地板与 ENF 免拉手定制柜，温润耐看、适合深圳绝大多数刚需与改善户型。",
        "applicable_tiers_json": ["lite", "standard", "bespoke"],
        "color_palette_json": {"primary": "#F5EFE6", "secondary": "#D4B595", "accent": "#6E826E", "ratio": "60/30/10"},
        "default_hard_finish_map_json": {
            "living": "finish-warm-wood-cream",
            "bedroom": "finish-warm-wood-cream",
            "study": "finish-warm-wood-cream",
            "kitchen": "finish-wet-microcement",
            "bathroom": "finish-wet-microcement",
            "balcony": "finish-wet-microcement",
        },
        "banned_elements_json": ["欧式罗马柱", "深红棕烤漆门", "高反光镜面吊顶", "全屋无缝微水泥"],
        "prompt_template_en": "warm Japanese-Scandinavian cream-wood minimalist residential interior, natural light white oak flooring, matte creamy eggshell walls, handleless cream cabinetry, soft 3500K diffused lighting",
        "negative_prompt_en": "ornate European moldings, dark glossy mahogany, reflective mirror ceiling, crystal chandelier, seamless poured microcement floors",
        "kb_citation_hint": "[19-公司设计风格库Stylebook p.1]",
    },
    {
        "style_code": "italian_minimal",
        "name": "意式极简轻奢风",
        "summary": "900×1800 柔光大板砖搭配烟熏胡桃木护墙与极窄线性洗墙光，线条利落、空间纵深感强。",
        "applicable_tiers_json": ["standard", "bespoke"],
        "color_palette_json": {"primary": "#E6E4E0", "secondary": "#4A3B32", "accent": "#2A2A2D", "ratio": "60/30/10"},
        "default_hard_finish_map_json": {
            "living": "finish-italian-minimal",
            "bedroom": "finish-warm-wood-cream",
            "study": "finish-italian-minimal",
            "kitchen": "finish-wet-microcement",
            "bathroom": "finish-wet-microcement",
            "balcony": "finish-wet-microcement",
        },
        "banned_elements_json": ["乡村碎花壁纸", "繁复雕花护墙", "廉价亮面小花砖"],
        "prompt_template_en": "Italian modern minimalist residential interior, large-format matte stone porcelain tiles, smoked walnut wood paneling, linear recessed 3000K architectural lighting, sleek low-profile sofa",
        "negative_prompt_en": "countryside floral wallpaper, heavy baroque carvings, cluttered rustic decor, cheap glossy small tiles",
        "kb_citation_hint": "[19-公司设计风格库Stylebook p.1]",
    },
    {
        "style_code": "quiet_wabi_sabi",
        "name": "静奢侘寂风（柔光砖平替版）",
        "summary": "以微水泥质感哑光柔光砖+蛋壳光艺术漆还原侘寂克制氛围，规避深圳回南天无缝微水泥开裂风险。",
        "applicable_tiers_json": ["standard", "bespoke"],
        "color_palette_json": {"primary": "#DDD7CE", "secondary": "#9C856B", "accent": "#2E2D2B", "ratio": "60/30/10"},
        "default_hard_finish_map_json": {
            "living": "finish-wet-microcement",
            "bedroom": "finish-warm-wood-cream",
            "study": "finish-warm-wood-cream",
            "kitchen": "finish-wet-microcement",
            "bathroom": "finish-wet-microcement",
            "balcony": "finish-wet-microcement",
        },
        "banned_elements_json": ["全屋墙地一体无缝微水泥", "高饱和撞色柜门", "亮面镀金五金"],
        "prompt_template_en": "serene wabi-sabi organic minimalist residential interior, matte microcement-look large porcelain tiles with flush epoxy grout, textured warm travertine lime paint walls, weathered natural oak accents",
        "negative_prompt_en": "seamless poured resin concrete cracks, bright neon colors, glossy gold chrome fixtures, ornate moldings",
        "kb_citation_hint": "[19-公司设计风格库Stylebook p.1]",
    },
    {
        "style_code": "nordic_practical",
        "name": "北欧实用主义",
        "summary": "极净暖白墙面搭配浅橡木与双眼皮边吊，对老房、小户型与低层高最友好，性价比与耐用度最高。",
        "applicable_tiers_json": ["lite", "standard"],
        "color_palette_json": {"primary": "#F7F6F2", "secondary": "#D9C3A3", "accent": "#56707A", "ratio": "60/30/10"},
        "default_hard_finish_map_json": {
            "living": "finish-nordic-oak",
            "bedroom": "finish-nordic-oak",
            "study": "finish-nordic-oak",
            "kitchen": "finish-wet-microcement",
            "bathroom": "finish-wet-microcement",
            "balcony": "finish-wet-microcement",
        },
        "banned_elements_json": ["复杂异形吊顶", "满墙岩板背景墙", "全屋隐形门"],
        "prompt_template_en": "bright Scandinavian Nordic practical residential interior, warm matte white walls, clean light oak wood floor, simple perimeter cornice ceiling with surface-mounted anti-glare lights, airy functional storage",
        "negative_prompt_en": "double-height luxury villa, curved plaster ceiling, seamless invisible doors, heavy dark marble walls",
        "kb_citation_hint": "[19-公司设计风格库Stylebook p.1]",
    },
    {
        "style_code": "modern_french_cream",
        "name": "现代轻法奶油风",
        "summary": "以成品极简石膏单线框+温润鱼骨拼橡木营造轻法式优雅，不承接高成本纯手工复杂雕花穹顶。",
        "applicable_tiers_json": ["standard", "bespoke"],
        "color_palette_json": {"primary": "#F8F4EC", "secondary": "#C8A882", "accent": "#8C6B48", "ratio": "60/30/10"},
        "default_hard_finish_map_json": {
            "living": "finish-warm-wood-cream",
            "bedroom": "finish-warm-wood-cream",
            "study": "finish-warm-wood-cream",
            "kitchen": "finish-wet-microcement",
            "bathroom": "finish-wet-microcement",
            "balcony": "finish-wet-microcement",
        },
        "banned_elements_json": ["重手工巴洛克雕花穹顶", "超大水晶吊灯"],
        "prompt_template_en": "modern light French cream residential interior, subtle slim plaster wall frame moldings, warm chevron oak wood flooring, soft ivory drapery, brushed brass accents, refined daylight",
        "negative_prompt_en": "heavy baroque gilded carvings, oversized palace crystal chandelier, cluttered antique gold frames",
        "kb_citation_hint": "[19-公司设计风格库Stylebook p.1]",
    },
)

DEFAULT_CRAFT_CAPABILITIES: tuple[dict[str, Any], ...] = (
    {
        "craft_code": "microcement_seamless",
        "name": "全屋无缝微水泥",
        "capability_level": "unsupported_blocked",
        "rule_expr_json": {"always_block": True},
        "surcharge_per_sqm_yuan": 0,
        "flat_surcharge_yuan": 0,
        "extra_days": 0,
        "fallback_craft_code": "microcement_tile_matte",
        "fallback_title": "750×1500 微水泥质感哑光柔光砖 + 同色环氧彩砂美缝",
        "fallback_explanation": "深圳回南天湿度高，公司暂不承接大面积墙地一体无缝微水泥；自动平替为微水泥质感柔光砖，保留约 88% 视觉神韵且杜绝开裂起砂。",
        "negative_prompt_en": "seamless poured microcement floor, cracked concrete plaster",
        "kb_citation_hint": "[20-公司施工工艺能力边界矩阵 p.1]",
    },
    {
        "craft_code": "flat_ceiling_no_main_light",
        "name": "无主灯满吊大平顶",
        "capability_level": "conditional_surcharge",
        "rule_expr_json": {"min_ceiling_height_m": 2.65, "allowed_tiers": ["standard", "bespoke"]},
        "surcharge_per_sqm_yuan": 260,
        "flat_surcharge_yuan": 0,
        "extra_days": 4,
        "fallback_craft_code": "double_eyelid_perimeter_ceiling",
        "fallback_title": "极简双眼皮边吊 + 明装极窄磁吸轨道 / 防眩吸顶主灯",
        "fallback_explanation": "满吊大平顶需占用 13–15cm 层高，仅限原始净层高 ≥ 2.65m 且标准/高定档；低于该条件自动平替为双眼皮边吊保层高省预算。",
        "negative_prompt_en": "deeply dropped suspended ceiling, heavy cove ceiling soffit",
        "kb_citation_hint": "[20-公司施工工艺能力边界矩阵 p.1]",
    },
    {
        "craft_code": "open_kitchen_gas",
        "name": "开放式厨房通燃气（含联动移门）",
        "capability_level": "conditional_surcharge",
        "rule_expr_json": {"requires_sliding_door": True, "allowed_tiers": ["standard", "bespoke"]},
        "surcharge_per_sqm_yuan": 0,
        "flat_surcharge_yuan": 6800,
        "extra_days": 3,
        "fallback_craft_code": "semi_open_kitchen_window",
        "fallback_title": "保留原厨房隔墙或加装室内折叠窗（免大额联动移门）",
        "fallback_explanation": "深圳燃气通气验收须具备可封闭门洞；开放式厨房必须配套极窄三联动玻璃移门（+¥6,800），轻享档默认保留标准门洞。",
        "negative_prompt_en": "unpartitioned open gas stove without partition door",
        "kb_citation_hint": "[20-公司施工工艺能力边界矩阵 p.1]",
    },
    {
        "craft_code": "large_tile_900x1800",
        "name": "900×1800 大板瓷砖薄贴",
        "capability_level": "conditional_surcharge",
        "rule_expr_json": {"allowed_tiers": ["standard", "bespoke"]},
        "surcharge_per_sqm_yuan": 140,
        "flat_surcharge_yuan": 0,
        "extra_days": 3,
        "fallback_craft_code": "tile_750x1500_standard",
        "fallback_title": "750×1500 常规哑光柔光砖通铺",
        "fallback_explanation": "900×1800 大板需 C2 瓷砖胶薄贴与严苛基层找平，人工损耗偏高；轻享档自动平替为 750×1500 柔光砖。",
        "negative_prompt_en": "oversized bookmatched marble slabs",
        "kb_citation_hint": "[20-公司施工工艺能力边界矩阵 p.1]",
    },
    {
        "craft_code": "wet_zone_wood_floor",
        "name": "厨卫湿区铺设实木地板",
        "capability_level": "unsupported_blocked",
        "rule_expr_json": {"always_block": True},
        "surcharge_per_sqm_yuan": 0,
        "flat_surcharge_yuan": 0,
        "extra_days": 0,
        "fallback_craft_code": "r11_anti_slip_wood_tile",
        "fallback_title": "R11 级防滑木纹砖 / 哑光防滑砖 + 1800mm 防水",
        "fallback_explanation": "厨卫湿区严禁铺设实木地板以防泡水发霉起拱，强制替换为 R11 防滑砖与标准 48h 闭水验收。",
        "negative_prompt_en": "real solid wood planks inside wet shower bathroom",
        "kb_citation_hint": "[20-公司施工工艺能力边界矩阵 p.1]",
    },
    {
        "craft_code": "trimless_invisible_door",
        "name": "极简无踢脚线 / 内嵌隐形门",
        "capability_level": "conditional_surcharge",
        "rule_expr_json": {"allowed_tiers": ["standard", "bespoke"]},
        "surcharge_per_sqm_yuan": 0,
        "flat_surcharge_yuan": 4800,
        "extra_days": 3,
        "fallback_craft_code": "slim_matching_door_4cm_baseboard",
        "fallback_title": "4cm 同色极窄金属踢脚线 + 同墙色极窄套线免漆门",
        "fallback_explanation": "内嵌隐形门对墙面垂平与五金要求极高，轻享档自动平替为极窄同色门套与 4cm 踢脚线，兼顾极简与耐用。",
        "negative_prompt_en": "seamless flush frameless invisible wall doors",
        "kb_citation_hint": "[20-公司施工工艺能力边界矩阵 p.2]",
    },
    {
        "craft_code": "curved_arch_gypsum",
        "name": "弧形石膏异形吊顶 / 拱门造型",
        "capability_level": "conditional_surcharge",
        "rule_expr_json": {"allowed_tiers": ["standard", "bespoke"]},
        "surcharge_per_sqm_yuan": 0,
        "flat_surcharge_yuan": 2400,
        "extra_days": 2,
        "fallback_craft_code": "clean_chamfer_corner",
        "fallback_title": "直边圆角阳角条微弧收口",
        "fallback_explanation": "异形弧形石膏需双层阻燃板放样防裂，轻享档自动平替为简洁直边微弧阳角收口。",
        "negative_prompt_en": "elaborate curved plaster ceiling arches, vaulted archway",
        "kb_citation_hint": "[20-公司施工工艺能力边界矩阵 p.2]",
    },
    {
        "craft_code": "load_bearing_demolition",
        "name": "拆改承重墙 / 烟道 / 燃气立管",
        "capability_level": "unsupported_blocked",
        "rule_expr_json": {"always_block": True},
        "surcharge_per_sqm_yuan": 0,
        "flat_surcharge_yuan": 0,
        "extra_days": 0,
        "fallback_craft_code": "preserve_structural_envelope",
        "fallback_title": "保留全部承重结构与管井，定制柜包覆并预留检修口",
        "fallback_explanation": "建筑结构安全绝对红线，严禁拆改承重墙/剪力墙/烟道或暗埋燃气立管。",
        "negative_prompt_en": "",
        "kb_citation_hint": "[20-公司施工工艺能力边界矩阵 p.2]",
    },
)


def ensure_company_capabilities(db: Session, org_id: str) -> dict[str, Any]:
    """Idempotently seed default stylebooks, craft capabilities, and pricing policy for an organization."""
    changed = False

    existing_styles = {
        row.style_code: row
        for row in db.query(m.CompanyStylebook).filter(m.CompanyStylebook.organization_id == org_id).all()
    }
    for spec in DEFAULT_STYLEBOOKS:
        if spec["style_code"] not in existing_styles:
            row = m.CompanyStylebook(organization_id=org_id, **spec)
            db.add(row)
            existing_styles[spec["style_code"]] = row
            changed = True

    existing_crafts = {
        row.craft_code: row
        for row in db.query(m.CraftCapability).filter(m.CraftCapability.organization_id == org_id).all()
    }
    for spec in DEFAULT_CRAFT_CAPABILITIES:
        if spec["craft_code"] not in existing_crafts:
            row = m.CraftCapability(organization_id=org_id, **spec)
            db.add(row)
            existing_crafts[spec["craft_code"]] = row
            changed = True

    policy = (
        db.query(m.OrganizationPricingPolicy)
        .filter(m.OrganizationPricingPolicy.organization_id == org_id)
        .first()
    )
    if policy is None:
        policy = m.OrganizationPricingPolicy(organization_id=org_id)
        db.add(policy)
        changed = True

    if changed:
        db.commit()
        db.refresh(policy)

    return {
        "stylebooks": list(existing_styles.values()),
        "crafts": list(existing_crafts.values()),
        "policy": policy,
    }


def serialize_pricing_policy(policy: m.OrganizationPricingPolicy) -> dict[str, Any]:
    return {
        "id": policy.id,
        "organization_id": policy.organization_id,
        "price_display_mode": policy.price_display_mode,
        "floor_lite_yuan_sqm": int(policy.floor_lite_yuan_sqm),
        "floor_standard_yuan_sqm": int(policy.floor_standard_yuan_sqm),
        "floor_bespoke_yuan_sqm": int(policy.floor_bespoke_yuan_sqm),
        "old_house_surcharge_yuan_sqm": int(policy.old_house_surcharge_yuan_sqm),
        "concealed_base_yuan_sqm": int(policy.concealed_base_yuan_sqm),
        "management_fee_pct": float(policy.management_fee_pct),
        "tax_pct": float(policy.tax_pct),
        "min_gross_margin_pct": float(policy.min_gross_margin_pct),
        "range_buffer_min_pct": float(policy.range_buffer_min_pct),
        "range_buffer_max_pct": float(policy.range_buffer_max_pct),
        "validity_days": int(policy.validity_days),
        "disclaimer_text": policy.disclaimer_text,
        "updated_at": policy.updated_at.isoformat() if policy.updated_at else None,
    }


def serialize_stylebook(row: m.CompanyStylebook) -> dict[str, Any]:
    return {
        "id": row.id,
        "style_code": row.style_code,
        "name": row.name,
        "summary": row.summary,
        "applicable_tiers": list(row.applicable_tiers_json or []),
        "color_palette": dict(row.color_palette_json or {}),
        "default_hard_finish_map": dict(row.default_hard_finish_map_json or {}),
        "banned_elements": list(row.banned_elements_json or []),
        "prompt_template_en": row.prompt_template_en,
        "negative_prompt_en": row.negative_prompt_en,
        "kb_citation_hint": row.kb_citation_hint,
        "is_active": bool(row.is_active),
    }


def serialize_craft(row: m.CraftCapability) -> dict[str, Any]:
    return {
        "id": row.id,
        "craft_code": row.craft_code,
        "name": row.name,
        "capability_level": row.capability_level,
        "rule_expr": dict(row.rule_expr_json or {}),
        "surcharge_per_sqm_yuan": int(row.surcharge_per_sqm_yuan or 0),
        "flat_surcharge_yuan": int(row.flat_surcharge_yuan or 0),
        "extra_days": int(row.extra_days or 0),
        "fallback_craft_code": row.fallback_craft_code,
        "fallback_title": row.fallback_title,
        "fallback_explanation": row.fallback_explanation,
        "negative_prompt_en": row.negative_prompt_en,
        "kb_citation_hint": row.kb_citation_hint,
        "is_active": bool(row.is_active),
    }

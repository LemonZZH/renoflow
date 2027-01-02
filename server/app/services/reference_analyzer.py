"""Reference Inspiration Image Style DNA Extractor (VLM + Honest Deterministic Fallback).

Decomposes homeowner-collected inspiration images (e.g. Xiaohongshu / Pinterest screenshots)
into structured Style DNA (palette, materials, crafts, lighting, furniture vibe) so the
company capability matrix can translate them into buildable, budget-safe solutions.
"""
from __future__ import annotations

import json
from pathlib import Path
import re
from typing import Any

from PIL import Image
from sqlalchemy.orm import Session

from .. import models as m
from ..config import settings
from .parsers import prepare_image_for_vision

_CRAFT_KEYWORD_MAP: tuple[tuple[tuple[str, ...], str], ...] = (
    (("微水泥", "microcement", "无缝水泥", "无缝地面"), "microcement_seamless"),
    (("无主灯", "大平顶", "悬浮吊顶", "linear ceiling", "recessed ceiling"), "flat_ceiling_no_main_light"),
    (("开放式厨房", "开放厨房", "岛台厨房", "open kitchen"), "open_kitchen_gas"),
    (("大板", "900x1800", "900×1800", "岩板通铺", "large slab"), "large_tile_900x1800"),
    (("隐形门", "无踢脚线", "极窄踢脚线", "invisible door", "trimless"), "trimless_invisible_door"),
    (("弧形", "拱门", "圆弧吊顶", "arched", "curved"), "curved_arch_gypsum"),
    (("卫生间木地板", "浴室实木"), "wet_zone_wood_floor"),
    (("拆承重墙", "拆烟道", "包死燃气"), "load_bearing_demolition"),
)

_STYLE_KEYWORD_MAP: tuple[tuple[tuple[str, ...], str], ...] = (
    (("原木", "奶油", "日系", "白橡", "cream", "wood"), "warm_cream_wood"),
    (("意式", "轻奢", "胡桃木", "岩板", "italian", "walnut"), "italian_minimal"),
    (("侘寂", "微水泥", "赤贫", "泥灰", "wabi"), "quiet_wabi_sabi"),
    (("北欧", "极简白", "实用", "nordic", "scandi"), "nordic_practical"),
    (("法式", "石膏线", "鱼骨拼", "french", "chevron"), "modern_french_cream"),
)


def _rgb_to_hex(rgb: tuple[int, int, int]) -> str:
    return "#{:02X}{:02X}{:02X}".format(
        max(0, min(255, int(rgb[0]))),
        max(0, min(255, int(rgb[1]))),
        max(0, min(255, int(rgb[2]))),
    )


def _extract_palette_from_image(path: Path) -> dict[str, Any]:
    """Deterministically extract dominant 60/30/10 palette & warmth from an image file via PIL."""
    try:
        with Image.open(path) as img:
            small = img.convert("RGB").resize((64, 64))
            quant = small.quantize(colors=4, method=Image.Quantize.MEDIANCUT)
            palette = quant.getpalette() or []
            counts = sorted(quant.getcolors() or [], reverse=True)
            hexes: list[str] = []
            rgbs: list[tuple[int, int, int]] = []
            for _, idx in counts[:3]:
                base = idx * 3
                if base + 2 < len(palette):
                    rgb = (palette[base], palette[base + 1], palette[base + 2])
                    rgbs.append(rgb)
                    hexes.append(_rgb_to_hex(rgb))
            primary = hexes[0] if len(hexes) > 0 else "#F5EFE6"
            secondary = hexes[1] if len(hexes) > 1 else "#D4B595"
            accent = hexes[2] if len(hexes) > 2 else "#6E826E"
            warmth = "warm"
            if rgbs:
                r, g, b = rgbs[0]
                if b > r + 12:
                    warmth = "cool"
                elif abs(r - b) <= 12 and r < 110:
                    warmth = "moody_neutral"
            return {
                "primary": primary,
                "secondary": secondary,
                "accent": accent,
                "ratio": "60/30/10",
                "tone": warmth,
            }
    except Exception:
        return {"primary": "#F5EFE6", "secondary": "#D4B595", "accent": "#6E826E", "ratio": "60/30/10", "tone": "warm"}


def _try_vlm_extract_reference_dna(image_paths: list[Path], style_note: str) -> dict[str, Any] | None:
    """Optionally invoke configured VLM to parse homeowner reference image(s) into Style DNA."""
    if not settings.ai_vision or not image_paths:
        return None
    try:
        from .agent.provider import default_provider

        provider = default_provider()
        if not getattr(provider, "api_key", None) and not getattr(provider, "base_url", None):
            return None
        b64, mime = prepare_image_for_vision(image_paths[0])
        if not b64:
            return None
        prompt = (
            "你是资深室内设计总监。请分析这张业主收集的装修参考图，提取严格 JSON（只返回单行 JSON）："
            '{"suggested_style_code":"warm_cream_wood|italian_minimal|quiet_wabi_sabi|nordic_practical|modern_french_cream",'
            '"detected_materials":["..."],'
            '"detected_crafts":["microcement_seamless|flat_ceiling_no_main_light|open_kitchen_gas|large_tile_900x1800|trimless_invisible_door|curved_arch_gypsum"],'
            '"lighting_mood":"...",'
            '"furniture_vibe":["..."],'
            '"summary_zh":"一句话概括参考图核心氛围与难点"}'
            f" 业主补充说明：{style_note or '无'}"
        )
        content = [
            {"type": "text", "text": prompt},
            {"type": "image_url", "image_url": {"url": f"data:{mime};base64,{b64}"}},
        ]
        res = provider.complete([{"role": "user", "content": content}])
        raw = str(res.text or "")
        match = re.search(r"\{.*\}", raw, re.DOTALL)
        if not match:
            return None
        parsed = json.loads(match.group(0))
        if isinstance(parsed, dict) and parsed.get("suggested_style_code"):
            return parsed
    except Exception:
        return None
    return None


def analyze_reference_images(
    db: Session,
    *,
    org_id: str,
    asset_ids: list[str] | None = None,
    style_note: str = "",
    requested_crafts: list[str] | None = None,
    preferred_style_code: str | None = None,
) -> dict[str, Any]:
    """Extract Reference Style DNA from uploaded inspiration assets + homeowner notes."""
    asset_ids = [str(aid).strip() for aid in (asset_ids or []) if str(aid).strip()][:3]
    assets: list[m.Asset] = []
    image_paths: list[Path] = []
    filenames: list[str] = []

    if asset_ids:
        rows = (
            db.query(m.Asset)
            .filter(m.Asset.organization_id == org_id, m.Asset.id.in_(asset_ids))
            .all()
        )
        by_id = {r.id: r for r in rows}
        for aid in asset_ids:
            row = by_id.get(aid)
            if row:
                assets.append(row)
                filenames.append(row.filename or "")
                p = Path(row.path)
                if p.exists() and p.is_file():
                    image_paths.append(p)

    palette = _extract_palette_from_image(image_paths[0]) if image_paths else {
        "primary": "#F5EFE6",
        "secondary": "#D4B595",
        "accent": "#6E826E",
        "ratio": "60/30/10",
        "tone": "warm",
    }

    combined_text = " ".join([style_note or "", *filenames]).lower()
    detected_crafts: list[str] = []
    for c in requested_crafts or []:
        cc = str(c).strip()
        if cc and cc not in detected_crafts:
            detected_crafts.append(cc)
    for keywords, code in _CRAFT_KEYWORD_MAP:
        if any(kw.lower() in combined_text for kw in keywords) and code not in detected_crafts:
            detected_crafts.append(code)

    suggested_style = (preferred_style_code or "").strip()
    if not suggested_style:
        for keywords, code in _STYLE_KEYWORD_MAP:
            if any(kw.lower() in combined_text for kw in keywords):
                suggested_style = code
                break
    if not suggested_style:
        if palette.get("tone") == "cool":
            suggested_style = "nordic_practical"
        elif palette.get("tone") == "moody_neutral":
            suggested_style = "italian_minimal"
        else:
            suggested_style = "warm_cream_wood"

    vlm_dna = _try_vlm_extract_reference_dna(image_paths, style_note)
    if vlm_dna:
        source = "vlm_reference_analysis"
        if not preferred_style_code and vlm_dna.get("suggested_style_code"):
            suggested_style = str(vlm_dna["suggested_style_code"])
        for c in vlm_dna.get("detected_crafts") or []:
            cs = str(c).strip()
            if cs and cs not in detected_crafts:
                detected_crafts.append(cs)
        detected_materials = list(vlm_dna.get("detected_materials") or [])[:6]
        lighting_mood = str(vlm_dna.get("lighting_mood") or "3500K 暖柔漫射自然光")
        furniture_vibe = list(vlm_dna.get("furniture_vibe") or [])[:5]
        summary_zh = str(vlm_dna.get("summary_zh") or "已通过视觉模型提取灵感参考图材质、光影与工艺特征。")
    else:
        source = "deterministic_visual_heuristic" if image_paths else "brief_preference_profile"
        material_map = {
            "warm_cream_wood": ["浅白橡木人字拼地板", "奶油柔光蛋壳漆", "ENF 免拉手肤感通顶柜"],
            "italian_minimal": ["900×1800 哑光石纹大板", "烟熏胡桃木护墙", "3000K 极窄线性洗墙灯"],
            "quiet_wabi_sabi": ["微水泥质感哑光柔光砖", "蛋壳光肌理艺术漆", "风化原木局部点缀"],
            "nordic_practical": ["原木实木复合地板", "低 VOC 暖白乳胶漆", "极简双眼皮边吊"],
            "modern_french_cream": ["鱼骨拼橡木地板", "极简石膏单线框", "复古拉丝黄铜五金"],
        }
        detected_materials = material_map.get(suggested_style, material_map["warm_cream_wood"])
        lighting_mood = "3500K 暖柔漫射光 + 大面积自然窗光"
        furniture_vibe = ["低矮圆润布艺沙发", "原木实木餐桌", "大型室内绿植琴叶榕"]
        summary_zh = (
            f"已基于上传的 {len(assets)} 张灵感参考图主色调（{palette['primary']} / {palette['secondary']}）与需求描述，"
            f"提取风格基因并匹配公司「{suggested_style}」体系。"
            if assets
            else "已基于业主风格偏好与工艺诉求构建空间设计基因。"
        )

    return {
        "source": source,
        "reference_count": len(assets),
        "reference_filenames": filenames,
        "suggested_style_code": suggested_style,
        "color_palette": palette,
        "detected_materials": detected_materials,
        "detected_crafts": detected_crafts,
        "lighting_mood": lighting_mood,
        "furniture_vibe": furniture_vibe,
        "summary_zh": summary_zh,
    }

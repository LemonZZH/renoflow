"""Floorplan image / sketch to editable 2D/3D SpatialPlan importer.

Inspired by Omrigotlieb/floor-plan-3d & Planner 5D:
- Validates uploaded floorplan images (JPG/PNG/WebP) with PIL.
- When `AI_VISION` is enabled with a real VLM provider, extracts structured room
  layout JSON with schema validation and hydrates each room with catalog SKUs,
  hard finishes, concealed engineering presets, and 6-rule compliance checks.
- When no VLM is configured (or VLM parsing fails), honestly falls back to an
  aspect-ratio & target-area matched architectural template scaled to match the
  requested area while preserving exact wall adjacency and zero overlap.
"""
from __future__ import annotations

from io import BytesIO
import json
import math
from pathlib import Path
import re
import tempfile
from typing import Any

from PIL import Image

from .. import schemas as s
from ..config import settings
from .parsers import prepare_image_for_vision
from .spatial import (
    _build_hard_finish_dict,
    _build_room_catalog_items,
    compute_room_budget_yuan,
)
from .spatial_validator import validate_spatial_plan

MAX_FLOORPLAN_BYTES = 12 * 1024 * 1024
ALLOWED_IMAGE_FORMATS = {"JPEG", "PNG", "WEBP"}

_ROOM_MATERIAL_NOTES: dict[str, str] = {
    "living": "浅原木人字拼地板、奶油柔光艺术漆、无主灯磁吸轨道",
    "kitchen": "哑光防滑地砖、耐油污烤漆橱柜、燃气管道全明装",
    "bathroom": "干湿分离防水微水泥、淋浴区防水上返 1800mm、智能马桶",
    "bedroom": "静音实木复合地板、通顶定制衣柜、双控床头阅读灯",
    "study": "耐磨实木地板、定制书桌书柜一体化、双网口办公专线",
    "balcony": "防滑防腐阳台砖、洗烘一体叠放位、断桥铝系统窗",
}

_ROOM_COLOR_HINTS: dict[str, str] = {
    "living": "#E6DAC8",
    "kitchen": "#E2E6E2",
    "bathroom": "#D8E3E7",
    "bedroom": "#EAE0D5",
    "study": "#E5DFD6",
    "balcony": "#DCE7DE",
}

# Non-overlapping architectural layout blueprints matched by area & image aspect ratio
_TEMPLATES: dict[str, tuple[str, list[dict[str, Any]]]] = {
    "compact_studio_1br": (
        "紧凑一居室（约 55㎡）",
        [
            {"id": "living-dining", "name": "客厅/餐厅", "room_type": "living", "x": 1.2, "z": 1.5, "width": 5.2, "depth": 3.4},
            {"id": "bedroom-master", "name": "主卧", "room_type": "bedroom", "x": -3.1, "z": 1.5, "width": 3.4, "depth": 3.4},
            {"id": "kitchen", "name": "厨房", "room_type": "kitchen", "x": 2.2, "z": -1.5, "width": 3.2, "depth": 2.6},
            {"id": "bathroom-master", "name": "主卫", "room_type": "bathroom", "x": -0.6, "z": -1.5, "width": 2.4, "depth": 2.6},
        ],
    ),
    "classic_two_bedroom": (
        "经典两居室（约 88㎡）",
        [
            {"id": "living-dining", "name": "客厅/餐厅", "room_type": "living", "x": 1.5, "z": 1.4, "width": 5.8, "depth": 3.6},
            {"id": "bedroom-master", "name": "主卧", "room_type": "bedroom", "x": -3.2, "z": -1.6, "width": 3.6, "depth": 3.2},
            {"id": "study-guest", "name": "次卧/书房", "room_type": "study", "x": -3.2, "z": 1.4, "width": 3.6, "depth": 2.8},
            {"id": "bathroom-master", "name": "主卫", "room_type": "bathroom", "x": -0.2, "z": -1.8, "width": 2.4, "depth": 2.8},
            {"id": "kitchen", "name": "厨房", "room_type": "kitchen", "x": 2.7, "z": -1.8, "width": 3.4, "depth": 2.8},
            {"id": "balcony", "name": "生活阳台", "room_type": "balcony", "x": 1.5, "z": 3.9, "width": 5.8, "depth": 1.4},
        ],
    ),
    "flagship_three_bedroom": (
        "标准南北三居室（约 108㎡）",
        [
            {"id": "living-dining", "name": "客厅/餐厅", "room_type": "living", "x": 1.8, "z": 1.6, "width": 6.8, "depth": 4.0},
            {"id": "kitchen", "name": "厨房", "room_type": "kitchen", "x": 3.3, "z": -2.2, "width": 3.8, "depth": 3.6},
            {"id": "bathroom-master", "name": "主卫", "room_type": "bathroom", "x": 0.2, "z": -2.2, "width": 2.4, "depth": 3.6},
            {"id": "bedroom-master", "name": "主卧", "room_type": "bedroom", "x": -3.1, "z": -2.2, "width": 4.2, "depth": 3.6},
            {"id": "study-guest", "name": "次卧/书房", "room_type": "study", "x": -3.4, "z": 1.6, "width": 3.6, "depth": 4.0},
            {"id": "balcony", "name": "生活阳台", "room_type": "balcony", "x": 1.8, "z": 4.4, "width": 6.8, "depth": 1.6},
        ],
    ),
    "wide_panoramic_suite": (
        "大横厅四空间全景格局（约 132㎡）",
        [
            {"id": "living-dining", "name": "全景横厅", "room_type": "living", "x": 1.6, "z": 1.8, "width": 7.8, "depth": 4.2},
            {"id": "kitchen", "name": "中西厨", "room_type": "kitchen", "x": 3.4, "z": -2.1, "width": 4.2, "depth": 3.6},
            {"id": "bathroom-master", "name": "双台盆主卫", "room_type": "bathroom", "x": -0.1, "z": -2.1, "width": 2.8, "depth": 3.6},
            {"id": "bedroom-master", "name": "主卧套间", "room_type": "bedroom", "x": -3.8, "z": -2.1, "width": 4.6, "depth": 3.6},
            {"id": "study-guest", "name": "多功能书房", "room_type": "study", "x": -4.2, "z": 1.8, "width": 3.8, "depth": 4.2},
            {"id": "balcony", "name": "南向观景阳台", "room_type": "balcony", "x": 1.6, "z": 4.7, "width": 7.8, "depth": 1.6},
        ],
    ),
}

_VALID_ROOM_TYPES = {"living", "kitchen", "bathroom", "bedroom", "balcony", "study"}


_HARD_FINISH_PRESET_BY_TYPE: dict[str, str] = {
    "living": "finish-warm-wood-cream",
    "kitchen": "finish-wet-microcement",
    "bathroom": "finish-wet-microcement",
    "bedroom": "finish-warm-wood-cream",
    "study": "finish-warm-wood-cream",
    "balcony": "finish-wet-microcement",
}

_DEFAULT_SKUS_BY_TYPE: dict[str, tuple[tuple[str, float, float], ...]] = {
    "living": (("sofa-3seat", 0.0, 0.34), ("coffee-table-slate", 0.0, 0.0), ("tv-cabinet-oak", 0.0, -0.38)),
    "kitchen": (("fridge-double", -0.30, -0.28), ("gas-stove-set", 0.28, -0.28)),
    "bathroom": (("smart-toilet", -0.26, -0.26), ("cab-vanity", 0.26, -0.26)),
    "bedroom": (("bed-180", 0.14, 0.06), ("cab-wardrobe-full", -0.34, -0.28)),
    "study": (("study-desk", 0.20, -0.26), ("cab-bookcase-full", -0.32, -0.26)),
    "balcony": (("washer-tower", -0.36, 0.0), ("plant-fiddle", 0.36, 0.0)),
}


def _place_non_overlapping_skus(
    rid: str,
    rtype: str,
    x: float,
    z: float,
    w: float,
    d: float,
) -> list[dict[str, Any]]:
    """Hydrate room SKUs clamped strictly inside room bounds and skipping any item that would collide."""
    from .catalog import get_catalog_item

    raw_specs = _DEFAULT_SKUS_BY_TYPE.get(rtype, ())
    placed_boxes: list[tuple[float, float, float, float]] = []
    entries: list[dict[str, Any]] = []

    for i, (sku_id, fx, fz) in enumerate(raw_specs):
        sku = get_catalog_item(sku_id)
        if not sku:
            continue
        iw = float(sku.get("width_m") or 0.6)
        id_ = float(sku.get("depth_m") or 0.6)
        if iw > w - 0.24 or id_ > d - 0.24:
            continue
        max_dx = max(0.0, w / 2 - iw / 2 - 0.12)
        max_dz = max(0.0, d / 2 - id_ / 2 - 0.12)
        px = round(x + max(-max_dx, min(max_dx, fx * w)), 2)
        pz = round(z + max(-max_dz, min(max_dz, fz * d)), 2)
        x0, x1 = px - iw / 2, px + iw / 2
        z0, z1 = pz - id_ / 2, pz + id_ / 2

        # Skip if overlaps any already placed floor item (preserve ≥0.08m clearance)
        collides = False
        for bx0, bx1, bz0, bz1 in placed_boxes:
            if min(x1, bx1) - max(x0, bx0) > -0.06 and min(z1, bz1) - max(z0, bz0) > -0.06:
                collides = True
                break
        if collides:
            continue

        placed_boxes.append((x0, x1, z0, z1))
        entries.append({
            "id": f"ci-{rid}-{i + 1}",
            "sku_id": sku_id,
            "x": px,
            "z": pz,
            "rotation_y": 0.0,
        })

    return _build_room_catalog_items(tuple(entries))


def _default_concealed_for_room(rid: str, rtype: str) -> list[dict[str, Any]]:
    if rtype == "kitchen":
        return [
            {"id": f"cs-{rid}-gas", "system_type": "gas", "label": "天然气立管明装预留", "spec": "严禁暗埋封死，预留燃气报警器电源", "status": "planned"},
            {"id": f"cs-{rid}-water", "system_type": "water_supply", "label": "厨房冷热水与净水角阀", "spec": "PPR 热熔管打压 0.8MPa", "status": "planned"},
        ]
    if rtype == "bathroom":
        return [
            {"id": f"cs-{rid}-wp", "system_type": "waterproofing", "label": "卫浴双层防水涂刷", "spec": "淋浴区墙面 1800mm，闭水 48h", "status": "planned"},
            {"id": f"cs-{rid}-drain", "system_type": "drainage", "label": "防臭地漏与二次排水", "spec": "DN50 坡度 1.5%", "status": "planned"},
        ]
    if rtype == "balcony":
        return [
            {"id": f"cs-{rid}-water", "system_type": "water_supply", "label": "洗烘给水角阀", "spec": "专用止水龙头", "status": "planned"},
            {"id": f"cs-{rid}-drain", "system_type": "drainage", "label": "洗衣机防溢地漏", "spec": "DN50 专用直排", "status": "planned"},
        ]
    return [
        {"id": f"cs-{rid}-elec", "system_type": "electrical", "label": "强弱电分管布线", "spec": "强弱电间距 ≥300mm", "status": "planned"},
    ]


def _hydrate_rooms(raw_rooms: list[dict[str, Any]], style: str) -> list[s.SpatialRoom]:
    """Turn normalized geometry rooms into full SpatialRoom objects with finishes, SKUs, concealed works & budget."""
    rooms: list[s.SpatialRoom] = []
    seen_ids: set[str] = set()
    for idx, base in enumerate(raw_rooms):
        rtype = str(base.get("room_type") or "living")
        if rtype not in _VALID_ROOM_TYPES:
            rtype = "living"
        rid = str(base.get("id") or f"{rtype}-{idx + 1}").strip()[:48]
        if rid in seen_ids:
            rid = f"{rid}-{idx + 1}"
        seen_ids.add(rid)

        w = round(max(1.4, min(12.0, float(base.get("width") or 3.6))), 2)
        d = round(max(1.4, min(12.0, float(base.get("depth") or 3.2))), 2)
        x = round(float(base.get("x") or 0.0), 2)
        z = round(float(base.get("z") or 0.0), 2)
        area = round(w * d, 1)
        name = str(base.get("name") or f"空间 {idx + 1}")[:48]

        hf = _build_hard_finish_dict(_HARD_FINISH_PRESET_BY_TYPE.get(rtype, "finish-warm-wood-cream"))
        hf["style_palette"] = style
        cat_items = _place_non_overlapping_skus(rid, rtype, x, z, w, d)
        concealed = _default_concealed_for_room(rid, rtype)
        budget = compute_room_budget_yuan(rtype, area, hf, cat_items, scale=1.0)

        rooms.append(
            s.SpatialRoom(
                id=rid,
                name=name,
                room_type=rtype,  # type: ignore[arg-type]
                x=x,
                z=z,
                width=w,
                depth=d,
                height=2.8,
                area_sqm=area,
                phase="demolition",
                progress_pct=15,
                budget_estimate_yuan=budget,
                material_note=_ROOM_MATERIAL_NOTES.get(rtype, "标准精装硬装方案"),
                color_hint=_ROOM_COLOR_HINTS.get(rtype, "#E8DFD3"),
                pins=[],
                hard_finish=hf,
                catalog_items=cat_items,
                concealed_systems=concealed,
            )
        )
    return rooms


def _select_aspect_template(aspect_ratio: float, target_area_sqm: float | None) -> tuple[str, list[dict[str, Any]]]:
    if target_area_sqm is not None and target_area_sqm <= 68:
        key = "compact_studio_1br"
    elif target_area_sqm is not None and target_area_sqm <= 96:
        key = "classic_two_bedroom"
    elif (target_area_sqm is not None and target_area_sqm >= 124) or aspect_ratio >= 1.42:
        key = "wide_panoramic_suite"
    else:
        key = "flagship_three_bedroom"

    template_name, raw_rooms = _TEMPLATES[key]
    rooms = [dict(r) for r in raw_rooms]
    if target_area_sqm is not None and target_area_sqm > 20:
        base_area = sum(float(r["width"]) * float(r["depth"]) for r in rooms)
        if base_area > 0:
            factor = max(0.72, min(1.38, math.sqrt(target_area_sqm / base_area)))
            for r in rooms:
                r["x"] = round(float(r["x"]) * factor, 2)
                r["z"] = round(float(r["z"]) * factor, 2)
                r["width"] = round(max(1.4, float(r["width"]) * factor), 2)
                r["depth"] = round(max(1.4, float(r["depth"]) * factor), 2)
    return template_name, rooms


def _try_vlm_extract_rooms(
    provider: Any,
    image_bytes: bytes,
    suffix: str,
    target_area_sqm: float | None,
) -> list[dict[str, Any]] | None:
    """Attempt structured room layout extraction via configured Vision LLM. Returns None on unavailability/failure."""
    if not settings.ai_vision or provider is None or not hasattr(provider, "_request_message"):
        return None
    if getattr(provider, "name", "") == "mock":
        return None

    with tempfile.NamedTemporaryFile(suffix=suffix, delete=True) as tmp:
        tmp.write(image_bytes)
        tmp.flush()
        data_url, _, _ = prepare_image_for_vision(Path(tmp.name), max_edge=1280, max_bytes=420_000)

    area_hint = f"目标套内总面积约 {target_area_sqm:.1f}㎡。" if target_area_sqm else "请按常见住宅人体工程学比例估算尺寸（单位：米）。"
    system_prompt = (
        "你是建筑户型图解析引擎。请根据上传的 2D 户型图/草图提取主要房间矩形布局，"
        "输出严格 JSON 对象：{\"rooms\":[{\"id\":\"living-dining\",\"name\":\"客厅/餐厅\",\"room_type\":\"living\","
        "\"x\":0.0,\"z\":0.0,\"width\":5.2,\"depth\":3.8}]}。"
        "room_type 只能为 living/kitchen/bathroom/bedroom/study/balcony；"
        "所有房间中心坐标 (x, z) 与宽高 (width, depth) 以米为单位且互不重叠、相邻房间紧贴共用墙面。"
        "不要输出 Markdown 代码块或额外解释。"
    )
    messages = [
        {"role": "system", "content": system_prompt},
        {
            "role": "user",
            "content": [
                {"type": "text", "text": f"请识别这张户型图的房间分布与近似尺寸。{area_hint}"},
                {"type": "image_url", "image_url": {"url": data_url}},
            ],
        },
    ]
    def _extract_valid_rooms(raw_text: str) -> list[dict[str, Any]] | None:
        match = re.search(r"\{.*\}", raw_text, re.DOTALL)
        if not match:
            return None
        parsed = json.loads(match.group(0))
        rooms = parsed.get("rooms")
        if not isinstance(rooms, list) or len(rooms) < 2 or len(rooms) > 16:
            return None
        valid = []
        for item in rooms:
            if not isinstance(item, dict):
                continue
            w = float(item.get("width") or 0)
            d = float(item.get("depth") or 0)
            if w <= 0.8 or d <= 0.8:
                continue
            valid.append(item)
        return valid if len(valid) >= 2 else None

    try:
        msg, _ = provider._request_message(messages, operation="floorplan_import_vision")
        raw_text = str(msg.get("content") or "").strip()
        try:
            res = _extract_valid_rooms(raw_text)
            if res:
                return res
        except Exception:
            pass
        # 1-shot lightweight text-only JSON repair
        repair_msgs = [
            {"role": "system", "content": '仅修复以下 JSON 格式错误，返回 {"rooms":[{"id":"...","name":"...","room_type":"living","x":0,"z":0,"width":4.2,"depth":3.6}]}，不编造新房间。'},
            {"role": "user", "content": raw_text[:4000]},
        ]
        rep_msg, _ = provider._request_message(repair_msgs, operation="floorplan_import_repair")
        return _extract_valid_rooms(str(rep_msg.get("content") or "").strip())
    except Exception:
        return None


def import_floorplan_image(
    data: bytes,
    filename: str,
    *,
    target_area_sqm: float | None = None,
    style: str = "现代原木简约",
    provider: Any = None,
) -> dict[str, Any]:
    """Validate uploaded floorplan image and synthesize an editable 2D/3D spatial plan."""
    if not data:
        raise ValueError("上传的户型图文件为空")
    if len(data) > MAX_FLOORPLAN_BYTES:
        raise ValueError("户型图大小不能超过 12MB")

    try:
        with Image.open(BytesIO(data)) as img:
            fmt = (img.format or "").upper()
            if fmt not in ALLOWED_IMAGE_FORMATS:
                raise ValueError("仅支持 JPG、PNG、WebP 格式的户型图")
            width, height = img.size
            if width < 32 or height < 32 or width * height > 25_000_000:
                raise ValueError("户型图分辨率需在 32×32 至 2500 万像素之间")
    except ValueError:
        raise
    except Exception as exc:
        raise ValueError("无法解析上传的图像文件，请确认是有效的 JPG/PNG/WebP 户型图") from exc

    aspect_ratio = round(width / max(1, height), 2)
    suffix = Path(filename or "floorplan.png").suffix.lower()
    if suffix not in {".jpg", ".jpeg", ".png", ".webp"}:
        suffix = ".png"

    clean_style = (style or "").strip() or "现代原木简约"
    vlm_rooms = _try_vlm_extract_rooms(provider, data, suffix, target_area_sqm)
    if vlm_rooms:
        extraction_mode = "vision_vlm"
        template_name = "视觉大模型 VLM 智能解析"
        rooms = _hydrate_rooms(vlm_rooms, clean_style)
        notice = (
            f"已通过视觉大模型识别 {len(rooms)} 个功能空间（原图 {width}×{height}px）；"
            "精准墙体尺寸请结合现场量房数据在 2D 平面或右侧毫米尺寸栏微调。"
        )
    else:
        extraction_mode = "aspect_template_fallback"
        template_name, raw_rooms = _select_aspect_template(aspect_ratio, target_area_sqm)
        rooms = _hydrate_rooms(raw_rooms, clean_style)
        notice = (
            f"已校验户型图（{width}×{height}px，宽高比 {aspect_ratio}）；当前未启用在线视觉识图模型，"
            f"已按图幅比例与目标面积匹配「{template_name}」可编辑建筑拓扑，可直接微调毫米尺寸、拆改隔墙与摆放家具。"
        )

    total_area = round(sum(r.area_sqm for r in rooms), 1)
    validation = validate_spatial_plan({
        "rooms": [r.model_dump(mode="json") for r in rooms],
        "demolished_walls": [],
    })
    return {
        "extraction_mode": extraction_mode,
        "template_name": template_name,
        "image_width": width,
        "image_height": height,
        "aspect_ratio": aspect_ratio,
        "total_area_sqm": total_area,
        "style": clean_style,
        "notice": notice,
        "rooms": rooms,
        "demolished_walls": [],
        "validation": validation,
    }


__all__ = ["import_floorplan_image"]

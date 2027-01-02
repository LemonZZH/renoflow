"""Floorplan image / sketch to editable 2D/3D SpatialPlan importer with 4-layer guardrails:

1. Unified authentic developer templates (reusing `spatial_templates.py` with real proportions & real doors)
   instead of legacy distorted fallback templates.
2. Deterministic VLM geometry sanitizer: area-scale calibration, wall-gap snapping (<=0.40m), and
   room-to-room overlap resolution before hydration.
3. Automatic architectural door synthesis (exterior entry door + BFS shared-wall interior/sliding doors)
   coupled with door-clearance-aware furniture hydration.
4. Full 8-rule spatial validation (`ROOM_PROPORTION_SANITY` + `DOOR_CLEARANCE` + 6 core rules) with
   transparent `corrections` audit trail returned to the UI preview before applying.
"""
from __future__ import annotations

from collections import deque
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
from .spatial_templates import get_spatial_template, instantiate_template_plan
from .spatial_validator import DOOR_CLEARANCE_DEPTH_M, validate_spatial_plan

MAX_FLOORPLAN_BYTES = 12 * 1024 * 1024
ALLOWED_IMAGE_FORMATS = {"JPEG", "PNG", "WEBP"}
_VALID_ROOM_TYPES = {"living", "kitchen", "bathroom", "bedroom", "balcony", "study"}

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

_HARD_FINISH_PRESET_BY_TYPE: dict[str, str] = {
    "living": "finish-warm-wood-cream",
    "kitchen": "finish-wet-microcement",
    "bathroom": "finish-wet-microcement",
    "bedroom": "finish-nordic-oak",
    "study": "finish-nordic-oak",
    "balcony": "finish-wet-microcement",
}

_DEFAULT_SKUS_BY_TYPE: dict[str, tuple[tuple[str, float, float], ...]] = {
    "living": (("sofa-3seat", 0.0, 0.30), ("coffee-table-slate", 0.0, 0.0), ("tv-cabinet-oak", 0.0, -0.34)),
    "kitchen": (("fridge-single", -0.28, -0.28), ("gas-stove-set", 0.26, -0.28)),
    "bathroom": (("smart-toilet", -0.26, -0.26), ("cab-vanity", 0.26, -0.26)),
    "bedroom": (("bed-180", 0.14, 0.06), ("cab-wardrobe-full", -0.32, -0.28)),
    "study": (("study-desk", 0.20, -0.26), ("cab-bookcase-full", -0.30, -0.26)),
    "balcony": (("washer-tower", -0.34, 0.0), ("plant-fiddle", 0.34, 0.0)),
}


def _door_clearance_boxes_for_room(rid: str, doors: list[dict[str, Any]]) -> list[tuple[float, float, float, float]]:
    boxes: list[tuple[float, float, float, float]] = []
    for d in doors:
        if d.get("from_room_id") != rid and d.get("to_room_id") != rid:
            continue
        dx = float(d.get("x") or 0.0)
        dz = float(d.get("z") or 0.0)
        dw = float(d.get("width_m") or 0.9)
        axis = str(d.get("wall_axis") or "x")
        clear = 0.58 if d.get("kind") == "sliding" else (DOOR_CLEARANCE_DEPTH_M + 0.06)
        hw = max(0.36, dw / 2)
        if axis == "x":
            boxes.append((dx - hw, dx + hw, dz - clear, dz + clear))
        else:
            boxes.append((dx - clear, dx + clear, dz - hw, dz + hw))
    return boxes


def _place_non_overlapping_skus(
    rid: str,
    rtype: str,
    x: float,
    z: float,
    w: float,
    d: float,
    doors: list[dict[str, Any]] | None = None,
) -> list[dict[str, Any]]:
    """Hydrate room SKUs clamped strictly inside room bounds while avoiding collisions AND door clearance zones."""
    from .catalog import get_catalog_item

    raw_specs = _DEFAULT_SKUS_BY_TYPE.get(rtype, ())
    door_boxes = _door_clearance_boxes_for_room(rid, doors or [])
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
        max_dx = max(0.0, w / 2 - iw / 2 - 0.14)
        max_dz = max(0.0, d / 2 - id_ / 2 - 0.14)

        # Try primary anchor plus 4 mirrored wall-hugging fallbacks so furniture dodges doors cleanly
        candidates = (
            (fx, fz),
            (-fx, fz),
            (fx, -fz),
            (-fx, -fz),
            (0.0, 0.0),
        )
        chosen: tuple[float, float, float, float, float, float] | None = None
        for cfx, cfz in candidates:
            px = round(x + max(-max_dx, min(max_dx, cfx * w)), 2)
            pz = round(z + max(-max_dz, min(max_dz, cfz * d)), 2)
            x0, x1 = px - iw / 2, px + iw / 2
            z0, z1 = pz - id_ / 2, pz + id_ / 2

            hits_item = any(
                min(x1, bx1) - max(x0, bx0) > -0.06 and min(z1, bz1) - max(z0, bz0) > -0.06
                for bx0, bx1, bz0, bz1 in placed_boxes
            )
            if hits_item:
                continue
            hits_door = any(
                min(x1, dx1) - max(x0, dx0) > 0.02 and min(z1, dz1) - max(z0, dz0) > 0.02
                for dx0, dx1, dz0, dz1 in door_boxes
            )
            if hits_door:
                continue
            chosen = (px, pz, x0, x1, z0, z1)
            break

        if not chosen:
            continue
        px, pz, x0, x1, z0, z1 = chosen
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


def _sanitize_vlm_geometry(
    raw_rooms: list[dict[str, Any]],
    target_area_sqm: float | None,
) -> tuple[list[dict[str, Any]], list[str]]:
    """Deterministic post-processor for noisy VLM rectangles:
    1. Normalize IDs/types & clamp dimensions.
    2. Calibrate overall scale to match `target_area_sqm` if deviation > 12%.
    3. Resolve room-to-room overlaps along minimum penetration axis.
    4. Snap narrow floating wall gaps (<= 0.40m) so adjacent rooms share flush walls.
    """
    corrections: list[str] = []
    rooms: list[dict[str, Any]] = []
    seen_ids: set[str] = set()

    for idx, base in enumerate(raw_rooms):
        rtype = str(base.get("room_type") or "living")
        if rtype not in _VALID_ROOM_TYPES:
            rtype = "living"
        rid = str(base.get("id") or f"{rtype}-{idx + 1}").strip()[:48]
        if rid in seen_ids:
            rid = f"{rid}-{idx + 1}"
        seen_ids.add(rid)
        rooms.append({
            "id": rid,
            "name": str(base.get("name") or f"空间 {idx + 1}")[:48],
            "room_type": rtype,
            "x": round(float(base.get("x") or 0.0), 2),
            "z": round(float(base.get("z") or 0.0), 2),
            "width": round(max(1.5, min(12.0, float(base.get("width") or 3.6))), 2),
            "depth": round(max(1.4, min(12.0, float(base.get("depth") or 3.2))), 2),
        })

    # Step 1: Area-scale calibration against user target_area_sqm
    raw_total = sum(r["width"] * r["depth"] for r in rooms)
    if target_area_sqm and target_area_sqm > 20 and raw_total > 0:
        ratio = target_area_sqm / raw_total
        if abs(ratio - 1.0) > 0.12:
            factor = max(0.55, min(1.85, math.sqrt(ratio)))
            for r in rooms:
                r["x"] = round(r["x"] * factor, 2)
                r["z"] = round(r["z"] * factor, 2)
                r["width"] = round(max(1.5, r["width"] * factor), 2)
                r["depth"] = round(max(1.4, r["depth"] * factor), 2)
            corrections.append(
                f"面积比例尺校准：原识别 {raw_total:.1f}㎡ → 已按目标套内 {target_area_sqm:.1f}㎡ 等比校准（×{factor:.2f}）"
            )

    # Step 2: Resolve room-to-room overlaps iteratively (prefer keeping living hub anchored)
    overlap_fixes = 0
    for _ in range(4):
        moved_any = False
        for i in range(len(rooms)):
            for j in range(i + 1, len(rooms)):
                a, b = rooms[i], rooms[j]
                ox = min(a["x"] + a["width"] / 2, b["x"] + b["width"] / 2) - max(a["x"] - a["width"] / 2, b["x"] - b["width"] / 2)
                oz = min(a["z"] + a["depth"] / 2, b["z"] + b["depth"] / 2) - max(a["z"] - a["depth"] / 2, b["z"] - b["depth"] / 2)
                if ox > 0.08 and oz > 0.08 and ox * oz > 0.12:
                    # Move the non-living or smaller room away along minimum penetration axis
                    mover, anchor = (b, a) if (a["room_type"] == "living" or a["width"] * a["depth"] >= b["width"] * b["depth"]) else (a, b)
                    if ox <= oz:
                        sign = 1.0 if mover["x"] >= anchor["x"] else -1.0
                        mover["x"] = round(mover["x"] + sign * ox, 2)
                    else:
                        sign = 1.0 if mover["z"] >= anchor["z"] else -1.0
                        mover["z"] = round(mover["z"] + sign * oz, 2)
                    overlap_fixes += 1
                    moved_any = True
        if not moved_any:
            break
    if overlap_fixes:
        corrections.append(f"拓扑防重叠纠偏：自动分离 {overlap_fixes} 处重叠房间边界，消除 3D 穿模")

    # Step 3: Snap narrow floating gaps (0.02m < gap <= 0.40m) so adjacent rooms share flush walls
    snaps = 0
    for i in range(len(rooms)):
        for j in range(i + 1, len(rooms)):
            a, b = rooms[i], rooms[j]
            z_ov = min(a["z"] + a["depth"] / 2, b["z"] + b["depth"] / 2) - max(a["z"] - a["depth"] / 2, b["z"] - b["depth"] / 2)
            x_ov = min(a["x"] + a["width"] / 2, b["x"] + b["width"] / 2) - max(a["x"] - a["width"] / 2, b["x"] - b["width"] / 2)
            x_gap = abs(a["x"] - b["x"]) - (a["width"] + b["width"]) / 2
            z_gap = abs(a["z"] - b["z"]) - (a["depth"] + b["depth"]) / 2
            if z_ov >= 0.6 and 0.02 < x_gap <= 0.40:
                mover = b if a["room_type"] == "living" else a
                anchor = a if mover is b else b
                sign = 1.0 if mover["x"] >= anchor["x"] else -1.0
                mover["x"] = round(anchor["x"] + sign * (anchor["width"] + mover["width"]) / 2, 2)
                snaps += 1
            elif x_ov >= 0.6 and 0.02 < z_gap <= 0.40:
                mover = b if a["room_type"] == "living" else a
                anchor = a if mover is b else b
                sign = 1.0 if mover["z"] >= anchor["z"] else -1.0
                mover["z"] = round(anchor["z"] + sign * (anchor["depth"] + mover["depth"]) / 2, 2)
                snaps += 1
    if snaps:
        corrections.append(f"共墙自动吸附：闭合 {snaps} 处悬空墙缝（≤40cm），确保隔墙严丝合缝")

    return rooms, corrections


def _shared_wall_between(a: dict[str, Any], b: dict[str, Any]) -> tuple[str, float, float, float, int] | None:
    """Return `(wall_axis, door_x, door_z, shared_span, swing_dir)` if rooms `a` and `b` share a wall >= 0.9m."""
    ax, az, aw, ad = a["x"], a["z"], a["width"], a["depth"]
    bx, bz, bw, bd = b["x"], b["z"], b["width"], b["depth"]

    z0, z1 = max(az - ad / 2, bz - bd / 2), min(az + ad / 2, bz + bd / 2)
    x_gap = abs(abs(ax - bx) - (aw + bw) / 2)
    if x_gap <= 0.16 and (z1 - z0) >= 0.90:
        wall_x = (ax + aw / 2) if bx > ax else (ax - aw / 2)
        swing = 1 if bx > ax else -1
        return ("z", round(wall_x, 2), round((z0 + z1) / 2, 2), round(z1 - z0, 2), swing)

    x0, x1 = max(ax - aw / 2, bx - bw / 2), min(ax + aw / 2, bx + bw / 2)
    z_gap = abs(abs(az - bz) - (ad + bd) / 2)
    if z_gap <= 0.16 and (x1 - x0) >= 0.90:
        wall_z = (az + ad / 2) if bz > az else (az - ad / 2)
        swing = 1 if bz > az else -1
        return ("x", round((x0 + x1) / 2, 2), round(wall_z, 2), round(x1 - x0, 2), swing)

    return None


def _synthesize_doors_for_rooms(rooms: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Automatically infer a realistic entry door + interior spanning-tree doors along shared walls."""
    if not rooms:
        return []
    hub = next((r for r in rooms if r["room_type"] == "living"), max(rooms, key=lambda r: r["width"] * r["depth"]))
    by_id = {r["id"]: r for r in rooms}
    doors: list[dict[str, Any]] = []

    # 1. Exterior entry door on hub's cleanest exposed wall (prefer North -Z, then East/West/South)
    hx, hz, hw, hd = hub["x"], hub["z"], hub["width"], hub["depth"]
    entry_candidates = [
        ("x", hx, hz - hd / 2, 1, "north"),
        ("z", hx + hw / 2, hz, -1, "east"),
        ("z", hx - hw / 2, hz, 1, "west"),
        ("x", hx, hz + hd / 2, -1, "south"),
    ]
    chosen_entry = entry_candidates[0]
    for axis, ex, ez, swing, _ in entry_candidates:
        blocked_by_neighbor = False
        for other in rooms:
            if other["id"] == hub["id"]:
                continue
            ox0, ox1 = other["x"] - other["width"] / 2, other["x"] + other["width"] / 2
            oz0, oz1 = other["z"] - other["depth"] / 2, other["z"] + other["depth"] / 2
            if axis == "x" and abs(ez - (oz1 if swing == 1 else oz0)) <= 0.25 and (ox0 - 0.1 <= ex <= ox1 + 0.1):
                blocked_by_neighbor = True
                break
            if axis == "z" and abs(ex - (ox0 if swing == -1 else ox1)) <= 0.25 and (oz0 - 0.1 <= ez <= oz1 + 0.1):
                blocked_by_neighbor = True
                break
        if not blocked_by_neighbor:
            chosen_entry = (axis, ex, ez, swing, _)
            break

    doors.append({
        "id": "d-imp-entry",
        "kind": "entry",
        "label": "入户防盗门",
        "from_room_id": hub["id"],
        "to_room_id": "exterior",
        "wall_axis": chosen_entry[0],
        "x": round(chosen_entry[1], 2),
        "z": round(chosen_entry[2], 2),
        "width_m": 1.0,
        "floor_level": 1,
        "swing_dir": chosen_entry[3],
        "hinge_side": -1,
    })

    # 2. BFS spanning-tree doors from hub so every adjacent room gets a clean entrance door
    visited = {hub["id"]}
    queue: deque[str] = deque([hub["id"]])
    door_idx = 1
    while queue:
        cur_id = queue.popleft()
        cur = by_id[cur_id]
        for nxt in rooms:
            nid = nxt["id"]
            if nid in visited:
                continue
            shared = _shared_wall_between(cur, nxt)
            if not shared:
                continue
            axis, dx, dz, span, swing = shared
            rtype = nxt["room_type"]
            if rtype == "balcony":
                kind, dw, label = "sliding", round(min(3.0, max(1.4, span * 0.55)), 2), f"{nxt['name']}全景移门"
            elif rtype == "kitchen":
                kind, dw, label = "sliding", round(min(1.4, max(0.95, span * 0.5)), 2), f"{nxt['name']}玻璃移门"
            elif rtype == "bathroom":
                kind, dw, label = "hinged", round(min(0.78, span - 0.18), 2), f"{nxt['name']}平开门"
            else:
                kind, dw, label = "hinged", round(min(0.88, span - 0.18), 2), f"{nxt['name']}平开门"
            doors.append({
                "id": f"d-imp-{door_idx}",
                "kind": kind,
                "label": label[:48],
                "from_room_id": cur_id,
                "to_room_id": nid,
                "wall_axis": axis,
                "x": dx,
                "z": dz,
                "width_m": max(0.70, dw),
                "floor_level": 1,
                "swing_dir": swing,
                "hinge_side": -1,
            })
            door_idx += 1
            visited.add(nid)
            queue.append(nid)

    return doors


def _hydrate_rooms(
    raw_rooms: list[dict[str, Any]],
    style: str,
    doors: list[dict[str, Any]] | None = None,
) -> list[s.SpatialRoom]:
    """Turn sanitized geometry rooms into full SpatialRoom objects with finishes, door-safe SKUs, concealed works & budget."""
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
        cat_items = _place_non_overlapping_skus(rid, rtype, x, z, w, d, doors=doors)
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


def _select_authentic_template(
    aspect_ratio: float,
    target_area_sqm: float | None,
    style: str,
) -> tuple[str, list[s.SpatialRoom], list[s.SpatialDoor], list[str]]:
    """Match an authentic calibrated residential template from `spatial_templates.py` (with real doors & proportions)."""
    if target_area_sqm is not None and target_area_sqm <= 64:
        tpl_id = "studio-45"
    elif target_area_sqm is not None and target_area_sqm <= 86:
        tpl_id = "flat-88-2br"
    elif (target_area_sqm is not None and target_area_sqm >= 118) or aspect_ratio >= 1.48:
        tpl_id = "flat-142-4br"
    else:
        tpl_id = "flat-108-3br"

    meta = get_spatial_template(tpl_id)
    inst = instantiate_template_plan(tpl_id, style_override=style)
    raw_rooms = inst["rooms"]
    raw_doors = inst["doors"]
    corrections: list[str] = [
        f"已复用校准商品房底图「{meta['name'] if meta else tpl_id}」（含 {len(raw_doors)} 扇标准门洞与真实厨卫比例）"
    ]

    # Uniformly scale rooms, furniture, and doors when target_area_sqm differs materially from template net area
    base_area = sum(float(r["width"]) * float(r["depth"]) for r in raw_rooms)
    if target_area_sqm is not None and target_area_sqm > 20 and base_area > 0:
        ratio = target_area_sqm / base_area
        if abs(ratio - 1.0) > 0.04:
            factor = max(0.76, min(1.32, math.sqrt(ratio)))
            for r in raw_rooms:
                r["x"] = round(float(r["x"]) * factor, 2)
                r["z"] = round(float(r["z"]) * factor, 2)
                r["width"] = round(max(1.5, float(r["width"]) * factor), 2)
                r["depth"] = round(max(1.4, float(r["depth"]) * factor), 2)
                r["area_sqm"] = round(r["width"] * r["depth"], 1)
                rx0, rx1 = r["x"] - r["width"] / 2, r["x"] + r["width"] / 2
                rz0, rz1 = r["z"] - r["depth"] / 2, r["z"] + r["depth"] / 2
                for it in r.get("catalog_items") or []:
                    ix = round(float(it.get("x") or r["x"]) * factor, 2)
                    iz = round(float(it.get("z") or r["z"]) * factor, 2)
                    iw = float(it.get("width_m") or 0.6)
                    id_ = float(it.get("depth_m") or 0.6)
                    rot = float(it.get("rotation_y") or 0.0)
                    c, sn = abs(math.cos(rot)), abs(math.sin(rot))
                    hw, hd = (iw * c + id_ * sn) / 2.0, (iw * sn + id_ * c) / 2.0
                    it["x"] = round(max(rx0 + hw + 0.05, min(rx1 - hw - 0.05, ix)), 2) if (rx1 - rx0) > 2 * hw + 0.1 else r["x"]
                    it["z"] = round(max(rz0 + hd + 0.05, min(rz1 - hd - 0.05, iz)), 2) if (rz1 - rz0) > 2 * hd + 0.1 else r["z"]
                r["budget_estimate_yuan"] = compute_room_budget_yuan(
                    r["room_type"],
                    r["area_sqm"],
                    r.get("hard_finish"),
                    r.get("catalog_items"),
                    scale=1.0,
                )
            for d in raw_doors:
                d["x"] = round(float(d["x"]) * factor, 2)
                d["z"] = round(float(d["z"]) * factor, 2)
                if d.get("kind") == "sliding":
                    d["width_m"] = round(max(0.95, min(3.6, float(d["width_m"]) * factor)), 2)
            corrections.append(f"房间与门洞坐标已按目标面积 {target_area_sqm:.1f}㎡ 同步等比缩放（×{factor:.2f}）")

    rooms = [s.SpatialRoom.model_validate(r) for r in raw_rooms]
    doors = [s.SpatialDoor.model_validate(d) for d in raw_doors]
    template_name = str(meta["name"]) if meta else tpl_id
    return template_name, rooms, doors, corrections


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

    area_hint = f"目标套内总面积约 {target_area_sqm:.1f}㎡。" if target_area_sqm else "请按真实商品房开间进深估算尺寸（单位：米）。"
    system_prompt = (
        "你是建筑户型图解析引擎。请根据上传的 2D 户型图/草图提取主要房间矩形布局，"
        "输出严格 JSON 对象：{\"rooms\":[{\"id\":\"living-dining\",\"name\":\"客厅/餐厅\",\"room_type\":\"living\","
        "\"x\":0.0,\"z\":0.0,\"width\":4.2,\"depth\":7.8}]}。"
        "硬约束：1) room_type 只能为 living/kitchen/bathroom/bedroom/study/balcony；"
        "2) 遵循中国商品房真实比例（厨房约 5–9㎡、卫生间约 3.5–6㎡、卧室 ≥8㎡、客餐厅 24–42㎡）；"
        "3) 所有房间中心坐标 (x, z) 与宽高 (width, depth) 以米为单位，严禁房间重叠，相邻房间紧贴共用墙面。"
        "不要输出 Markdown 代码块或额外解释。"
    )
    messages = [
        {"role": "system", "content": system_prompt},
        {
            "role": "user",
            "content": [
                {"type": "text", "text": f"请识别这张户型图的房间分布与真实尺寸。{area_hint}"},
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
    """Validate uploaded floorplan image and synthesize an editable, door-verified 2D/3D spatial plan."""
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
        template_name = "视觉大模型 VLM 智能解析（已拓扑纠偏）"
        sanitized, corrections = _sanitize_vlm_geometry(vlm_rooms, target_area_sqm)
        raw_doors = _synthesize_doors_for_rooms(sanitized)
        corrections.append(f"自动动线补门：为全屋生成 {len(raw_doors)} 扇入户门及相邻共墙室内门，家具自动避让门前 75cm 净空")
        rooms = _hydrate_rooms(sanitized, clean_style, doors=raw_doors)
        doors = [s.SpatialDoor.model_validate(d) for d in raw_doors]
        notice = (
            f"已通过视觉大模型识别 {len(rooms)} 个空间并经确定性几何纠偏（原图 {width}×{height}px）；"
            "请对比右侧 2D 拓扑预览与 8 规则比例体检结果，确认后再载入沙盘。"
        )
    else:
        extraction_mode = "aspect_template_fallback"
        template_name, rooms, doors, corrections = _select_authentic_template(aspect_ratio, target_area_sqm, clean_style)
        notice = (
            f"已校验户型图（{width}×{height}px，宽高比 {aspect_ratio}）；当前未启用在线视觉识图模型，"
            f"已匹配真实比例标准户型「{template_name}」（含 {len(doors)} 扇实景门洞），可直接微调毫米尺寸与隔墙。"
        )

    total_area = round(sum(r.area_sqm for r in rooms), 1)
    validation = validate_spatial_plan({
        "rooms": [r.model_dump(mode="json") for r in rooms],
        "doors": [d.model_dump(mode="json") for d in doors],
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
        "doors": doors,
        "demolished_walls": [],
        "corrections": corrections,
        "validation": validation,
    }


__all__ = ["import_floorplan_image", "_sanitize_vlm_geometry", "_synthesize_doors_for_rooms"]

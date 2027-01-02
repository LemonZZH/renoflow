"""Deterministic 3D spatial geometry & renovation-code rules engine.

Coordinates: ``catalog_items[*].x/z`` and ``rooms[*].x/z`` are WORLD coordinates in meters; a room
is an axis-aligned rectangle centred on ``(room.x, room.z)`` with size ``width`` (x) × ``depth`` (z).
``rotation_y`` follows three.js (front of an item at rotation 0 faces +z; front = (sin θ, cos θ)).
"""
from __future__ import annotations

import math
from typing import Any

from .catalog import get_catalog_item

OOB_TOLERANCE_M = 0.12
OVERLAP_AREA_M2 = 0.08
TOUCH_TOLERANCE_M = 0.05
COVERAGE_LIMIT = 0.68
MIN_WALKWAY_M = 0.60
FRIDGE_FRONT_M = 0.65
WARDROBE_FRONT_M = 0.60
DOOR_CLEARANCE_DEPTH_M = 0.72
DOOR_OVERLAP_AREA_M2 = 0.05

_TABLETOP_MODELS = {"tv", "plant_small"}
_TABLETOP_SKUS = {"tv-65inch", "plant-desk"}
_TUCK_IN_CHAIRS = {"dining_chair", "desk_chair"}
_TUCK_IN_HOSTS = {"dining_table", "desk"}
_FRIDGE_SKUS = {"fridge", "fridge-double", "fridge-single"}
_GAS_TRIGGERS = ("暗埋", "封死")
_GAS_NEGATIONS = ("严禁", "禁止")


def _num(v: Any) -> float | None:
    if isinstance(v, bool) or not isinstance(v, (int, float)):
        return None
    f = float(v)
    return f if math.isfinite(f) else None


def _items(room: dict[str, Any]) -> list[dict[str, Any]]:
    """Normalize catalog items into geometry records (skips items without usable footprint)."""
    out: list[dict[str, Any]] = []
    for raw in room.get("catalog_items") or []:
        if not isinstance(raw, dict):
            continue
        sku = get_catalog_item(str(raw.get("sku_id") or "")) or {}
        if raw.get("category", sku.get("category")) == "hard_finish":
            continue
        x, z = _num(raw.get("x")), _num(raw.get("z"))
        w = _num(raw.get("width_m")) or _num(sku.get("width_m"))
        d = _num(raw.get("depth_m")) or _num(sku.get("depth_m"))
        if x is None or z is None or not w or not d or w <= 0 or d <= 0:
            continue
        rot = _num(raw.get("rotation_y")) or 0.0
        c, s = abs(math.cos(rot)), abs(math.sin(rot))
        hw, hd = (w * c + d * s) / 2.0, (w * s + d * c) / 2.0
        out.append({
            "id": str(raw.get("id") or raw.get("sku_id") or f"item-{len(out)}"),
            "sku_id": str(raw.get("sku_id") or ""),
            "name": str(raw.get("name") or sku.get("name") or raw.get("sku_id") or "构件"),
            "glb": str(raw.get("glb_model") or sku.get("glb_model") or ""),
            "category": str(raw.get("category") or sku.get("category") or ""),
            "qty": max(1, int(_num(raw.get("quantity")) or 1)),
            "x": x, "z": z, "w": w, "d": d, "rot": rot, "hw": hw, "hd": hd,
            "x0": x - hw, "x1": x + hw, "z0": z - hd, "z1": z + hd,
        })
    return out


def _is_tabletop(it: dict[str, Any]) -> bool:
    return it["glb"] in _TABLETOP_MODELS or it["sku_id"] in _TABLETOP_SKUS or it["category"] == "decor"


def _floor_items(items: list[dict[str, Any]]) -> list[dict[str, Any]]:
    return [it for it in items if not _is_tabletop(it)]


def _skip_overlap_pair(a: dict[str, Any], b: dict[str, Any]) -> bool:
    for p, q in ((a, b), (b, a)):
        if p["glb"] == "kitchen_stove" and q["category"] == "fixed_cabinetry":
            return True  # hob is embedded in the counter run
        if p["glb"] in _TUCK_IN_CHAIRS and q["glb"] in _TUCK_IN_HOSTS:
            return True  # chair tucks under table/desk
    return False


def _front_axis(it: dict[str, Any]) -> tuple[int, int]:
    fx, fz = math.sin(it["rot"]), math.cos(it["rot"])
    if abs(fx) >= abs(fz):
        return (1 if fx > 0 else -1, 0)
    return (0, 1 if fz > 0 else -1)


def _front_clearance(it: dict[str, Any], bounds: tuple[float, float, float, float], others: list[dict[str, Any]]) -> float:
    """Free depth (m) in front of an item until a wall or another floor item (axis-snapped)."""
    bx0, bx1, bz0, bz1 = bounds
    dx, dz = _front_axis(it)
    best = math.inf
    if dx:
        origin = it["x1"] if dx > 0 else it["x0"]
        best = (bx1 - origin) if dx > 0 else (origin - bx0)
        for o in others:
            if min(o["z1"], it["z1"]) - max(o["z0"], it["z0"]) <= 0.02:
                continue
            gap = (o["x0"] - origin) if dx > 0 else (origin - o["x1"])
            if gap >= -0.02:
                best = min(best, max(0.0, gap))
    else:
        origin = it["z1"] if dz > 0 else it["z0"]
        best = (bz1 - origin) if dz > 0 else (origin - bz0)
        for o in others:
            if min(o["x1"], it["x1"]) - max(o["x0"], it["x0"]) <= 0.02:
                continue
            gap = (o["z0"] - origin) if dz > 0 else (origin - o["z1"])
            if gap >= -0.02:
                best = min(best, max(0.0, gap))
    return max(0.0, best)


def _widest_passage(bounds: tuple[float, float, float, float], blockers: list[dict[str, Any]]) -> float:
    """Diameter (m) of the largest free circle that fits between walls and floor items."""
    bx0, bx1, bz0, bz1 = bounds
    step = max(0.1, max(bx1 - bx0, bz1 - bz0) / 90.0)
    best = 0.0
    nx = max(1, int((bx1 - bx0) / step))
    nz = max(1, int((bz1 - bz0) / step))
    for i in range(nx + 1):
        px = bx0 + (bx1 - bx0) * i / nx
        for j in range(nz + 1):
            pz = bz0 + (bz1 - bz0) * j / nz
            r = min(px - bx0, bx1 - px, pz - bz0, bz1 - pz)
            if r * 2 <= best:
                continue
            for o in blockers:
                ddx = max(o["x0"] - px, 0.0, px - o["x1"])
                ddz = max(o["z0"] - pz, 0.0, pz - o["z1"])
                r = min(r, math.hypot(ddx, ddz))
                if r * 2 <= best:
                    break
            best = max(best, r * 2)
    return best


def _has_negation(text: str) -> bool:
    return any(n in text for n in _GAS_NEGATIONS)


def validate_spatial_plan(plan: dict[str, Any]) -> dict[str, Any]:
    issues: list[dict[str, Any]] = []

    def add(room: dict[str, Any], rule: str, severity: str, title: str, detail: str, suggestion: str,
            item_ids: list[str] | None = None) -> None:
        rid = str(room.get("id") or "")
        issues.append({
            "id": f"{rule.lower()}-{rid}-{sum(1 for i in issues if i['rule_code'] == rule and i['room_id'] == rid) + 1}",
            "room_id": rid,
            "room_name": str(room.get("name") or rid),
            "rule_code": rule,
            "severity": severity,
            "title": title,
            "detail": detail,
            "suggestion": suggestion,
            "item_ids": item_ids or [],
        })

    for room in (plan.get("rooms") or []):
        if not isinstance(room, dict):
            continue
        rx, rz = _num(room.get("x")), _num(room.get("z"))
        rw, rd = _num(room.get("width")), _num(room.get("depth"))
        items = _items(room)
        concealed = [c for c in (room.get("concealed_systems") or []) if isinstance(c, dict)]
        systems = {str(c.get("system_type") or "") for c in concealed}
        floor = _floor_items(items)

        if None not in (rx, rz, rw, rd) and rw and rd:
            bounds = (rx - rw / 2, rx + rw / 2, rz - rd / 2, rz + rd / 2)

            # 1. OUT_OF_BOUNDS
            for it in items:
                over = max(bounds[0] - it["x0"], it["x1"] - bounds[1], bounds[2] - it["z0"], it["z1"] - bounds[3])
                if over > OOB_TOLERANCE_M:
                    add(room, "OUT_OF_BOUNDS", "error", f"{it['name']} 超出房间边界",
                        f"「{it['name']}」外轮廓超出{room.get('name')}墙体约 {over * 100:.0f}cm（容差 12cm）。",
                        "将构件向房间内侧移动或更换更小尺寸型号，避免与墙体/相邻房间冲突。", [it["id"]])

            # 2. ITEM_OVERLAP
            half = TOUCH_TOLERANCE_M / 2
            for i, a in enumerate(floor):
                for b in floor[i + 1:]:
                    if _skip_overlap_pair(a, b):
                        continue
                    ox = min(a["x1"], b["x1"]) - max(a["x0"], b["x0"]) - 2 * half
                    oz = min(a["z1"], b["z1"]) - max(a["z0"], b["z0"]) - 2 * half
                    if ox > 0 and oz > 0 and ox * oz > OVERLAP_AREA_M2:
                        add(room, "ITEM_OVERLAP", "error", f"{a['name']} 与 {b['name']} 重叠",
                            f"两件落地构件平面投影重叠约 {ox * oz:.2f}㎡，现场无法同时安装。",
                            "调整其中一件的位置或尺寸，保证落地构件之间留有安装与检修缝隙。", [a["id"], b["id"]])

            # 3. WALKWAY_CLEARANCE
            area = rw * rd
            if floor and area > 0:
                footprint = sum(it["w"] * it["d"] * (it["qty"] if it["glb"] in _TUCK_IN_CHAIRS else 1) for it in floor)
                coverage = footprint / area
                passage = _widest_passage(bounds, floor)
                reasons = []
                if coverage > COVERAGE_LIMIT:
                    reasons.append(f"家具占地率 {coverage * 100:.0f}% 超过 68%")
                if passage < MIN_WALKWAY_M:
                    reasons.append(f"最宽可通行净宽仅约 {passage * 100:.0f}cm")
                if reasons:
                    add(room, "WALKWAY_CLEARANCE", "warning", f"{room.get('name')}主通道过窄",
                        "；".join(reasons) + "。",
                        "主通道净宽应 ≥60cm：减少落地家具或改用靠墙/嵌入式方案。", [it["id"] for it in floor])

            # 4. APPLIANCE_CLEARANCE
            for it in items:
                others = [o for o in floor if o is not it]
                if it["sku_id"] in _FRIDGE_SKUS or it["glb"] == "fridge":
                    free = _front_clearance(it, bounds, others)
                    if free < FRIDGE_FRONT_M:
                        add(room, "APPLIANCE_CLEARANCE", "warning", f"{it['name']}门前/散热空间不足",
                            f"冰箱前方净空仅 {free * 100:.0f}cm，低于开门与取放所需 65cm。",
                            "冰箱前留 ≥65cm 开门空间，两侧与顶部预留散热缝隙（≥ 2-5cm）。", [it["id"]])
                elif it["sku_id"] == "cab-wardrobe-full":
                    free = _front_clearance(it, bounds, others)
                    if free < WARDROBE_FRONT_M:
                        add(room, "APPLIANCE_CLEARANCE", "warning", f"{it['name']}开门空间不足",
                            f"衣柜前方净空仅 {free * 100:.0f}cm，低于平开门所需 60cm。",
                            "衣柜前留 ≥60cm 开门空间，或改用推拉门/缩小进深。", [it["id"]])
                elif it["sku_id"] == "washer-tower":
                    missing = [lbl for key, lbl in (("water_supply", "给水"), ("drainage", "排水")) if key not in systems]
                    if missing:
                        add(room, "APPLIANCE_CLEARANCE", "warning", f"{it['name']}缺少{'/'.join(missing)}隐蔽管线",
                            f"{room.get('name')}布置了洗烘一体塔，但未登记{'、'.join(missing)}隐蔽工程。",
                            "补充洗衣机给水角阀与防溢地漏/排水隐蔽节点并验收留档。", [it["id"]])

            # 5b. kitchen gas stove without gas record
            if "gas" not in systems and any(it["sku_id"] == "gas-stove-set" for it in items):
                stove = next(it for it in items if it["sku_id"] == "gas-stove-set")
                add(room, "GAS_SAFETY_REDLINE", "warning", "燃气灶具缺少燃气管道隐蔽记录",
                    f"{room.get('name')}布置了燃气灶具，但未登记燃气管道（明装红线）隐蔽工程。",
                    "补录燃气管道明装/改管验收记录，严禁暗埋封死，并预留燃气报警器电源。", [stove["id"]])

        # 5a. gas concealed systems
        for cs in concealed:
            if str(cs.get("system_type") or "") != "gas":
                continue
            text_fields = [str(cs.get(k) or "") for k in ("spec", "checkpoint_note", "label")]
            risky = any(any(t in f for t in _GAS_TRIGGERS) and not _has_negation(f) for f in text_fields)
            if cs.get("status") == "issue" or risky:
                add(room, "GAS_SAFETY_REDLINE", "error", "燃气管道触碰安全红线",
                    "燃气系统存在整改问题或出现“暗埋/封死”描述，违反燃气管道必须明装、可检修的规定。",
                    "燃气立管与表具严禁暗埋封死；由燃气公司专业人员改管、保压检漏并留存验收单。",
                    [str(cs.get("id") or "")] if cs.get("id") else [])

    # 6. WALL_DEMOLITION_SAFETY — check demolished interior partitions touching wet/gas zones
    room_by_id = {
        str(r.get("id") or ""): r
        for r in (plan.get("rooms") or [])
        if isinstance(r, dict) and r.get("id")
    }
    seen_pairs: set[tuple[str, str]] = set()
    for raw_key in (plan.get("demolished_walls") or []):
        if not isinstance(raw_key, str):
            continue
        cleaned = raw_key.strip()
        if cleaned.startswith("pair:"):
            cleaned = cleaned[5:]
        parts = [p.strip() for p in cleaned.split("|") if p.strip()]
        if len(parts) != 2 or parts[0] == parts[1]:
            continue
        a_id, b_id = sorted(parts)
        if (a_id, b_id) in seen_pairs or a_id not in room_by_id or b_id not in room_by_id:
            continue
        seen_pairs.add((a_id, b_id))
        ra, rb = room_by_id[a_id], room_by_id[b_id]
        # Verify geometric adjacency (touching along X or Z with ≥ 0.30m shared span)
        ax, az, aw, ad = _num(ra.get("x")), _num(ra.get("z")), _num(ra.get("width")), _num(ra.get("depth"))
        bx, bz, bw, bd = _num(rb.get("x")), _num(rb.get("z")), _num(rb.get("width")), _num(rb.get("depth"))
        if None in (ax, az, aw, ad, bx, bz, bw, bd):
            continue
        assert ax is not None and az is not None and aw is not None and ad is not None
        assert bx is not None and bz is not None and bw is not None and bd is not None
        x_overlap = min(ax + aw / 2, bx + bw / 2) - max(ax - aw / 2, bx - bw / 2)
        z_overlap = min(az + ad / 2, bz + bd / 2) - max(az - ad / 2, bz - bd / 2)
        touch_x = abs(abs(ax - bx) - (aw + bw) / 2) <= 0.25 and z_overlap >= 0.30
        touch_z = abs(abs(az - bz) - (ad + bd) / 2) <= 0.25 and x_overlap >= 0.30
        if not (touch_x or touch_z):
            continue

        pair_rooms = (ra, rb)
        for target_room, other_room in ((pair_rooms[0], pair_rooms[1]), (pair_rooms[1], pair_rooms[0])):
            rtype = str(target_room.get("room_type") or "")
            tname = str(target_room.get("name") or target_room.get("id") or "")
            oname = str(other_room.get("name") or other_room.get("id") or "")
            if rtype == "bathroom":
                add(
                    target_room,
                    "WALL_DEMOLITION_SAFETY",
                    "warning",
                    f"{tname}与{oname}隔墙拆改须复核防水翻边",
                    f"已标记拆除「{tname}」与「{oname}」之间的隔墙，卫浴湿区水汽及地面积水存在向相邻干区渗透风险。",
                    "拆除前确认非承重墙，必须保留或重做高度 ≥30cm 止水坎与防水翻边，并通过 48h 闭水试验验收。",
                    [f"pair:{a_id}|{b_id}"],
                )
            elif rtype == "kitchen":
                add(
                    target_room,
                    "WALL_DEMOLITION_SAFETY",
                    "warning",
                    f"{tname}改为开放式布局须核验燃气通气规范",
                    f"已标记拆除「{tname}」与「{oname}」隔墙形成开放式厨房，部分城市燃气公司对无实体隔断厨房不予通气。",
                    "拆改前向当地燃气公司确认通气审批要求，可加装联动透明移门或改用电陶/电磁灶并配置联动报警切断阀。",
                    [f"pair:{a_id}|{b_id}"],
                )

    # 7. DOOR_CLEARANCE — verify no floor furniture obstructs any door opening or swing zone
    floor_items_by_room: dict[str, list[dict[str, Any]]] = {
        rid: _floor_items(_items(r))
        for rid, r in room_by_id.items()
    }
    for raw_door in (plan.get("doors") or []):
        if not isinstance(raw_door, dict):
            continue
        dx = _num(raw_door.get("x"))
        dz = _num(raw_door.get("z"))
        dw = _num(raw_door.get("width_m")) or 0.9
        axis = str(raw_door.get("wall_axis") or "x")
        if dx is None or dz is None:
            continue
        door_label = str(raw_door.get("label") or "房门")
        door_kind = str(raw_door.get("kind") or "hinged")
        clear_depth = 0.55 if door_kind == "sliding" else DOOR_CLEARANCE_DEPTH_M
        half_w = max(0.32, dw / 2 - 0.06)
        if axis == "x":
            d_box = (dx - half_w, dx + half_w, dz - clear_depth, dz + clear_depth)
        else:
            d_box = (dx - clear_depth, dx + clear_depth, dz - half_w, dz + half_w)

        for target_rid in (str(raw_door.get("from_room_id") or ""), str(raw_door.get("to_room_id") or "")):
            if not target_rid or target_rid == "exterior" or target_rid not in room_by_id:
                continue
            target_room = room_by_id[target_rid]
            for it in floor_items_by_room.get(target_rid, []):
                ox = min(it["x1"], d_box[1]) - max(it["x0"], d_box[0])
                oz = min(it["z1"], d_box[3]) - max(it["z0"], d_box[2])
                if ox > 0 and oz > 0 and ox * oz > DOOR_OVERLAP_AREA_M2:
                    add(
                        target_room,
                        "DOOR_CLEARANCE",
                        "error",
                        f"{it['name']} 遮挡「{door_label}」门洞",
                        f"「{it['name']}」侵入「{door_label}」门前开启/通行净区（重叠约 {ox * oz:.2f}㎡），会导致房门打不开或通行受阻。",
                        "将家具移离门洞与门扇开启区（门前至少保留 75cm 净空），或切换至靠实墙摆放。",
                        [it["id"]],
                    )

    # 8. ROOM_PROPORTION_SANITY — architectural sanity checks on room overlaps, proportions & door connectivity
    rooms_list = [r for r in (plan.get("rooms") or []) if isinstance(r, dict)]
    rooms_by_floor: dict[int, list[dict[str, Any]]] = {}
    for r in rooms_list:
        fl = int(_num(r.get("floor_level")) or 1)
        rooms_by_floor.setdefault(fl, []).append(r)

    # Connected rooms via doors or demolished shared walls (checked when doors are present on a multi-room plan)
    raw_doors = [d for d in (plan.get("doors") or []) if isinstance(d, dict)]
    door_connected_ids: set[str] = set()
    for d in raw_doors:
        f_id = str(d.get("from_room_id") or "")
        t_id = str(d.get("to_room_id") or "")
        if f_id and f_id != "exterior":
            door_connected_ids.add(f_id)
        if t_id and t_id != "exterior":
            door_connected_ids.add(t_id)
    for a_id, b_id in seen_pairs:
        door_connected_ids.add(a_id)
        door_connected_ids.add(b_id)

    for fl, fl_rooms in rooms_by_floor.items():
        # 8a. Room-to-room overlap on the same floor
        for i, ra in enumerate(fl_rooms):
            ax, az, aw, ad = _num(ra.get("x")), _num(ra.get("z")), _num(ra.get("width")), _num(ra.get("depth"))
            if None in (ax, az, aw, ad) or not aw or not ad:
                continue
            assert ax is not None and az is not None and aw is not None and ad is not None
            for rb in fl_rooms[i + 1:]:
                bx, bz, bw, bd = _num(rb.get("x")), _num(rb.get("z")), _num(rb.get("width")), _num(rb.get("depth"))
                if None in (bx, bz, bw, bd) or not bw or not bd:
                    continue
                assert bx is not None and bz is not None and bw is not None and bd is not None
                ox = min(ax + aw / 2, bx + bw / 2) - max(ax - aw / 2, bx - bw / 2)
                oz = min(az + ad / 2, bz + bd / 2) - max(az - ad / 2, bz - bd / 2)
                if ox > 0.10 and oz > 0.10 and ox * oz > 0.25:
                    add(
                        ra,
                        "ROOM_PROPORTION_SANITY",
                        "error",
                        f"「{ra.get('name')}」与「{rb.get('name')}」轮廓重叠",
                        f"两个房间在 {fl}F 平面投影重叠约 {ox * oz:.2f}㎡，户型拓扑不合法。",
                        "请在 2D 平面图调整房间边界或使用标准户型模板，确保相邻房间共墙紧贴且不互叠。",
                        [str(ra.get("id") or ""), str(rb.get("id") or "")],
                    )

        # 8b. Functional room area proportion sanity (real Chinese residential bounds)
        living_area = max(
            (
                float(_num(r.get("width")) or 0) * float(_num(r.get("depth")) or 0)
                for r in fl_rooms
                if str(r.get("room_type") or "") == "living"
            ),
            default=0.0,
        )
        for r in fl_rooms:
            rw, rd = _num(r.get("width")), _num(r.get("depth"))
            if not rw or not rd:
                continue
            area = rw * rd
            rtype = str(r.get("room_type") or "")
            rname = str(r.get("name") or r.get("id") or "空间")
            if rtype == "kitchen" and (area > 12.0 or (living_area > 0 and area > living_area * 0.45)):
                add(
                    r,
                    "ROOM_PROPORTION_SANITY",
                    "warning",
                    f"「{rname}」面积比例偏大（{area:.1f}㎡）",
                    f"常规住宅明厨约 5–9㎡；当前厨房 {area:.1f}㎡"
                    + (f"（已达客餐厅 {living_area:.1f}㎡ 的 {area / living_area * 100:.0f}%）" if living_area > 0 else "")
                    + "，请核对是否误将餐厅/生活阳台并入厨房。",
                    "建议核对量房尺寸，将厨房收缩至 5–9㎡ 合理区间，把释放面积还给客餐厅或独立餐厅。",
                )
            elif rtype == "bathroom" and (area < 2.2 or area > 9.0):
                add(
                    r,
                    "ROOM_PROPORTION_SANITY",
                    "warning",
                    f"「{rname}」卫浴面积异常（{area:.1f}㎡）",
                    f"住宅卫浴通常在 3.2–6.5㎡ 之间；当前 {area:.1f}㎡ {'过窄难以布置马桶与洗手台' if area < 2.2 else '明显偏大，建议核对是否需拆分双卫'}。",
                    "请复核卫浴净尺寸（推荐开间 1.6–2.4m × 进深 2.0–2.8m）。",
                )
            elif rtype == "bedroom" and area < 5.5:
                add(
                    r,
                    "ROOM_PROPORTION_SANITY",
                    "warning",
                    f"「{rname}」卧室面积偏小（{area:.1f}㎡）",
                    f"常规卧房需 ≥7.5㎡ 才能舒适放下床与衣柜通道；当前仅 {area:.1f}㎡，可能识别偏窄。",
                    "请复核量房尺寸或将该空间改为书房/储藏间。",
                )
            if len(fl_rooms) >= 2 and raw_doors and str(r.get("id") or "") not in door_connected_ids:
                add(
                    r,
                    "ROOM_PROPORTION_SANITY",
                    "warning",
                    f"「{rname}」缺少出入动线门洞",
                    f"当前户型已配置门洞，但「{rname}」未连接任何平开门、移门或开放式拆改墙。",
                    "请为该房间补充与客餐厅/过道连通的门洞，避免形成无法进入的封闭孤岛空间。",
                )

    errors = sum(1 for i in issues if i["severity"] == "error")
    warnings = sum(1 for i in issues if i["severity"] == "warning")
    return {
        "score": max(0, 100 - 15 * errors - 6 * warnings),
        "status": "fail" if errors else ("warning" if warnings else "pass"),
        "total_issues": len(issues),
        "error_count": errors,
        "warning_count": warnings,
        "rules_checked": 8,
        "issues": issues,
    }


__all__ = ["validate_spatial_plan"]

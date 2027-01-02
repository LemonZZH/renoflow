"""Natural-language 3D Spatial Copilot (inspired by TangSY/aedifex NL-to-3D editing).

Parses multi-clause Chinese renovation commands into deterministic, undoable
spatial-plan mutations (wall demolition/restoration, PBR floor material swap,
catalog SKU add/remove, millimeter/meter room resizing) with live budget delta
and 6-rule architectural compliance verification.
"""
from __future__ import annotations

from copy import deepcopy
import json
import re
from typing import Any
from uuid import uuid4

from .. import schemas as s
from .catalog import list_catalog
from .spatial import _normalize_demolished_walls, compute_room_budget_yuan
from .spatial_validator import validate_spatial_plan

_FLOOR_PRESETS: tuple[tuple[tuple[str, ...], str, int], ...] = (
    (("大理石", "爵士白", "石材"), "爵士白大理石砖", 420),
    (("水磨石",), "微粒水磨石砖", 290),
    (("微水泥",), "素面防水微水泥", 360),
    (("防腐木", "户外木", "阳台木"), "户外防腐木地板", 260),
    (("橡木", "木地板", "原木", "鱼骨拼", "人字拼"), "原木橡木地板", 320),
    (("瓷砖", "哑光砖", "柔光砖", "大板砖"), "哑光大板瓷砖", 240),
)

_ROOM_TYPE_ALIASES: dict[str, tuple[str, ...]] = {
    "living": ("客厅", "餐厅", "客餐厅", "大厅", "起居室"),
    "kitchen": ("厨房", "厨区"),
    "bathroom": ("主卫", "卫生间", "卫浴", "洗手间", "浴室", "厕所"),
    "bedroom": ("主卧", "卧室", "主卧室"),
    "study": ("次卧", "书房", "客房", "次卧室", "工作间"),
    "balcony": ("阳台", "生活阳台", "露台"),
}

_SKU_SYNONYMS: tuple[tuple[tuple[str, ...], str], ...] = (
    (("双开门冰箱", "双开冰箱", "大冰箱", "零嵌冰箱"), "fridge-double"),
    (("单开门冰箱", "单门冰箱", "小冰箱"), "fridge-single"),
    (("冰箱",), "fridge-double"),
    (("洗烘", "洗衣机", "烘干机"), "washer-tower"),
    (("燃气灶", "油烟机", "灶具"), "gas-stove-set"),
    (("洗碗机",), "dishwasher-builtin"),
    (("智能马桶", "马桶"), "smart-toilet"),
    (("浴缸",), "bathtub-set"),
    (("三人沙发", "布艺沙发", "大沙发"), "sofa-3seat"),
    (("单人沙发", "休闲椅"), "sofa-single"),
    (("摇椅",), "rocking-chair"),
    (("沙发",), "sofa-3seat"),
    (("茶几",), "coffee-table-slate"),
    (("电视柜",), "tv-cabinet-oak"),
    (("电视", "65吋", "65寸"), "tv-65inch"),
    (("餐桌",), "dining-table-oak"),
    (("大床", "双人床", "床"), "bed-180"),
    (("书桌", "办公桌", "电脑桌"), "study-desk"),
    (("书柜", "书架"), "cab-bookcase-full"),
    (("衣柜", "通顶衣柜"), "cab-wardrobe-full"),
    (("浴室柜",), "cab-vanity"),
    (("绿植", "琴叶榕", "植物", "盆栽"), "plant-fiddle"),
    (("落地灯", "台灯", "灯"), "floor-lamp-arc"),
)


def _apply_floor_material_with_price(room: dict[str, Any], mat_label: str, floor_unit_price: int) -> None:
    """Update room floor_material AND adjust hard_finish.unit_price_per_sqm proportionally."""
    hf = dict(room.get("hard_finish") or {})
    prev_floor_price = int(hf.get("floor_unit_price_yuan") or 280)
    base_unit = int(hf.get("unit_price_per_sqm") or 1380)
    hf["floor_material"] = mat_label
    hf["floor_unit_price_yuan"] = int(floor_unit_price)
    hf["unit_price_per_sqm"] = max(780, base_unit + (int(floor_unit_price) - prev_floor_price))
    room["hard_finish"] = hf


def _find_free_spot_in_room(target: dict[str, Any], sku: dict[str, Any]) -> tuple[float, float]:
    """Find a non-overlapping (x, z) position strictly inside target room bounds."""
    rx, rz = float(target["x"]), float(target["z"])
    rw, rd = float(target["width"]), float(target["depth"])
    iw = float(sku.get("width_m") or 0.6)
    id_ = float(sku.get("depth_m") or 0.6)
    max_dx = max(0.0, rw / 2 - iw / 2 - 0.14)
    max_dz = max(0.0, rd / 2 - id_ / 2 - 0.14)

    existing: list[tuple[float, float, float, float]] = []
    for it in target.get("catalog_items") or []:
        ex, ez = float(it.get("x") or rx), float(it.get("z") or rz)
        ew, ed = float(it.get("width_m") or 0.6), float(it.get("depth_m") or 0.6)
        existing.append((ex - ew / 2, ex + ew / 2, ez - ed / 2, ez + ed / 2))

    # Try 5x5 normalized grid candidates around the room before falling back to center
    fractions = (0.0, -0.32, 0.32, -0.16, 0.16, -0.42, 0.42)
    for fz in fractions:
        for fx in fractions:
            px = round(rx + max(-max_dx, min(max_dx, fx * rw)), 2)
            pz = round(rz + max(-max_dz, min(max_dz, fz * rd)), 2)
            x0, x1 = px - iw / 2, px + iw / 2
            z0, z1 = pz - id_ / 2, pz + id_ / 2
            overlaps = any(
                min(x1, bx1) - max(x0, bx0) > 0.04 and min(z1, bz1) - max(z0, bz0) > 0.04
                for bx0, bx1, bz0, bz1 in existing
            )
            if not overlaps:
                return px, pz
    return round(rx, 2), round(rz, 2)


def _rooms_are_adjacent(a: dict[str, Any], b: dict[str, Any]) -> bool:
    ax, az, aw, ad = float(a["x"]), float(a["z"]), float(a["width"]), float(a["depth"])
    bx, bz, bw, bd = float(b["x"]), float(b["z"]), float(b["width"]), float(b["depth"])
    x_overlap = min(ax + aw / 2, bx + bw / 2) - max(ax - aw / 2, bx - bw / 2)
    z_overlap = min(az + ad / 2, bz + bd / 2) - max(az - ad / 2, bz - bd / 2)
    touch_x = abs(abs(ax - bx) - (aw + bw) / 2) <= 0.25 and z_overlap >= 0.30
    touch_z = abs(abs(az - bz) - (ad + bd) / 2) <= 0.25 and x_overlap >= 0.30
    return touch_x or touch_z


def _match_rooms_in_clause(clause: str, rooms: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Return rooms referenced in the clause ordered by first occurrence."""
    if any(k in clause for k in ("全屋", "所有房间", "全部房间", "每个房间")):
        return list(rooms)

    scored: list[tuple[int, dict[str, Any]]] = []
    for room in rooms:
        name = str(room.get("name") or "")
        rtype = str(room.get("room_type") or "")
        candidates = [name, *(p for p in re.split(r"[/、\s]+", name) if p)]
        candidates.extend(_ROOM_TYPE_ALIASES.get(rtype, ()))
        best_pos: int | None = None
        for token in candidates:
            if not token:
                continue
            idx = clause.find(token)
            if idx != -1 and (best_pos is None or idx < best_pos):
                best_pos = idx
        if best_pos is not None:
            scored.append((best_pos, room))

    scored.sort(key=lambda pair: pair[0])
    seen: set[str] = set()
    ordered: list[dict[str, Any]] = []
    for _, r in scored:
        rid = str(r["id"])
        if rid not in seen:
            seen.add(rid)
            ordered.append(r)
    return ordered


def _find_sku_in_clause(clause: str, catalog_by_id: dict[str, dict[str, Any]]) -> dict[str, Any] | None:
    for item in catalog_by_id.values():
        if item.get("category") == "hard_finish":
            continue
        if item.get("name") and str(item["name"]) in clause:
            return item
    for keywords, sku_id in _SKU_SYNONYMS:
        if any(k in clause for k in keywords) and sku_id in catalog_by_id:
            return catalog_by_id[sku_id]
    return None


def _recompute_room_budget(room: dict[str, Any]) -> None:
    room["budget_estimate_yuan"] = compute_room_budget_yuan(
        str(room.get("room_type") or "living"),
        float(room.get("area_sqm") or 10.0),
        room.get("hard_finish") or {},
        room.get("catalog_items") or [],
        scale=1.0,
    )


def _total_budget(rooms: list[dict[str, Any]]) -> int:
    return int(sum(int(r.get("budget_estimate_yuan") or 0) for r in rooms))


def _try_llm_plan_ops(
    provider: Any,
    unrecognized_clauses: list[str],
    rooms: list[dict[str, Any]],
    catalog_by_id: dict[str, dict[str, Any]],
) -> list[dict[str, Any]]:
    """Fallback to configured OpenAI-compatible LLM for complex natural-language spatial intents."""
    if not unrecognized_clauses or provider is None or not hasattr(provider, "_request_message"):
        return []
    if getattr(provider, "name", "") == "mock":
        return []

    rooms_brief = [
        {"id": r["id"], "name": r["name"], "room_type": r["room_type"], "width": r["width"], "depth": r["depth"]}
        for r in rooms
    ]
    skus_brief = [
        {"sku_id": s_id, "name": item["name"], "category": item["category"]}
        for s_id, item in catalog_by_id.items()
        if item.get("category") != "hard_finish"
    ][:24]
    floor_options = [label for _, label, _ in _FLOOR_PRESETS]

    system_prompt = (
        "你是 RenoFlow 3D 空间规划器。把用户的中文装修口语指令转成严格 JSON 对象："
        '{"ops":[...]}，每个 op 只能是以下 5 种之一：'
        '{"op":"demolish_wall","room_a":"<room_id>","room_b":"<room_id>"},'
        '{"op":"restore_wall","room_a":"<room_id>","room_b":"<room_id>"},'
        '{"op":"set_floor_material","room_id":"<room_id>","floor_material":"<合法地材名>"},'
        '{"op":"add_item","room_id":"<room_id>","sku_id":"<sku_id>"},'
        '{"op":"remove_item","room_id":"<room_id>","sku_id":"<sku_id>"},'
        '{"op":"resize_room","room_id":"<room_id>","width":3.8,"depth":3.6}。'
        "严禁拆除承重外墙；不确定的指令返回空数组。只输出单行 JSON，不输出解释。"
    )
    user_payload = {
        "clauses": unrecognized_clauses,
        "rooms": rooms_brief,
        "floor_materials": floor_options,
        "skus": skus_brief,
    }
    messages = [
        {"role": "system", "content": system_prompt},
        {"role": "user", "content": json.dumps(user_payload, ensure_ascii=False, separators=(",", ":"))},
    ]

    def _parse_ops(raw: str) -> list[dict[str, Any]]:
        match = re.search(r"\{.*\}", raw, re.DOTALL)
        if not match:
            raise ValueError("no json object")
        parsed = json.loads(match.group(0))
        ops = parsed.get("ops")
        if not isinstance(ops, list):
            raise ValueError("ops must be list")
        return [o for o in ops if isinstance(o, dict)][:8]

    try:
        msg, _ = provider._request_message(messages, operation="spatial_copilot_plan")
        raw = str(msg.get("content") or "")
        try:
            return _parse_ops(raw)
        except Exception:
            # 1-shot lightweight repair
            repair_msgs = [
                {"role": "system", "content": '仅修复 JSON 格式，返回 {"ops":[...]}，不编造新指令。'},
                {"role": "user", "content": raw[:3000]},
            ]
            rep_msg, _ = provider._request_message(repair_msgs, operation="spatial_copilot_repair")
            return _parse_ops(str(rep_msg.get("content") or ""))
    except Exception:
        return []


def execute_spatial_ai_command(
    command: str,
    rooms_in: list[s.SpatialRoom],
    demolished_walls_in: list[str],
    *,
    provider: Any = None,
) -> dict[str, Any]:
    """Parse a natural-language spatial editing instruction and return preview/updated state."""
    cleaned = command.strip()
    rooms = [deepcopy(r.model_dump(mode="json")) for r in rooms_in]
    room_ids = {str(r["id"]) for r in rooms}
    demolished = set(_normalize_demolished_walls(demolished_walls_in, room_ids))
    budget_before = _total_budget(rooms)

    catalog_by_id = {str(item["sku_id"]): item for item in list_catalog()}
    clauses = [
        c.strip()
        for c in re.split(r"[，,；;。！？!\n]+|(?:并且|同时|以及)", cleaned)
        if c.strip()
    ]

    actions: list[dict[str, Any]] = []
    warnings: list[str] = []
    unrecognized_clauses: list[str] = []

    for clause in clauses:
        matched_rooms = _match_rooms_in_clause(clause, rooms)
        handled = False

        # 1. Wall demolition / restoration
        wants_restore = any(k in clause for k in ("恢复", "还原", "砌回", "砌墙", "保留隔墙"))
        wants_demolish = any(k in clause for k in ("打通", "拆改", "拆除", "拆掉", "拆墙", "开放式", "去掉隔墙"))
        if (wants_demolish or wants_restore) and any(
            k in clause for k in ("墙", "打通", "开放式", "隔断", "隔墙")
        ):
            if any(k in clause for k in ("外墙", "承重墙", "剪力墙")):
                warnings.append("建筑外墙与承重墙受结构安全保护，严禁通过指令拆除。")
                handled = True
            elif len(matched_rooms) >= 2:
                ra, rb = matched_rooms[0], matched_rooms[1]
                if ra.get("room_type") == "balcony" or rb.get("room_type") == "balcony":
                    warnings.append(f"「{ra['name']}」与「{rb['name']}」之间为阳台推拉门洞口，不支持作为室内隔墙拆改。")
                    handled = True
                elif not _rooms_are_adjacent(ra, rb):
                    warnings.append(f"「{ra['name']}」与「{rb['name']}」不相邻，没有共用室内隔墙可拆改。")
                    handled = True
                else:
                    a_id, b_id = sorted([str(ra["id"]), str(rb["id"])])
                    pair_key = f"pair:{a_id}|{b_id}"
                    if wants_restore:
                        if pair_key in demolished:
                            demolished.remove(pair_key)
                            actions.append({
                                "op": "restore_wall",
                                "room_id": ra["id"],
                                "room_name": f"{ra['name']} ↔ {rb['name']}",
                                "description": f"已恢复「{ra['name']} ↔ {rb['name']}」室内隔墙",
                            })
                        else:
                            warnings.append(f"「{ra['name']} ↔ {rb['name']}」隔墙当前未拆除，无需恢复。")
                    else:
                        if pair_key not in demolished:
                            demolished.add(pair_key)
                            actions.append({
                                "op": "demolish_wall",
                                "room_id": ra["id"],
                                "room_name": f"{ra['name']} ↔ {rb['name']}",
                                "description": f"已打通「{ra['name']} ↔ {rb['name']}」非承重隔墙（开放式布局）",
                            })
                        else:
                            warnings.append(f"「{ra['name']} ↔ {rb['name']}」隔墙此前已打通。")
                    handled = True
            elif wants_demolish and "开放式厨房" in clause:
                kitchen = next((r for r in rooms if r.get("room_type") == "kitchen"), None)
                living = next((r for r in rooms if r.get("room_type") == "living"), None)
                if kitchen and living and _rooms_are_adjacent(kitchen, living):
                    a_id, b_id = sorted([str(kitchen["id"]), str(living["id"])])
                    pair_key = f"pair:{a_id}|{b_id}"
                    demolished.add(pair_key)
                    actions.append({
                        "op": "demolish_wall",
                        "room_id": kitchen["id"],
                        "room_name": f"{living['name']} ↔ {kitchen['name']}",
                        "description": f"已打通「{living['name']} ↔ {kitchen['name']}」隔墙实现开放式厨房",
                    })
                    handled = True

        # 2. PBR Floor material swap
        if not handled:
            for keywords, mat_label, unit_price in _FLOOR_PRESETS:
                if any(k in clause for k in keywords) and any(
                    v in clause for v in ("换", "改", "铺", "地板", "地砖", "地面", "材质", "砖", "水泥")
                ):
                    targets = matched_rooms or ([rooms[0]] if rooms else [])
                    for room in targets:
                        _apply_floor_material_with_price(room, mat_label, unit_price)
                        _recompute_room_budget(room)
                        actions.append({
                            "op": "set_floor_material",
                            "room_id": room["id"],
                            "room_name": room["name"],
                            "description": f"「{room['name']}」地材已切换为 {mat_label}（约 ¥{unit_price}/㎡，已联动重算预算）",
                        })
                    handled = True
                    break

        # 3. Room dimension resize (e.g. 4.2x3.6 or 4200x3600)
        if not handled and matched_rooms:
            dim_match = re.search(r"(\d+(?:\.\d+)?)\s*[xX×*]\s*(\d+(?:\.\d+)?)\s*(mm|毫米|m|米)?", clause)
            if dim_match:
                raw_w, raw_d = float(dim_match.group(1)), float(dim_match.group(2))
                unit = (dim_match.group(3) or "").lower()
                if unit in ("mm", "毫米") or raw_w > 30 or raw_d > 30:
                    raw_w /= 1000.0
                    raw_d /= 1000.0
                new_w = round(max(1.4, min(12.0, raw_w)), 2)
                new_d = round(max(1.4, min(12.0, raw_d)), 2)
                target = matched_rooms[0]
                target["width"] = new_w
                target["depth"] = new_d
                target["area_sqm"] = round(new_w * new_d, 1)
                _recompute_room_budget(target)
                actions.append({
                    "op": "resize_room",
                    "room_id": target["id"],
                    "room_name": target["name"],
                    "description": f"「{target['name']}」尺寸调整为 {int(round(new_w * 1000))}×{int(round(new_d * 1000))}mm（{target['area_sqm']}㎡）",
                })
                handled = True

        # 4. Catalog SKU add / remove
        if not handled:
            sku = _find_sku_in_clause(clause, catalog_by_id)
            wants_remove = any(k in clause for k in ("删", "移除", "去掉", "不要", "撤掉", "取消"))
            wants_add = any(k in clause for k in ("加", "添", "放", "配", "装", "增", "摆"))
            if sku and (wants_add or wants_remove):
                target = matched_rooms[0] if matched_rooms else next(
                    (r for r in rooms if r.get("room_type") in (sku.get("room_types") or [])),
                    rooms[0] if rooms else None,
                )
                if target is not None:
                    items = list(target.get("catalog_items") or [])
                    if wants_remove:
                        kept = [it for it in items if it.get("sku_id") != sku["sku_id"]]
                        if len(kept) < len(items):
                            target["catalog_items"] = kept
                            _recompute_room_budget(target)
                            actions.append({
                                "op": "remove_item",
                                "room_id": target["id"],
                                "room_name": target["name"],
                                "description": f"已从「{target['name']}」移除 {sku['name']}",
                            })
                        else:
                            warnings.append(f"「{target['name']}」中当前未摆放「{sku['name']}」。")
                    else:
                        px, pz = _find_free_spot_in_room(target, sku)
                        new_item = {
                            "id": f"ci-ai-{uuid4().hex[:8]}",
                            "sku_id": sku["sku_id"],
                            "name": sku["name"],
                            "category": sku["category"],
                            "glb_model": sku.get("glb_model") or "kitchen_cabinet",
                            "variant": sku.get("variant"),
                            "quantity": 1,
                            "unit_price_yuan": int(sku.get("unit_price_yuan") or 0),
                            "width_m": sku.get("width_m"),
                            "depth_m": sku.get("depth_m"),
                            "height_m": sku.get("height_m"),
                            "x": px,
                            "z": pz,
                            "rotation_y": 0.0,
                        }
                        items.append(new_item)
                        target["catalog_items"] = items
                        _recompute_room_budget(target)
                        actions.append({
                            "op": "add_item",
                            "room_id": target["id"],
                            "room_name": target["name"],
                            "description": f"已在「{target['name']}」新增 {sku['name']}（¥{int(sku.get('unit_price_yuan') or 0):,}）",
                        })
                    handled = True

        if not handled:
            unrecognized_clauses.append(clause)

    fastpath_count = len(actions)
    llm_applied_count = 0
    if unrecognized_clauses:
        llm_ops = _try_llm_plan_ops(provider, unrecognized_clauses, rooms, catalog_by_id)
        room_by_id = {str(r["id"]): r for r in rooms}
        valid_floors = {label: price for _, label, price in _FLOOR_PRESETS}
        for op_obj in llm_ops:
            op = str(op_obj.get("op") or "")
            if op in {"demolish_wall", "restore_wall"}:
                ra = room_by_id.get(str(op_obj.get("room_a") or ""))
                rb = room_by_id.get(str(op_obj.get("room_b") or ""))
                if ra and rb and ra is not rb and ra.get("room_type") != "balcony" and rb.get("room_type") != "balcony" and _rooms_are_adjacent(ra, rb):
                    a_id, b_id = sorted([str(ra["id"]), str(rb["id"])])
                    pair_key = f"pair:{a_id}|{b_id}"
                    if op == "demolish_wall" and pair_key not in demolished:
                        demolished.add(pair_key)
                        actions.append({"op": op, "room_id": ra["id"], "room_name": f"{ra['name']} ↔ {rb['name']}", "description": f"AI 规划：已打通「{ra['name']} ↔ {rb['name']}」非承重隔墙"})
                        llm_applied_count += 1
                    elif op == "restore_wall" and pair_key in demolished:
                        demolished.remove(pair_key)
                        actions.append({"op": op, "room_id": ra["id"], "room_name": f"{ra['name']} ↔ {rb['name']}", "description": f"AI 规划：已恢复「{ra['name']} ↔ {rb['name']}」室内隔墙"})
                        llm_applied_count += 1
            elif op == "set_floor_material":
                target = room_by_id.get(str(op_obj.get("room_id") or ""))
                mat = str(op_obj.get("floor_material") or "")
                if target and mat in valid_floors:
                    _apply_floor_material_with_price(target, mat, valid_floors[mat])
                    _recompute_room_budget(target)
                    actions.append({"op": op, "room_id": target["id"], "room_name": target["name"], "description": f"AI 规划：「{target['name']}」地材切换为 {mat}（已联动重算预算）"})
                    llm_applied_count += 1
            elif op in {"add_item", "remove_item"}:
                target = room_by_id.get(str(op_obj.get("room_id") or ""))
                sku = catalog_by_id.get(str(op_obj.get("sku_id") or ""))
                if target and sku and sku.get("category") != "hard_finish":
                    items = list(target.get("catalog_items") or [])
                    if op == "remove_item":
                        kept = [it for it in items if it.get("sku_id") != sku["sku_id"]]
                        if len(kept) < len(items):
                            target["catalog_items"] = kept
                            _recompute_room_budget(target)
                            actions.append({"op": op, "room_id": target["id"], "room_name": target["name"], "description": f"AI 规划：从「{target['name']}」移除 {sku['name']}"})
                            llm_applied_count += 1
                    else:
                        px, pz = _find_free_spot_in_room(target, sku)
                        items.append({
                            "id": f"ci-ai-{uuid4().hex[:8]}",
                            "sku_id": sku["sku_id"],
                            "name": sku["name"],
                            "category": sku["category"],
                            "glb_model": sku.get("glb_model") or "kitchen_cabinet",
                            "variant": sku.get("variant"),
                            "quantity": 1,
                            "unit_price_yuan": int(sku.get("unit_price_yuan") or 0),
                            "width_m": sku.get("width_m"),
                            "depth_m": sku.get("depth_m"),
                            "height_m": sku.get("height_m"),
                            "x": px,
                            "z": pz,
                            "rotation_y": 0.0,
                        })
                        target["catalog_items"] = items
                        _recompute_room_budget(target)
                        actions.append({"op": op, "room_id": target["id"], "room_name": target["name"], "description": f"AI 规划：在「{target['name']}」新增 {sku['name']}"})
                        llm_applied_count += 1
            elif op == "resize_room":
                target = room_by_id.get(str(op_obj.get("room_id") or ""))
                if target:
                    try:
                        nw = round(max(1.4, min(12.0, float(op_obj.get("width") or target["width"]))), 2)
                        nd = round(max(1.4, min(12.0, float(op_obj.get("depth") or target["depth"]))), 2)
                        target["width"], target["depth"], target["area_sqm"] = nw, nd, round(nw * nd, 1)
                        _recompute_room_budget(target)
                        actions.append({"op": op, "room_id": target["id"], "room_name": target["name"], "description": f"AI 规划：「{target['name']}」调整为 {int(round(nw * 1000))}×{int(round(nd * 1000))}mm"})
                        llm_applied_count += 1
                    except Exception:
                        pass

        if llm_applied_count == 0:
            for clause in unrecognized_clauses:
                warnings.append(f"暂未识别指令片段「{clause}」，可尝试指定房间+动作（如：打通客厅和厨房、主卧换大理石地板、客厅加一台双开门冰箱）。")

    if llm_applied_count > 0 and fastpath_count > 0:
        planner_mode = "hybrid"
    elif llm_applied_count > 0:
        planner_mode = "llm_fallback"
    else:
        planner_mode = "deterministic_fastpath"

    demolished_sorted = sorted(demolished)
    budget_after = _total_budget(rooms)
    validation = validate_spatial_plan({"rooms": rooms, "demolished_walls": demolished_sorted})
    validated_rooms = [s.SpatialRoom.model_validate(r) for r in rooms]

    if actions:
        summary = f"已执行 {len(actions)} 项空间调整：" + "；".join(a["description"] for a in actions)
    elif warnings:
        summary = warnings[0]
    else:
        summary = "未检测到可执行的 3D 空间调整。"

    return {
        "command": cleaned,
        "understood": len(actions) > 0,
        "planner_mode": planner_mode,
        "summary": summary,
        "actions": actions,
        "warnings": warnings,
        "budget_before_yuan": budget_before,
        "budget_after_yuan": budget_after,
        "budget_delta_yuan": budget_after - budget_before,
        "rooms": validated_rooms,
        "demolished_walls": demolished_sorted,
        "validation": validation,
    }


__all__ = ["execute_spatial_ai_command"]

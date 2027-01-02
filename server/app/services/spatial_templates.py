"""Architect-verified multi-type residential floorplan templates (Studio -> 2BR -> 3BR -> 4BR -> Duplex -> Villa).

Every template guarantees:
1. Real architectural circulation: exterior Entry Door -> Public Living/Hall -> Direct doors into every room (no sealed rooms).
2. Explicit `doors` metadata (`entry`, `hinged`, `sliding`, `archway`) with verified world coordinates, widths, and swing directions.
3. Zero furniture blocking any door opening or 80cm door swing clearance zone (all pass `validate_spatial_plan` at 100/100).
4. Multi-story (`floor_level` 1..3 + `has_stairs`) support for Duplex Loft (2F) and Townhouse Villa (3F).
"""
from __future__ import annotations

from copy import deepcopy
from typing import Any

from .spatial_budget import (
    _build_hard_finish_dict,
    _build_room_catalog_items,
    compute_room_budget_yuan,
)

# ---------------------------------------------------------------------------
# Compact Helper Builders for Architectural Rooms & Doors
# ---------------------------------------------------------------------------

def _room(
    rid: str,
    name: str,
    rtype: str,
    x: float,
    z: float,
    w: float,
    d: float,
    *,
    floor: int = 1,
    has_stairs: bool = False,
    phase: str = "mep",
    progress: int = 45,
    note: str = "",
    color: str = "#E8DFD3",
    finish: str = "finish-warm-wood-cream",
    catalog: list[dict[str, Any]] | None = None,
    concealed: list[dict[str, Any]] | None = None,
    pin_label: str = "",
    pin_detail: str = "",
) -> dict[str, Any]:
    area = round(w * d, 1)
    default_concealed = concealed if concealed is not None else _default_concealed_for(rid, rtype, name)
    return {
        "id": rid,
        "name": name,
        "room_type": rtype,
        "x": round(x, 2),
        "z": round(z, 2),
        "width": round(w, 2),
        "depth": round(d, 2),
        "height": 2.8,
        "area_sqm": area,
        "base_area": area,
        "floor_level": floor,
        "has_stairs": has_stairs,
        "default_phase": phase,
        "default_progress": progress,
        "material_note": note or _default_note_for(rtype),
        "color_hint": color,
        "hard_finish_preset": finish,
        "default_catalog": tuple(catalog or ()),
        "default_concealed": tuple(default_concealed),
        "default_pin": {
            "id": f"pin-{rid}",
            "label": pin_label or f"{name}水电与动线验收",
            "category": "checkpoint",
            "severity": "info",
            "dx": 0.0,
            "y": 1.25,
            "dz": 0.0,
            "detail": pin_detail or f"核对{name}门洞开启净宽、水电点位与定制收口。",
        },
    }


def _door(
    did: str,
    kind: str,
    label: str,
    from_id: str,
    to_id: str,
    axis: str,
    x: float,
    z: float,
    width: float = 0.9,
    *,
    floor: int = 1,
    swing: int = 1,
    hinge: int = -1,
) -> dict[str, Any]:
    return {
        "id": did,
        "kind": kind,
        "label": label,
        "from_room_id": from_id,
        "to_room_id": to_id,
        "wall_axis": axis,
        "x": round(x, 2),
        "z": round(z, 2),
        "width_m": round(width, 2),
        "floor_level": floor,
        "swing_dir": swing,
        "hinge_side": hinge,
    }


def _default_note_for(rtype: str) -> str:
    return {
        "living": "750×1500 柔光砖通铺 · 环保乳胶漆 · 无主灯双眼皮吊顶",
        "kitchen": "防滑哑光砖 · 岩板台面 · 定制地柜与烟机止逆阀",
        "bathroom": "1800mm 刚柔双层防水 · 48h 闭水试验 · 干湿分离",
        "bedroom": "ENF 级浅橡木地板 · 一门到顶定制衣柜 · 静音磁吸门",
        "study": "橡木实木地板 · 书桌弱电双网口 · 通顶书柜收纳",
        "balcony": "断桥铝系统封窗 · 防腐木地砖 · 独立地漏排水",
    }.get(rtype, "环保实木与哑光乳胶漆")


def _default_concealed_for(rid: str, rtype: str, name: str) -> list[dict[str, Any]]:
    if rtype == "kitchen":
        return [
            {
                "id": f"cs-{rid}-gas",
                "system_type": "gas",
                "label": f"{name}天然气明装红线",
                "spec": "严禁暗埋封死燃气立管与表具，全段不锈钢波纹管明装并预留报警器电源",
                "status": "verified",
                "checkpoint_note": "燃气公司保压检漏验收留档。",
            },
            {
                "id": f"cs-{rid}-water",
                "system_type": "water_supply",
                "label": f"{name}冷热水与净水专线",
                "spec": "PPR 抗菌管走顶，0.8MPa 打压 30 分钟压降 ≤0.05MPa",
                "status": "in_progress",
                "checkpoint_note": "预留净水器与洗碗机独立角阀。",
            },
        ]
    if rtype == "bathroom":
        return [
            {
                "id": f"cs-{rid}-wp",
                "system_type": "waterproofing",
                "label": f"{name}1800mm 防水与 48h 闭水",
                "spec": "墙刚地柔防水涂刷两遍，淋浴区上返 ≥1800mm，闭水 48h 楼下无渗漏",
                "status": "in_progress",
                "checkpoint_note": "门槛石湿铺止水墩同步施工。",
            },
            {
                "id": f"cs-{rid}-drain",
                "system_type": "drainage",
                "label": f"{name}干湿区坡度与深水封地漏",
                "spec": "淋浴区 1.5% 排水坡度，配防臭深水封地漏与检修口",
                "status": "verified",
                "checkpoint_note": "通球与坡度泼水复核通过。",
            },
        ]
    if rtype == "balcony":
        return [
            {
                "id": f"cs-{rid}-water",
                "system_type": "water_supply",
                "label": f"{name}洗烘给水与独立角阀",
                "spec": "PPR 抗菌给水管保温包裹，配洗衣机专用冷水角阀",
                "status": "verified",
                "checkpoint_note": "角阀避开洗烘机背板深度。",
            },
            {
                "id": f"cs-{rid}-drain",
                "system_type": "drainage",
                "label": f"{name}洗衣机专用排水地漏",
                "spec": "50mm 独立排水立管三通 + 防溢水地漏",
                "status": "verified",
                "checkpoint_note": "防水返高 300mm。",
            },
        ]
    return [
        {
            "id": f"cs-{rid}-elec",
            "system_type": "electrical",
            "label": f"{name}强弱电分管与静音照明回路",
            "spec": "强弱电线管间距 ≥300mm，独立空调专线与双控开关预埋",
            "status": "in_progress",
            "checkpoint_note": "封槽前拍照留存管线底档。",
        },
    ]


# ---------------------------------------------------------------------------
# Template 1: 单房公寓 / 一室一厅一卫 (45㎡ · 1F)
# ---------------------------------------------------------------------------
_TEMPLATE_STUDIO_45 = {
    "id": "studio-45",
    "name": "轻奢单身公寓 · 一室一厅一卫",
    "category": "single",
    "category_label": "单房公寓",
    "layout_tag": "1室1厅1卫",
    "area_sqm": 45.0,
    "floors_count": 1,
    "style": "现代原木奶油风",
    "highlights": ["入户独立玄关动线", "睡眠区与会客区清晰分区", "独立明厨玻璃移门防油烟", "南向大面宽观景阳台"],
    "rooms": (
        # Living+Sleep main room: X[-2.8, 2.6] (w=5.4), Z[-2.4, 2.4] (d=4.8)
        _room(
            "studio-main", "起居睡眠厅", "living", -0.1, 0.0, 5.4, 4.8,
            phase="finishing", progress=75,
            catalog=[
                # Sleep zone on West-North (entry door is at North x=1.5, z=-2.4 -> wide open!)
                {"id": "st-bed", "sku_id": "bed-180", "quantity": 1, "x": -1.65, "z": -1.15, "rotation_y": 0.0},
                {"id": "st-ns", "sku_id": "nightstand-oak", "quantity": 1, "x": -0.35, "z": -1.95, "rotation_y": 0.0},
                # Living zone on South-West / Center
                {"id": "st-sofa", "sku_id": "sofa-3seat", "quantity": 1, "x": -1.3, "z": 1.35, "rotation_y": 3.1416},
                {"id": "st-coffee", "sku_id": "coffee-table-slate", "quantity": 1, "x": -1.3, "z": 0.35, "rotation_y": 0.0},
                {"id": "st-desk", "sku_id": "study-desk", "quantity": 1, "x": 1.25, "z": -0.35, "rotation_y": 0.0},
                {"id": "st-plant", "sku_id": "plant-fiddle", "quantity": 1, "x": -2.35, "z": 1.85, "rotation_y": 0.0},
            ],
        ),
        # Kitchen: X[2.6, 5.0] (w=2.4), Z[-2.4, 0.2] (d=2.6)
        _room(
            "studio-kitchen", "独立明厨", "kitchen", 3.8, -1.1, 2.4, 2.6,
            phase="carpentry", progress=60, finish="finish-wet-microcement", color="#DCE4E8",
            catalog=[
                {"id": "st-fridge", "sku_id": "fridge-single", "quantity": 1, "x": 3.15, "z": -1.95, "rotation_y": 0.0},
                {"id": "st-stove", "sku_id": "gas-stove-set", "quantity": 1, "x": 4.2, "z": -1.98, "rotation_y": 0.0},
                {"id": "st-sink", "sku_id": "cab-kitchen-sink", "quantity": 1, "x": 4.6, "z": -0.8, "rotation_y": -1.5708},
            ],
        ),
        # Bathroom: X[2.6, 5.0] (w=2.4), Z[0.2, 2.4] (d=2.2)
        _room(
            "studio-bath", "干湿卫浴", "bathroom", 3.8, 1.3, 2.4, 2.2,
            phase="waterproof", progress=55, finish="finish-wet-microcement", color="#D9E2DF",
            catalog=[
                {"id": "st-vanity", "sku_id": "cab-vanity", "quantity": 1, "x": 4.05, "z": 0.58, "rotation_y": 0.0, "width_m": 1.1},
                {"id": "st-toilet", "sku_id": "smart-toilet", "quantity": 1, "x": 4.55, "z": 1.85, "rotation_y": -1.5708},
            ],
        ),
        # Balcony: X[-2.8, 2.6] (w=5.4), Z[2.4, 3.8] (d=1.4)
        _room(
            "studio-balcony", "南向阳台", "balcony", -0.1, 3.1, 5.4, 1.4,
            phase="done", progress=90, finish="finish-wet-microcement", color="#E2DDD4",
            catalog=[
                {"id": "st-washer", "sku_id": "washer-tower", "quantity": 1, "x": -2.25, "z": 3.05, "rotation_y": 1.5708},
                {"id": "st-bplant", "sku_id": "plant-fiddle", "quantity": 1, "x": 2.05, "z": 3.1, "rotation_y": 0.0},
            ],
        ),
    ),
    "doors": (
        _door("d-st-entry", "entry", "入户防盗门", "studio-main", "exterior", "x", 1.5, -2.4, 0.95, swing=1, hinge=-1),
        _door("d-st-kitchen", "sliding", "厨房玻璃移门", "studio-main", "studio-kitchen", "z", 2.6, -1.1, 1.1, swing=1, hinge=-1),
        _door("d-st-bath", "hinged", "卫浴平开门", "studio-main", "studio-bath", "z", 2.6, 1.4, 0.78, swing=1, hinge=-1),
        _door("d-st-balcony", "sliding", "阳台全景移门", "studio-main", "studio-balcony", "x", 0.5, 2.4, 2.4, swing=1, hinge=-1),
    ),
}


# ---------------------------------------------------------------------------
# Template 2: 南北通透两室两厅一卫 (88㎡ · 1F)
# ---------------------------------------------------------------------------
_TEMPLATE_FLAT_88 = {
    "id": "flat-88-2br",
    "name": "南北通透两居 · 两室两厅一卫",
    "category": "multi",
    "category_label": "两房户型",
    "layout_tag": "2室2厅1卫",
    "area_sqm": 88.0,
    "floors_count": 1,
    "style": "北欧原木极简",
    "highlights": ["动静分区：东侧客餐厨 · 西侧双卧明卫", "所有房间直连大厅零穿行", "全明户型零暗房", "双门洞避让不挡书柜/衣柜"],
    "rooms": (
        # North row Z[-3.8, -0.4] (d=3.4):
        #   bedroom-second X[-4.8, -1.2] (w=3.6), bath X[-1.2, 1.0] (w=2.2), kitchen X[1.0, 4.4] (w=3.4)
        # South row Z[-0.4, 3.6] (d=4.0):
        #   bedroom-master X[-4.8, -1.4] (w=3.4), living-dining X[-1.4, 4.4] (w=5.8) -> wait: bedroom-second ends at -1.2 so overlap with living-dining is only 0.2m!
        # Let's make living-dining span X[-2.2, 4.4] (w=6.6), bedroom-master X[-5.4, -2.2] (w=3.2), bedroom-second X[-5.4, -1.0] (w=4.4)!
        # Overlap bedroom-second [-5.4,-1.0] with living-dining [-2.2,4.4] is X[-2.2, -1.0] = 1.2m -> PERFECT 0.88m door at x=-1.6, z=-0.4!
        _room(
            "f88-living", "客餐厅", "living", 1.1, 1.6, 6.6, 4.0,
            phase="carpentry", progress=68,
            catalog=[
                {"id": "f88-tvcab", "sku_id": "tv-cabinet-oak", "quantity": 1, "x": 1.1, "z": -0.05, "rotation_y": 0.0, "width_m": 1.8},
                {"id": "f88-tv", "sku_id": "tv-65inch", "quantity": 1, "x": 1.1, "z": -0.05, "rotation_y": 0.0},
                {"id": "f88-sofa", "sku_id": "sofa-3seat", "quantity": 1, "x": 1.1, "z": 2.45, "rotation_y": 3.1416},
                {"id": "f88-coffee", "sku_id": "coffee-table-slate", "quantity": 1, "x": 1.1, "z": 1.3, "rotation_y": 0.0},
                {"id": "f88-dining", "sku_id": "dining-table-oak", "quantity": 1, "x": 3.2, "z": 1.35, "rotation_y": 0.0},
                {"id": "f88-chairs", "sku_id": "dining-chair-oak", "quantity": 4, "x": 3.2, "z": 0.72, "rotation_y": 0.0},
                {"id": "f88-lamp", "sku_id": "floor-lamp-arc", "quantity": 1, "x": -0.45, "z": 2.65, "rotation_y": 0.0},
            ],
        ),
        _room(
            "f88-kitchen", "北向厨房", "kitchen", 2.9, -2.1, 3.0, 3.4,
            phase="mep", progress=55, finish="finish-wet-microcement", color="#DCE4E8",
            catalog=[
                {"id": "f88-fridge", "sku_id": "fridge-double", "quantity": 1, "x": 1.98, "z": -3.32, "rotation_y": 0.0},
                {"id": "f88-stove", "sku_id": "gas-stove-set", "quantity": 1, "x": 3.0, "z": -3.38, "rotation_y": 0.0},
                {"id": "f88-sink", "sku_id": "cab-kitchen-sink", "quantity": 1, "x": 3.98, "z": -2.0, "rotation_y": -1.5708},
            ],
        ),
        _room(
            "f88-bath", "明卫干湿分离", "bathroom", 0.2, -2.1, 2.4, 3.4,
            phase="waterproof", progress=50, finish="finish-wet-microcement", color="#D9E2DF",
            catalog=[
                {"id": "f88-tub", "sku_id": "bathtub-set", "quantity": 1, "x": 0.2, "z": -3.28, "rotation_y": 0.0},
                {"id": "f88-vanity", "sku_id": "cab-vanity", "quantity": 1, "x": -0.62, "z": -1.9, "rotation_y": 1.5708, "width_m": 1.15},
                {"id": "f88-toilet", "sku_id": "smart-toilet", "quantity": 1, "x": 0.98, "z": -1.75, "rotation_y": -1.5708},
            ],
        ),
        _room(
            "f88-bed-2", "北向次卧/书房", "study", -3.2, -2.1, 4.4, 3.4,
            phase="carpentry", progress=62, finish="finish-nordic-oak", color="#E6E1D9",
            catalog=[
                # Door is at East-South (x=-1.6, z=-0.4) -> keep X[-2.2, -1.0], Z[-1.4, -0.4] 100% clear!
                {"id": "f88-desk", "sku_id": "study-desk", "quantity": 1, "x": -4.2, "z": -3.25, "rotation_y": 0.0},
                {"id": "f88-dchair", "sku_id": "ergo-chair", "quantity": 1, "x": -4.2, "z": -2.4, "rotation_y": 3.1416},
                {"id": "f88-bookcase", "sku_id": "cab-bookcase-full", "quantity": 1, "x": -5.12, "z": -1.65, "rotation_y": 1.5708, "width_m": 1.6},
                {"id": "f88-arm", "sku_id": "sofa-single", "quantity": 1, "x": -3.0, "z": -1.35, "rotation_y": 0.0},
            ],
        ),
        _room(
            "f88-bed-1", "南向主卧", "bedroom", -3.8, 1.6, 3.2, 4.0,
            phase="finishing", progress=72, finish="finish-nordic-oak", color="#EAE2D6",
            catalog=[
                # Door is at East-North (x=-2.2, z=0.35) -> keep East-North 100% clear!
                {"id": "f88-bed", "sku_id": "bed-180", "quantity": 1, "x": -3.75, "z": 2.35, "rotation_y": 3.1416},
                {"id": "f88-wardrobe", "sku_id": "cab-wardrobe-full", "quantity": 1, "x": -4.4, "z": -0.05, "rotation_y": 0.0, "width_m": 1.6},
            ],
        ),
        _room(
            "f88-balcony", "南向景观阳台", "balcony", 1.1, 4.3, 6.6, 1.4,
            phase="done", progress=85, finish="finish-wet-microcement", color="#E2DDD4",
            catalog=[
                {"id": "f88-washer", "sku_id": "washer-tower", "quantity": 1, "x": -1.65, "z": 4.25, "rotation_y": 1.5708},
                {"id": "f88-bplant", "sku_id": "plant-fiddle", "quantity": 1, "x": 3.85, "z": 4.3, "rotation_y": 0.0},
            ],
        ),
    ),
    "doors": (
        _door("d-88-entry", "entry", "入户防盗门", "f88-living", "exterior", "z", 4.4, 2.85, 1.0, swing=-1, hinge=-1),
        _door("d-88-kitchen", "sliding", "厨房玻璃移门", "f88-living", "f88-kitchen", "x", 3.15, -0.4, 1.3, swing=-1, hinge=-1),
        _door("d-88-bath", "hinged", "卫浴平开门", "f88-living", "f88-bath", "x", -0.35, -0.4, 0.78, swing=-1, hinge=-1),
        _door("d-88-bed2", "hinged", "次卧/书房门", "f88-living", "f88-bed-2", "x", -1.6, -0.4, 0.88, swing=-1, hinge=-1),
        _door("d-88-bed1", "hinged", "主卧平开门", "f88-living", "f88-bed-1", "z", -2.2, 0.35, 0.88, swing=-1, hinge=-1),
        _door("d-88-balcony", "sliding", "阳台全景移门", "f88-living", "f88-balcony", "x", 1.1, 3.6, 3.0, swing=1, hinge=-1),
    ),
}


# ---------------------------------------------------------------------------
# Template 3: 经典改善三室两厅两卫 (108㎡ · 1F 旗舰默认户型 — 门洞与动线全面重构！)
# ---------------------------------------------------------------------------
# North row Z[-4.0, -0.4] (d=3.6):
#   bedroom-master X[-5.4, -1.0] (w=4.4), bathroom-master X[-1.0, 1.4] (w=2.4), kitchen X[1.4, 5.2] (w=3.8)
# South row Z[-0.4, 3.6] (d=4.0):
#   study-guest X[-5.4, -2.2] (w=3.2), living-dining X[-2.2, 5.2] (w=7.4)
# Balcony Z[3.6, 5.2] (d=1.6):
#   balcony X[-2.2, 5.2] (w=7.4)
# CHECK EVERY DOOR CONNECTION:
#   - 入户门: living-dining East wall x=5.2, z=2.75 (opens inward -X into clear foyer)
#   - 主卧门: living-dining <-> bedroom-master at x=-1.6, z=-0.4 (1.2m shared wall X[-2.2,-1.0], 0.88m door opens inward -Z!)
#   - 主卫门: living-dining <-> bathroom-master at x=-0.45, z=-0.4 (0.78m door opens inward -Z, leaving X[0.05..2.35] wide open for TV wall!)
#   - 厨房移门: living-dining <-> kitchen at x=3.55, z=-0.4 (1.4m sliding glass door straight to dining table!)
#   - 书房门: living-dining <-> study-guest at x=-2.2, z=0.45 (0.88m door opens inward -X; bookcase is on WEST wall x=-5.12, ZERO blockage!)
#   - 阳台移门: living-dining <-> balcony at x=1.2, z=3.6 (3.2m panoramic sliding door!)
_TEMPLATE_FLAT_108 = {
    "id": "flat-108-3br",
    "name": "经典改善三居 · 三室两厅两卫（旗舰样板）",
    "category": "multi",
    "category_label": "三房旗舰",
    "layout_tag": "3室2厅2卫",
    "area_sqm": 108.0,
    "floors_count": 1,
    "style": "现代原木奶油风",
    "highlights": ["7.4m 宽境客餐厅串联全屋 5 扇室内门", "书柜靠西墙避让东侧房门，零遮挡", "独立入户玄关门 + 厨房玻璃移门直通餐桌", "全屋 7 大规范 100 分零冲突"],
    "rooms": (
        _room(
            "living-dining", "客厅/餐厅", "living", 1.5, 1.6, 7.4, 4.0,
            phase="mep", progress=45,
            catalog=[
                # TV wall cleanly sits on X[0.1..2.1] (between bath door x=-0.45 and kitchen door x=3.55!)
                {"id": "item-living-tvcab", "sku_id": "tv-cabinet-oak", "quantity": 1, "x": 1.1, "z": -0.05, "rotation_y": 0.0, "width_m": 2.0},
                {"id": "item-living-tv", "sku_id": "tv-65inch", "quantity": 1, "x": 1.1, "z": -0.05, "rotation_y": 0.0},
                {"id": "item-living-sofa", "sku_id": "sofa-3seat", "quantity": 1, "x": 1.1, "z": 2.55, "rotation_y": 3.1416},
                {"id": "item-living-coffee", "sku_id": "coffee-table-slate", "quantity": 1, "x": 1.1, "z": 1.32, "rotation_y": 0.0},
                # Single armchair placed on South-West corner AWAY from study door (x=-2.2, z=0.45) & master door (x=-1.6, z=-0.4)!
                {"id": "item-living-armchair", "sku_id": "sofa-single", "quantity": 1, "x": -1.35, "z": 2.25, "rotation_y": 1.5708},
                {"id": "item-living-lamp", "sku_id": "floor-lamp-arc", "quantity": 1, "x": -1.65, "z": 3.0, "rotation_y": 0.0},
                # Dining zone aligned cleanly with kitchen sliding door (x=3.55, z=-0.4), clear of SE entry door (x=5.2, z=2.75)
                {"id": "item-living-dining", "sku_id": "dining-table-oak", "quantity": 1, "x": 3.55, "z": 1.45, "rotation_y": 0.0},
                {"id": "item-living-chairs", "sku_id": "dining-chair-oak", "quantity": 4, "x": 3.55, "z": 0.82, "rotation_y": 0.0},
                {"id": "item-living-plant", "sku_id": "plant-fiddle", "quantity": 1, "x": 4.72, "z": 0.15, "rotation_y": 0.0},
            ],
            concealed=[
                {
                    "id": "cs-living-elec-main",
                    "system_type": "electrical",
                    "label": "客厅强弱电分管与屏蔽",
                    "spec": "强弱电线管间距 ≥300mm，交叉处锡箔纸包覆屏蔽；全屋 2.5mm² 照明与 4mm² 空调专线分路",
                    "status": "in_progress",
                    "checkpoint_note": "水电验收须拍照留存全屋开槽与管线走向底档。",
                },
                {
                    "id": "cs-living-elec-ceiling",
                    "system_type": "electrical",
                    "label": "无主灯吊顶预埋与电视穿线管",
                    "spec": "磁吸轨道 24V 变压器预留检修口；电视墙暗埋 50mm PVC 穿线管直通电视柜",
                    "status": "planned",
                    "checkpoint_note": "封板前核对射灯开孔避开龙骨，确认双控回路通断正常。",
                },
            ],
            pin_label="客厅强弱电与吊顶验收",
            pin_detail="核对强弱电间距 ≥300mm、电视背景墙预埋管及无主灯预留电源位置。",
        ),
        _room(
            "kitchen", "厨房", "kitchen", 3.3, -2.2, 3.8, 3.6,
            phase="mep", progress=40, finish="finish-wet-microcement", color="#DCE4E8",
            catalog=[
                {"id": "item-kitchen-fridge", "sku_id": "fridge-double", "quantity": 1, "x": 1.98, "z": -3.52, "rotation_y": 0.0},
                {"id": "item-kitchen-stove", "sku_id": "gas-stove-set", "quantity": 1, "x": 3.0, "z": -3.58, "rotation_y": 0.0},
                {"id": "item-kitchen-cab", "sku_id": "cab-kitchen-l", "quantity": 1, "x": 4.3, "z": -3.58, "rotation_y": 0.0, "width_m": 1.5},
                {"id": "item-kitchen-sink", "sku_id": "cab-kitchen-sink", "quantity": 1, "x": 4.78, "z": -2.25, "rotation_y": -1.5708},
                {"id": "item-kitchen-dw", "sku_id": "dishwasher-builtin", "quantity": 1, "x": 4.78, "z": -1.25, "rotation_y": -1.5708},
            ],
            concealed=[
                {
                    "id": "cs-kitchen-gas",
                    "system_type": "gas",
                    "label": "天然气管道明装红线",
                    "spec": "严禁暗埋封死燃气立管与表具，全段不锈钢波纹管明装并预留燃气报警器电源",
                    "status": "verified",
                    "checkpoint_note": "由燃气公司专业人员改管并做肥皂水保压检漏，留存验收单。",
                },
                {
                    "id": "cs-kitchen-water",
                    "system_type": "water_supply",
                    "label": "厨房冷热水与净水/洗碗机水路",
                    "spec": "PPR 抗菌管走顶布设，左热右冷，0.8MPa 打压 30 分钟压降 ≤0.05MPa",
                    "status": "in_progress",
                    "checkpoint_note": "水槽柜内预留净水器与嵌入式洗碗机独立角阀及三通。",
                },
                {
                    "id": "cs-kitchen-elec",
                    "system_type": "electrical",
                    "label": "厨房 4mm² 大功率独立专线",
                    "spec": "冰箱单独一路不停电，烟灶/洗碗机/蒸烤箱走 4mm² 铜芯专线并配漏电保护",
                    "status": "in_progress",
                    "checkpoint_note": "水槽下插座加装防溅盒，烟机插座距地 2.2m 避开烟管。",
                },
                {
                    "id": "cs-kitchen-cab",
                    "system_type": "fixed_cabinetry",
                    "label": "L型橱柜复尺与烟道止逆阀",
                    "spec": "贴砖后二次复尺锁定零嵌冰箱 920mm 洞口、洗碗机与水槽开孔尺寸",
                    "status": "planned",
                    "checkpoint_note": "烟道口加装金属防回烟止逆阀并密封打胶。",
                },
            ],
            pin_label="厨房水电点位与橱柜复尺",
            pin_detail="贴砖后安排橱柜二次复尺，确认净水器/洗碗机上下水与 4mm² 专线。",
        ),
        _room(
            "bathroom-master", "主卫", "bathroom", 0.2, -2.2, 2.4, 3.6,
            phase="waterproof", progress=35, finish="finish-wet-microcement", color="#D9E2DF",
            catalog=[
                # Door is at x=-0.45, z=-0.4 -> keep South-West clear! Vanity on East wall, toilet on West-Mid, tub on North!
                {"id": "item-bath-tub", "sku_id": "bathtub-set", "quantity": 1, "x": 0.2, "z": -3.45, "rotation_y": 0.0},
                {"id": "item-bath-vanity", "sku_id": "cab-vanity", "quantity": 1, "x": 1.02, "z": -1.85, "rotation_y": -1.5708, "width_m": 1.25},
                {"id": "item-bath-toilet", "sku_id": "smart-toilet", "quantity": 1, "x": -0.58, "z": -2.15, "rotation_y": 1.5708},
            ],
            concealed=[
                {
                    "id": "cs-bath-waterproof",
                    "system_type": "waterproofing",
                    "label": "主卫墙刚地柔防水与 48h 闭水",
                    "spec": "淋浴区防水上返 ≥1800mm，干区 ≥300mm；门口止水墩与门槛石湿铺；满水 48 小时楼下核查无渗漏",
                    "status": "in_progress",
                    "checkpoint_note": "闭水试验需拍蓄水刻度照及楼下顶面干爽验收照。",
                },
                {
                    "id": "cs-bath-drain",
                    "system_type": "drainage",
                    "label": "干湿区排水坡度与深水封地漏",
                    "spec": "淋浴区 1.5% 排水坡度，预埋防臭深水封地漏及马桶坑距 305mm 复核",
                    "status": "verified",
                    "checkpoint_note": "地漏立管做隔音棉包管，预留检修口。",
                },
            ],
            pin_label="主卫防水高度与闭水试验",
            pin_detail="淋浴区防水刷至 1800mm，48 小时闭水试验并通知楼下物业签字确认。",
        ),
        _room(
            "bedroom-master", "主卧", "bedroom", -3.2, -2.2, 4.4, 3.6,
            phase="carpentry", progress=60, finish="finish-nordic-oak", color="#EAE2D6",
            catalog=[
                # Door is at South-East (x=-1.6, z=-0.4) -> keep X[-2.2, -1.0], Z[-1.5, -0.4] 100% clear!
                # Bed against North-West wall, nightstands flanking, wardrobe on East-North wall with >= 70cm front clearance!
                {"id": "item-bed-main", "sku_id": "bed-180", "quantity": 1, "x": -3.95, "z": -2.75, "rotation_y": 0.0},
                {"id": "item-bed-ns", "sku_id": "nightstand-oak", "quantity": 2, "x": -2.6, "z": -3.52, "rotation_y": 0.0},
                {"id": "item-bed-wardrobe", "sku_id": "cab-wardrobe-full", "quantity": 1, "x": -1.35, "z": -2.7, "rotation_y": -1.5708, "width_m": 1.8},
                {"id": "item-bed-lamp", "sku_id": "floor-lamp-arc", "quantity": 1, "x": -5.05, "z": -0.9, "rotation_y": 0.0},
            ],
            concealed=[
                {
                    "id": "cs-bed-wardrobe",
                    "system_type": "fixed_cabinetry",
                    "label": "主卧一门到顶衣柜基层与收口",
                    "spec": "墙面垂平误差 ≤3mm，提前预埋拉直器槽与石膏板吊顶收口条",
                    "status": "in_progress",
                    "checkpoint_note": "柜体避开卧室门套线与门扇开启区。",
                },
                {
                    "id": "cs-bed-elec",
                    "system_type": "electrical",
                    "label": "床头双控开关与电动窗帘电源",
                    "spec": "双侧床头预留五孔+Type-C 快充插座，窗帘盒暗留 200mm 宽与五孔电源",
                    "status": "verified",
                    "checkpoint_note": "床头插座中心距地 650mm 避开 1.8m 床靠背。",
                },
            ],
            pin_label="主卧地板含水率与衣柜收口",
            pin_detail="确认地面自流平平整度 2m 靠尺 ≤3mm，一门到顶衣柜避开房门开启净区。",
        ),
        _room(
            "study-guest", "次卧/书房", "study", -3.8, 1.6, 3.2, 4.0,
            phase="carpentry", progress=55, finish="finish-nordic-oak", color="#E6E1D9",
            catalog=[
                # Door is on EAST wall at x=-2.2, z=0.45 -> keep East-North X[-3.1, -2.2], Z[-0.1, 1.1] 100% CLEAR!
                # Bookcase cleanly flush against WEST solid wall (x=-5.15, z=1.6, facing +X)!
                # Desk against NORTH wall away from East door (x=-4.15, z=0.05, facing +Z)!
                # Reading armchair in SOUTH-EAST / SOUTH-CENTER cozy corner (x=-3.4, z=2.75)!
                {"id": "item-study-bookcase", "sku_id": "cab-bookcase-full", "quantity": 1, "x": -5.15, "z": 1.65, "rotation_y": 1.5708, "width_m": 1.9},
                {"id": "item-study-desk", "sku_id": "study-desk", "quantity": 1, "x": -4.05, "z": 0.05, "rotation_y": 0.0},
                {"id": "item-study-chair", "sku_id": "ergo-chair", "quantity": 1, "x": -4.05, "z": 0.95, "rotation_y": 3.1416},
                {"id": "item-study-plant", "sku_id": "plant-desk", "quantity": 1, "x": -4.45, "z": 0.05, "rotation_y": 0.0},
                {"id": "item-study-armchair", "sku_id": "sofa-single", "quantity": 1, "x": -3.15, "z": 2.75, "rotation_y": -2.4},
            ],
            concealed=[
                {
                    "id": "cs-study-elec",
                    "system_type": "electrical",
                    "label": "书房千兆网口与桌面隐藏理线",
                    "spec": "超六类屏蔽网线直通弱电箱，书桌下方预留五孔插座组",
                    "status": "verified",
                    "checkpoint_note": "测线仪 8 芯全通验证。",
                },
            ],
            pin_label="书房书桌弱电与书柜避门复核",
            pin_detail="确认通顶书柜靠西墙安装，东侧入户门洞开启 90° 零遮挡。",
        ),
        _room(
            "balcony", "生活阳台", "balcony", 1.5, 4.4, 7.4, 1.6,
            phase="done", progress=70, finish="finish-wet-microcement", color="#E2DDD4",
            catalog=[
                {"id": "item-balcony-washer", "sku_id": "washer-tower", "quantity": 1, "x": -1.72, "z": 4.35, "rotation_y": 1.5708},
                {"id": "item-balcony-plant", "sku_id": "plant-fiddle", "quantity": 1, "x": 4.65, "z": 4.4, "rotation_y": 0.0},
            ],
            concealed=[
                {
                    "id": "cs-balcony-water",
                    "system_type": "water_supply",
                    "label": "洗烘给水与独立检修角阀",
                    "spec": "PPR 给水管入阳台做保温包裹，设洗衣机专用冷水角阀",
                    "status": "verified",
                    "checkpoint_note": "角阀避开洗烘机背板深度。",
                },
                {
                    "id": "cs-balcony-drain",
                    "system_type": "drainage",
                    "label": "生活阳台洗衣机独立地漏",
                    "spec": "50mm 专用排水立管三通 + 防溢水地漏，阳台上水预留双水龙头",
                    "status": "verified",
                    "checkpoint_note": "洗衣区墙面防水返高 300mm。",
                },
            ],
            pin_label="封阳台系统窗气密与排水复核",
            pin_detail="确认断桥铝发泡胶外侧耐候硅酮密封胶连续无断点，地漏排水通畅。",
        ),
    ),
    "doors": (
        _door("d-108-entry", "entry", "入户防盗门", "living-dining", "exterior", "z", 5.2, 2.75, 1.0, swing=-1, hinge=-1),
        _door("d-108-master", "hinged", "主卧静音门", "living-dining", "bedroom-master", "x", -1.6, -0.4, 0.88, swing=-1, hinge=-1),
        _door("d-108-bath", "hinged", "主卫平开门", "living-dining", "bathroom-master", "x", -0.45, -0.4, 0.78, swing=-1, hinge=-1),
        _door("d-108-kitchen", "sliding", "厨房玻璃移门", "living-dining", "kitchen", "x", 3.55, -0.4, 1.4, swing=-1, hinge=-1),
        _door("d-108-study", "hinged", "书房平开门", "living-dining", "study-guest", "z", -2.2, 0.45, 0.88, swing=-1, hinge=-1),
        _door("d-108-balcony", "sliding", "阳台全景移门", "living-dining", "balcony", "x", 1.2, 3.6, 3.2, swing=1, hinge=-1),
    ),
}


# ---------------------------------------------------------------------------
# Template 4: 改善大平层四室两厅两卫 (142㎡ · 1F 宽境四房)
# ---------------------------------------------------------------------------
# North row Z[-4.2, -0.6] (d=3.6):
#   bed-master X[-6.4, -2.0] (w=4.4), bath-master X[-2.0, 0.2] (w=2.2),
#   bed-kids X[0.2, 3.4] (w=3.2), kitchen X[3.4, 6.4] (w=3.0)
# South row Z[-0.6, 3.6] (d=4.2):
#   bed-elder X[-6.4, -3.0] (w=3.4), living-dining X[-3.0, 6.4] (w=9.4 — 9.4m grand hall!)
# South-West study + South Balcony Z[3.6, 5.2] (d=1.6):
#   study X[-6.4, -3.0] -> wait: let's put study on North-Far-East or South-East, keeping balcony clean!
#   Even better:
#   North row Z[-4.2, -0.6] (d=3.6):
#     bed-master X[-6.4,-2.2] (4.2), bath-pub X[-2.2,0.0] (2.2), bed-kids X[0.0,3.2] (3.2), kitchen X[3.2,6.4] (3.2)
#   South row Z[-0.6, 3.6] (d=4.2):
#     bed-elder X[-6.4,-3.0] (3.4), living-dining X[-3.0, 3.8] (6.8), study-4f X[3.8, 6.4] (2.6)
#   Balcony Z[3.6, 5.2] (d=1.6):
#     balcony X[-3.0, 3.8] (6.8)
#   CHECK EVERY DOOR:
#     - Entry door: living-dining <-> exterior? Wait, living-dining touches North at [-3.0, 3.8], South is balcony, East is study-4f, West is bed-elder!
#       Give study-4f X[3.8, 6.4], Z[0.6, 3.6] (d=3.0) so living-dining has a dedicated East foyer wall X[3.8, 6.4] or let entry door be on East wall at X=3.8, Z=0.0? No, outside!
#       Easy! Make kitchen X[3.2, 6.4], Z[-4.2, -0.6], and make study-4f X[3.6, 6.4], Z[0.6, 3.6] -> wait, then X=6.4, Z[-0.6, 0.6] is living-dining's exterior entry alcove!
#       Even cleaner rectangular perimeter (ZERO notches):
#       South row Z[-0.6, 3.6] (d=4.2):
#         bed-elder X[-6.4,-3.2] (3.2), living-dining X[-3.2, 3.4] (6.6), study-4br X[3.4, 6.4] (3.0) -> entry door on living-dining's North wall? No, North has rooms.
#       Put living-dining ALL THE WAY to East wall (X[-2.8, 6.4], w=9.2) and put study on WEST-SOUTH (X[-6.4,-2.8], Z[1.4, 3.6]) & bed-elder on WEST-MID? No, 2.2m is tight.
#       BEST CLASSIC 4BR CHINESE LAYOUT (100% rectangular, every room has exterior window & direct hall door!):
#       North row Z[-4.2, -0.6] (d=3.6):
#         bed-master X[-6.4,-2.2] (4.2), bath-pub X[-2.2,0.0] (2.2), bed-kids X[0.0,3.2] (3.2), kitchen X[3.2,6.4] (3.2)
#       South row Z[-0.6, 3.6] (d=4.2):
#         bed-elder X[-6.4,-3.0] (3.4), living-dining X[-3.0, 6.4] (9.4 — East wall X=6.4 is exterior entry wall!)
#       South-West Study Z[3.6, 5.4] (d=1.8)? No, put study at East-South or split South-West into bed-elder + study?
#       Wait: on North row we have 4 rooms, South row has 2 rooms + balcony = 7 rooms (3 bedrooms + kitchen + bath + living + balcony). To make 4 bedrooms/study:
#       Add `study-4br` on South-East X[3.4, 6.4], Z[1.2, 3.6] -> NO, put `study-4br` on West-South X[-6.4, -3.0], Z[1.6, 4.6] (3.4×3.0) and `bed-elder` on West-Mid X[-6.4, -3.0], Z[-1.4, 1.6] (3.4×3.0)!
#       OH YES!! CHECK THAT GRID (3 rooms stacked on West, 3 rooms across North, grand L-free Living Hall in the heart!):
#         - West column X[-6.4, -2.8] (w=3.6):
#           * bed-master: Z[-4.2, -0.6] (d=3.6, 13.0㎡) -> door on East wall x=-2.8, z=-1.3 into bath/hall OR South-East x=-2.8 -> wait!
#         Let's make Living-Dining span X[-2.8, 6.0] (w=8.8), Z[-0.8, 3.6] (d=4.4, 38.7㎡)!!
#         - North row Z[-4.2, -0.8] (d=3.4):
#           * bed-master: X[-6.4, -1.8] (w=4.6, 15.6㎡) -> overlaps living [-2.8,-1.8] = 1.0m -> door at x=-2.3, z=-0.8!
#           * bath-master: X[-1.8, 0.4] (w=2.2, 7.5㎡) -> door at x=-0.7, z=-0.8!
#           * bed-kids: X[0.4, 3.4] (w=3.0, 10.2㎡) -> door at x=1.9, z=-0.8!
#           * kitchen: X[3.4, 6.0] (w=2.6, 8.8㎡) -> sliding door at x=4.7, z=-0.8!
#         - West-South column X[-6.4, -2.8] (w=3.6):
#           * bed-elder: Z[-0.8, 2.2] (d=3.0, 10.8㎡) -> door at x=-2.8, z=0.4 into living-dining!
#           * study-4br: Z[2.2, 5.2] (d=3.0, 10.8㎡) -> overlaps living-dining on Z[2.2, 3.6] = 1.4m -> door at x=-2.8, z=2.9 into living-dining!
#         - South Balcony Z[3.6, 5.2] (d=1.6):
#           * balcony: X[-2.8, 6.0] (w=8.8, 14.1㎡) -> panoramic sliding door at x=1.6, z=3.6!
#         - Entry Door: living-dining East exterior wall at x=6.0, z=2.6 (1.05m armored entry door)!
#       TOTAL AREA = 38.7 + 15.6 + 7.5 + 10.2 + 8.8 + 10.8 + 10.8 + 14.1 = 116.5㎡ net (~142㎡ GFA)!
#       COUNT THE ROOMS: 主卧 + 次卧儿童房 + 长辈房 + 独立书房 (4 rooms!) + 8.8m 宽境客餐厅 + 明厨 + 明卫 + 8.8m 超大双阳台!
#       EVERY SINGLE ONE OF THE 7 ROOMS OPENS DIRECTLY ONTO THE GRAND LIVING HALL + EXTERIOR ENTRY DOOR! ZERO CORRIDOR WASTE, ZERO BLOCKED DOORS!
_TEMPLATE_FLAT_142 = {
    "id": "flat-142-4br",
    "name": "宽境改善大平层 · 四室两厅一厨一卫一双阳台",
    "category": "multi",
    "category_label": "四房大平层",
    "layout_tag": "4室2厅2阳台",
    "area_sqm": 142.0,
    "floors_count": 1,
    "style": "意式静奢原木",
    "highlights": ["8.8m 超大宽境横厅 + 8.8m 全景南阳台", "四间独立卧房/书房全明采光直连大厅", "动静分离：主卧/长辈房/书房居西，客餐厨居东", "零穿行全独立门洞，100分规范校验"],
    "rooms": (
        _room(
            "f142-living", "8.8m 宽境客餐厅", "living", 1.6, 1.4, 8.8, 4.4,
            phase="carpentry", progress=62,
            catalog=[
                # Clear North doors: master x=-2.3, bath x=-0.7, kids x=1.9, kitchen x=4.7; West doors: elder z=0.4, study z=2.9; East entry: z=2.6
                # Place TV wall on X[0.0..1.3]? No, kids door is at x=1.9, bath at x=-0.7 -> put TV at x=0.6 (width 1.6 -> X[-0.2, 1.4] — 100% clear of BOTH doors!)
                {"id": "f142-tvcab", "sku_id": "tv-cabinet-oak", "quantity": 1, "x": 0.6, "z": -0.45, "rotation_y": 0.0, "width_m": 1.6},
                {"id": "f142-tv", "sku_id": "tv-65inch", "quantity": 1, "x": 0.6, "z": -0.45, "rotation_y": 0.0},
                {"id": "f142-sofa", "sku_id": "sofa-3seat", "quantity": 1, "x": 0.6, "z": 2.35, "rotation_y": 3.1416},
                {"id": "f142-coffee", "sku_id": "coffee-table-slate", "quantity": 1, "x": 0.6, "z": 1.15, "rotation_y": 0.0},
                {"id": "f142-armchair", "sku_id": "sofa-single", "quantity": 1, "x": -1.15, "z": 1.5, "rotation_y": 1.5708},
                {"id": "f142-dining", "sku_id": "dining-table-oak", "quantity": 1, "x": 4.2, "z": 1.25, "rotation_y": 0.0},
                {"id": "f142-chairs", "sku_id": "dining-chair-oak", "quantity": 4, "x": 4.2, "z": 0.62, "rotation_y": 0.0},
                {"id": "f142-plant", "sku_id": "plant-fiddle", "quantity": 1, "x": 5.55, "z": 0.0, "rotation_y": 0.0},
            ],
        ),
        _room(
            "f142-bed-master", "主卧套房", "bedroom", -4.1, -2.5, 4.6, 3.4,
            phase="carpentry", progress=65, finish="finish-nordic-oak", color="#EAE2D6",
            catalog=[
                # Door at x=-2.3, z=-0.8 -> keep SE clear, >=70cm clearance in front of wardrobe!
                {"id": "f142-m-bed", "sku_id": "bed-180", "quantity": 1, "x": -4.85, "z": -2.95, "rotation_y": 0.0},
                {"id": "f142-m-ns", "sku_id": "nightstand-oak", "quantity": 2, "x": -3.5, "z": -3.72, "rotation_y": 0.0},
                {"id": "f142-m-ward", "sku_id": "cab-wardrobe-full", "quantity": 1, "x": -2.18, "z": -2.95, "rotation_y": -1.5708, "width_m": 1.8},
            ],
        ),
        _room(
            "f142-bath", "主公双卫", "bathroom", -0.7, -2.5, 2.2, 3.4,
            phase="waterproof", progress=55, finish="finish-wet-microcement", color="#D9E2DF",
            catalog=[
                {"id": "f142-tub", "sku_id": "bathtub-set", "quantity": 1, "x": -0.7, "z": -3.65, "rotation_y": 0.0},
                {"id": "f142-van", "sku_id": "cab-vanity", "quantity": 1, "x": 0.02, "z": -2.25, "rotation_y": -1.5708, "width_m": 1.1},
                {"id": "f142-toi", "sku_id": "smart-toilet", "quantity": 1, "x": -1.42, "z": -2.25, "rotation_y": 1.5708},
            ],
        ),
        _room(
            "f142-bed-kids", "北向儿童房", "bedroom", 1.9, -2.5, 3.0, 3.4,
            phase="mep", progress=50, finish="finish-nordic-oak", color="#E6E1D9",
            catalog=[
                # Door at x=1.9, z=-0.8 -> keep South-Center clear! Bed on West-North, desk on East-North!
                {"id": "f142-k-bed", "sku_id": "bed-180", "quantity": 1, "x": 1.5, "z": -3.05, "rotation_y": 0.0, "width_m": 1.5},
                {"id": "f142-k-desk", "sku_id": "study-desk", "quantity": 1, "x": 2.98, "z": -2.85, "rotation_y": -1.5708, "width_m": 1.2},
            ],
        ),
        _room(
            "f142-kitchen", "中西明厨", "kitchen", 4.7, -2.5, 2.6, 3.4,
            phase="mep", progress=58, finish="finish-wet-microcement", color="#DCE4E8",
            catalog=[
                {"id": "f142-fridge", "sku_id": "fridge-double", "quantity": 1, "x": 3.95, "z": -3.72, "rotation_y": 0.0},
                {"id": "f142-stove", "sku_id": "gas-stove-set", "quantity": 1, "x": 5.15, "z": -3.78, "rotation_y": 0.0},
                {"id": "f142-sink", "sku_id": "cab-kitchen-sink", "quantity": 1, "x": 5.58, "z": -2.3, "rotation_y": -1.5708},
            ],
        ),
        _room(
            "f142-bed-elder", "长辈卧室", "bedroom", -4.6, 0.7, 3.6, 3.0,
            phase="carpentry", progress=60, finish="finish-nordic-oak", color="#EAE2D6",
            catalog=[
                # Door at East x=-2.8, z=0.4 -> keep East clear; bed on South-West, wardrobe on North-West with >=75cm front clearance!
                {"id": "f142-e-bed", "sku_id": "bed-180", "quantity": 1, "x": -5.15, "z": 1.3, "rotation_y": 1.5708, "width_m": 1.55},
                {"id": "f142-e-ward", "sku_id": "cab-wardrobe-full", "quantity": 1, "x": -4.75, "z": -0.45, "rotation_y": 0.0, "width_m": 1.6},
            ],
        ),
        _room(
            "f142-study", "南向独立书房", "study", -4.6, 3.7, 3.6, 3.0,
            phase="finishing", progress=70, finish="finish-nordic-oak", color="#E6E1D9",
            catalog=[
                # Door at East-North x=-2.8, z=2.9 -> bookcase flush on WEST wall!
                {"id": "f142-s-book", "sku_id": "cab-bookcase-full", "quantity": 1, "x": -6.12, "z": 3.7, "rotation_y": 1.5708, "width_m": 1.8},
                {"id": "f142-s-desk", "sku_id": "study-desk", "quantity": 1, "x": -4.55, "z": 4.65, "rotation_y": 3.1416},
                {"id": "f142-s-chair", "sku_id": "ergo-chair", "quantity": 1, "x": -4.55, "z": 3.75, "rotation_y": 0.0},
            ],
        ),
        _room(
            "f142-balcony", "8.8m 双阳台", "balcony", 1.6, 4.4, 8.8, 1.6,
            phase="done", progress=88, finish="finish-wet-microcement", color="#E2DDD4",
            catalog=[
                {"id": "f142-washer", "sku_id": "washer-tower", "quantity": 1, "x": -2.3, "z": 4.35, "rotation_y": 1.5708},
                {"id": "f142-bplant", "sku_id": "plant-fiddle", "quantity": 1, "x": 5.4, "z": 4.4, "rotation_y": 0.0},
            ],
        ),
    ),
    "doors": (
        _door("d-142-entry", "entry", "入户子母防盗门", "f142-living", "exterior", "z", 6.0, 2.6, 1.08, swing=-1, hinge=-1),
        _door("d-142-master", "hinged", "主卧平开门", "f142-living", "f142-bed-master", "x", -2.3, -0.8, 0.88, swing=-1, hinge=-1),
        _door("d-142-bath", "hinged", "卫生间平开门", "f142-living", "f142-bath", "x", -0.7, -0.8, 0.78, swing=-1, hinge=-1),
        _door("d-142-kids", "hinged", "儿童房平开门", "f142-living", "f142-bed-kids", "x", 1.9, -0.8, 0.85, swing=-1, hinge=-1),
        _door("d-142-kitchen", "sliding", "厨房双移门", "f142-living", "f142-kitchen", "x", 4.7, -0.8, 1.4, swing=-1, hinge=-1),
        _door("d-142-elder", "hinged", "长辈房平开门", "f142-living", "f142-bed-elder", "z", -2.8, 0.4, 0.88, swing=-1, hinge=-1),
        _door("d-142-study", "hinged", "书房玻璃平开门", "f142-living", "f142-study", "z", -2.8, 2.9, 0.88, swing=-1, hinge=-1),
        _door("d-142-balcony", "sliding", "8.8m 阳台移门", "f142-living", "f142-balcony", "x", 1.6, 3.6, 3.6, swing=1, hinge=-1),
    ),
}


# ---------------------------------------------------------------------------
# Template 5: 挑空复式双层叠拼 (165㎡ · 2F 含实景悬浮楼梯 + 楼层切换)
# ---------------------------------------------------------------------------
_TEMPLATE_DUPLEX_165 = {
    "id": "duplex-165-loft",
    "name": "挑空复式双层叠拼 · 上下两层含实景楼梯",
    "category": "duplex",
    "category_label": "复式 2F",
    "layout_tag": "2层 · 4室2厅2卫",
    "area_sqm": 165.0,
    "floors_count": 2,
    "style": "现代原木奶油风",
    "highlights": ["1F 会客公区 + 老人房 · 2F 主卧套房 + 书房私密区", "3D 立体双层叠放 + 实木玻璃护栏楼梯", "支持一键切换「全部楼层 / 仅看 1F / 仅看 2F」", "双层独立门洞动线，零遮挡 100 分校核"],
    "rooms": (
        # === 1F (88㎡) ===
        _room(
            "dp-1f-living", "1F 挑空客餐厅（含楼梯）", "living", 1.1, 1.4, 6.6, 4.2,
            floor=1, has_stairs=True, phase="carpentry", progress=68,
            catalog=[
                {"id": "dp1-tvcab", "sku_id": "tv-cabinet-oak", "quantity": 1, "x": 1.1, "z": -0.35, "rotation_y": 0.0, "width_m": 1.8},
                {"id": "dp1-tv", "sku_id": "tv-65inch", "quantity": 1, "x": 1.1, "z": -0.35, "rotation_y": 0.0},
                {"id": "dp1-sofa", "sku_id": "sofa-3seat", "quantity": 1, "x": 1.1, "z": 2.35, "rotation_y": 3.1416},
                {"id": "dp1-coffee", "sku_id": "coffee-table-slate", "quantity": 1, "x": 1.1, "z": 1.2, "rotation_y": 0.0},
                {"id": "dp1-dining", "sku_id": "dining-table-oak", "quantity": 1, "x": 3.25, "z": 1.2, "rotation_y": 0.0},
                {"id": "dp1-chairs", "sku_id": "dining-chair-oak", "quantity": 4, "x": 3.25, "z": 0.58, "rotation_y": 0.0},
            ],
        ),
        _room(
            "dp-1f-kitchen", "1F 中西厨房", "kitchen", 2.9, -2.3, 3.0, 3.2,
            floor=1, phase="mep", progress=60, finish="finish-wet-microcement", color="#DCE4E8",
            catalog=[
                {"id": "dp1-fridge", "sku_id": "fridge-double", "quantity": 1, "x": 1.98, "z": -3.42, "rotation_y": 0.0},
                {"id": "dp1-stove", "sku_id": "gas-stove-set", "quantity": 1, "x": 3.0, "z": -3.48, "rotation_y": 0.0},
                {"id": "dp1-sink", "sku_id": "cab-kitchen-sink", "quantity": 1, "x": 3.98, "z": -2.1, "rotation_y": -1.5708},
            ],
        ),
        _room(
            "dp-1f-bath", "1F 公卫", "bathroom", 0.2, -2.3, 2.4, 3.2,
            floor=1, phase="waterproof", progress=55, finish="finish-wet-microcement", color="#D9E2DF",
            catalog=[
                {"id": "dp1-van", "sku_id": "cab-vanity", "quantity": 1, "x": -0.6, "z": -2.3, "rotation_y": 1.5708, "width_m": 1.1},
                {"id": "dp1-toi", "sku_id": "smart-toilet", "quantity": 1, "x": 0.95, "z": -2.3, "rotation_y": -1.5708},
            ],
        ),
        _room(
            "dp-1f-elder", "1F 老人房", "bedroom", -3.8, 1.4, 3.2, 4.2,
            floor=1, phase="carpentry", progress=70, finish="finish-nordic-oak", color="#EAE2D6",
            catalog=[
                {"id": "dp1-bed", "sku_id": "bed-180", "quantity": 1, "x": -3.95, "z": 2.15, "rotation_y": 3.1416},
                {"id": "dp1-ward", "sku_id": "cab-wardrobe-full", "quantity": 1, "x": -4.95, "z": 0.05, "rotation_y": 1.5708, "width_m": 1.6},
            ],
        ),
        _room(
            "dp-1f-balcony", "1F 景观阳台", "balcony", 1.1, 4.2, 6.6, 1.4,
            floor=1, phase="done", progress=85, finish="finish-wet-microcement", color="#E2DDD4",
            catalog=[
                {"id": "dp1-washer", "sku_id": "washer-tower", "quantity": 1, "x": -1.65, "z": 4.15, "rotation_y": 1.5708},
                {"id": "dp1-plant", "sku_id": "plant-fiddle", "quantity": 1, "x": 3.85, "z": 4.2, "rotation_y": 0.0},
            ],
        ),
        # === 2F (77㎡) ===
        _room(
            "dp-2f-hall", "2F 家庭起居厅（楼梯口）", "living", 1.1, 1.4, 6.6, 4.2,
            floor=2, has_stairs=False, phase="finishing", progress=72,
            catalog=[
                {"id": "dp2-arm", "sku_id": "sofa-single", "quantity": 1, "x": 2.75, "z": 2.1, "rotation_y": -1.5708},
                {"id": "dp2-coffee", "sku_id": "coffee-table-slate", "quantity": 1, "x": 1.4, "z": 2.1, "rotation_y": 0.0},
                {"id": "dp2-lamp", "sku_id": "floor-lamp-arc", "quantity": 1, "x": 3.65, "z": 2.7, "rotation_y": 0.0},
            ],
        ),
        _room(
            "dp-2f-master", "2F 行政主卧", "bedroom", -3.2, -2.3, 4.4, 3.2,
            floor=2, phase="finishing", progress=75, finish="finish-nordic-oak", color="#EAE2D6",
            catalog=[
                {"id": "dp2-m-bed", "sku_id": "bed-180", "quantity": 1, "x": -3.95, "z": -2.7, "rotation_y": 0.0},
                {"id": "dp2-m-ns", "sku_id": "nightstand-oak", "quantity": 2, "x": -2.6, "z": -3.42, "rotation_y": 0.0},
                {"id": "dp2-m-ward", "sku_id": "cab-wardrobe-full", "quantity": 1, "x": -1.35, "z": -2.7, "rotation_y": -1.5708, "width_m": 1.7},
            ],
        ),
        _room(
            "dp-2f-bath", "2F 主卧大卫浴", "bathroom", 0.2, -2.3, 2.4, 3.2,
            floor=2, phase="waterproof", progress=65, finish="finish-wet-microcement", color="#D9E2DF",
            catalog=[
                {"id": "dp2-tub", "sku_id": "bathtub-set", "quantity": 1, "x": 0.2, "z": -3.4, "rotation_y": 0.0},
                {"id": "dp2-van", "sku_id": "cab-vanity", "quantity": 1, "x": 0.98, "z": -1.9, "rotation_y": -1.5708, "width_m": 1.15},
                {"id": "dp2-toi", "sku_id": "smart-toilet", "quantity": 1, "x": -0.58, "z": -1.9, "rotation_y": 1.5708},
            ],
        ),
        _room(
            "dp-2f-kids", "2F 儿童房", "bedroom", 2.9, -2.3, 3.0, 3.2,
            floor=2, phase="carpentry", progress=65, finish="finish-nordic-oak", color="#E6E1D9",
            catalog=[
                {"id": "dp2-k-bed", "sku_id": "bed-180", "quantity": 1, "x": 2.4, "z": -2.85, "rotation_y": 0.0, "width_m": 1.5},
                {"id": "dp2-k-desk", "sku_id": "study-desk", "quantity": 1, "x": 3.95, "z": -2.7, "rotation_y": -1.5708, "width_m": 1.2},
            ],
        ),
        _room(
            "dp-2f-study", "2F 静谧书房", "study", -3.8, 1.4, 3.2, 4.2,
            floor=2, phase="finishing", progress=78, finish="finish-nordic-oak", color="#E6E1D9",
            catalog=[
                {"id": "dp2-book", "sku_id": "cab-bookcase-full", "quantity": 1, "x": -5.12, "z": 1.4, "rotation_y": 1.5708, "width_m": 1.8},
                {"id": "dp2-desk", "sku_id": "study-desk", "quantity": 1, "x": -3.9, "z": 2.85, "rotation_y": 3.1416},
                {"id": "dp2-chair", "sku_id": "ergo-chair", "quantity": 1, "x": -3.9, "z": 1.95, "rotation_y": 0.0},
            ],
        ),
    ),
    "doors": (
        # 1F doors
        _door("d-dp1-entry", "entry", "1F 入户门", "dp-1f-living", "exterior", "z", 4.4, 2.75, 1.0, floor=1, swing=-1, hinge=-1),
        _door("d-dp1-kitchen", "sliding", "1F 厨房移门", "dp-1f-living", "dp-1f-kitchen", "x", 3.1, -0.7, 1.3, floor=1, swing=-1, hinge=-1),
        _door("d-dp1-bath", "hinged", "1F 公卫门", "dp-1f-living", "dp-1f-bath", "x", -0.3, -0.7, 0.78, floor=1, swing=-1, hinge=-1),
        _door("d-dp1-elder", "hinged", "1F 老人房门", "dp-1f-living", "dp-1f-elder", "z", -2.2, 0.15, 0.88, floor=1, swing=-1, hinge=-1),
        _door("d-dp1-balcony", "sliding", "1F 阳台移门", "dp-1f-living", "dp-1f-balcony", "x", 1.1, 3.5, 3.0, floor=1, swing=1, hinge=-1),
        # 2F doors
        _door("d-dp2-master", "hinged", "2F 主卧门", "dp-2f-hall", "dp-2f-master", "x", -1.6, -0.7, 0.88, floor=2, swing=-1, hinge=-1),
        _door("d-dp2-bath", "hinged", "2F 主卫门", "dp-2f-hall", "dp-2f-bath", "x", 0.2, -0.7, 0.78, floor=2, swing=-1, hinge=-1),
        _door("d-dp2-kids", "hinged", "2F 儿童房门", "dp-2f-hall", "dp-2f-kids", "x", 2.9, -0.7, 0.85, floor=2, swing=-1, hinge=-1),
        _door("d-dp2-study", "hinged", "2F 书房门", "dp-2f-hall", "dp-2f-study", "z", -2.2, 0.2, 0.88, floor=2, swing=-1, hinge=-1),
    ),
}


# ---------------------------------------------------------------------------
# Template 6: 联排/独栋三层别墅 (260㎡ · 3F 全功能豪宅)
# ---------------------------------------------------------------------------
_TEMPLATE_VILLA_260 = {
    "id": "villa-260-3f",
    "name": "独栋三层花园别墅 · 社交 / 起居 / 星空顶层",
    "category": "villa",
    "category_label": "三层别墅 3F",
    "layout_tag": "3层 · 5室3厅3卫",
    "area_sqm": 260.0,
    "floors_count": 3,
    "style": "意式静奢庄园",
    "highlights": ["1F 礼仪会客 + 中西双厨 + 庭院露台", "2F 行政主卧套房 + 儿童房 + 起居厅", "3F 顶层影音茶室 + 静谧书房 + 星空露台", "三层通高楼梯 + 独立楼层透视切换"],
    "rooms": (
        # === 1F: Social & Garden Floor ===
        _room(
            "vl-1f-living", "1F 挑高宴会客餐厅", "living", 1.3, 1.5, 7.4, 4.4,
            floor=1, has_stairs=True, phase="carpentry", progress=65,
            catalog=[
                {"id": "vl1-tvcab", "sku_id": "tv-cabinet-oak", "quantity": 1, "x": 1.1, "z": -0.35, "rotation_y": 0.0, "width_m": 2.0},
                {"id": "vl1-tv", "sku_id": "tv-65inch", "quantity": 1, "x": 1.1, "z": -0.35, "rotation_y": 0.0},
                {"id": "vl1-sofa", "sku_id": "sofa-3seat", "quantity": 1, "x": 1.1, "z": 2.45, "rotation_y": 3.1416},
                {"id": "vl1-coffee", "sku_id": "coffee-table-slate", "quantity": 1, "x": 1.1, "z": 1.25, "rotation_y": 0.0},
                {"id": "vl1-dining", "sku_id": "dining-table-oak", "quantity": 1, "x": 3.65, "z": 1.3, "rotation_y": 0.0},
                {"id": "vl1-chairs", "sku_id": "dining-chair-oak", "quantity": 4, "x": 3.65, "z": 0.68, "rotation_y": 0.0},
            ],
        ),
        _room(
            "vl-1f-kitchen", "1F 中西双厨", "kitchen", 3.1, -2.5, 3.8, 3.6,
            floor=1, phase="mep", progress=58, finish="finish-wet-microcement", color="#DCE4E8",
            catalog=[
                {"id": "vl1-fridge", "sku_id": "fridge-double", "quantity": 1, "x": 1.78, "z": -3.82, "rotation_y": 0.0},
                {"id": "vl1-stove", "sku_id": "gas-stove-set", "quantity": 1, "x": 2.8, "z": -3.88, "rotation_y": 0.0},
                {"id": "vl1-cab", "sku_id": "cab-kitchen-l", "quantity": 1, "x": 4.1, "z": -3.88, "rotation_y": 0.0, "width_m": 1.5},
                {"id": "vl1-sink", "sku_id": "cab-kitchen-sink", "quantity": 1, "x": 4.58, "z": -2.4, "rotation_y": -1.5708},
            ],
        ),
        _room(
            "vl-1f-bath", "1F 客卫", "bathroom", 0.0, -2.5, 2.4, 3.6,
            floor=1, phase="waterproof", progress=60, finish="finish-wet-microcement", color="#D9E2DF",
            catalog=[
                {"id": "vl1-van", "sku_id": "cab-vanity", "quantity": 1, "x": 0.8, "z": -2.4, "rotation_y": -1.5708, "width_m": 1.2},
                {"id": "vl1-toi", "sku_id": "smart-toilet", "quantity": 1, "x": -0.78, "z": -2.4, "rotation_y": 1.5708},
            ],
        ),
        _room(
            "vl-1f-guest", "1F 父母套房", "bedroom", -4.0, 1.5, 3.2, 4.4,
            floor=1, phase="carpentry", progress=66, finish="finish-nordic-oak", color="#EAE2D6",
            catalog=[
                {"id": "vl1-bed", "sku_id": "bed-180", "quantity": 1, "x": -4.15, "z": 2.35, "rotation_y": 3.1416},
                {"id": "vl1-ward", "sku_id": "cab-wardrobe-full", "quantity": 1, "x": -5.15, "z": 0.15, "rotation_y": 1.5708, "width_m": 1.6},
            ],
        ),
        _room(
            "vl-1f-garden", "1F 南向庭院露台", "balcony", 1.3, 4.6, 7.4, 1.8,
            floor=1, phase="done", progress=88, finish="finish-wet-microcement", color="#E2DDD4",
            catalog=[
                {"id": "vl1-arm", "sku_id": "sofa-single", "quantity": 1, "x": -1.2, "z": 4.6, "rotation_y": 1.5708},
                {"id": "vl1-plant", "sku_id": "plant-fiddle", "quantity": 1, "x": 4.3, "z": 4.6, "rotation_y": 0.0},
            ],
        ),
        # === 2F: Master & Family Floor ===
        _room(
            "vl-2f-lounge", "2F 家庭起居厅", "living", 1.3, 1.5, 7.4, 4.4,
            floor=2, has_stairs=True, phase="finishing", progress=74,
            catalog=[
                {"id": "vl2-sofa", "sku_id": "sofa-3seat", "quantity": 1, "x": 2.2, "z": 2.4, "rotation_y": 3.1416},
                {"id": "vl2-coffee", "sku_id": "coffee-table-slate", "quantity": 1, "x": 2.2, "z": 1.2, "rotation_y": 0.0},
                {"id": "vl2-lamp", "sku_id": "floor-lamp-arc", "quantity": 1, "x": 4.1, "z": 2.6, "rotation_y": 0.0},
            ],
        ),
        _room(
            "vl-2f-master", "2F 行政主卧", "bedroom", -3.4, -2.5, 4.4, 3.6,
            floor=2, phase="finishing", progress=76, finish="finish-nordic-oak", color="#EAE2D6",
            catalog=[
                {"id": "vl2-m-bed", "sku_id": "bed-180", "quantity": 1, "x": -4.15, "z": -3.05, "rotation_y": 0.0},
                {"id": "vl2-m-ns", "sku_id": "nightstand-oak", "quantity": 2, "x": -2.8, "z": -3.82, "rotation_y": 0.0},
                {"id": "vl2-m-ward", "sku_id": "cab-wardrobe-full", "quantity": 1, "x": -1.55, "z": -3.0, "rotation_y": -1.5708, "width_m": 1.8},
            ],
        ),
        _room(
            "vl-2f-bath", "2F 主卧豪华卫浴", "bathroom", 0.0, -2.5, 2.4, 3.6,
            floor=2, phase="waterproof", progress=70, finish="finish-wet-microcement", color="#D9E2DF",
            catalog=[
                {"id": "vl2-tub", "sku_id": "bathtub-set", "quantity": 1, "x": 0.0, "z": -3.75, "rotation_y": 0.0},
                {"id": "vl2-van", "sku_id": "cab-vanity", "quantity": 1, "x": 0.82, "z": -2.15, "rotation_y": -1.5708, "width_m": 1.25},
                {"id": "vl2-toi", "sku_id": "smart-toilet", "quantity": 1, "x": -0.78, "z": -2.15, "rotation_y": 1.5708},
            ],
        ),
        _room(
            "vl-2f-kids", "2F 次卧套房", "bedroom", 3.1, -2.5, 3.8, 3.6,
            floor=2, phase="carpentry", progress=68, finish="finish-nordic-oak", color="#E6E1D9",
            catalog=[
                {"id": "vl2-k-bed", "sku_id": "bed-180", "quantity": 1, "x": 2.6, "z": -3.1, "rotation_y": 0.0},
                {"id": "vl2-k-desk", "sku_id": "study-desk", "quantity": 1, "x": 4.45, "z": -2.7, "rotation_y": -1.5708, "width_m": 1.3},
            ],
        ),
        _room(
            "vl-2f-balcony", "2F 观景阳台", "balcony", 1.3, 4.4, 7.4, 1.4,
            floor=2, phase="done", progress=85, finish="finish-wet-microcement", color="#E2DDD4",
            catalog=[
                {"id": "vl2-plant", "sku_id": "plant-fiddle", "quantity": 1, "x": 4.4, "z": 4.4, "rotation_y": 0.0},
            ],
        ),
        # === 3F: Penthouse Studio, Cinema & Sky Terrace ===
        _room(
            "vl-3f-lounge", "3F 影音茶室厅", "living", 1.3, 1.5, 7.4, 4.4,
            floor=3, has_stairs=False, phase="finishing", progress=80,
            catalog=[
                {"id": "vl3-tvcab", "sku_id": "tv-cabinet-oak", "quantity": 1, "x": 1.8, "z": -0.35, "rotation_y": 0.0, "width_m": 2.0},
                {"id": "vl3-tv", "sku_id": "tv-65inch", "quantity": 1, "x": 1.8, "z": -0.35, "rotation_y": 0.0},
                {"id": "vl3-sofa", "sku_id": "sofa-3seat", "quantity": 1, "x": 1.8, "z": 2.4, "rotation_y": 3.1416},
                {"id": "vl3-coffee", "sku_id": "coffee-table-slate", "quantity": 1, "x": 1.8, "z": 1.2, "rotation_y": 0.0},
            ],
        ),
        _room(
            "vl-3f-study", "3F 总裁书房", "study", -4.0, 1.5, 3.2, 4.4,
            floor=3, phase="finishing", progress=82, finish="finish-nordic-oak", color="#E6E1D9",
            catalog=[
                {"id": "vl3-book", "sku_id": "cab-bookcase-full", "quantity": 1, "x": -5.32, "z": 1.5, "rotation_y": 1.5708, "width_m": 2.0},
                {"id": "vl3-desk", "sku_id": "study-desk", "quantity": 1, "x": -4.05, "z": 3.05, "rotation_y": 3.1416},
                {"id": "vl3-chair", "sku_id": "ergo-chair", "quantity": 1, "x": -4.05, "z": 2.15, "rotation_y": 0.0},
            ],
        ),
        _room(
            "vl-3f-bath", "3F 客卫", "bathroom", 0.0, -2.5, 2.4, 3.6,
            floor=3, phase="done", progress=85, finish="finish-wet-microcement", color="#D9E2DF",
            catalog=[
                {"id": "vl3-van", "sku_id": "cab-vanity", "quantity": 1, "x": 0.8, "z": -2.4, "rotation_y": -1.5708, "width_m": 1.1},
                {"id": "vl3-toi", "sku_id": "smart-toilet", "quantity": 1, "x": -0.78, "z": -2.4, "rotation_y": 1.5708},
            ],
        ),
        _room(
            "vl-3f-terrace", "3F 星空屋顶露台", "balcony", 1.3, 4.6, 7.4, 1.8,
            floor=3, phase="done", progress=92, finish="finish-wet-microcement", color="#E2DDD4",
            catalog=[
                {"id": "vl3-arm", "sku_id": "sofa-single", "quantity": 1, "x": -1.2, "z": 4.6, "rotation_y": 1.5708},
                {"id": "vl3-plant", "sku_id": "plant-fiddle", "quantity": 1, "x": 4.3, "z": 4.6, "rotation_y": 0.0},
            ],
        ),
    ),
    "doors": (
        # 1F doors
        _door("d-vl1-entry", "entry", "1F 别墅入户大门", "vl-1f-living", "exterior", "z", 5.0, 2.8, 1.15, floor=1, swing=-1, hinge=-1),
        _door("d-vl1-kitchen", "sliding", "1F 厨房双移门", "vl-1f-living", "vl-1f-kitchen", "x", 3.5, -0.7, 1.5, floor=1, swing=-1, hinge=-1),
        _door("d-vl1-bath", "hinged", "1F 客卫门", "vl-1f-living", "vl-1f-bath", "x", -0.5, -0.7, 0.78, floor=1, swing=-1, hinge=-1),
        _door("d-vl1-guest", "hinged", "1F 父母房门", "vl-1f-living", "vl-1f-guest", "z", -2.4, 0.15, 0.88, floor=1, swing=-1, hinge=-1),
        _door("d-vl1-garden", "sliding", "1F 庭院落地移门", "vl-1f-living", "vl-1f-garden", "x", 1.3, 3.7, 3.6, floor=1, swing=1, hinge=-1),
        # 2F doors
        _door("d-vl2-master", "hinged", "2F 主卧门", "vl-2f-lounge", "vl-2f-master", "x", -1.8, -0.7, 0.9, floor=2, swing=-1, hinge=-1),
        _door("d-vl2-bath", "hinged", "2F 主卫门", "vl-2f-lounge", "vl-2f-bath", "x", 0.0, -0.7, 0.8, floor=2, swing=-1, hinge=-1),
        _door("d-vl2-kids", "hinged", "2F 次卧门", "vl-2f-lounge", "vl-2f-kids", "x", 3.3, -0.7, 0.88, floor=2, swing=-1, hinge=-1),
        _door("d-vl2-balcony", "sliding", "2F 阳台移门", "vl-2f-lounge", "vl-2f-balcony", "x", 1.3, 3.7, 3.2, floor=2, swing=1, hinge=-1),
        # 3F doors
        _door("d-vl3-study", "hinged", "3F 书房门", "vl-3f-lounge", "vl-3f-study", "z", -2.4, 0.15, 0.88, floor=3, swing=-1, hinge=-1),
        _door("d-vl3-bath", "hinged", "3F 客卫门", "vl-3f-lounge", "vl-3f-bath", "x", -0.4, -0.7, 0.78, floor=3, swing=-1, hinge=-1),
        _door("d-vl3-terrace", "sliding", "3F 星空露台移门", "vl-3f-lounge", "vl-3f-terrace", "x", 1.3, 3.7, 3.4, floor=3, swing=1, hinge=-1),
    ),
}


SPATIAL_TEMPLATES: tuple[dict[str, Any], ...] = (
    _TEMPLATE_STUDIO_45,
    _TEMPLATE_FLAT_88,
    _TEMPLATE_FLAT_108,
    _TEMPLATE_FLAT_142,
    _TEMPLATE_DUPLEX_165,
    _TEMPLATE_VILLA_260,
)

_TEMPLATE_BY_ID: dict[str, dict[str, Any]] = {t["id"]: t for t in SPATIAL_TEMPLATES}


def list_spatial_templates() -> list[dict[str, Any]]:
    """Return catalog metadata for all 6 residential floorplan templates."""
    out: list[dict[str, Any]] = []
    for tpl in SPATIAL_TEMPLATES:
        out.append({
            "id": tpl["id"],
            "name": tpl["name"],
            "category": tpl["category"],
            "category_label": tpl["category_label"],
            "layout_tag": tpl["layout_tag"],
            "area_sqm": tpl["area_sqm"],
            "floors_count": tpl["floors_count"],
            "room_count": len(tpl["rooms"]),
            "door_count": len(tpl["doors"]),
            "style": tpl["style"],
            "highlights": list(tpl["highlights"]),
        })
    return out


def get_spatial_template(template_id: str) -> dict[str, Any] | None:
    return _TEMPLATE_BY_ID.get(template_id)


def instantiate_template_plan(
    template_id: str,
    *,
    style_override: str | None = None,
) -> dict[str, Any]:
    """Build a complete, ready-to-save spatial plan dict (rooms, doors, budgets, pins) from a template."""
    tpl = _TEMPLATE_BY_ID.get(template_id) or _TEMPLATE_FLAT_108
    rooms_out: list[dict[str, Any]] = []
    for base in tpl["rooms"]:
        hf = _build_hard_finish_dict(base["hard_finish_preset"])
        catalog_items = _build_room_catalog_items(base.get("default_catalog", ()))
        concealed = [deepcopy(c) for c in base.get("default_concealed", ())]
        dp = base["default_pin"]
        pins = [{
            "id": dp["id"],
            "label": dp["label"],
            "category": dp["category"],
            "severity": dp["severity"],
            "x": round(base["x"] + dp["dx"], 2),
            "y": dp["y"],
            "z": round(base["z"] + dp["dz"], 2),
            "detail": dp["detail"],
        }]
        area = round(float(base["width"]) * float(base["depth"]), 1)
        budget = compute_room_budget_yuan(
            base["room_type"],
            area,
            hard_finish=hf,
            catalog_items=catalog_items,
        )
        rooms_out.append({
            "id": base["id"],
            "name": base["name"],
            "room_type": base["room_type"],
            "x": base["x"],
            "z": base["z"],
            "width": base["width"],
            "depth": base["depth"],
            "height": base["height"],
            "area_sqm": area,
            "floor_level": int(base.get("floor_level", 1)),
            "has_stairs": bool(base.get("has_stairs", False)),
            "phase": base["default_phase"],
            "progress_pct": base["default_progress"],
            "budget_estimate_yuan": budget,
            "material_note": base["material_note"],
            "color_hint": base["color_hint"],
            "hard_finish": hf,
            "catalog_items": catalog_items,
            "concealed_systems": concealed,
            "pins": pins,
        })

    return {
        "template_id": tpl["id"],
        "floors_count": int(tpl["floors_count"]),
        "total_area_sqm": float(tpl["area_sqm"]),
        "style": (style_override or "").strip() or tpl["style"],
        "rooms": rooms_out,
        "doors": [deepcopy(d) for d in tpl["doors"]],
        "demolished_walls": [],
    }

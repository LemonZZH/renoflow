"""3D Spatial Renovation Twin synthesis and persistence service."""
from __future__ import annotations

import re
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import models as m, schemas as s
from .catalog import get_catalog_item
from .spatial_validator import validate_spatial_plan

_AREA_NUM_RE = re.compile(r"(\d+(?:\.\d+)?)\s*(?:平米|平方米|平方|㎡|sqm|m2|m²)", re.IGNORECASE)
_BUDGET_WAN_RANGE_RE = re.compile(r"(\d+(?:\.\d+)?)\s*[-~至到]\s*(\d+(?:\.\d+)?)\s*万")
_BUDGET_WAN_RE = re.compile(r"(\d+(?:\.\d+)?)\s*万")
_BUDGET_YUAN_RE = re.compile(r"(\d+(?:\.\d+)?)\s*(?:元|rmb|cny|块)?", re.IGNORECASE)

# Typical residential renovation reference unit costs (CNY / sqm) by room type (fallback when no catalog BOM).
_ROOM_UNIT_BUDGET_YUAN: dict[str, int] = {
    "kitchen": 3100,   # 橱柜、台面、烟机止逆阀与水电专线
    "bathroom": 2950,  # 柔韧/刚性防水、闭水、门槛石与洁具五金
    "living": 1850,    # 柔光砖通铺、无主灯吊顶、墙面乳胶漆
    "bedroom": 1750,   # ENF 级实木地板、一门到顶衣柜、静音木门
    "study": 1650,     # 地板、榻榻米书桌一体柜与弱电点位
    "balcony": 1200,   # 系统封窗、洗烘柜体与防水地漏
}

# Pure hard-finish baseline unit costs (CNY / sqm) when catalog_items are itemized separately.
_HARD_FINISH_UNIT_YUAN: dict[str, int] = {
    "kitchen": 1850,
    "bathroom": 1850,
    "living": 1380,
    "bedroom": 1380,
    "study": 1180,
    "balcony": 980,
}

# Clean non-overlapping 6-room residential apartment blueprint centered around (0, 0) in meters.
# North row (z=-2.2, depth=3.6 -> z in [-4.0, -0.4]):
#   bedroom-master [-5.2, -1.0], bathroom-master [-1.0, 1.4], kitchen [1.4, 5.2]
# South row (z=1.6, depth=4.0 -> z in [-0.4, 3.6]):
#   study-guest [-5.2, -1.6], living-dining [-1.6, 5.2]
# Balcony (z=4.4, depth=1.6 -> z in [3.6, 5.2]):
#   balcony [-1.6, 5.2]
_BASE_ROOMS: tuple[dict[str, Any], ...] = (
    {
        "id": "living-dining",
        "name": "客厅/餐厅",
        "room_type": "living",
        "x": 1.8,
        "z": 1.6,
        "width": 6.8,
        "depth": 4.0,
        "height": 2.8,
        "base_area": 27.2,
        "default_phase": "mep",
        "default_progress": 45,
        "material_note": "750×1500 柔光砖通铺 · 环保乳胶漆 · 无主灯双眼皮吊顶",
        "color_hint": "#E8DFD3",
        "hard_finish_preset": "finish-warm-wood-cream",
        "default_catalog": (
            {"id": "item-living-sofa", "sku_id": "sofa-3seat", "quantity": 1, "x": 0.6, "z": 2.5, "rotation_y": 3.14},
            {"id": "item-living-armchair", "sku_id": "sofa-single", "quantity": 1, "x": -0.9, "z": 1.5, "rotation_y": 1.57},
            {"id": "item-living-coffee", "sku_id": "coffee-table-slate", "quantity": 1, "x": 0.6, "z": 1.45, "rotation_y": 0.0},
            {"id": "item-living-tvcab", "sku_id": "tv-cabinet-oak", "quantity": 1, "x": 0.6, "z": 0.0, "rotation_y": 0.0},
            {"id": "item-living-tv", "sku_id": "tv-65inch", "quantity": 1, "x": 0.6, "z": -0.12, "rotation_y": 0.0},
            {"id": "item-living-dining", "sku_id": "dining-table-oak", "quantity": 1, "x": 3.6, "z": 1.5, "rotation_y": 0.0},
            {"id": "item-living-chairs", "sku_id": "dining-chair-oak", "quantity": 4, "x": 3.6, "z": 0.85, "rotation_y": 0.0},
            {"id": "item-living-lamp", "sku_id": "floor-lamp-arc", "quantity": 1, "x": -0.9, "z": 2.8, "rotation_y": 0.0},
            {"id": "item-living-plant", "sku_id": "plant-fiddle", "quantity": 1, "x": 4.6, "z": 2.9, "rotation_y": 0.0},
        ),
        "default_concealed": (
            {
                "id": "cs-living-elec-main",
                "system_type": "electrical",
                "label": "客厅强弱电分管与屏蔽",
                "spec": "强弱电线管间距 ≥300mm，交叉处锡箔纸包覆屏蔽；全屋 2.5mm² 照明与 4mm² 空调专线分路",
                "status": "in_progress",
                "checkpoint_note": "水电验收须拍照留存全屋开槽与管线走向 VR/照片底档。",
            },
            {
                "id": "cs-living-elec-ceiling",
                "system_type": "electrical",
                "label": "无主灯吊顶预埋与电视穿线管",
                "spec": "磁吸轨道 24V 变压器预留检修口；电视墙暗埋 50mm PVC 穿线管直通电视柜",
                "status": "planned",
                "checkpoint_note": "封板前核对射灯开孔避开龙骨，确认双控回路通断正常。",
            },
        ),
        "default_pin": {
            "id": "pin-living-mep",
            "label": "客厅强弱电与吊顶验收",
            "category": "checkpoint",
            "severity": "info",
            "dx": -1.4,
            "y": 1.3,
            "dz": -0.4,
            "detail": "核对强弱电间距 ≥300mm、电视背景墙预埋管及无主灯预留电源位置。",
        },
    },
    {
        "id": "kitchen",
        "name": "厨房",
        "room_type": "kitchen",
        "x": 3.3,
        "z": -2.2,
        "width": 3.8,
        "depth": 3.6,
        "height": 2.8,
        "base_area": 13.7,
        "default_phase": "mep",
        "default_progress": 40,
        "material_note": "防滑哑光砖 · 岩板台面 · 定制地柜与烟机止逆阀",
        "color_hint": "#DCE4E8",
        "hard_finish_preset": "finish-wet-microcement",
        "default_catalog": (
            {"id": "item-kitchen-cab", "sku_id": "cab-kitchen-l", "quantity": 1, "x": 3.75, "z": -3.55, "rotation_y": 0.0},
            {"id": "item-kitchen-sink", "sku_id": "cab-kitchen-sink", "quantity": 1, "x": 4.65, "z": -2.1, "rotation_y": -1.57},
            {"id": "item-kitchen-stove", "sku_id": "gas-stove-set", "quantity": 1, "x": 3.55, "z": -3.55, "rotation_y": 0.0},
            {"id": "item-kitchen-dw", "sku_id": "dishwasher-builtin", "quantity": 1, "x": 4.65, "z": -1.15, "rotation_y": -1.57},
            {"id": "item-kitchen-fridge", "sku_id": "fridge-double", "quantity": 1, "x": 1.88, "z": -3.45, "rotation_y": 0.0},
        ),
        "default_concealed": (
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
        ),
        "default_pin": {
            "id": "pin-kitchen-cabinet",
            "label": "厨房水电点位与橱柜复尺",
            "category": "checkpoint",
            "severity": "info",
            "dx": 0.6,
            "y": 1.1,
            "dz": -0.5,
            "detail": "贴砖后安排橱柜二次复尺，确认净水器/洗碗机上下水与 4mm² 专线。",
        },
    },
    {
        "id": "bathroom-master",
        "name": "主卫",
        "room_type": "bathroom",
        "x": 0.2,
        "z": -2.2,
        "width": 2.4,
        "depth": 3.6,
        "height": 2.8,
        "base_area": 8.6,
        "default_phase": "waterproof",
        "default_progress": 55,
        "material_note": "地面柔韧型+墙面刚性防水（淋浴区 1.8m）· 门槛石止水墩",
        "color_hint": "#D5E5E2",
        "hard_finish_preset": "finish-wet-microcement",
        "default_catalog": (
            {"id": "item-bath-vanity", "sku_id": "cab-vanity", "quantity": 1, "x": -0.45, "z": -1.1, "rotation_y": 1.57},
            {"id": "item-bath-toilet", "sku_id": "smart-toilet", "quantity": 1, "x": 0.95, "z": -1.35, "rotation_y": -1.57},
            {"id": "item-bath-tub", "sku_id": "bathtub-set", "quantity": 1, "x": 0.2, "z": -3.45, "rotation_y": 0.0},
        ),
        "default_concealed": (
            {
                "id": "cs-bath-waterproof",
                "system_type": "waterproofing",
                "label": "1800mm 双层防水与 48h 闭水试验",
                "spec": "地面柔韧型+墙面刚性防水，淋浴区涂刷高度 ≥1800mm，门槛石下做湿区止水墩",
                "status": "in_progress",
                "checkpoint_note": "须满水闭水 48 小时并联合楼下业主确认顶面无渗水签字归档。",
            },
            {
                "id": "cs-bath-water",
                "system_type": "water_supply",
                "label": "卫浴左热右冷打压给水管",
                "spec": "花洒内丝弯头中心距 150mm 水平齐平出墙面，0.8MPa 打压验收无渗漏",
                "status": "verified",
                "checkpoint_note": "热水管全程套保温棉，冷热水管平行间距 ≥150mm。",
            },
            {
                "id": "cs-bath-drain",
                "system_type": "drainage",
                "label": "二次排水与深水封防臭排污",
                "spec": "沉箱找坡设二次排水口；台盆墙排下水与马桶 305mm 坑距复核准确",
                "status": "verified",
                "checkpoint_note": "所有排污管做通球及满水坡度放水测试，严防反味积水。",
            },
            {
                "id": "cs-bath-elec",
                "system_type": "electrical",
                "label": "卫浴防溅插座与等电位联结",
                "spec": "智能马桶、除雾镜柜、风暖浴霸独立配电并装防溅盒，局部等电位端子可靠接地",
                "status": "in_progress",
                "checkpoint_note": "严禁封死等电位检修盖板，镜柜插座避开给水管垂直下方。",
            },
        ),
        "default_pin": {
            "id": "pin-bath-waterproof",
            "label": "48h 闭水试验与防水节点",
            "category": "checkpoint",
            "severity": "warning",
            "dx": 0.0,
            "y": 1.0,
            "dz": 0.3,
            "detail": "须完成 48 小时闭水试验并联合楼下邻居检查无渗漏，管根与门槛石重点加强。",
        },
    },
    {
        "id": "bedroom-master",
        "name": "主卧",
        "room_type": "bedroom",
        "x": -3.1,
        "z": -2.2,
        "width": 4.2,
        "depth": 3.6,
        "height": 2.8,
        "base_area": 15.1,
        "default_phase": "carpentry",
        "default_progress": 60,
        "material_note": "ENF 级多层实木地板 · 一门到顶衣柜 · 静音磁吸木门",
        "color_hint": "#EFE5D8",
        "hard_finish_preset": "finish-warm-wood-cream",
        "default_catalog": (
            {"id": "item-bed-main", "sku_id": "bed-180", "quantity": 1, "x": -3.5, "z": -2.35, "rotation_y": 0.0},
            {"id": "item-bed-ns", "sku_id": "nightstand-oak", "quantity": 2, "x": -4.75, "z": -3.35, "rotation_y": 0.0},
            {"id": "item-bed-wardrobe", "sku_id": "cab-wardrobe-full", "quantity": 1, "x": -1.4, "z": -2.2, "rotation_y": -1.57},
            {"id": "item-bed-lamp", "sku_id": "floor-lamp-arc", "quantity": 1, "x": -4.7, "z": -1.0, "rotation_y": 0.0},
        ),
        "default_concealed": (
            {
                "id": "cs-master-elec",
                "system_type": "electrical",
                "label": "床头双控回路与衣柜灯带预埋",
                "spec": "1.8m 床两侧对称预留双控+USB-C 插座（距地 650mm），衣柜顶预埋 12V 感应灯电源",
                "status": "verified",
                "checkpoint_note": "避开床头软包宽度，确保插座外沿距床中心 ≥1.15m。",
            },
            {
                "id": "cs-master-cab",
                "system_type": "fixed_cabinetry",
                "label": "通顶定制衣柜垂平锁位",
                "spec": "衣柜靠墙阴角垂平找方误差 ≤3mm，顶部平顶收口无缝隙",
                "status": "in_progress",
                "checkpoint_note": "复核床头柜与衣柜门开启避让尺寸。",
            },
        ),
        "default_pin": {
            "id": "pin-master-wardrobe",
            "label": "衣柜收口与床头双控核对",
            "category": "material",
            "severity": "info",
            "dx": -0.8,
            "y": 1.2,
            "dz": -0.4,
            "detail": "确认床头两侧双控插座高度与衣柜门板避让床头柜宽度。",
        },
    },
    {
        "id": "study-guest",
        "name": "次卧/书房",
        "room_type": "study",
        "x": -3.4,
        "z": 1.6,
        "width": 3.6,
        "depth": 4.0,
        "height": 2.8,
        "base_area": 14.4,
        "default_phase": "carpentry",
        "default_progress": 55,
        "material_note": "原木色地板 · 榻榻米书桌一体定制柜 · 预留千兆网口",
        "color_hint": "#E6E1D6",
        "hard_finish_preset": "finish-nordic-oak",
        "default_catalog": (
            {"id": "item-study-desk", "sku_id": "study-desk", "quantity": 1, "x": -4.0, "z": 0.2, "rotation_y": 0.0},
            {"id": "item-study-chair", "sku_id": "ergo-chair", "quantity": 1, "x": -4.0, "z": 0.95, "rotation_y": 3.14},
            {"id": "item-study-bookcase", "sku_id": "cab-bookcase-full", "quantity": 1, "x": -2.0, "z": 1.6, "rotation_y": -1.57},
            {"id": "item-study-rocking", "sku_id": "rocking-chair", "quantity": 1, "x": -4.2, "z": 2.7, "rotation_y": 0.78},
            {"id": "item-study-plant", "sku_id": "plant-desk", "quantity": 1, "x": -4.55, "z": 0.05, "rotation_y": 0.0},
        ),
        "default_concealed": (
            {
                "id": "cs-study-elec",
                "system_type": "electrical",
                "label": "书桌强弱电与超六类千兆网口",
                "spec": "桌下预留 2 组五孔插座 + 超六类非屏蔽网线直通弱电箱，强弱电间距 ≥300mm",
                "status": "verified",
                "checkpoint_note": "弱电箱至书桌网线须经测线仪 8 芯全通验证。",
            },
            {
                "id": "cs-study-cab",
                "system_type": "fixed_cabinetry",
                "label": "通顶书柜与洗墙灯变压器检修位",
                "spec": "书柜顶板预留可拆卸变压器检修口，背板避开墙面原有暗盒",
                "status": "in_progress",
                "checkpoint_note": "油漆腻子完成后复核书柜洞口净宽与对角线偏差。",
            },
        ),
        "default_pin": {
            "id": "pin-study-network",
            "label": "书桌位插座与六类网线复核",
            "category": "checkpoint",
            "severity": "info",
            "dx": 0.4,
            "y": 1.1,
            "dz": 0.4,
            "detail": "复核书桌下方五孔插座及超六类网线直通弱电箱通断测试。",
        },
    },
    {
        "id": "balcony",
        "name": "生活阳台",
        "room_type": "balcony",
        "x": 1.8,
        "z": 4.4,
        "width": 6.8,
        "depth": 1.6,
        "height": 2.8,
        "base_area": 10.9,
        "default_phase": "finishing",
        "default_progress": 70,
        "material_note": "断桥铝系统封窗 · 洗衣烘干一体柜 · 阳台地漏防水",
        "color_hint": "#E3EAE5",
        "hard_finish_preset": "finish-wet-microcement",
        "hard_finish_unit_override": 980,
        "default_catalog": (
            {"id": "item-balcony-washer", "sku_id": "washer-tower", "quantity": 1, "x": -1.1, "z": 4.35, "rotation_y": 1.57},
            {"id": "item-balcony-plant", "sku_id": "plant-fiddle", "quantity": 1, "x": 4.6, "z": 4.4, "rotation_y": 0.0},
        ),
        "default_concealed": (
            {
                "id": "cs-balcony-water",
                "system_type": "water_supply",
                "label": "洗烘给水与独立检修角阀",
                "spec": "PPR 给水管入阳台做保温包裹，设洗衣机与小台盆双冷水角阀",
                "status": "verified",
                "checkpoint_note": "进水口避开洗烘机背板深度，便于日常开关检修。",
            },
            {
                "id": "cs-balcony-drain",
                "system_type": "drainage",
                "label": "洗衣机防溢双地漏与雨污分流",
                "spec": "独立接入污水立管并配防溢直排地漏，严禁混接雨水立管导致泡沫反溢",
                "status": "verified",
                "checkpoint_note": "倒水测试排水坡度 ≥1%，地漏芯畅通无建筑残渣。",
            },
            {
                "id": "cs-balcony-waterproof",
                "system_type": "waterproofing",
                "label": "阳台地面防水与封窗耐候密封",
                "spec": "洗烘区地面及墙根上翻 300mm 涂刷柔韧防水；封窗外框打足耐候硅酮密封胶",
                "status": "verified",
                "checkpoint_note": "雨天或淋水测试窗台与窗框周边无渗漏。",
            },
        ),
        "default_pin": {
            "id": "pin-balcony-window",
            "label": "封窗打胶与洗烘下水验收",
            "category": "checkpoint",
            "severity": "info",
            "dx": 1.5,
            "y": 1.2,
            "dz": 0.0,
            "detail": "检查断桥铝窗框外侧耐候密封胶、排水孔畅通及洗衣机专用防溢地漏。",
        },
    },
)

_ROOM_KEYWORDS: tuple[tuple[str, tuple[str, ...]], ...] = (
    ("bathroom-master", ("主卫", "卫生间", "洗手间", "淋浴", "防水", "闭水", "马桶", "浴室", "花洒", "门槛石")),
    ("kitchen", ("厨房", "橱柜", "岩板", "台面", "烟机", "灶具", "洗碗机", "水槽", "燃气")),
    ("balcony", ("阳台", "封窗", "窗户", "洗衣", "烘干", "晾衣")),
    ("bedroom-master", ("主卧", "衣柜", "卧室门", "床头", "木地板")),
    ("study-guest", ("次卧", "书房", "儿童房", "榻榻米", "书桌")),
    ("living-dining", ("客厅", "餐厅", "玄关", "吊顶", "电视", "沙发", "鞋柜", "乳胶漆", "通铺")),
)

_PHASE_KEYWORDS: tuple[tuple[s.SpatialPhase, tuple[str, ...]], ...] = (
    ("waterproof", ("防水", "闭水", "止水", "渗漏")),
    ("demolition", ("拆改", "拆除", "打拆", "砌墙")),
    ("mep", ("水电", "电路", "水路", "插座", "强弱电", "管线", "开槽")),
    ("carpentry", ("木工", "吊顶", "定制柜", "橱柜", "衣柜", "瓦工", "瓷砖", "贴砖", "岩板", "台面")),
    ("finishing", ("油漆", "乳胶漆", "木地板", "地板", "木门", "安装", "灯具", "封窗", "保洁", "收口")),
)


def _match_room_id(text: str, default: str = "living-dining") -> str:
    low = (text or "").lower()
    for room_id, keywords in _ROOM_KEYWORDS:
        if any(kw in low for kw in keywords):
            return room_id
    return default


def _infer_phase(text: str, fallback: s.SpatialPhase) -> s.SpatialPhase:
    low = (text or "").lower()
    for phase, keywords in _PHASE_KEYWORDS:
        if any(kw in low for kw in keywords):
            return phase
    return fallback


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
            "width_m": float(sku.get("width_m") or 0.6),
            "depth_m": float(sku.get("depth_m") or 0.6),
            "height_m": float(sku.get("height_m") or 0.8),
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


def _place_pin_coords(room: dict[str, Any], index: int) -> tuple[float, float, float]:
    """Deterministically distribute pins inside a room's footprint without overlapping center."""
    offsets = (
        (-0.26, -0.22),
        (0.26, -0.22),
        (-0.26, 0.24),
        (0.26, 0.24),
        (0.0, 0.28),
        (0.0, -0.28),
    )
    ox, oz = offsets[index % len(offsets)]
    px = round(room["x"] + room["width"] * ox, 2)
    pz = round(room["z"] + room["depth"] * oz, 2)
    py = round(1.25 + (index % 3) * 0.15, 2)
    return px, py, pz


def build_default_spatial_plan(
    db: Session,
    project: m.Project,
    *,
    include_draft_changes: bool = True,
) -> s.SpatialPlanOut:
    """Deterministically synthesize a 6-room 3D spatial twin enriched with catalog BOM, concealed systems, tasks, changes, and risks."""
    lead = db.get(m.Lead, project.lead_id) if project.lead_id else None
    runs = list(db.scalars(
        select(m.AnalysisRun)
        .where(
            m.AnalysisRun.project_id == project.id,
            m.AnalysisRun.status.in_(["approved", "completed"]),
        )
        .order_by(m.AnalysisRun.approved_at.desc(), m.AnalysisRun.created_at.desc())
    ).all())
    approved_runs = [r for r in runs if r.status == "approved"]
    active_runs = approved_runs or runs[:1]

    tasks = list(db.scalars(
        select(m.Task)
        .where(m.Task.project_id == project.id)
        .order_by(m.Task.created_at.asc())
    ).all())
    changes = list(db.scalars(
        select(m.ChangeRequest)
        .where(m.ChangeRequest.project_id == project.id)
        .order_by(m.ChangeRequest.created_at.asc())
    ).all())
    if not include_draft_changes:
        changes = [c for c in changes if c.status != "draft"]

    target_area, style, parsed_budget_yuan = _extract_area_style_and_budget(lead, active_runs)
    base_total = sum(r["base_area"] for r in _BASE_ROOMS)
    area_scale = target_area / base_total if base_total > 0 else 1.0

    # Pre-build per-room hard finish and catalog items so budget calibration aligns smoothly with customer budget
    room_hard_finishes: dict[str, dict[str, Any]] = {}
    room_catalogs: dict[str, list[dict[str, Any]]] = {}
    raw_hard_total = 0.0
    raw_catalog_total = 0.0
    for base in _BASE_ROOMS:
        rid = base["id"]
        hf = _build_hard_finish_dict(
            base["hard_finish_preset"],
            unit_override=base.get("hard_finish_unit_override"),
        )
        items = _build_room_catalog_items(base.get("default_catalog", ()))
        room_hard_finishes[rid] = hf
        room_catalogs[rid] = items
        room_area = round(base["base_area"] * area_scale, 1)
        raw_hard_total += room_area * float(hf["unit_price_per_sqm"])
        raw_catalog_total += sum(int(it["unit_price_yuan"]) * int(it["quantity"]) for it in items)

    hard_scale = 1.0
    if parsed_budget_yuan and raw_hard_total > 0:
        target_hard = parsed_budget_yuan - raw_catalog_total
        if target_hard > 0:
            hard_scale = max(0.65, min(1.85, target_hard / raw_hard_total))
        else:
            hard_scale = 0.65

    # Group tasks by matched room
    active_tasks = [t for t in tasks if t.status != "cancelled"]
    global_done_ratio: float | None = None
    if active_tasks:
        done_weight = sum(1.0 if t.status == "done" else (0.5 if t.status == "doing" else 0.15) for t in active_tasks)
        global_done_ratio = done_weight / len(active_tasks)

    room_tasks: dict[str, list[m.Task]] = {r["id"]: [] for r in _BASE_ROOMS}
    for task in active_tasks:
        rid = _match_room_id(task.title, default="living-dining")
        room_tasks[rid].append(task)

    room_changes: dict[str, list[m.ChangeRequest]] = {r["id"]: [] for r in _BASE_ROOMS}
    for ch in changes:
        if ch.status == "rejected":
            continue
        rid = _match_room_id(f"{ch.title} {ch.description}", default="kitchen")
        room_changes[rid].append(ch)

    room_risks: dict[str, list[dict[str, Any]]] = {r["id"]: [] for r in _BASE_ROOMS}
    for run in active_runs[:1]:
        for risk in (run.result_json or {}).get("risks") or []:
            if isinstance(risk, dict) and risk.get("description"):
                desc = str(risk["description"]).strip()
                rid = _match_room_id(desc, default="bathroom-master" if "防水" in desc else "living-dining")
                room_risks[rid].append(risk)

    rooms: list[s.SpatialRoom] = []
    for base in _BASE_ROOMS:
        rid = base["id"]
        matched_t = room_tasks[rid]
        phase: s.SpatialPhase = base["default_phase"]
        progress_pct: int = base["default_progress"]

        if matched_t:
            if all(t.status == "done" for t in matched_t):
                phase = "done"
                progress_pct = 100
            else:
                t_score = sum(100 if t.status == "done" else (55 if t.status == "doing" else 20) for t in matched_t)
                progress_pct = round(t_score / len(matched_t))
                in_flight = next((t for t in matched_t if t.status in {"doing", "todo"}), matched_t[0])
                phase = _infer_phase(in_flight.title, fallback=phase)
        elif global_done_ratio is not None:
            if all(t.status == "done" for t in active_tasks):
                phase = "done"
                progress_pct = 100
            else:
                progress_pct = max(15, min(95, round(base["default_progress"] * 0.5 + global_done_ratio * 100 * 0.5)))

        pins: list[s.SpatialPinIn] = []
        dp = base["default_pin"]
        pins.append(s.SpatialPinIn(
            id=dp["id"],
            label=dp["label"],
            category=dp["category"],
            severity="info" if phase == "done" else dp["severity"],
            x=round(base["x"] + dp["dx"], 2),
            y=dp["y"],
            z=round(base["z"] + dp["dz"], 2),
            detail=dp["detail"],
        ))

        pin_idx = 0
        for ch in room_changes[rid][:3]:
            px, py, pz = _place_pin_coords(base, pin_idx)
            pin_idx += 1
            sev: s.SpatialPinSeverity = (
                "critical"
                if ch.status == "awaiting_customer"
                else ("info" if ch.status == "confirmed" else "warning")
            )
            status_label = {
                "awaiting_customer": "待客户确认变更",
                "requested": "客户发起变更",
                "draft": "内部草拟变更",
                "confirmed": "已确认变更",
            }.get(ch.status, "项目变更")
            pins.append(s.SpatialPinIn(
                id=f"pin-chg-{ch.id[:8]}",
                label=f"{status_label}：{ch.title[:40]}",
                category="change",
                severity=sev,
                x=px,
                y=py,
                z=pz,
                detail=(ch.impact or ch.description or ch.title)[:500],
            ))

        for r_idx, risk in enumerate(room_risks[rid][:2]):
            px, py, pz = _place_pin_coords(base, pin_idx)
            pin_idx += 1
            raw_sev = str(risk.get("severity") or "medium").lower()
            sev = "critical" if raw_sev == "high" else ("warning" if raw_sev == "medium" else "info")
            desc = str(risk.get("description") or "").strip()
            pins.append(s.SpatialPinIn(
                id=f"pin-risk-{rid[:4]}-{r_idx + 1}",
                label=f"施工风险：{desc[:36]}",
                category="risk",
                severity=sev,
                x=px,
                y=py,
                z=pz,
                detail=desc[:500],
            ))

        for t_idx, task in enumerate([t for t in matched_t if t.status != "done"][:2]):
            px, py, pz = _place_pin_coords(base, pin_idx)
            pin_idx += 1
            pins.append(s.SpatialPinIn(
                id=f"pin-task-{task.id[:8]}-{t_idx}",
                label=f"待办：{task.title[:40]}",
                category="checkpoint",
                severity="warning" if task.status == "doing" else "info",
                x=px,
                y=py,
                z=pz,
                detail=f"负责人角色：{task.owner_role or '项目团队'} · 状态：{task.status}"
                + (f" · 截止：{task.due_date}" if task.due_date else ""),
            ))

        concealed_systems = [
            {
                **cs,
                "status": "verified" if phase == "done" else cs["status"],
            }
            for cs in base.get("default_concealed", ())
        ]

        room_area = round(base["base_area"] * area_scale, 1)
        hf = room_hard_finishes[rid]
        cat_items = room_catalogs[rid]
        budget_est = compute_room_budget_yuan(
            base["room_type"],
            room_area,
            hf,
            cat_items,
            scale=hard_scale,
        )

        rooms.append(s.SpatialRoom(
            id=rid,
            name=base["name"],
            room_type=base["room_type"],
            x=base["x"],
            z=base["z"],
            width=base["width"],
            depth=base["depth"],
            height=base["height"],
            area_sqm=room_area,
            phase=phase,
            progress_pct=progress_pct,
            budget_estimate_yuan=budget_est,
            material_note=base["material_note"],
            color_hint=base["color_hint"],
            pins=pins,
            hard_finish=hf,
            catalog_items=cat_items,
            concealed_systems=concealed_systems,
        ))

    total_area_sqm = round(sum(r.area_sqm for r in rooms), 1)
    validation = validate_spatial_plan({
        "rooms": [r.model_dump(mode="json") for r in rooms],
        "demolished_walls": [],
    })
    return s.SpatialPlanOut(
        project_id=project.id,
        version=1,
        source="auto_generated",
        unit="m",
        total_area_sqm=total_area_sqm,
        style=style,
        rooms=rooms,
        demolished_walls=[],
        schemes=[],
        summary=compute_spatial_summary(rooms),
        validation=validation,
    )


def _normalize_demolished_walls(raw: Any, room_ids: set[str]) -> list[str]:
    """Canonicalize demolished interior wall pair keys (`pair:<idA>|<idB>`) against existing rooms."""
    if not isinstance(raw, list):
        return []
    seen: set[str] = set()
    for entry in raw:
        if not isinstance(entry, str):
            continue
        cleaned = entry.strip()
        if cleaned.startswith("pair:"):
            cleaned = cleaned[5:]
        parts = [p.strip() for p in cleaned.split("|") if p.strip()]
        if len(parts) != 2 or parts[0] == parts[1]:
            continue
        if parts[0] not in room_ids or parts[1] not in room_ids:
            continue
        a, b = sorted(parts)
        seen.add(f"pair:{a}|{b}")
    return sorted(seen)


def _parse_schemes(raw: Any) -> list[s.SpatialDesignScheme]:
    if not isinstance(raw, list):
        return []
    out: list[s.SpatialDesignScheme] = []
    for item in raw[:8]:
        try:
            out.append(s.SpatialDesignScheme.model_validate(item))
        except Exception:
            continue
    return out


def get_project_spatial_plan(
    db: Session,
    project: m.Project,
    *,
    include_draft_changes: bool = True,
) -> s.SpatialPlanOut:
    """Return persisted custom spatial plan if present, otherwise synthesize a rich default layout."""
    stored = project.spatial_plan_json
    if isinstance(stored, dict) and stored.get("rooms"):
        rooms = [s.SpatialRoom.model_validate(r) for r in stored["rooms"]]
        room_ids = {r.id for r in rooms}
        demolished_walls = _normalize_demolished_walls(stored.get("demolished_walls"), room_ids)
        schemes = _parse_schemes(stored.get("schemes"))
        total_area = float(stored.get("total_area_sqm") or round(sum(r.area_sqm for r in rooms), 1))
        validation = validate_spatial_plan({
            "rooms": [r.model_dump(mode="json") for r in rooms],
            "demolished_walls": demolished_walls,
        })
        return s.SpatialPlanOut(
            project_id=project.id,
            version=int(stored.get("version") or 1),
            source="custom",
            unit=str(stored.get("unit") or "m"),
            total_area_sqm=round(total_area, 1),
            style=str(stored.get("style") or "现代原木简约"),
            rooms=rooms,
            demolished_walls=demolished_walls,
            schemes=schemes,
            summary=compute_spatial_summary(rooms),
            validation=validation,
        )
    return build_default_spatial_plan(db, project, include_draft_changes=include_draft_changes)


def save_project_spatial_plan(
    project: m.Project,
    body: s.SpatialPlanUpdate,
) -> s.SpatialPlanOut:
    """Persist staff-edited spatial plan onto project.spatial_plan_json and return normalized SpatialPlanOut."""
    prev = project.spatial_plan_json if isinstance(project.spatial_plan_json, dict) else {}
    prev_version = int(prev.get("version") or 0)
    next_version = body.version if body.version is not None else (prev_version + 1 if prev_version > 0 else 1)

    normalized_rooms: list[s.SpatialRoom] = []
    for room in body.rooms:
        if room.catalog_items:
            recomputed = compute_room_budget_yuan(
                room.room_type,
                room.area_sqm,
                room.hard_finish,
                room.catalog_items,
                scale=1.0,
            )
            normalized_rooms.append(room.model_copy(update={"budget_estimate_yuan": recomputed}))
        else:
            normalized_rooms.append(room)

    room_ids = {r.id for r in normalized_rooms}
    demolished_walls = _normalize_demolished_walls(body.demolished_walls, room_ids)
    schemes = (
        list(body.schemes)[:8]
        if body.schemes is not None
        else _parse_schemes(prev.get("schemes"))
    )
    total_area = (
        round(body.total_area_sqm, 1)
        if body.total_area_sqm is not None
        else round(sum(r.area_sqm for r in normalized_rooms), 1)
    )
    style = (body.style or "").strip() or str(prev.get("style") or "现代原木简约")
    summary = compute_spatial_summary(normalized_rooms)

    rooms_payload = [r.model_dump(mode="json") for r in normalized_rooms]
    payload = {
        "version": next_version,
        "unit": body.unit,
        "total_area_sqm": total_area,
        "style": style,
        "rooms": rooms_payload,
        "demolished_walls": demolished_walls,
        "schemes": [sc.model_dump(mode="json") for sc in schemes],
    }
    project.spatial_plan_json = payload
    validation = validate_spatial_plan({
        "rooms": rooms_payload,
        "demolished_walls": demolished_walls,
    })
    return s.SpatialPlanOut(
        project_id=project.id,
        version=next_version,
        source="custom",
        unit=body.unit,
        total_area_sqm=total_area,
        style=style,
        rooms=normalized_rooms,
        demolished_walls=demolished_walls,
        schemes=schemes,
        summary=summary,
        validation=validation,
    )

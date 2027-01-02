"""Default 6-room architectural blueprint (108㎡ 3BR with verified doors & zero obstruction),
room/phase keyword matchers, and unit-cost baselines.
"""
from __future__ import annotations

from typing import Any

from .. import schemas as s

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

# Architect-verified 108㎡ 3BR blueprint with real doors & zero door-clearance obstruction:
# North row (z=-2.2, depth=3.6 -> z in [-4.0, -0.4]):
#   bedroom-master [-5.4, -1.0] (w=4.4), bathroom-master [-1.0, 1.4] (w=2.4), kitchen [1.4, 5.2] (w=3.8)
# South row (z=1.6, depth=4.0 -> z in [-0.4, 3.6]):
#   study-guest [-5.4, -2.2] (w=3.2), living-dining [-2.2, 5.2] (w=7.4)
# Balcony (z=4.4, depth=1.6 -> z in [3.6, 5.2]):
#   balcony [-2.2, 5.2] (w=7.4)
_BASE_DOORS: tuple[dict[str, Any], ...] = (
    {"id": "d-108-entry", "kind": "entry", "label": "入户防盗门", "from_room_id": "living-dining", "to_room_id": "exterior", "wall_axis": "z", "x": 5.2, "z": 2.75, "width_m": 1.0, "floor_level": 1, "swing_dir": -1, "hinge_side": -1},
    {"id": "d-108-master", "kind": "hinged", "label": "主卧静音门", "from_room_id": "living-dining", "to_room_id": "bedroom-master", "wall_axis": "x", "x": -1.6, "z": -0.4, "width_m": 0.88, "floor_level": 1, "swing_dir": -1, "hinge_side": -1},
    {"id": "d-108-bath", "kind": "hinged", "label": "主卫平开门", "from_room_id": "living-dining", "to_room_id": "bathroom-master", "wall_axis": "x", "x": -0.45, "z": -0.4, "width_m": 0.78, "floor_level": 1, "swing_dir": -1, "hinge_side": -1},
    {"id": "d-108-kitchen", "kind": "sliding", "label": "厨房玻璃移门", "from_room_id": "living-dining", "to_room_id": "kitchen", "wall_axis": "x", "x": 3.55, "z": -0.4, "width_m": 1.4, "floor_level": 1, "swing_dir": -1, "hinge_side": -1},
    {"id": "d-108-study", "kind": "hinged", "label": "书房平开门", "from_room_id": "living-dining", "to_room_id": "study-guest", "wall_axis": "z", "x": -2.2, "z": 0.45, "width_m": 0.88, "floor_level": 1, "swing_dir": -1, "hinge_side": -1},
    {"id": "d-108-balcony", "kind": "sliding", "label": "阳台全景移门", "from_room_id": "living-dining", "to_room_id": "balcony", "wall_axis": "x", "x": 1.2, "z": 3.6, "width_m": 3.2, "floor_level": 1, "swing_dir": 1, "hinge_side": -1},
)

_BASE_ROOMS: tuple[dict[str, Any], ...] = (
    {
        "id": "living-dining",
        "name": "客厅/餐厅",
        "room_type": "living",
        "x": 1.5,
        "z": 1.6,
        "width": 7.4,
        "depth": 4.0,
        "height": 2.8,
        "base_area": 29.6,
        "default_phase": "mep",
        "default_progress": 45,
        "material_note": "750×1500 柔光砖通铺 · 环保乳胶漆 · 无主灯双眼皮吊顶",
        "color_hint": "#E8DFD3",
        "hard_finish_preset": "finish-warm-wood-cream",
        "default_catalog": (
            {"id": "item-living-tvcab", "sku_id": "tv-cabinet-oak", "quantity": 1, "x": 1.1, "z": -0.05, "rotation_y": 0.0, "width_m": 2.0},
            {"id": "item-living-tv", "sku_id": "tv-65inch", "quantity": 1, "x": 1.1, "z": -0.05, "rotation_y": 0.0},
            {"id": "item-living-sofa", "sku_id": "sofa-3seat", "quantity": 1, "x": 1.1, "z": 2.55, "rotation_y": 3.1416},
            {"id": "item-living-coffee", "sku_id": "coffee-table-slate", "quantity": 1, "x": 1.1, "z": 1.32, "rotation_y": 0.0},
            {"id": "item-living-armchair", "sku_id": "sofa-single", "quantity": 1, "x": -1.35, "z": 2.25, "rotation_y": 1.5708},
            {"id": "item-living-lamp", "sku_id": "floor-lamp-arc", "quantity": 1, "x": -1.65, "z": 3.0, "rotation_y": 0.0},
            {"id": "item-living-dining", "sku_id": "dining-table-oak", "quantity": 1, "x": 3.55, "z": 1.45, "rotation_y": 0.0},
            {"id": "item-living-chairs", "sku_id": "dining-chair-oak", "quantity": 4, "x": 3.55, "z": 0.82, "rotation_y": 0.0},
            {"id": "item-living-plant", "sku_id": "plant-fiddle", "quantity": 1, "x": 4.72, "z": 0.15, "rotation_y": 0.0},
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
            {"id": "item-kitchen-fridge", "sku_id": "fridge-double", "quantity": 1, "x": 1.98, "z": -3.52, "rotation_y": 0.0},
            {"id": "item-kitchen-stove", "sku_id": "gas-stove-set", "quantity": 1, "x": 3.0, "z": -3.58, "rotation_y": 0.0},
            {"id": "item-kitchen-cab", "sku_id": "cab-kitchen-l", "quantity": 1, "x": 4.3, "z": -3.58, "rotation_y": 0.0, "width_m": 1.5},
            {"id": "item-kitchen-sink", "sku_id": "cab-kitchen-sink", "quantity": 1, "x": 4.78, "z": -2.25, "rotation_y": -1.5708},
            {"id": "item-kitchen-dw", "sku_id": "dishwasher-builtin", "quantity": 1, "x": 4.78, "z": -1.25, "rotation_y": -1.5708},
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
        "default_progress": 35,
        "material_note": "1800mm 刚柔双层防水 · 48h 闭水试验 · 干湿分离",
        "color_hint": "#D9E2DF",
        "hard_finish_preset": "finish-wet-microcement",
        "default_catalog": (
            {"id": "item-bath-tub", "sku_id": "bathtub-set", "quantity": 1, "x": 0.2, "z": -3.45, "rotation_y": 0.0},
            {"id": "item-bath-vanity", "sku_id": "cab-vanity", "quantity": 1, "x": 1.02, "z": -1.85, "rotation_y": -1.5708, "width_m": 1.25},
            {"id": "item-bath-toilet", "sku_id": "smart-toilet", "quantity": 1, "x": -0.58, "z": -2.15, "rotation_y": 1.5708},
        ),
        "default_concealed": (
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
            {
                "id": "cs-bath-water",
                "system_type": "water_supply",
                "label": "花洒恒温冷热水管与马桶角阀",
                "spec": "PPR 管走顶左热右冷，花洒混水阀中心距 150mm 水平误差 ≤2mm",
                "status": "in_progress",
                "checkpoint_note": "0.8MPa 打压保压验收合格。",
            },
            {
                "id": "cs-bath-elec",
                "system_type": "electrical",
                "label": "智能马桶与浴霸防溅专线",
                "spec": "4mm² 浴霸专线 + 镜前灯 12V 电源 + 马桶旁防溅盒插座与局部等电位联结",
                "status": "planned",
                "checkpoint_note": "严禁取消卫生间局部等电位箱。",
            },
        ),
        "default_pin": {
            "id": "pin-bath-waterproof",
            "label": "主卫防水与闭水试验",
            "category": "checkpoint",
            "severity": "warning",
            "dx": 0.0,
            "y": 1.2,
            "dz": 0.2,
            "detail": "淋浴区防水刷至 1800mm，闭水 48 小时并通知楼下核查无渗漏。",
        },
    },
    {
        "id": "bedroom-master",
        "name": "主卧",
        "room_type": "bedroom",
        "x": -3.2,
        "z": -2.2,
        "width": 4.4,
        "depth": 3.6,
        "height": 2.8,
        "base_area": 15.8,
        "default_phase": "carpentry",
        "default_progress": 60,
        "material_note": "ENF 级浅橡木地板 · 一门到顶定制衣柜 · 静音木门",
        "color_hint": "#EAE2D6",
        "hard_finish_preset": "finish-nordic-oak",
        "default_catalog": (
            {"id": "item-bed-main", "sku_id": "bed-180", "quantity": 1, "x": -3.95, "z": -2.75, "rotation_y": 0.0},
            {"id": "item-bed-ns", "sku_id": "nightstand-oak", "quantity": 2, "x": -2.6, "z": -3.52, "rotation_y": 0.0},
            {"id": "item-bed-wardrobe", "sku_id": "cab-wardrobe-full", "quantity": 1, "x": -1.35, "z": -2.7, "rotation_y": -1.5708, "width_m": 1.8},
            {"id": "item-bed-lamp", "sku_id": "floor-lamp-arc", "quantity": 1, "x": -5.05, "z": -0.9, "rotation_y": 0.0},
        ),
        "default_concealed": (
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
        ),
        "default_pin": {
            "id": "pin-bed-wardrobe",
            "label": "主卧地板平整度与衣柜收口",
            "category": "checkpoint",
            "severity": "info",
            "dx": -0.6,
            "y": 1.2,
            "dz": 0.4,
            "detail": "确认地面自流平平整度 2m 靠尺 ≤3mm，一门到顶衣柜避开房门开启净区。",
        },
    },
    {
        "id": "study-guest",
        "name": "次卧/书房",
        "room_type": "study",
        "x": -3.8,
        "z": 1.6,
        "width": 3.2,
        "depth": 4.0,
        "height": 2.8,
        "base_area": 12.8,
        "default_phase": "carpentry",
        "default_progress": 55,
        "material_note": "橡木实木地板 · 书桌弱电双网口 · 通顶书柜靠西墙避门",
        "color_hint": "#E6E1D9",
        "hard_finish_preset": "finish-nordic-oak",
        "default_catalog": (
            {"id": "item-study-bookcase", "sku_id": "cab-bookcase-full", "quantity": 1, "x": -5.15, "z": 1.65, "rotation_y": 1.5708, "width_m": 1.9},
            {"id": "item-study-desk", "sku_id": "study-desk", "quantity": 1, "x": -4.05, "z": 0.05, "rotation_y": 0.0},
            {"id": "item-study-chair", "sku_id": "ergo-chair", "quantity": 1, "x": -4.05, "z": 0.95, "rotation_y": 3.1416},
            {"id": "item-study-plant", "sku_id": "plant-desk", "quantity": 1, "x": -4.45, "z": 0.05, "rotation_y": 0.0},
            {"id": "item-study-armchair", "sku_id": "sofa-single", "quantity": 1, "x": -3.15, "z": 2.75, "rotation_y": -2.4},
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
                "label": "通顶书柜避门安装与洗墙灯检修位",
                "spec": "书柜靠西实墙安装，东侧房门开启 90° 净区零遮挡；顶板预留变压器检修口",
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
        "x": 1.5,
        "z": 4.4,
        "width": 7.4,
        "depth": 1.6,
        "height": 2.8,
        "base_area": 11.8,
        "default_phase": "finishing",
        "default_progress": 70,
        "material_note": "断桥铝系统封窗 · 洗衣烘干一体柜 · 阳台地漏防水",
        "color_hint": "#E3EAE5",
        "hard_finish_preset": "finish-wet-microcement",
        "hard_finish_unit_override": 980,
        "default_catalog": (
            {"id": "item-balcony-washer", "sku_id": "washer-tower", "quantity": 1, "x": -1.72, "z": 4.35, "rotation_y": 1.5708},
            {"id": "item-balcony-plant", "sku_id": "plant-fiddle", "quantity": 1, "x": 4.65, "z": 4.4, "rotation_y": 0.0},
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

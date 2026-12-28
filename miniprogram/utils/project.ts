import {
  assetDownloadUrl,
  catalogCategoryLabel,
  concealedStatusClass,
  concealedStatusLabel,
  concealedTypeLabel,
  inspectionPassClass,
  inspectionPassLabel,
  phaseLabel,
  pinCategoryLabel,
  renderImageUrl,
  renderSourceLabel,
  renderStatusClass,
  renderStatusLabel,
  statusBadgeClass,
  statusLabel,
  type ConcealedSystem,
  type ProjectDetail,
  type RoomCatalogItem,
  type RoomHardFinish,
  type RoomRender,
  type ServicePackage,
  type SiteInspection,
  type SpatialPin,
  type SpatialPlan,
  type SpatialRoom,
} from "./api";

export function formatYuan(amount?: number | null): string {
  if (typeof amount !== "number" || !Number.isFinite(amount) || amount <= 0) {
    return "";
  }
  if (amount >= 10000) {
    const wan = (Math.round(amount / 1000) / 10).toFixed(1).replace(/\.0$/, "");
    return `¥${wan}万`;
  }
  return `¥${Math.round(amount).toLocaleString("en-US")}`;
}

export function formatDateTime(iso?: string | null): string {
  if (!iso || typeof iso !== "string") return "";
  const cleaned = iso.trim();
  const match = cleaned.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T\s](\d{2}):(\d{2}))?/);
  if (match) {
    const [, , m, d, hh, mm] = match;
    return hh && mm ? `${m}-${d} ${hh}:${mm}` : `${m}-${d}`;
  }
  return cleaned.slice(0, 16);
}

export function projectSummary(detail: ProjectDetail, today = new Date()) {
  const date = [
    today.getFullYear(),
    String(today.getMonth() + 1).padStart(2, "0"),
    String(today.getDate()).padStart(2, "0"),
  ].join("-");
  const active = detail.tasks.filter((t) => t.status !== "cancelled");
  const done = active.filter((t) => t.status === "done").length;
  const remaining = active.filter((t) => t.status !== "done");
  const dueToday = remaining.filter((t) => t.due_date === date);
  return {
    done,
    total: active.length,
    percent: active.length ? Math.round((done / active.length) * 100) : 0,
    remaining: remaining.length,
    waiting: detail.changes.filter((c) => c.status === "awaiting_customer")
      .length,
    reports: detail.updates.filter((u) => u.status === "published").length,
    status: statusLabel(detail.project.status),
    statusClass: statusBadgeClass(detail.project.status),
    taskHeading: dueToday.length ? "今日待办" : "接下来待办",
    nextTasks: (dueToday.length ? dueToday : remaining)
      .slice(0, 3)
      .map((t) => ({
        ...t,
        label: statusLabel(t.status),
        badgeClass: statusBadgeClass(t.status),
      })),
  };
}

export type ProjectSummary = ReturnType<typeof projectSummary>;

export type JourneyStep = {
  key: string;
  label: string;
  state: "done" | "active" | "pending";
  mark: string;
};

const STAGE_DEFS = [
  { key: "intake", label: "需求提交" },
  { key: "planning", label: "方案核对" },
  { key: "delivery", label: "施工交付" },
  { key: "acceptance", label: "竣工验收" },
];

export function renovationSteps(
  detail: ProjectDetail | null,
  intakeCount = 0,
): JourneyStep[] {
  let activeIndex = 0;
  let allDone = false;

  if (!detail) {
    activeIndex = intakeCount > 0 ? 1 : 0;
  } else {
    const activeTasks = detail.tasks.filter((t) => t.status !== "cancelled");
    const doneTasks = activeTasks.filter((t) => t.status === "done").length;
    const hasStarted =
      doneTasks > 0 ||
      activeTasks.some((t) => t.status === "doing") ||
      ["active", "in_progress", "construction"].includes(detail.project.status);

    if (
      detail.project.status === "delivered" ||
      detail.project.status === "completed"
    ) {
      activeIndex = 3;
      allDone = true;
    } else if (activeTasks.length > 0 && doneTasks === activeTasks.length) {
      activeIndex = 3;
    } else if (hasStarted) {
      activeIndex = 2;
    } else {
      activeIndex = 1;
    }
  }

  return STAGE_DEFS.map((stage, idx) => {
    const state: "done" | "active" | "pending" =
      allDone || idx < activeIndex
        ? "done"
        : idx === activeIndex
          ? "active"
          : "pending";
    return {
      key: stage.key,
      label: stage.label,
      state,
      mark: state === "done" ? "✓" : String(idx + 1),
    };
  });
}

function inferRoomTarget(text: string): string {
  if (/厨|橱|烟机|灶/.test(text)) return "kitchen";
  if (/卫|浴|防水|花洒|马桶/.test(text)) return "bathroom";
  if (/主卧|衣柜/.test(text)) return "master_bedroom";
  if (/次卧|书房|儿童/.test(text)) return "study";
  if (/阳|封窗|洗衣/.test(text)) return "balcony";
  return "living";
}

function phaseForProgress(pct: number): SpatialRoom["phase"] {
  if (pct >= 100) return "done";
  if (pct >= 75) return "finishing";
  if (pct >= 55) return "carpentry";
  if (pct >= 35) return "waterproof";
  if (pct >= 15) return "mep";
  return "demolition";
}

export function synthesizeSpatialPlan(detail: ProjectDetail): SpatialPlan {
  const summary = projectSummary(detail);
  const basePct = summary.percent;
  const mepDone = basePct >= 35;
  const wpDone = basePct >= 55;

  const baseRooms: SpatialRoom[] = [
    {
      id: "living",
      name: "客厅 / 餐厅",
      room_type: "living",
      x: 0,
      z: 0,
      width: 5.4,
      depth: 4.8,
      height: 2.8,
      area_sqm: 28,
      phase: phaseForProgress(Math.min(100, basePct + 12)),
      progress_pct: Math.min(100, Math.max(15, basePct + 12)),
      budget_estimate_yuan: 68500,
      material_note: "暖灰柔光砖通铺 · 无主灯磁吸轨道预埋",
      hard_finish: {
        preset_name: "现代原木奶油套装",
        floor_material: "750×1500 暖灰柔光砖通铺",
        wall_finish: "蛋壳光奶油白净味乳胶漆",
        ceiling_type: "双眼皮边吊 + 嵌入式磁吸轨道灯槽",
        style_palette: "奶油原木 · 暖砂灰",
      },
      catalog_items: [
        {
          id: "cat-living-1",
          sku_id: "sofa-3seat",
          name: "三人布艺沙发",
          category: "furniture",
          variant: "米白防猫抓雪尼尔 · 2.4m",
          quantity: 1,
          unit_price_yuan: 6800,
          width_m: 2.4,
          depth_m: 0.95,
          height_m: 0.82,
        },
        {
          id: "cat-living-2",
          sku_id: "rocking-chair",
          name: "实木布艺摇椅",
          category: "furniture",
          variant: "白橡木 + 暖杏亚麻",
          quantity: 1,
          unit_price_yuan: 1980,
        },
        {
          id: "cat-living-3",
          sku_id: "plant-fiddle",
          name: "琴叶榕大型绿植",
          category: "furniture",
          variant: "含手工粗陶花盆 · 高 1.6m",
          quantity: 1,
          unit_price_yuan: 480,
        },
      ],
      concealed_systems: [
        {
          id: "con-living-1",
          system_type: "electrical",
          label: "强弱电分槽与防干扰屏蔽",
          spec: "强弱电间距 ≥300mm，交叉处锡箔纸全包屏蔽",
          status: mepDone ? "verified" : "in_progress",
          checkpoint_note: "无主灯磁吸轨道变压器检修口预留于窗帘盒侧",
        },
        {
          id: "con-living-2",
          system_type: "electrical",
          label: "中央空调 / 新风管线预埋",
          spec: "冷凝水坡度 ≥1%，保压测试合格",
          status: mepDone ? "verified" : "planned",
          checkpoint_note: "出风口避开吊顶主灯带",
        },
      ],
      pins: [
        {
          id: "pin-living-1",
          label: "客餐厅吊顶与灯位复核",
          category: "checkpoint",
          severity: "info",
          x: 2.4,
          y: 2.6,
          z: 2.0,
          detail: "确认无主灯线性灯槽尺寸及空调风口位置。",
        },
      ],
    },
    {
      id: "kitchen",
      name: "厨房",
      room_type: "kitchen",
      x: 5.4,
      z: 0,
      width: 3.2,
      depth: 3.0,
      height: 2.6,
      area_sqm: 9.5,
      phase: phaseForProgress(Math.min(100, basePct + 5)),
      progress_pct: Math.min(100, Math.max(20, basePct + 5)),
      budget_estimate_yuan: 46200,
      material_note: "哑光墙砖 · 定制 L 型石英石台面预留",
      hard_finish: {
        preset_name: "厨卫微水泥耐污套装",
        floor_material: "防滑哑光柔抛砖",
        wall_finish: "易清洁防油污哑光墙砖",
        ceiling_type: "抗油污蜂窝铝扣板集成吊顶",
        style_palette: "暖灰微水泥 · 哑光白",
      },
      catalog_items: [
        {
          id: "cat-kitchen-1",
          sku_id: "fridge-double",
          name: "双开门零嵌冰箱",
          category: "appliance",
          variant: "600mm 超薄零嵌 · 底部散热",
          quantity: 1,
          unit_price_yuan: 7999,
          width_m: 0.91,
          depth_m: 0.6,
          height_m: 1.9,
        },
        {
          id: "cat-kitchen-2",
          sku_id: "cab-kitchen-l",
          name: "L 型厨房地柜 + 吊柜",
          category: "fixed_cabinetry",
          variant: "ENF 级多层板 + 20mm 石英石台面",
          quantity: 1,
          unit_price_yuan: 16800,
        },
      ],
      concealed_systems: [
        {
          id: "con-kitchen-1",
          system_type: "gas",
          label: "天然气管道规范明装",
          spec: "严禁暗埋封死，球阀与燃气表留足检修空间",
          status: mepDone ? "verified" : "in_progress",
          checkpoint_note: "符合燃气公司验收红线，燃气报警器电位已预留",
        },
        {
          id: "con-kitchen-2",
          system_type: "electrical",
          label: "厨房 4mm² 独立大功率专线",
          spec: "烤箱、洗碗机与零嵌冰箱分路独立漏保",
          status: mepDone ? "verified" : "in_progress",
          checkpoint_note: "台面预留带开关五孔防溅插座",
        },
        {
          id: "con-kitchen-3",
          system_type: "fixed_cabinetry",
          label: "L 型橱柜与冰箱位复尺锁位",
          spec: "冰箱两侧预留 4mm 散热缝，顶部预留 8mm",
          status: wpDone ? "verified" : "planned",
          checkpoint_note: "贴砖完成后二次精确复尺下单",
        },
      ],
      pins: [
        {
          id: "pin-kitchen-1",
          label: "水电点位与嵌入式家电复尺",
          category: "checkpoint",
          severity: "info",
          x: 6.4,
          y: 1.2,
          z: 1.4,
          detail: "核对洗碗机、净水器插座及烟道止逆阀安装位置。",
        },
      ],
    },
    {
      id: "bathroom",
      name: "主卫",
      room_type: "bathroom",
      x: 5.4,
      z: 3.0,
      width: 2.6,
      depth: 2.4,
      height: 2.6,
      area_sqm: 6.2,
      phase: basePct >= 80 ? "finishing" : "waterproof",
      progress_pct: Math.min(100, Math.max(30, basePct)),
      budget_estimate_yuan: 31800,
      material_note: "干湿分离防滑地砖 · 墙刚地柔防水涂刷",
      hard_finish: {
        preset_name: "厨卫微水泥防水套装",
        floor_material: "R11 级防滑微水泥质感地砖",
        wall_finish: "通体防潮墙砖密缝铺贴",
        ceiling_type: "防潮石膏板 / 蜂窝大板 + 暖风浴霸",
        style_palette: "温润浅砂 · 枪灰五金",
      },
      catalog_items: [
        {
          id: "cat-bath-1",
          sku_id: "smart-toilet",
          name: "智能一体马桶",
          category: "appliance",
          variant: "无水压限制 · 离座自动冲水",
          quantity: 1,
          unit_price_yuan: 4299,
        },
        {
          id: "cat-bath-2",
          sku_id: "cab-vanity",
          name: "浴室悬浮镜柜台盆",
          category: "fixed_cabinetry",
          variant: "1.0m 岩板一体盆 + 除雾美妆镜柜",
          quantity: 1,
          unit_price_yuan: 3800,
        },
      ],
      concealed_systems: [
        {
          id: "con-bath-1",
          system_type: "waterproofing",
          label: "墙刚地柔防水与 48h 闭水试验",
          spec: "淋浴区墙面刷高 ≥1800mm，地面上翻 300mm，闭水 48 小时无渗漏",
          status: wpDone ? "verified" : "in_progress",
          checkpoint_note: "门槛石湿区侧同步做止水坎",
        },
        {
          id: "con-bath-2",
          system_type: "water_supply",
          label: "PPR 给水管道打压验收",
          spec: "左热右冷间距 150mm，0.8MPa 保压 30 分钟压降 ≤0.05MPa",
          status: mepDone ? "verified" : "in_progress",
          checkpoint_note: "花洒出水口水平误差 ≤2mm",
        },
        {
          id: "con-bath-3",
          system_type: "drainage",
          label: "卫生间二次排水与存水弯",
          spec: "沉箱最低点设置二次排水地漏，有效防臭防积水",
          status: mepDone ? "verified" : "planned",
          checkpoint_note: "回填前拍照留档管位尺寸",
        },
      ],
      pins: [
        {
          id: "pin-bath-1",
          label: "48 小时闭水试验验收",
          category: "checkpoint",
          severity: basePct < 55 ? "warning" : "info",
          x: 6.2,
          y: 0.4,
          z: 3.8,
          detail: "闭水深度不少于 20mm，需楼下与业主共同签字确认。",
        },
      ],
    },
    {
      id: "master_bedroom",
      name: "主卧",
      room_type: "bedroom",
      x: 0,
      z: 4.8,
      width: 4.2,
      depth: 3.8,
      height: 2.8,
      area_sqm: 16.5,
      phase: phaseForProgress(Math.min(100, basePct + 8)),
      progress_pct: Math.min(100, Math.max(10, basePct + 8)),
      budget_estimate_yuan: 44600,
      material_note: "原木三层实木复合地板 · 暖白蛋壳光乳胶漆",
      hard_finish: {
        preset_name: "北欧橡木温暖套装",
        floor_material: "原木色三层实木复合地板人字拼",
        wall_finish: "暖白低 VOC 蛋壳光乳胶漆",
        ceiling_type: "极简石膏线 + 隐藏式电动窗帘盒",
        style_palette: "温润橡木 · 暖羊绒白",
      },
      catalog_items: [
        {
          id: "cat-bed-1",
          sku_id: "bed-180",
          name: "1.8m 双人主床",
          category: "furniture",
          variant: "北美白橡木 + 软包靠背",
          quantity: 1,
          unit_price_yuan: 5600,
        },
        {
          id: "cat-bed-2",
          sku_id: "cab-wardrobe-full",
          name: "主卧通顶定制衣柜",
          category: "fixed_cabinetry",
          variant: "一门到顶免拉手 · 3.2m 宽",
          quantity: 1,
          unit_price_yuan: 14500,
        },
      ],
      concealed_systems: [
        {
          id: "con-bed-1",
          system_type: "electrical",
          label: "床头双控开关与窗帘电机电位",
          spec: "双控回路距地 700mm，窗帘盒内预留 10A 三孔插座",
          status: mepDone ? "verified" : "in_progress",
          checkpoint_note: "与 1.8m 床宽及床头柜尺寸匹配核对",
        },
        {
          id: "con-bed-2",
          system_type: "fixed_cabinetry",
          label: "通顶衣柜墙面垂平找直",
          spec: "靠柜墙面垂平误差 ≤3mm，避免收口缝隙过大",
          status: wpDone ? "verified" : "planned",
          checkpoint_note: "地面找平同步复核地板完成面标高",
        },
      ],
      pins: [
        {
          id: "pin-master-1",
          label: "定制衣柜收口与基层找平",
          category: "material",
          severity: "info",
          x: 2.0,
          y: 1.5,
          z: 6.2,
          detail: "衣柜侧板垂直度误差控制在 3mm 以内。",
        },
      ],
    },
    {
      id: "study",
      name: "次卧 / 书房",
      room_type: "study",
      x: 4.2,
      z: 5.4,
      width: 3.4,
      depth: 3.2,
      height: 2.8,
      area_sqm: 11.8,
      phase: phaseForProgress(Math.max(0, basePct - 5)),
      progress_pct: Math.max(0, Math.min(100, basePct)),
      budget_estimate_yuan: 25400,
      material_note: "环保净味墙漆 · 预留双网口与书桌灯光回路",
      hard_finish: {
        preset_name: "北欧橡木温暖套装",
        floor_material: "原木色三层实木复合地板",
        wall_finish: "净味哑光浅杏墙漆",
        ceiling_type: "简洁平顶 + 防眩射灯",
        style_palette: "浅杏原木 · 静谧阅读",
      },
      catalog_items: [
        {
          id: "cat-study-1",
          sku_id: "study-desk",
          name: "实木书桌",
          category: "furniture",
          variant: "1.6m 白橡木长桌",
          quantity: 1,
          unit_price_yuan: 2800,
        },
        {
          id: "cat-study-2",
          sku_id: "cab-bookcase-full",
          name: "书房通顶书柜",
          category: "fixed_cabinetry",
          variant: "半开放展示 + 长虹玻璃门",
          quantity: 1,
          unit_price_yuan: 8600,
        },
      ],
      concealed_systems: [
        {
          id: "con-study-1",
          system_type: "electrical",
          label: "超六类双网口与办公独立插座",
          spec: "书桌下方预留双六类网口及多联五孔面板",
          status: mepDone ? "verified" : "planned",
          checkpoint_note: "弱电箱直连测试通断正常",
        },
      ],
      pins: [],
    },
    {
      id: "balcony",
      name: "生活阳台",
      room_type: "balcony",
      x: 0,
      z: 8.6,
      width: 5.4,
      depth: 1.6,
      height: 2.8,
      area_sqm: 8.5,
      phase: phaseForProgress(Math.min(100, basePct + 18)),
      progress_pct: Math.min(100, Math.max(25, basePct + 18)),
      budget_estimate_yuan: 21500,
      material_note: "系统断桥铝封窗 · 洗烘一体机水电位",
      hard_finish: {
        preset_name: "现代原木奶油套装",
        floor_material: "客厅同款暖灰柔光砖通铺延伸",
        wall_finish: "耐晒外墙防水涂料",
        ceiling_type: "铝蜂窝吊顶 + 隐藏式电动晾衣架槽",
        style_palette: "阳光暖砂 · 明亮通透",
      },
      catalog_items: [
        {
          id: "cat-balcony-1",
          sku_id: "washer-tower",
          name: "滚筒洗烘一体塔",
          category: "appliance",
          variant: "10kg 洗 + 10kg 热泵烘 · 嵌入阳台柜",
          quantity: 1,
          unit_price_yuan: 8999,
        },
      ],
      concealed_systems: [
        {
          id: "con-balcony-1",
          system_type: "drainage",
          label: "洗衣机专用双地漏排水",
          spec: "独立防返水排水口 + 备用地面地漏",
          status: mepDone ? "verified" : "in_progress",
          checkpoint_note: "接入生活污水管，严禁误接雨水管",
        },
        {
          id: "con-balcony-2",
          system_type: "waterproofing",
          label: "阳台地面防水与窗框密封",
          spec: "阳台区做地面防水上翻 300mm，外窗结构胶满打",
          status: wpDone ? "verified" : "in_progress",
          checkpoint_note: "淋水复验窗角无渗水",
        },
      ],
      pins: [
        {
          id: "pin-balcony-1",
          label: "封窗密封胶与排水坡度检查",
          category: "checkpoint",
          severity: "info",
          x: 2.6,
          y: 1.4,
          z: 9.2,
          detail: "重点检查窗框外沿结构胶及地漏排水通畅性。",
        },
      ],
    },
  ];

  // Attach real change requests onto corresponding room tiles
  const byId = new Map(baseRooms.map((r) => [r.id, r]));
  detail.changes.forEach((change, idx) => {
    const targetId = inferRoomTarget(`${change.title} ${change.description}`);
    const room = byId.get(targetId) || baseRooms[0];
    room.pins.unshift({
      id: `chg-${change.id || idx}`,
      label: change.title,
      category: "change",
      severity: change.status === "awaiting_customer" ? "warning" : "info",
      x: room.x + room.width / 2,
      y: 1.2,
      z: room.z + room.depth / 2,
      detail:
        change.impact ||
        change.description ||
        `当前状态：${statusLabel(change.status)}`,
    });
  });

  const totalBudget = baseRooms.reduce(
    (sum, r) => sum + (r.budget_estimate_yuan || 0),
    0,
  );
  const allConcealed = baseRooms.reduce<ConcealedSystem[]>(
    (acc, r) => acc.concat(r.concealed_systems || []),
    [],
  );

  return {
    project_id: detail.project.id,
    version: 1,
    source: "fallback",
    unit: "m",
    total_area_sqm: 80.5,
    style: "温暖原木现代",
    rooms: baseRooms,
    summary: {
      room_count: baseRooms.length,
      avg_progress_pct: basePct,
      estimated_budget_yuan: totalBudget,
      concealed_verified_count: allConcealed.filter((c) => c.status === "verified")
        .length,
      concealed_total_count: allConcealed.length,
    },
  };
}

export type DecoratedPin = SpatialPin & {
  categoryLabel: string;
  severityClass: "info" | "warning" | "critical";
};

export type HardFinishRow = {
  key: string;
  label: string;
  value: string;
};

export type DecoratedCatalogItem = RoomCatalogItem & {
  categoryLabel: string;
  quantityText: string;
  priceLabel: string;
  dimensionText: string;
};

export type DecoratedConcealedSystem = ConcealedSystem & {
  typeLabel: string;
  statusLabel: string;
  statusClass: string;
};

export type DecoratedRoom = SpatialRoom & {
  phaseLabel: string;
  toneClass: "tone-done" | "tone-active" | "tone-pending";
  spanClass: "span-wide" | "span-normal" | "span-compact";
  budgetLabel: string;
  dimensionMmText: string;
  floorWasteEstimateLabel: string;
  pinCount: number;
  pinBadgeText: string;
  pinBadgeClass: "" | "warn" | "critical";
  decoratedPins: DecoratedPin[];
  hardFinishPreset: string;
  hardFinishRows: HardFinishRow[];
  decoratedCatalogItems: DecoratedCatalogItem[];
  catalogCount: number;
  catalogTotalLabel: string;
  decoratedConcealed: DecoratedConcealedSystem[];
  concealedCount: number;
  concealedVerifiedCount: number;
  concealedIssueCount: number;
};

function roomSpanClass(
  roomType: string,
): "span-wide" | "span-normal" | "span-compact" {
  if (roomType === "living" || roomType === "bedroom") return "span-wide";
  if (roomType === "bathroom" || roomType === "balcony") return "span-compact";
  return "span-normal";
}

function buildHardFinishRows(hf?: RoomHardFinish | null): HardFinishRow[] {
  if (!hf || typeof hf !== "object") return [];
  const rows: HardFinishRow[] = [];
  if (hf.floor_material) {
    rows.push({ key: "floor", label: "地面材质", value: hf.floor_material });
  }
  if (hf.wall_finish) {
    rows.push({ key: "wall", label: "墙面工艺", value: hf.wall_finish });
  }
  if (hf.ceiling_type) {
    rows.push({ key: "ceiling", label: "吊顶方案", value: hf.ceiling_type });
  }
  if (hf.style_palette) {
    rows.push({ key: "palette", label: "色彩基调", value: hf.style_palette });
  }
  return rows;
}

export function decorateSpatialPlan(plan: SpatialPlan) {
  let totalBudgetYuan = 0;
  let totalConcealed = 0;
  let verifiedConcealed = 0;
  let issueConcealed = 0;

  const flatRooms: DecoratedRoom[] = (plan.rooms || []).map((room) => {
    const pct = Math.max(0, Math.min(100, Math.round(room.progress_pct || 0)));
    const isDone = room.phase === "done" || pct >= 100;
    const toneClass: DecoratedRoom["toneClass"] = isDone
      ? "tone-done"
      : pct > 0
        ? "tone-active"
        : "tone-pending";

    const decoratedPins: DecoratedPin[] = (room.pins || []).map((pin) => {
      const sev =
        pin.severity === "critical"
          ? "critical"
          : pin.severity === "warning"
            ? "warning"
            : "info";
      return {
        ...pin,
        categoryLabel: pinCategoryLabel(pin.category),
        severityClass: sev,
      };
    });

    const rawCatalog = Array.isArray(room.catalog_items)
      ? room.catalog_items
      : [];
    let catalogSum = 0;
    const decoratedCatalogItems: DecoratedCatalogItem[] = rawCatalog.map(
      (item, idx) => {
        const qty =
          typeof item.quantity === "number" && item.quantity > 0
            ? item.quantity
            : 1;
        const unitPrice =
          typeof item.unit_price_yuan === "number" && item.unit_price_yuan > 0
            ? item.unit_price_yuan
            : 0;
        catalogSum += unitPrice * qty;
        const dims =
          item.width_m && item.depth_m
            ? `${item.width_m}×${item.depth_m}${item.height_m ? `×${item.height_m}` : ""}m`
            : "";
        return {
          ...item,
          id: item.id || `${room.id}-cat-${idx}`,
          categoryLabel: catalogCategoryLabel(item.category),
          quantityText: qty > 1 ? `×${qty}` : "×1",
          priceLabel: unitPrice > 0 ? formatYuan(unitPrice * qty) : "",
          dimensionText: dims,
        };
      },
    );

    const rawConcealed = Array.isArray(room.concealed_systems)
      ? room.concealed_systems
      : [];
    const decoratedConcealed: DecoratedConcealedSystem[] = rawConcealed.map(
      (sys, idx) => ({
        ...sys,
        id: sys.id || `${room.id}-con-${idx}`,
        typeLabel: concealedTypeLabel(sys.system_type),
        statusLabel: concealedStatusLabel(sys.status),
        statusClass: concealedStatusClass(sys.status),
      }),
    );

    const concealedVerifiedCount = decoratedConcealed.filter(
      (c) => c.status === "verified",
    ).length;
    const concealedIssueCount = decoratedConcealed.filter(
      (c) => c.status === "issue",
    ).length;

    totalConcealed += decoratedConcealed.length;
    verifiedConcealed += concealedVerifiedCount;
    issueConcealed += concealedIssueCount;

    const roomBudget =
      typeof room.budget_estimate_yuan === "number" && room.budget_estimate_yuan > 0
        ? room.budget_estimate_yuan
        : 0;
    totalBudgetYuan += roomBudget;

    const hardFinishRows = buildHardFinishRows(room.hard_finish);
    const hasCritical =
      decoratedPins.some((p) => p.severityClass === "critical") ||
      concealedIssueCount > 0;
    const hasWarn = decoratedPins.some((p) => p.severityClass === "warning");

    const areaVal = room.area_sqm || Number((room.width * room.depth).toFixed(1));
    const billedArea = Number((areaVal * 1.05).toFixed(1));
    const rawFloor = (room.hard_finish && room.hard_finish.floor_material) || "";
    const floorUnit =
      rawFloor.indexOf("大理石") >= 0
        ? 420
        : rawFloor.indexOf("微水泥") >= 0
          ? 360
          : rawFloor.indexOf("水磨石") >= 0
            ? 290
            : rawFloor.indexOf("瓷砖") >= 0 || rawFloor.indexOf("柔光砖") >= 0
              ? 240
              : rawFloor.indexOf("防腐木") >= 0
                ? 260
                : 320;
    const floorEstYuan = Math.round(billedArea * floorUnit);
    const dimensionMmText =
      room.width && room.depth
        ? `${Math.round(room.width * 1000)}×${Math.round(room.depth * 1000)}mm`
        : "";
    const floorWasteEstimateLabel = `含 5% 损耗 ${billedArea} ㎡，地面主材约 ${formatYuan(floorEstYuan)}`;

    return {
      ...room,
      progress_pct: pct,
      phaseLabel: phaseLabel(room.phase),
      toneClass,
      spanClass: roomSpanClass(room.room_type),
      budgetLabel: formatYuan(roomBudget),
      dimensionMmText,
      floorWasteEstimateLabel,
      pinCount: decoratedPins.length,
      pinBadgeText: hasCritical
        ? "风险"
        : hasWarn
          ? "待确认"
          : decoratedPins.length
            ? `${decoratedPins.length} 节点`
            : "",
      pinBadgeClass: hasCritical ? "critical" : hasWarn ? "warn" : "",
      decoratedPins,
      hardFinishPreset:
        (room.hard_finish && room.hard_finish.preset_name) || "",
      hardFinishRows,
      decoratedCatalogItems,
      catalogCount: decoratedCatalogItems.length,
      catalogTotalLabel: formatYuan(catalogSum),
      decoratedConcealed,
      concealedCount: decoratedConcealed.length,
      concealedVerifiedCount,
      concealedIssueCount,
    };
  });

  // Pack rooms cleanly into 2-column architectural rows
  const rows: DecoratedRoom[][] = [];
  for (let i = 0; i < flatRooms.length; i += 2) {
    rows.push(flatRooms.slice(i, i + 2));
  }

  const sourceLabel =
    plan.source === "custom"
      ? "专属户型空间模型"
      : plan.source === "auto_generated"
        ? "实时空间进度同步"
        : "智能户型空间推演";

  const summaryBudget =
    plan.summary &&
    typeof plan.summary === "object" &&
    typeof plan.summary.estimated_budget_yuan === "number"
      ? plan.summary.estimated_budget_yuan
      : totalBudgetYuan;

  return {
    plan,
    rows,
    flatRooms,
    sourceLabel,
    totalBudgetLabel: formatYuan(summaryBudget),
    concealedSummary: {
      verified: verifiedConcealed,
      total: totalConcealed,
      issues: issueConcealed,
    },
  };
}

export type DecoratedServicePackage = {
  service_tier: string;
  isVip: boolean;
  badgeText: string;
  headline: string;
  subtitle: string;
  benefits: string[];
};

export function decorateServicePackage(
  pkg: ServicePackage | null,
  fallbackTier?: string | null,
): DecoratedServicePackage {
  const tier = (pkg && pkg.service_tier) || fallbackTier || "standard";
  const isVip = tier === "vip_patrol";
  if (isVip) {
    const benefits =
      pkg && Array.isArray(pkg.features) && pkg.features.length > 0
        ? pkg.features.slice(0, 4)
        : ["每日实拍打卡", "AI 视觉质检", "隐蔽工程建档"];
    return {
      service_tier: "vip_patrol",
      isVip: true,
      badgeText: "VIP 云监理",
      headline: "VIP 每日云监理已开启",
      subtitle:
        (pkg && pkg.description) ||
        "每日实拍打卡 + AI 视觉质检 + 隐蔽建档，全周期透明守护您的家",
      benefits,
    };
  }
  return {
    service_tier: "standard",
    isVip: false,
    badgeText: "标准交付版",
    headline: "标准节点交付保障",
    subtitle:
      (pkg && pkg.description) ||
      "按核心施工节点同步汇报与变更确认；如需每日工地打卡与 AI 质检，可随时升级 VIP 每日云监理。",
    benefits:
      pkg && Array.isArray(pkg.features) && pkg.features.length > 0
        ? pkg.features.slice(0, 3)
        : ["关键节点汇报", "变更透明确认", "隐蔽资料留档"],
  };
}

export type DecoratedRender = RoomRender & {
  statusLabel: string;
  statusClass: string;
  sourceLabel: string;
  highlights: string[];
  canApprove: boolean;
  canRequestRevision: boolean;
  isApproved: boolean;
  imageUrl: string;
  snapshotUrl: string;
  preferredImageUrl: string;
  hasPreviewImage: boolean;
  previewSrc: string;
  updatedLabel: string;
  isPanorama: boolean;
  projectionLabel: string;
};

function extractRenderHighlights(render: RoomRender): string[] {
  const out: string[] = [];
  const spec = render.spec_json;
  if (spec && typeof spec === "object") {
    if (Array.isArray(spec.highlights)) {
      for (const h of spec.highlights) {
        if (typeof h === "string" && h.trim()) out.push(h.trim());
      }
    }
    if (spec.hard_finish && typeof spec.hard_finish === "object") {
      if (spec.hard_finish.floor_material) {
        out.push(String(spec.hard_finish.floor_material));
      }
      if (spec.hard_finish.wall_finish) {
        out.push(String(spec.hard_finish.wall_finish));
      }
    }
    const skuLists = [
      spec.appliance_skus,
      spec.furniture_skus,
      spec.cabinetry_skus,
      spec.catalog_items,
    ];
    for (const list of skuLists) {
      if (!Array.isArray(list)) continue;
      for (const item of list) {
        if (item && typeof item.name === "string" && item.name.trim()) {
          out.push(item.name.trim());
        }
      }
    }
  }
  // Deduplicate while keeping order, max 6 concise chips
  const seen = new Set<string>();
  const unique: string[] = [];
  for (const label of out) {
    if (!seen.has(label)) {
      seen.add(label);
      unique.push(label);
      if (unique.length >= 6) break;
    }
  }
  return unique;
}

export function decorateRoomRenders(
  renders: RoomRender[] | null | undefined,
): DecoratedRender[] {
  if (!Array.isArray(renders)) return [];
  return renders.map((render) => {
    const hasMainImage = Boolean(
      render.has_image ||
        render.image_path ||
        render.source === "ai_generated" ||
        render.source === "uploaded_render",
    );
    const hasSnapshot = Boolean(render.has_snapshot || render.snapshot_path);
    const imageUrl = renderImageUrl(render.id, "render");
    const snapshotUrl = renderImageUrl(render.id, "snapshot");
    const preferredImageUrl = hasMainImage
      ? imageUrl
      : hasSnapshot
        ? snapshotUrl
        : "";
    const isApproved = render.status === "approved";
    const isPanorama = render.projection_mode === "equirectangular_360";
    return {
      ...render,
      statusLabel: renderStatusLabel(render.status),
      statusClass: renderStatusClass(render.status),
      sourceLabel: renderSourceLabel(render.source),
      highlights: extractRenderHighlights(render),
      canApprove: !isApproved,
      canRequestRevision: true,
      isApproved,
      isPanorama,
      projectionLabel: isPanorama ? "360° 全景" : "平面透视",
      imageUrl,
      snapshotUrl,
      preferredImageUrl,
      hasPreviewImage: Boolean(preferredImageUrl),
      previewSrc: "",
      updatedLabel: formatDateTime(render.updated_at || render.created_at),
    };
  });
}

export type DecoratedInspection = SiteInspection & {
  phaseLabel: string;
  passLabel: string;
  passClass: string;
  dotClass: "pass" | "warning" | "fail" | "pending";
  dateLabel: string;
  inspectorLabel: string;
  photoUrl: string;
  aiModeLabel: string;
  isVisionAI: boolean;
  aiSummary: string;
  defects: string[];
  checklistItems: string[];
  concealedFindings: string[];
};

function normalizeTextList(
  raw: unknown[] | null | undefined,
  keys: string[],
): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const entry of raw) {
    if (typeof entry === "string" && entry.trim()) {
      out.push(entry.trim());
    } else if (entry && typeof entry === "object") {
      const obj = entry as Record<string, unknown>;
      const parts: string[] = [];
      for (const k of keys) {
        const val = obj[k];
        if (typeof val === "string" && val.trim()) {
          parts.push(val.trim());
        }
      }
      if (parts.length) out.push(parts.join(" · "));
    }
  }
  return out;
}

function formatConcealedFindings(raw: unknown[] | null | undefined): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const entry of raw) {
    if (typeof entry === "string" && entry.trim()) {
      out.push(entry.trim());
    } else if (entry && typeof entry === "object") {
      const obj = entry as Record<string, unknown>;
      const parts: string[] = [];
      const sysType =
        typeof obj.system_type === "string" && obj.system_type.trim()
          ? concealedTypeLabel(obj.system_type.trim())
          : typeof obj.system === "string" && obj.system.trim()
            ? obj.system.trim()
            : typeof obj.label === "string" && obj.label.trim()
              ? obj.label.trim()
              : "";
      if (sysType) parts.push(sysType);
      if (typeof obj.status === "string" && obj.status.trim()) {
        parts.push(concealedStatusLabel(obj.status.trim()));
      }
      if (typeof obj.note === "string" && obj.note.trim()) {
        parts.push(obj.note.trim());
      }
      if (parts.length) out.push(parts.join(" · "));
    }
  }
  return out.slice(0, 3);
}

export function decorateSiteInspections(
  inspections: SiteInspection[] | null | undefined,
): DecoratedInspection[] {
  if (!Array.isArray(inspections)) return [];
  return inspections.map((ins) => {
    const ai = ins.ai_vision_json || null;
    const passStatus = ins.pass_status || (ai && ai.pass_status) || "pending";
    const dotClass: DecoratedInspection["dotClass"] =
      passStatus === "pass"
        ? "pass"
        : passStatus === "warning"
          ? "warning"
          : passStatus === "fail"
            ? "fail"
            : "pending";
    const aiMode = (ai && ai.ai_mode) || "";
    const isVisionAI =
      Boolean(ai) && aiMode !== "checklist_fallback" && aiMode !== "disabled";
    const aiModeLabel = !ai
      ? ""
      : isVisionAI
        ? "AI 视觉质检"
        : "标准工艺核检";
    return {
      ...ins,
      pass_status: passStatus,
      phaseLabel: phaseLabel(ins.phase || (ai && ai.detected_phase) || ""),
      passLabel: inspectionPassLabel(passStatus),
      passClass: inspectionPassClass(passStatus),
      dotClass,
      dateLabel: formatDateTime(ins.created_at) || "最新打卡",
      inspectorLabel: ins.inspector_name || "项目管家 / 工长",
      photoUrl: ins.asset_id ? assetDownloadUrl(ins.asset_id) : "",
      aiModeLabel,
      isVisionAI,
      aiSummary: (ai && ai.summary) || "",
      defects: normalizeTextList(ai && ai.detected_defects, [
        "title",
        "label",
        "detail",
        "description",
      ]),
      checklistItems: normalizeTextList(ai && ai.checklist_items, [
        "label",
        "item",
        "title",
        "note",
      ]).slice(0, 4),
      concealedFindings: formatConcealedFindings(ai && ai.concealed_findings),
    };
  });
}

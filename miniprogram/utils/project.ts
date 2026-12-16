import {
  phaseLabel,
  pinCategoryLabel,
  statusBadgeClass,
  statusLabel,
  type ProjectDetail,
  type SpatialPin,
  type SpatialPlan,
  type SpatialRoom,
} from "./api";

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
      material_note: "暖灰柔光砖通铺 · 无主灯磁吸轨道预埋",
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
      material_note: "哑光墙砖 · 定制 L 型石英石台面预留",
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
      material_note: "干湿分离防滑地砖 · 墙刚地柔防水涂刷",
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
      material_note: "原木三层实木复合地板 · 暖白蛋壳光乳胶漆",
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
      material_note: "环保净味墙漆 · 预留双网口与书桌灯光回路",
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
      material_note: "系统断桥铝封窗 · 洗烘一体机水电位",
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

  return {
    project_id: detail.project.id,
    version: 1,
    source: "fallback",
    unit: "m",
    total_area_sqm: 80.5,
    style: "温暖原木现代",
    rooms: baseRooms,
    summary: `共 6 个功能空间，综合进度 ${basePct}%`,
  };
}

export type DecoratedPin = SpatialPin & {
  categoryLabel: string;
  severityClass: "info" | "warning" | "critical";
};

export type DecoratedRoom = SpatialRoom & {
  phaseLabel: string;
  toneClass: "tone-done" | "tone-active" | "tone-pending";
  spanClass: "span-wide" | "span-normal" | "span-compact";
  pinCount: number;
  pinBadgeText: string;
  pinBadgeClass: "" | "warn" | "critical";
  decoratedPins: DecoratedPin[];
};

function roomSpanClass(roomType: string): "span-wide" | "span-normal" | "span-compact" {
  if (roomType === "living" || roomType === "bedroom") return "span-wide";
  if (roomType === "bathroom" || roomType === "balcony") return "span-compact";
  return "span-normal";
}

export function decorateSpatialPlan(plan: SpatialPlan) {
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

    const hasCritical = decoratedPins.some((p) => p.severityClass === "critical");
    const hasWarn = decoratedPins.some((p) => p.severityClass === "warning");

    return {
      ...room,
      progress_pct: pct,
      phaseLabel: phaseLabel(room.phase),
      toneClass,
      spanClass: roomSpanClass(room.room_type),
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

  return {
    plan,
    rows,
    flatRooms,
    sourceLabel,
  };
}

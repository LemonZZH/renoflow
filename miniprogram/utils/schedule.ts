import type { ProjectDetail, SpatialDesignScheme, SpatialPlan } from "./api";

export type MiniProgramSchemeCard = {
  id: string;
  name: string;
  note: string;
  areaLabel: string;
  budgetLabel: string;
  scoreLabel: string;
  demolishedLabel: string;
};

export type MiniProgramGanttStage = {
  key: string;
  label: string;
  dayRange: string;
  durationDays: number;
  critical: boolean;
  status: "done" | "in_progress" | "todo";
  statusLabel: string;
  pct: number;
  leftPct: number;
  widthPct: number;
};

const TOTAL_DAYS = 52;

const STAGES: {
  key: string;
  label: string;
  startDay: number;
  durationDays: number;
  critical: boolean;
  keywords: string[];
}[] = [
  { key: "demolition", label: "拆改与打拆清运", startDay: 1, durationDays: 5, critical: true, keywords: ["拆", "打拆", "清运", "复尺", "量房", "方案"] },
  { key: "mep", label: "水电改造与打压", startDay: 6, durationDays: 10, critical: true, keywords: ["水电", "管线", "强弱电", "开槽", "打压", "燃气", "点位"] },
  { key: "waterproof", label: "防水与 48h 闭水", startDay: 16, durationDays: 5, critical: true, keywords: ["防水", "闭水", "止水", "厨卫"] },
  { key: "carpentry", label: "瓦工贴砖与木工", startDay: 21, durationDays: 14, critical: true, keywords: ["瓦工", "泥木", "贴砖", "吊顶", "木工", "台面"] },
  { key: "finishing", label: "油漆与定制安装", startDay: 35, durationDays: 12, critical: false, keywords: ["油漆", "乳胶漆", "定制", "橱柜", "安装", "地板"] },
  { key: "done", label: "软装与竣工交付", startDay: 47, durationDays: 6, critical: false, keywords: ["保洁", "竣工", "交付", "软装", "家电", "验收"] },
];

function formatYuanShort(yuan: number): string {
  if (!yuan || yuan <= 0) return "";
  if (yuan >= 10000) {
    const wan = yuan / 10000;
    return `¥${Number.isInteger(wan) ? wan.toFixed(0) : wan.toFixed(1).replace(/\.0$/, "")}万`;
  }
  return `¥${Math.round(yuan)}`;
}

export function decorateDesignSchemes(
  plan: SpatialPlan | null | undefined,
): MiniProgramSchemeCard[] {
  const raw: SpatialDesignScheme[] =
    plan && Array.isArray(plan.schemes) ? plan.schemes : [];
  return raw.map((sc) => {
    const wallCount = Array.isArray(sc.demolished_walls)
      ? sc.demolished_walls.length
      : 0;
    return {
      id: sc.id,
      name: sc.name,
      note: sc.note || "",
      areaLabel: `${sc.total_area_sqm || 0} ㎡`,
      budgetLabel: formatYuanShort(sc.estimated_budget_yuan || 0) || "待核算",
      scoreLabel: `${sc.validation_score ?? 100} 分`,
      demolishedLabel: wallCount > 0 ? `拆改 ${wallCount} 面墙` : "保留原隔墙",
    };
  });
}

export function buildMiniProgramGanttStages(
  tasks: ProjectDetail["tasks"] | null | undefined,
): MiniProgramGanttStage[] {
  const active = Array.isArray(tasks)
    ? tasks.filter((t) => t.status !== "cancelled")
    : [];
  const buckets: Record<string, ProjectDetail["tasks"]> = {};
  active.forEach((task, idx) => {
    const text = `${task.title || ""} ${task.owner_role || ""}`;
    let matched = STAGES[Math.min(STAGES.length - 1, idx)].key;
    for (const s of STAGES) {
      if (s.keywords.some((kw) => text.includes(kw))) {
        matched = s.key;
        break;
      }
    }
    if (!buckets[matched]) buckets[matched] = [];
    buckets[matched].push(task);
  });

  return STAGES.map((stage) => {
    const list = buckets[stage.key] || [];
    const done = list.filter((t) => t.status === "done").length;
    const doing = list.filter(
      (t) => t.status === "in_progress" || t.status === "blocked",
    ).length;
    const status: MiniProgramGanttStage["status"] =
      list.length > 0 && done === list.length
        ? "done"
        : done > 0 || doing > 0
          ? "in_progress"
          : "todo";
    const pct =
      list.length > 0 ? Math.round(((done + doing * 0.5) / list.length) * 100) : 0;
    return {
      key: stage.key,
      label: stage.label,
      dayRange: `第 ${stage.startDay}–${stage.startDay + stage.durationDays - 1} 天`,
      durationDays: stage.durationDays,
      critical: stage.critical,
      status,
      statusLabel:
        status === "done" ? "已完成" : status === "in_progress" ? "进行中" : "待开始",
      pct,
      leftPct: Number((((stage.startDay - 1) / TOTAL_DAYS) * 100).toFixed(1)),
      widthPct: Number(Math.max(10, (stage.durationDays / TOTAL_DAYS) * 100).toFixed(1)),
    };
  });
}

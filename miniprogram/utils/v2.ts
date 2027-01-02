import type { HandoverDossier } from "./api";

export function formatCurrencyYuan(amount?: number | null): string {
  const n = typeof amount === "number" && Number.isFinite(amount) ? Math.round(amount) : 0;
  return `¥${Math.abs(n).toLocaleString("en-US")}`;
}

export function formatSignedYuan(amount?: number | null): string {
  const n = typeof amount === "number" && Number.isFinite(amount) ? Math.round(amount) : 0;
  if (n > 0) return `+¥${n.toLocaleString("en-US")}`;
  if (n < 0) return `-¥${Math.abs(n).toLocaleString("en-US")}`;
  return "¥0";
}

export function milestoneStatusMeta(status: string): {
  label: string;
  badgeClass: string;
} {
  if (status === "paid") return { label: "已支付", badgeClass: "badge-sage" };
  if (status === "awaiting_acceptance") {
    return { label: "待验收", badgeClass: "badge-amber" };
  }
  if (status === "due") {
    return { label: "待支付", badgeClass: "badge-terracotta" };
  }
  return { label: "未到期", badgeClass: "" };
}

export function snagStatusMeta(status: string): {
  label: string;
  badgeClass: string;
} {
  if (status === "rectified") {
    return { label: "待您复验", badgeClass: "badge-amber" };
  }
  if (status === "verified") {
    return { label: "已销项", badgeClass: "badge-sage" };
  }
  return { label: "待整改", badgeClass: "badge-terracotta" };
}

export function snagSourceLabel(source: string): string {
  if (source === "ai_vision") return "AI 视觉质检识别";
  if (source === "customer_report") return "业主现场上报";
  return "监理巡检登记";
}

export function buildComplianceChecklist(
  validation?: HandoverDossier["spatial_validation"] | null,
): { label: string; passed: boolean }[] {
  const issues = Array.isArray(validation?.issues) ? validation!.issues! : [];
  const failedCodes = new Set(
    issues
      .filter((i) => i.severity === "error")
      .map((i) => String(i.rule_code || "")),
  );
  return [
    { label: "承重墙及配重墙拆改安全红线", passed: !failedCodes.has("WALL_DEMOLITION_SAFETY") },
    { label: "全屋家具家电边界无越界碰撞", passed: !failedCodes.has("OUT_OF_BOUNDS") && !failedCodes.has("COLLISION") },
    { label: "厨卫高频通道净宽达标（≥ 600mm）", passed: !failedCodes.has("CLEARANCE") },
    { label: "燃气管道明装与厨电安全间距", passed: !failedCodes.has("GAS_CLEARANCE") },
    { label: "厨卫防水 1800mm 与干湿区规范", passed: !failedCodes.has("WET_ZONE") },
    { label: "空间尺寸比例与净高建筑校验", passed: !failedCodes.has("ROOM_DIMENSIONS") },
  ];
}

export function buildPassportClipboardText(dossier: HandoverDossier): string {
  const lines: string[] = [
    `【RenoFlow 新家数字护照 · ${dossier.archive_code}】`,
    `项目：${dossier.project.name}`,
    `地址：${dossier.project.address || "待双方确认"}`,
    `面积：${dossier.project.total_area_sqm} ㎡｜服务等级：${dossier.project.service_tier_label}`,
    `隐蔽工程建档：${dossier.concealed_summary.verified}/${dossier.concealed_summary.total} 项已验收`,
    `空间安全校核：${dossier.spatial_validation?.score ?? 100} 分（${dossier.spatial_validation?.rules_checked ?? 6} 项确定性规则）`,
    "",
    "—— 10 年隐蔽工程维保清单 ——",
  ];
  for (const item of dossier.concealed_archive.slice(0, 12)) {
    lines.push(
      `• [${item.room_name} · ${item.system_label}] ${item.label}${item.spec ? `（${item.spec}）` : ""}`,
    );
  }
  lines.push("", "—— 维保与质保约定 ——");
  for (const term of dossier.warranty_terms) {
    lines.push(`• ${term}`);
  }
  return lines.join("\n");
}

const assert = require("node:assert/strict");
const {
  projectSummary,
  renovationSteps,
  synthesizeSpatialPlan,
  decorateSpatialPlan,
  decorateServicePackage,
  decorateRoomRenders,
  decorateSiteInspections,
  formatYuan,
} = require("../dist/utils/project.js");
const { renderImageUrl, transcribeAudio } = require("../dist/utils/api.js");
const {
  appendTranscribedText,
  buildStructuredIntakeText,
  parseIntakeBriefItems,
} = require("../dist/utils/form.js");
const {
  formatCurrencyYuan,
  formatSignedYuan,
  milestoneStatusMeta,
  snagStatusMeta,
  snagSourceLabel,
  buildComplianceChecklist,
  buildPassportClipboardText,
} = require("../dist/utils/v2.js");
const empty = {
  project: { status: "planning" },
  tasks: [],
  changes: [],
  updates: [],
};
assert.equal(projectSummary(empty).percent, 0);
const detail = {
  ...empty,
  tasks: [
    { id: "1", status: "done", due_date: "2026-10-25" },
    { id: "2", status: "todo", due_date: "2026-10-25" },
    { id: "3", status: "doing", due_date: null },
    { id: "4", status: "cancelled", due_date: "2026-10-25" },
  ],
  changes: [
    { status: "draft" },
    { status: "awaiting_customer" },
    { status: "confirmed" },
  ],
  updates: [{ status: "draft" }, { status: "published" }],
};
const summary = projectSummary(detail, new Date(2026, 9, 25));
assert.equal(summary.percent, 33);
assert.equal(summary.total, 3);
assert.equal(summary.done, 1);
assert.equal(summary.waiting, 1);
assert.equal(summary.reports, 1);
assert.equal(summary.taskHeading, "今日待办");
assert.deepEqual(
  summary.nextTasks.map((t) => t.id),
  ["2"],
);
assert.equal(
  projectSummary(detail, new Date(2026, 9, 26)).taskHeading,
  "接下来待办",
);
assert.equal(
  detail.tasks[1].status,
  "todo",
  "display labels must not replace API statuses",
);
console.log(
  "PASS: real task progress, cancelled exclusion, today/next tasks, customer confirmations",
);

// Verify 4-stage renovation stepper & spatial room synthesis/decoration
const stepsIdle = renovationSteps(null, 0);
assert.equal(stepsIdle.length, 4);
assert.equal(stepsIdle[0].state, "active");

const stepsActive = renovationSteps(detail, 1);
assert.equal(stepsActive[0].state, "done");
assert.equal(stepsActive[1].state, "done");
assert.equal(stepsActive[2].state, "active");

const synthesized = synthesizeSpatialPlan({
  project: { id: "proj-1", name: "林宅微改", address: null, status: "active" },
  lead: { id: "lead-1", marketing_consent: false },
  tasks: detail.tasks,
  changes: [
    {
      id: "chg-1",
      title: "厨房增加洗碗机插座",
      description: "需要新增独立回路",
      impact: "增项 ¥600，工期不变",
      status: "awaiting_customer",
    },
  ],
  updates: detail.updates,
});
assert.equal(synthesized.rooms.length, 6);
const decorated = decorateSpatialPlan(synthesized);
assert.equal(decorated.rows.length, 3);
const kitchen = decorated.flatRooms.find((r) => r.id === "kitchen");
assert.ok(kitchen, "kitchen room should exist");
assert.equal(kitchen.pinBadgeClass, "warn");
assert.equal(kitchen.decoratedPins[0].categoryLabel, "变更确认");
assert.ok(kitchen.hardFinishRows.length >= 3, "kitchen hard finish rows should populate");
assert.ok(kitchen.decoratedCatalogItems.length >= 2, "kitchen catalog items should populate");
assert.ok(
  kitchen.decoratedCatalogItems.some((c) => c.sku_id === "fridge-double"),
  "kitchen should include double-door fridge SKU",
);
assert.ok(kitchen.decoratedConcealed.length >= 2, "kitchen concealed systems should populate");
assert.ok(decorated.concealedSummary.total >= 10, "overall concealed summary should aggregate");
assert.equal(formatYuan(48500), "¥4.9万");
assert.equal(formatYuan(3600), "¥3,600");
console.log(
  "PASS: renovation stage stepper & interactive spatial room floorplan + catalog/concealed archive",
);

// Verify VIP vs Standard service package banner decoration
const vipBanner = decorateServicePackage({
  project_id: "proj-1",
  service_tier: "vip_patrol",
});
assert.equal(vipBanner.isVip, true);
assert.ok(vipBanner.headline.includes("VIP"));
assert.ok(vipBanner.benefits.length >= 3);

const stdBanner = decorateServicePackage(null, "standard");
assert.equal(stdBanner.isVip, false);
assert.equal(stdBanner.service_tier, "standard");

// Verify Room Render Gallery decoration & empty fallback
assert.deepEqual(decorateRoomRenders([]), []);
assert.deepEqual(decorateRoomRenders(null), []);
const renders = decorateRoomRenders([
  {
    id: "rnd-1",
    project_id: "proj-1",
    room_id: "living",
    room_name: "客厅 / 餐厅",
    style: "现代原木奶油",
    source: "ai_generated",
    status: "published",
    projection_mode: "equirectangular_360",
    has_image: true,
    spec_json: {
      hard_finish: { floor_material: "暖灰柔光砖", wall_finish: "蛋壳光奶油白" },
      furniture_skus: [{ name: "三人布艺沙发" }, { name: "实木布艺摇椅" }],
      appliance_skus: [{ name: "双开门零嵌冰箱" }],
    },
    updated_at: "2026-12-17T09:15:00Z",
  },
  {
    id: "rnd-2",
    project_id: "proj-1",
    room_id: "kitchen",
    room_name: "厨房",
    source: "prompt_ready",
    status: "approved",
    has_image: false,
    has_snapshot: true,
  },
]);
assert.equal(renders.length, 2);
assert.equal(renders[0].statusLabel, "待您确认");
assert.equal(renders[0].canApprove, true);
assert.equal(renders[0].isPanorama, true);
assert.equal(renders[0].projectionLabel, "360° 全景");
assert.equal(renders[0].highlights.length, 5);
assert.ok(renders[0].highlights.includes("双开门零嵌冰箱"));
assert.ok(renders[0].preferredImageUrl.endsWith("/api/v1/renders/rnd-1/image"));
assert.equal(renders[1].isApproved, true);
assert.equal(renders[1].isPanorama, false);
assert.equal(renders[1].canApprove, false);
assert.ok(renders[1].preferredImageUrl.endsWith("/api/v1/renders/rnd-2/image?kind=snapshot"));
assert.ok(renderImageUrl("rnd-1").endsWith("/api/v1/renders/rnd-1/image"));
assert.ok(renderImageUrl("rnd-1", "snapshot").endsWith("/api/v1/renders/rnd-1/image?kind=snapshot"));

// Verify Daily Site Inspection Live Feed decoration & empty fallback
assert.deepEqual(decorateSiteInspections([]), []);
assert.deepEqual(decorateSiteInspections(undefined), []);
const inspections = decorateSiteInspections([
  {
    id: "ins-1",
    project_id: "proj-1",
    room_id: "bathroom",
    room_name: "主卫",
    phase: "waterproof",
    inspector_name: "李工长",
    asset_id: "asset-42",
    notes: "48小时闭水复检，楼下顶面干燥无渗水。",
    pass_status: "pass",
    published_to_customer: true,
    ai_vision_json: {
      ai_mode: "vision_vlm",
      summary: "防水涂刷均匀饱满，门槛止水坎规范。",
      checklist_items: [{ item: "墙面防水高度 ≥1800mm", status: "pass" }],
      concealed_findings: [
        { system_type: "waterproofing", status: "verified", note: "48h 闭水无渗漏" },
      ],
      detected_defects: [],
    },
    created_at: "2026-12-17T10:20:00Z",
  },
  {
    id: "ins-2",
    project_id: "proj-1",
    room_id: "kitchen",
    room_name: "厨房",
    phase: "mep",
    pass_status: "warning",
    ai_vision_json: {
      ai_mode: "checklist_fallback",
      summary: "已按水电工艺清单核检",
      detected_defects: [{ title: "强弱电交叉处需补包锡箔纸", detail: "距地 300mm 位置" }],
    },
  },
]);
assert.equal(inspections.length, 2);
assert.equal(inspections[0].passLabel, "质检通过");
assert.equal(inspections[0].isVisionAI, true);
assert.equal(inspections[0].dateLabel, "12-17 10:20");
assert.ok(inspections[0].photoUrl.endsWith("/api/v1/assets/asset-42/download"));
assert.ok(inspections[0].concealedFindings[0].includes("防水工程"));
assert.ok(inspections[0].concealedFindings[0].includes("已验收建档"));
assert.equal(inspections[1].passLabel, "需重点关注");
assert.equal(inspections[1].isVisionAI, false);
assert.ok(inspections[1].defects[0].includes("强弱电交叉处需补包锡箔纸"));
assert.ok(inspections[1].defects[0].includes("距地 300mm 位置"));
console.log(
  "PASS: VIP service banner, room render gallery & daily site inspection feed",
);

// Verify voice transcription text merging & transcribeAudio upload contract
assert.equal(appendTranscribedText("", "  厨房想做开放式  "), "厨房想做开放式");
assert.equal(
  appendTranscribedText("三室两厅精装微改", "预算二十五万左右"),
  "三室两厅精装微改\n预算二十五万左右",
);
assert.equal(appendTranscribedText("已有内容", "   "), "已有内容");

const structuredText = buildStructuredIntakeText({
  address: "南山海岸城 3 栋",
  renovationType: "毛坯新房",
  layoutType: "三室两厅",
  area: "108㎡",
  budget: "25-40万",
  timeline: "1-3个月内",
  style: "现代原木奶油",
  household: ["夫妻二人", "有学龄儿童"],
  priorities: ["客餐厅一体化", "无主灯设计"],
  text: "厨房预留洗碗机点位",
});
assert.ok(structuredText.includes("【房屋档案】"));
assert.ok(structuredText.includes("小区地址：南山海岸城 3 栋"));
assert.ok(structuredText.includes("【居住与偏好】"));
assert.ok(structuredText.includes("常住成员：夫妻二人、有学龄儿童"));
assert.ok(structuredText.endsWith("厨房预留洗碗机点位"));
const parsedBrief = parseIntakeBriefItems(structuredText);
assert.ok(parsedBrief.length >= 8);
assert.equal(parsedBrief[0].label, "小区地址");
assert.equal(parsedBrief[0].value, "南山海岸城 3 栋");
console.log("PASS: structured intake brief composer & parser");

(async () => {
  let lastUploadOpts = null;
  let removedKey = null;
  let mockResponder = null;

  global.wx = {
    getStorageSync: (k) => (k === "renoflow_token" ? "tok-voice-123" : ""),
    removeStorageSync: (k) => {
      removedKey = k;
    },
    uploadFile: (opts) => {
      lastUploadOpts = opts;
      mockResponder(opts);
    },
  };

  // 200 OK transcription
  mockResponder = (opts) =>
    opts.success({
      statusCode: 200,
      data: JSON.stringify({
        text: " 三室两厅，厨房做开放式 ",
        model: "large-v3-turbo",
        latency_ms: 420,
      }),
    });
  const ok = await transcribeAudio("/tmp/voice.mp3", "家庭装修");
  assert.equal(ok.text, "三室两厅，厨房做开放式");
  assert.equal(ok.model, "large-v3-turbo");
  assert.equal(ok.latency_ms, 420);
  assert.ok(lastUploadOpts.url.endsWith("/api/v1/audio/transcriptions"));
  assert.equal(lastUploadOpts.name, "file");
  assert.equal(lastUploadOpts.header.Authorization, "Bearer tok-voice-123");
  assert.deepEqual(lastUploadOpts.formData, {
    language: "zh",
    prompt: "家庭装修",
  });

  // 503 unconfigured ASR error
  mockResponder = (opts) =>
    opts.success({
      statusCode: 503,
      data: JSON.stringify({ detail: "ASR not configured" }),
    });
  await assert.rejects(
    () => transcribeAudio("/tmp/voice.mp3"),
    /服务端尚未配置语音识别服务，请直接输入文字/,
  );

  // 401 unauthorized clears stored token
  mockResponder = (opts) =>
    opts.success({
      statusCode: 401,
      data: JSON.stringify({ detail: "Invalid token" }),
    });
  await assert.rejects(
    () => transcribeAudio("/tmp/voice.mp3"),
    /登录状态已过期/,
  );
  assert.equal(removedKey, "renoflow_token");

  // Network error
  mockResponder = (opts) => opts.fail({ errMsg: "uploadFile:fail timeout" });
  await assert.rejects(
    () => transcribeAudio("/tmp/voice.mp3"),
    /语音上传失败/,
  );

  console.log("PASS: Whisper ASR transcribeAudio & voice text merge");

  // Verify v2 helpers: Budget Ledger, Snags, Digital Passport
  assert.equal(formatCurrencyYuan(204800), "¥204,800");
  assert.equal(formatSignedYuan(6800), "+¥6,800");
  assert.equal(formatSignedYuan(-1200), "-¥1,200");
  assert.equal(formatSignedYuan(0), "¥0");
  assert.equal(milestoneStatusMeta("paid").label, "已支付");
  assert.equal(milestoneStatusMeta("awaiting_acceptance").label, "待验收");
  assert.equal(snagStatusMeta("rectified").label, "待您复验");
  assert.equal(snagStatusMeta("verified").badgeClass, "badge-sage");
  assert.equal(snagSourceLabel("ai_vision"), "AI 视觉质检识别");
  assert.equal(snagSourceLabel("customer_report"), "业主现场上报");
  const rulesOk = buildComplianceChecklist({ score: 100, rules_checked: 6, issues: [] });
  assert.equal(rulesOk.length, 6);
  assert.equal(rulesOk.filter((r) => r.passed).length, 6);
  const rulesFail = buildComplianceChecklist({
    score: 80,
    rules_checked: 6,
    issues: [{ rule_code: "GAS_CLEARANCE", severity: "error" }],
  });
  assert.equal(rulesFail.filter((r) => r.passed).length, 5);
  const clip = buildPassportClipboardText({
    archive_code: "RF-DOC-12345678",
    project: {
      id: "p1",
      name: "南山海岸城 108㎡",
      address: "海岸城 3 栋",
      status: "in_progress",
      service_tier: "vip_patrol",
      service_tier_label: "VIP 每日云监理",
      total_area_sqm: 108,
      budget_yuan: 204800,
      organization_name: "RenoFlow 工作室",
    },
    customer: { name: "林女士", marketing_consent: true },
    spatial_validation: { score: 100, rules_checked: 6, issues: [] },
    concealed_archive: [
      {
        id: "c1",
        room_id: "kitchen",
        room_name: "厨房",
        system_type: "gas",
        system_label: "燃气管道",
        label: "天然气明装规范",
        spec: "严禁暗埋",
        status: "verified",
        checkpoint_note: "",
        maintenance_tip: "保持通风",
      },
    ],
    concealed_summary: { total: 1, verified: 1, in_progress: 0, planned: 0, issue: 0 },
    warranty_terms: ["防水及隐蔽工程质保 5 年"],
  });
  assert.ok(clip.includes("RF-DOC-12345678"));
  assert.ok(clip.includes("天然气明装规范"));
  assert.ok(clip.includes("防水及隐蔽工程质保 5 年"));
  console.log("PASS: v2 budget ledger, snag metadata & digital passport helpers");
})().catch((err) => {
  console.error(err);
  process.exit(1);
});

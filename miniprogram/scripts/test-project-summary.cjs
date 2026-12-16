const assert = require("node:assert/strict");
const {
  projectSummary,
  renovationSteps,
  synthesizeSpatialPlan,
  decorateSpatialPlan,
} = require("../dist/utils/project.js");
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
console.log(
  "PASS: renovation stage stepper & interactive spatial room floorplan synthesis",
);

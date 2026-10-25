const assert = require("node:assert/strict");
const { projectSummary } = require("../dist/utils/project.js");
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

import { statusLabel, type ProjectDetail } from "./api";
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
    taskHeading: dueToday.length ? "今日待办" : "接下来待办",
    nextTasks: (dueToday.length ? dueToday : remaining)
      .slice(0, 3)
      .map((t) => ({ ...t, label: statusLabel(t.status) })),
  };
}
export type ProjectSummary = ReturnType<typeof projectSummary>;

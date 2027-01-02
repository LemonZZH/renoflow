import {
  ensureLogin,
  getProjectBudget,
  request,
  showError,
  statusLabel,
  type Project,
  type ProjectBudgetLedger,
} from "../../utils/api";
import {
  formatCurrencyYuan,
  formatSignedYuan,
  milestoneStatusMeta,
} from "../../utils/v2";

type DecoratedMilestone = ProjectBudgetLedger["milestones"][0] & {
  amountLabel: string;
  statusLabel: string;
  badgeClass: string;
  subText: string;
};

type DecoratedChange = ProjectBudgetLedger["changes"][0] & {
  deltaLabel: string;
  statusText: string;
  isPending: boolean;
};

type DecoratedRoomBudget = ProjectBudgetLedger["room_estimates"][0] & {
  budgetLabel: string;
};

Page({
  data: {
    projectId: "",
    busy: false,
    ledger: null as ProjectBudgetLedger | null,
    totalLabel: "¥0",
    contractLabel: "¥0",
    changesDeltaLabel: "¥0",
    changesPositive: false,
    paidLabel: "¥0",
    pendingLabel: "¥0",
    paidPct: 0,
    milestones: [] as DecoratedMilestone[],
    changes: [] as DecoratedChange[],
    roomEstimates: [] as DecoratedRoomBudget[],
    activeTab: "changes" as "changes" | "spaces",
  },
  onLoad(q: Record<string, string>) {
    this.setData({ projectId: q.project || "" });
  },
  onShow() {
    this.load();
  },
  async load() {
    this.setData({ busy: true });
    try {
      await ensureLogin();
      let pid = this.data.projectId;
      if (!pid) {
        const ps = await request<Project[]>("/projects");
        if (ps[0]) {
          pid = ps[0].id;
          this.setData({ projectId: pid });
        }
      }
      if (!pid) {
        this.setData({ ledger: null });
        return;
      }
      const ledger = await getProjectBudget(pid);
      const milestones: DecoratedMilestone[] = (ledger.milestones || []).map(
        (ms) => {
          const meta = milestoneStatusMeta(ms.status);
          const subText =
            ms.note ||
            (ms.due_date ? `预计节点 ${ms.due_date}` : "按合同验收进度放款");
          return {
            ...ms,
            amountLabel: formatCurrencyYuan(ms.amount_yuan),
            statusLabel: meta.label,
            badgeClass: meta.badgeClass,
            subText,
          };
        },
      );
      const changes: DecoratedChange[] = (ledger.changes || []).map((ch) => ({
        ...ch,
        deltaLabel: ch.cost_delta_yuan
          ? formatSignedYuan(ch.cost_delta_yuan)
          : ch.impact || "待核价",
        statusText:
          ch.status === "confirmed"
            ? "已确认滚入总价"
            : ch.status === "awaiting_customer"
              ? "待您确认 · 暂未计入总价"
              : statusLabel(ch.status),
        isPending: ch.status === "awaiting_customer",
      }));
      const roomEstimates: DecoratedRoomBudget[] = (
        ledger.room_estimates || []
      ).map((rm) => ({
        ...rm,
        budgetLabel: formatCurrencyYuan(rm.budget_estimate_yuan),
      }));

      this.setData({
        ledger,
        totalLabel: formatCurrencyYuan(ledger.current_total_yuan),
        contractLabel: formatCurrencyYuan(ledger.base_budget_yuan),
        changesDeltaLabel: formatSignedYuan(
          ledger.confirmed_changes_delta_yuan,
        ),
        changesPositive: ledger.confirmed_changes_delta_yuan > 0,
        paidLabel: formatCurrencyYuan(ledger.paid_yuan),
        pendingLabel: formatCurrencyYuan(ledger.pending_yuan),
        paidPct: Math.min(100, Math.max(0, Math.round(ledger.paid_pct))),
        milestones,
        changes,
        roomEstimates,
      });
    } catch (e) {
      showError(e);
    } finally {
      this.setData({ busy: false });
    }
  },
  switchTab(e: WechatMiniprogram.TouchEvent) {
    const tab = String(e.currentTarget.dataset.tab || "changes");
    if (tab === "changes" || tab === "spaces") {
      this.setData({ activeTab: tab });
    }
  },
  openChange(e: WechatMiniprogram.TouchEvent) {
    const cid = String(e.currentTarget.dataset.id || "");
    if (!cid || !this.data.projectId) return;
    wx.navigateTo({
      url: `/pages/change/change?project=${this.data.projectId}&change=${cid}`,
    });
  },
  openAdvisor() {
    wx.switchTab({ url: "/pages/advisor/advisor" });
  },
});

import {
  ensureLogin,
  request,
  showError,
  statusBadgeClass,
  statusLabel,
  type ProjectDetail,
} from "../../utils/api";
import { THEME_COLORS } from "../../utils/theme";

type DecoratedChange = ProjectDetail["changes"][0] & {
  label: string;
  badgeClass: string;
};

function decorateChange(c: ProjectDetail["changes"][0] | null): DecoratedChange | null {
  if (!c) return null;
  return {
    ...c,
    label: statusLabel(c.status),
    badgeClass: statusBadgeClass(c.status),
  };
}

Page({
  data: {
    project: "",
    change: null as DecoratedChange | null,
    changeId: "",
    title: "",
    description: "",
    busy: false,
    submitted: false,
  },
  onLoad(q: Record<string, string>) {
    this.setData({ project: q.project || "", changeId: q.change || "" });
    if (q.change) this.load();
  },
  async load() {
    this.setData({ busy: true });
    try {
      await ensureLogin();
      const d = await request<ProjectDetail>("/projects/" + this.data.project);
      const found = d.changes.find((c) => c.id === this.data.changeId) || null;
      this.setData({ change: decorateChange(found) });
    } catch (e) {
      showError(e);
    } finally {
      this.setData({ busy: false });
    }
  },
  input(e: WechatMiniprogram.Input) {
    this.setData({ [e.currentTarget.dataset.field]: e.detail.value });
  },
  async submit() {
    if (this.data.busy || this.data.submitted) return;
    if (!this.data.title.trim()) {
      showError(new Error("请填写变更标题"));
      return;
    }
    this.setData({ busy: true });
    try {
      await ensureLogin();
      const change = await request<ProjectDetail["changes"][0]>(
        "/projects/" + this.data.project + "/change-requests",
        "POST",
        { title: this.data.title, description: this.data.description },
      );
      this.setData({ submitted: true, change: decorateChange(change) });
      wx.showToast({ title: "变更申请已保存" });
    } catch (e) {
      showError(e);
    } finally {
      this.setData({ busy: false });
    }
  },
  async decide(e: WechatMiniprogram.TouchEvent) {
    const c = this.data.change;
    if (!c || this.data.busy) return;
    const status = e.currentTarget.dataset.status;
    const ok = await new Promise<boolean>((resolve) =>
      wx.showModal({
        title: status === "confirmed" ? "确认这项变更？" : "拒绝这项变更？",
        content: "请核对变更说明及费用、工期影响，最终安排以双方确认为准。",
        confirmColor: status === "confirmed" ? THEME_COLORS.graphiteInk : THEME_COLORS.danger,
        success: (r) => resolve(r.confirm),
      }),
    );
    if (!ok) return;
    this.setData({ busy: true });
    try {
      const change = await request<ProjectDetail["changes"][0]>(
        "/change-requests/" + c.id,
        "PATCH",
        { status },
      );
      this.setData({ change: decorateChange(change), submitted: true });
      wx.showToast({ title: "已记录您的决定" });
    } catch (e) {
      showError(e);
    } finally {
      this.setData({ busy: false });
    }
  },
  back() {
    wx.navigateBack();
  },
});

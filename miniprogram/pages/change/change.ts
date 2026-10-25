import {
  ensureLogin,
  request,
  showError,
  type ProjectDetail,
} from "../../utils/api";
Page({
  data: {
    project: "",
    change: null as ProjectDetail["changes"][0] | null,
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
      this.setData({
        change: d.changes.find((c) => c.id === this.data.changeId) || null,
      });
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
      this.setData({ submitted: true, change });
      wx.showToast({ title: "申请已保存" });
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
        content: "请核对描述及费用、工期影响。最终安排以双方确认为准。",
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
      this.setData({ change, submitted: true });
      wx.showToast({ title: "已保存决定" });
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

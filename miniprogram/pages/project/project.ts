import {
  ensureLogin,
  request,
  showError,
  statusLabel,
  type ProjectDetail,
} from "../../utils/api";
Page({
  data: { id: "", detail: null as ProjectDetail | null, busy: false },
  onLoad(q: Record<string, string>) {
    this.setData({ id: q.id || "" });
  },
  onShow() {
    this.load();
  },
  async load() {
    this.setData({ busy: true });
    try {
      await ensureLogin();
      const d = await request<ProjectDetail>("/projects/" + this.data.id);
      this.setData({
        detail: {
          ...d,
          tasks: d.tasks.map((t) => ({ ...t, status: statusLabel(t.status) })),
          changes: d.changes.map((c) => ({
            ...c,
            label: statusLabel(c.status),
          })),
        },
      });
    } catch (e) {
      showError(e);
    } finally {
      this.setData({ busy: false });
    }
  },
  change() {
    wx.navigateTo({ url: "/pages/change/change?project=" + this.data.id });
  },
  supplement() {
    wx.navigateTo({ url: "/pages/intake/intake?project=" + this.data.id });
  },
  review(e: WechatMiniprogram.TouchEvent) {
    wx.navigateTo({
      url:
        "/pages/change/change?project=" +
        this.data.id +
        "&change=" +
        e.currentTarget.dataset.id,
    });
  },
  async consent() {
    const d = this.data.detail;
    if (!d) return;
    this.setData({ busy: true });
    try {
      await request("/leads/" + d.lead.id + "/consent", "PATCH", {
        marketing_consent: !d.lead.marketing_consent,
      });
    } catch (e) {
      showError(e);
    } finally {
      this.setData({ busy: false });
      this.load();
    }
  },
});

import {
  ensureLogin,
  request,
  showError,
  statusLabel,
  type Project,
} from "../../utils/api";
Page({
  data: { projects: [] as (Project & { label: string })[], busy: false },
  onShow() {
    this.load();
  },
  onPullDownRefresh() {
    this.load().finally(() => wx.stopPullDownRefresh());
  },
  async load() {
    this.setData({ busy: true });
    try {
      await ensureLogin();
      const ps = await request<Project[]>("/projects");
      this.setData({
        projects: ps.map((p) => ({ ...p, label: statusLabel(p.status) })),
      });
    } catch (e) {
      showError(e);
    } finally {
      this.setData({ busy: false });
    }
  },
  open(e: WechatMiniprogram.TouchEvent) {
    wx.navigateTo({
      url: "/pages/project/project?id=" + e.currentTarget.dataset.id,
    });
  },
});

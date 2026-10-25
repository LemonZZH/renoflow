import { ensureLogin, request, showError, type Intake } from "../../utils/api";
Page({
  data: { busy: false, logged: false, intakes: [] as Intake[] },
  onShow() {
    this.load();
  },
  async load() {
    this.setData({ busy: true });
    try {
      await ensureLogin();
      this.setData({
        logged: true,
        intakes: await request<Intake[]>("/me/intakes"),
      });
    } catch (e) {
      showError(e);
    } finally {
      this.setData({ busy: false });
    }
  },
  start() {
    wx.navigateTo({ url: "/pages/intake/intake" });
  },
  result(e: WechatMiniprogram.TouchEvent) {
    wx.navigateTo({
      url: "/pages/result/result?id=" + e.currentTarget.dataset.id,
    });
  },
  projects() {
    wx.switchTab({ url: "/pages/projects/projects" });
  },
});

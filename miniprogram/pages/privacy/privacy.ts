import { ensureLogin, request, showError } from "../../utils/api";
import { THEME_COLORS } from "../../utils/theme";

Page({
  data: { busy: false, deleted: false },
  openBudget() {
    wx.navigateTo({ url: "/pages/budget/budget" });
  },
  openSnags() {
    wx.navigateTo({ url: "/pages/snags/snags" });
  },
  openHandover() {
    wx.navigateTo({ url: "/pages/handover/handover" });
  },
  contract() {
    wx.openPrivacyContract({
      fail: () =>
        showError(new Error("请先在微信管理平台配置小程序隐私保护指引")),
    });
  },
  async remove() {
    const ok = await new Promise<boolean>((resolve) =>
      wx.showModal({
        title: "永久删除本人资料？",
        content:
          "将删除当前身份提交的全部需求、附件、相关项目汇报及营销草稿，且无法恢复（仅保留不含正文的操作审计）。",
        confirmText: "确认删除",
        confirmColor: THEME_COLORS.danger,
        success: (r) => resolve(r.confirm),
      }),
    );
    if (!ok) return;
    this.setData({ busy: true });
    try {
      await ensureLogin();
      await request("/me/data", "DELETE");
      this.setData({ deleted: true });
      wx.showToast({ title: "本人资料已删除" });
    } catch (e) {
      showError(e);
    } finally {
      this.setData({ busy: false });
    }
  },
});

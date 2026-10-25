import { ensureLogin, request, showError } from "../../utils/api";
Page({
  data: { busy: false, deleted: false },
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
          "会删除当前身份提交的需求、附件和相关项目、报告及营销草稿，无法恢复。保留不含正文的操作审计。",
        confirmText: "确认删除",
        confirmColor: "#ad7454",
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

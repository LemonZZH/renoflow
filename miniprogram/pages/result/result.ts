import {
  ensureLogin,
  request,
  showError,
  statusLabel,
  type Intake,
  type Lead,
  type Asset,
  type Analysis,
} from "../../utils/api";
type Result = {
  intake: Intake;
  lead: Lead;
  assets: Asset[];
  analyses: Analysis[];
};
Page({
  data: {
    id: "",
    detail: null as Result | null,
    analysis: null as (Analysis & { label: string }) | null,
    busy: false,
    error: "",
  },
  onLoad(q: Record<string, string>) {
    this.setData({ id: q.id || "" });
    this.load(q.analyze === "1");
  },
  async load(analyze = false) {
    if (this.data.busy) return;
    this.setData({ busy: true, error: "" });
    try {
      await ensureLogin();
      if (analyze)
        await request("/intakes/" + this.data.id + "/analyze", "POST");
      const detail = await request<Result>("/intakes/" + this.data.id);
      const a = detail.analyses[0];
      this.setData({
        detail,
        analysis: a ? { ...a, label: statusLabel(a.status) } : null,
      });
    } catch (e) {
      this.setData({ error: e instanceof Error ? e.message : "请求失败" });
      showError(e);
    } finally {
      this.setData({ busy: false });
    }
  },
  refresh() {
    this.load();
  },
  retry() {
    this.load(true);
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
  home() {
    wx.switchTab({ url: "/pages/index/index" });
  },
});

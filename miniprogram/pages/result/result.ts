import {
  ensureLogin,
  request,
  showError,
  statusBadgeClass,
  statusLabel,
  type Analysis,
  type Asset,
  type Intake,
  type Lead,
} from "../../utils/api";
import { parseIntakeBriefItems } from "../../utils/form";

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
    briefItems: [] as { label: string; value: string }[],
    analysis: null as (Analysis & { label: string; badgeClass: string }) | null,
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
      if (analyze) {
        await request("/intakes/" + this.data.id + "/analyze", "POST");
      }
      const detail = await request<Result>("/intakes/" + this.data.id);
      const a = detail.analyses[0];
      const briefItems = parseIntakeBriefItems(detail.intake?.text);
      this.setData({
        detail,
        briefItems,
        analysis: a
          ? {
              ...a,
              label: statusLabel(a.status),
              badgeClass: statusBadgeClass(a.status),
            }
          : null,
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

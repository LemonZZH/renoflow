import {
  concealedStatusClass,
  concealedStatusLabel,
  ensureLogin,
  getHandoverDossier,
  request,
  showError,
  type HandoverDossier,
  type Project,
} from "../../utils/api";
import {
  buildComplianceChecklist,
  buildPassportClipboardText,
} from "../../utils/v2";

type DecoratedConcealed = HandoverDossier["concealed_archive"][0] & {
  statusLabel: string;
  statusClass: string;
};

Page({
  data: {
    projectId: "",
    busy: false,
    dossier: null as HandoverDossier | null,
    concealedList: [] as DecoratedConcealed[],
    complianceRules: [] as { label: string; passed: boolean }[],
    passedCount: 6,
    totalRules: 6,
    copied: false,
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
        this.setData({ dossier: null });
        return;
      }
      const dossier = await getHandoverDossier(pid);
      const concealedList: DecoratedConcealed[] = (
        dossier.concealed_archive || []
      ).map((item) => ({
        ...item,
        statusLabel: concealedStatusLabel(item.status),
        statusClass: concealedStatusClass(item.status),
      }));
      const complianceRules = buildComplianceChecklist(
        dossier.spatial_validation,
      );
      const passedCount = complianceRules.filter((r) => r.passed).length;
      this.setData({
        dossier,
        concealedList,
        complianceRules,
        passedCount,
        totalRules: complianceRules.length,
      });
    } catch (e) {
      showError(e);
    } finally {
      this.setData({ busy: false });
    }
  },
  copySummary() {
    const d = this.data.dossier;
    if (!d) return;
    const text = buildPassportClipboardText(d);
    wx.setClipboardData({
      data: text,
      success: () => {
        this.setData({ copied: true });
        wx.showToast({ title: "已复制维保摘要" });
        setTimeout(() => this.setData({ copied: false }), 2000);
      },
    });
  },
});

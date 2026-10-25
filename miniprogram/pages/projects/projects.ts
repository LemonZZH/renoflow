import {
  ensureLogin,
  request,
  showError,
  statusLabel,
  type Project,
  type ProjectDetail,
} from "../../utils/api";
import { projectSummary, type ProjectSummary } from "../../utils/project";
Page({
  data: {
    projects: [] as (Project & { label: string })[],
    summary: null as ProjectSummary | null,
    busy: false,
  },
  onShow() {
    this.load();
  },
  onPullDownRefresh() {
    this.load().finally(() => wx.stopPullDownRefresh());
  },
  async load() {
    if (this.data.busy) return;
    this.setData({ busy: true });
    try {
      await ensureLogin();
      const ps = await request<Project[]>("/projects");
      this.setData({
        projects: ps.map((p) => ({ ...p, label: statusLabel(p.status) })),
        summary: null,
      });
      if (ps[0])
        this.setData({
          summary: projectSummary(
            await request<ProjectDetail>("/projects/" + ps[0].id),
          ),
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

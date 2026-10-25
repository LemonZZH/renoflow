import {
  ensureLogin,
  request,
  showError,
  type Intake,
  type Project,
  type ProjectDetail,
} from "../../utils/api";
import { projectSummary, type ProjectSummary } from "../../utils/project";
Page({
  data: {
    busy: false,
    logged: false,
    intakes: [] as Intake[],
    project: null as Project | null,
    summary: null as ProjectSummary | null,
    projectCount: 0,
  },
  onShow() {
    this.load();
  },
  async load() {
    if (this.data.busy) return;
    this.setData({ busy: true });
    try {
      await ensureLogin();
      const [intakes, projects] = await Promise.all([
        request<Intake[]>("/me/intakes"),
        request<Project[]>("/projects"),
      ]);
      this.setData({
        logged: true,
        intakes,
        project: projects[0] || null,
        projectCount: projects.length,
        summary: null,
      });
      if (projects[0]) {
        const d = await request<ProjectDetail>("/projects/" + projects[0].id);
        this.setData({ summary: projectSummary(d) });
      }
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
  openProject() {
    if (this.data.project)
      wx.navigateTo({
        url: "/pages/project/project?id=" + this.data.project.id,
      });
  },
});

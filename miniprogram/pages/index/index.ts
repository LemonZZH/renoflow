import {
  ensureLogin,
  request,
  showError,
  type Intake,
  type Project,
  type ProjectDetail,
} from "../../utils/api";
import {
  projectSummary,
  renovationSteps,
  type JourneyStep,
  type ProjectSummary,
} from "../../utils/project";

Page({
  data: {
    busy: false,
    logged: false,
    intakes: [] as Intake[],
    project: null as Project | null,
    summary: null as ProjectSummary | null,
    steps: renovationSteps(null, 0) as JourneyStep[],
    projectCount: 0,
    firstWaitingChangeId: "",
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
      const activeProject = projects[0] || null;
      this.setData({
        logged: true,
        intakes,
        project: activeProject,
        projectCount: projects.length,
        summary: null,
        steps: renovationSteps(null, intakes.length),
        firstWaitingChangeId: "",
      });
      if (activeProject) {
        const d = await request<ProjectDetail>("/projects/" + activeProject.id);
        const waitingChange = d.changes.find(
          (c) => c.status === "awaiting_customer",
        );
        this.setData({
          summary: projectSummary(d),
          steps: renovationSteps(d, intakes.length),
          firstWaitingChangeId: waitingChange ? waitingChange.id : "",
        });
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
    if (this.data.project) {
      wx.navigateTo({
        url: "/pages/project/project?id=" + this.data.project.id,
      });
    }
  },
  openPendingChange() {
    const { project, firstWaitingChangeId } = this.data;
    if (project && firstWaitingChangeId) {
      wx.navigateTo({
        url: `/pages/change/change?project=${project.id}&change=${firstWaitingChangeId}`,
      });
      return;
    }
    if (project) {
      wx.navigateTo({ url: `/pages/project/project?id=${project.id}` });
      return;
    }
    wx.showToast({ title: "暂无待确认变更", icon: "none" });
  },
  openBudget() {
    const pid = this.data.project ? this.data.project.id : "";
    wx.navigateTo({ url: pid ? `/pages/budget/budget?project=${pid}` : "/pages/budget/budget" });
  },
  openSnags() {
    const pid = this.data.project ? this.data.project.id : "";
    wx.navigateTo({ url: pid ? `/pages/snags/snags?project=${pid}` : "/pages/snags/snags" });
  },
  openHandover() {
    const pid = this.data.project ? this.data.project.id : "";
    wx.navigateTo({ url: pid ? `/pages/handover/handover?project=${pid}` : "/pages/handover/handover" });
  },
  openAdvisor() {
    wx.switchTab({ url: "/pages/advisor/advisor" });
  },
});

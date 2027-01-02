import {
  downloadAuthedImage,
  ensureLogin,
  getProjectInspections,
  getProjectProposals,
  getProjectRenders,
  getProjectSnags,
  getServicePackage,
  getSpatialPlan,
  request,
  reviewRoomRender,
  showError,
  statusBadgeClass,
  statusLabel,
  type DesignProposalItem,
  type ProjectDetail,
  type RoomRender,
  type ServicePackage,
  type SiteInspection,
  type SpatialPlan,
} from "../../utils/api";
import {
  buildMiniProgramGanttStages,
  decorateDesignSchemes,
  type MiniProgramGanttStage,
  type MiniProgramSchemeCard,
} from "../../utils/schedule";
import { THEME_COLORS } from "../../utils/theme";
import {
  decorateRoomRenders,
  decorateServicePackage,
  decorateSiteInspections,
  decorateSpatialPlan,
  projectSummary,
  renovationSteps,
  synthesizeSpatialPlan,
  type DecoratedInspection,
  type DecoratedRender,
  type DecoratedRoom,
  type DecoratedServicePackage,
  type JourneyStep,
  type ProjectSummary,
} from "../../utils/project";

type DecoratedProjectDetail = Omit<ProjectDetail, "tasks" | "changes"> & {
  tasks: (ProjectDetail["tasks"][0] & { label: string; badgeClass: string })[];
  changes: (ProjectDetail["changes"][0] & {
    label: string;
    badgeClass: string;
  })[];
};

type RoomInspectorTab = "construction" | "catalog" | "concealed";

const imageCache: Record<string, string> = {};

Page({
  data: {
    id: "",
    detail: null as DecoratedProjectDetail | null,
    summary: null as ProjectSummary | null,
    steps: [] as JourneyStep[],
    serviceBanner: null as DecoratedServicePackage | null,
    spatialPlan: null as SpatialPlan | null,
    spatialRows: [] as DecoratedRoom[][],
    spatialRooms: [] as DecoratedRoom[],
    spatialSourceLabel: "",
    spatialBudgetLabel: "",
    demolishedWallCount: 0,
    designSchemes: [] as MiniProgramSchemeCard[],
    proposals: [] as DesignProposalItem[],
    ganttStages: [] as MiniProgramGanttStage[],
    concealedSummary: { verified: 0, total: 0, issues: 0 },
    selectedRoomId: "",
    selectedRoom: null as DecoratedRoom | null,
    roomTab: "construction" as RoomInspectorTab,
    renders: [] as DecoratedRender[],
    inspections: [] as DecoratedInspection[],
    panoRender: null as DecoratedRender | null,
    panoScrollLeft: 0,
    feedbackRenderId: "",
    feedbackText: "",
    reviewBusyId: "",
    firstWaitingChangeId: "",
    snagPendingCount: 0,
    taskFilter: "all",
    busy: false,
  },
  onLoad(q: Record<string, string>) {
    this.setData({ id: q.id || "" });
  },
  onShow() {
    this.load();
  },
  async load() {
    if (!this.data.id) return;
    this.setData({ busy: true });
    try {
      await ensureLogin();
      const d = await request<ProjectDetail>("/projects/" + this.data.id);

      const [
        fetchedPlan,
        fetchedRenders,
        fetchedInspections,
        fetchedPkg,
        fetchedSnags,
        fetchedProposals,
      ] = await Promise.all([
        getSpatialPlan(this.data.id).catch(() => null),
        getProjectRenders(this.data.id).catch(() => [] as RoomRender[]),
        getProjectInspections(this.data.id).catch(
          () => [] as SiteInspection[],
        ),
        getServicePackage(this.data.id).catch(() => null),
        getProjectSnags(this.data.id).catch(() => null),
        getProjectProposals(this.data.id).catch(() => null),
      ]);

      const rawPlan: SpatialPlan =
        fetchedPlan &&
        Array.isArray(fetchedPlan.rooms) &&
        fetchedPlan.rooms.length > 0
          ? fetchedPlan
          : synthesizeSpatialPlan(d);

      const rawRenders: RoomRender[] = Array.isArray(fetchedRenders)
        ? fetchedRenders
        : [];
      const rawInspections: SiteInspection[] = Array.isArray(fetchedInspections)
        ? fetchedInspections
        : [];
      const rawPkg: ServicePackage | null = fetchedPkg;

      const decorated = decorateSpatialPlan(rawPlan);
      const prevId = this.data.selectedRoomId;
      const selectedRoom =
        decorated.flatRooms.find((r) => r.id === prevId) ||
        decorated.flatRooms[0] ||
        null;

      const decoratedRenders = decorateRoomRenders(rawRenders).map((r) => ({
        ...r,
        previewSrc:
          r.preferredImageUrl && imageCache[r.preferredImageUrl]
            ? imageCache[r.preferredImageUrl]
            : "",
      }));
      const decoratedInspections = decorateSiteInspections(rawInspections);
      const serviceBanner = decorateServicePackage(
        rawPkg,
        d.project.service_tier,
      );

      const waitingChange = d.changes.find(
        (c) => c.status === "awaiting_customer",
      );

      this.setData({
        summary: projectSummary(d),
        steps: renovationSteps(d, 1),
        serviceBanner,
        spatialPlan: decorated.plan,
        spatialRows: decorated.rows,
        spatialRooms: decorated.flatRooms,
        spatialSourceLabel: decorated.sourceLabel,
        spatialBudgetLabel: decorated.totalBudgetLabel,
        demolishedWallCount: Array.isArray(rawPlan.demolished_walls)
          ? rawPlan.demolished_walls.length
          : 0,
        designSchemes: decorateDesignSchemes(rawPlan),
        proposals: fetchedProposals?.proposals || [],
        ganttStages: buildMiniProgramGanttStages(d.tasks),
        concealedSummary: decorated.concealedSummary,
        selectedRoomId: selectedRoom ? selectedRoom.id : "",
        selectedRoom,
        renders: decoratedRenders,
        inspections: decoratedInspections,
        firstWaitingChangeId: waitingChange ? waitingChange.id : "",
        snagPendingCount: fetchedSnags
          ? (fetchedSnags.counts.open || 0) + (fetchedSnags.counts.rectified || 0)
          : 0,
        detail: {
          ...d,
          tasks: d.tasks.map((t) => ({
            ...t,
            label: statusLabel(t.status),
            badgeClass: statusBadgeClass(t.status),
          })),
          changes: d.changes.map((c) => ({
            ...c,
            label: statusLabel(c.status),
            badgeClass: statusBadgeClass(c.status),
          })),
        },
      });

      this.hydrateRenderPreviews(decoratedRenders);
    } catch (e) {
      showError(e);
    } finally {
      this.setData({ busy: false });
    }
  },
  async hydrateRenderPreviews(renders: DecoratedRender[]) {
    for (const render of renders) {
      const targetUrl = render.preferredImageUrl;
      if (!targetUrl || imageCache[targetUrl]) continue;
      try {
        const localPath = await downloadAuthedImage(targetUrl);
        imageCache[targetUrl] = localPath;
        const idx = this.data.renders.findIndex((item) => item.id === render.id);
        if (idx >= 0) {
          this.setData({
            [`renders[${idx}].previewSrc`]: localPath,
          });
        }
      } catch {
        // Keep graceful architectural card fallback when image isn't downloadable
      }
    }
  },
  selectRoom(e: WechatMiniprogram.TouchEvent) {
    const roomId = String(e.currentTarget.dataset.id || "");
    const flat = this.data.spatialRooms.length
      ? this.data.spatialRooms
      : this.data.spatialRows.reduce<DecoratedRoom[]>(
          (acc, row) => acc.concat(row),
          [],
        );
    const found = flat.find((r) => r.id === roomId) || null;
    if (found) {
      this.setData({ selectedRoomId: found.id, selectedRoom: found });
    }
  },
  switchRoomTab(e: WechatMiniprogram.TouchEvent) {
    const tab = String(e.currentTarget.dataset.tab || "construction");
    if (tab === "construction" || tab === "catalog" || tab === "concealed") {
      this.setData({ roomTab: tab });
    }
  },
  async previewRender(e: WechatMiniprogram.TouchEvent) {
    const renderId = String(e.currentTarget.dataset.id || "");
    const target = this.data.renders.find((r) => r.id === renderId);
    if (!target) return;

    let current = target.previewSrc;
    if (!current && target.preferredImageUrl) {
      wx.showLoading({ title: "加载效果图中..." });
      try {
        current = await downloadAuthedImage(target.preferredImageUrl);
        imageCache[target.preferredImageUrl] = current;
        const idx = this.data.renders.findIndex((r) => r.id === renderId);
        if (idx >= 0) {
          this.setData({ [`renders[${idx}].previewSrc`]: current });
        }
      } catch {
        current = "";
      } finally {
        wx.hideLoading();
      }
    }

    if (!current) {
      wx.showToast({
        title: "当前为方案构图说明，高清图待上传",
        icon: "none",
      });
      return;
    }

    if (target.isPanorama) {
      this.setData({
        panoRender: { ...target, previewSrc: current },
        panoScrollLeft: 180,
      });
      return;
    }

    const urls = this.data.renders
      .map((r) => r.previewSrc)
      .filter((src): src is string => Boolean(src));
    wx.previewImage({
      current,
      urls: urls.length ? urls : [current],
    });
  },
  noop() {},
  closePanorama() {
    this.setData({ panoRender: null });
  },
  switchPanorama(e: WechatMiniprogram.TouchEvent) {
    const renderId = String(e.currentTarget.dataset.id || "");
    const next = this.data.renders.find((r) => r.id === renderId && r.previewSrc);
    if (!next) return;
    this.setData({ panoRender: next, panoScrollLeft: 180 });
  },
  previewPanoRaw() {
    const cur = this.data.panoRender?.previewSrc;
    if (!cur) return;
    wx.previewImage({ current: cur, urls: [cur] });
  },
  async previewInspectionPhoto(e: WechatMiniprogram.TouchEvent) {
    const url = String(e.currentTarget.dataset.url || "");
    if (!url) return;
    let localPath = imageCache[url] || "";
    if (!localPath) {
      wx.showLoading({ title: "加载现场实拍..." });
      try {
        localPath = await downloadAuthedImage(url);
        imageCache[url] = localPath;
      } catch {
        wx.showToast({ title: "现场图片暂无法打开", icon: "none" });
        return;
      } finally {
        wx.hideLoading();
      }
    }
    wx.previewImage({ current: localPath, urls: [localPath] });
  },
  async approveRender(e: WechatMiniprogram.TouchEvent) {
    const renderId = String(e.currentTarget.dataset.id || "");
    if (!renderId || this.data.reviewBusyId) return;
    const ok = await new Promise<boolean>((resolve) =>
      wx.showModal({
        title: "确认满意这张空间效果图？",
        content: "确认后项目组将按此硬软装方案推进施工与备料。",
        confirmText: "确认满意",
        confirmColor: THEME_COLORS.success,
        success: (r) => resolve(r.confirm),
      }),
    );
    if (!ok) return;

    this.setData({ reviewBusyId: renderId });
    try {
      const updated = await reviewRoomRender(renderId, "approved");
      this.applyUpdatedRender(updated);
      if (this.data.feedbackRenderId === renderId) {
        this.setData({ feedbackRenderId: "", feedbackText: "" });
      }
      wx.showToast({ title: "已确认满意" });
    } catch (e) {
      showError(e);
    } finally {
      this.setData({ reviewBusyId: "" });
    }
  },
  openRenderFeedback(e: WechatMiniprogram.TouchEvent) {
    const renderId = String(e.currentTarget.dataset.id || "");
    const target = this.data.renders.find((r) => r.id === renderId);
    if (!target) return;
    if (this.data.feedbackRenderId === renderId) {
      this.setData({ feedbackRenderId: "", feedbackText: "" });
      return;
    }
    this.setData({
      feedbackRenderId: renderId,
      feedbackText: target.customer_feedback || "",
    });
  },
  cancelRenderFeedback() {
    this.setData({ feedbackRenderId: "", feedbackText: "" });
  },
  onFeedbackInput(e: WechatMiniprogram.Input) {
    this.setData({ feedbackText: e.detail.value });
  },
  async submitRenderFeedback() {
    const renderId = this.data.feedbackRenderId;
    const feedback = this.data.feedbackText.trim();
    if (!renderId || this.data.reviewBusyId) return;
    if (!feedback) {
      wx.showToast({ title: "请写下您希望调整的细节", icon: "none" });
      return;
    }
    this.setData({ reviewBusyId: renderId });
    try {
      const updated = await reviewRoomRender(
        renderId,
        "revision_requested",
        feedback,
      );
      this.applyUpdatedRender(updated);
      this.setData({ feedbackRenderId: "", feedbackText: "" });
      wx.showToast({ title: "已反馈给设计师" });
    } catch (e) {
      showError(e);
    } finally {
      this.setData({ reviewBusyId: "" });
    }
  },
  applyUpdatedRender(updated: RoomRender) {
    const decorated = decorateRoomRenders([updated])[0];
    if (!decorated) return;
    const nextList = this.data.renders.map((r) =>
      r.id === decorated.id
        ? {
            ...decorated,
            previewSrc:
              r.previewSrc ||
              (decorated.preferredImageUrl &&
              imageCache[decorated.preferredImageUrl]
                ? imageCache[decorated.preferredImageUrl]
                : ""),
          }
        : r,
    );
    this.setData({ renders: nextList });
  },
  filter(e: WechatMiniprogram.TouchEvent) {
    this.setData({ taskFilter: e.currentTarget.dataset.filter });
  },
  change() {
    wx.navigateTo({ url: "/pages/change/change?project=" + this.data.id });
  },
  supplement() {
    wx.navigateTo({ url: "/pages/intake/intake?project=" + this.data.id });
  },
  review(e: WechatMiniprogram.TouchEvent) {
    wx.navigateTo({
      url:
        "/pages/change/change?project=" +
        this.data.id +
        "&change=" +
        e.currentTarget.dataset.id,
    });
  },
  openFirstWaitingChange() {
    if (!this.data.firstWaitingChangeId) return;
    wx.navigateTo({
      url:
        "/pages/change/change?project=" +
        this.data.id +
        "&change=" +
        this.data.firstWaitingChangeId,
    });
  },
  openBudget() {
    wx.navigateTo({ url: "/pages/budget/budget?project=" + this.data.id });
  },
  openSnags() {
    wx.navigateTo({ url: "/pages/snags/snags?project=" + this.data.id });
  },
  openHandover() {
    wx.navigateTo({ url: "/pages/handover/handover?project=" + this.data.id });
  },
  openAdvisor() {
    wx.switchTab({ url: "/pages/advisor/advisor" });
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
});

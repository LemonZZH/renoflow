import {
  ensureLogin,
  getSpatialPlan,
  request,
  showError,
  statusBadgeClass,
  statusLabel,
  type ProjectDetail,
  type SpatialPlan,
} from "../../utils/api";
import {
  decorateSpatialPlan,
  projectSummary,
  renovationSteps,
  synthesizeSpatialPlan,
  type DecoratedRoom,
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

Page({
  data: {
    id: "",
    detail: null as DecoratedProjectDetail | null,
    summary: null as ProjectSummary | null,
    steps: [] as JourneyStep[],
    spatialPlan: null as SpatialPlan | null,
    spatialRows: [] as DecoratedRoom[][],
    spatialSourceLabel: "",
    selectedRoomId: "",
    selectedRoom: null as DecoratedRoom | null,
    firstWaitingChangeId: "",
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

      let rawPlan: SpatialPlan;
      try {
        const fetched = await getSpatialPlan(this.data.id);
        rawPlan =
          fetched && Array.isArray(fetched.rooms) && fetched.rooms.length > 0
            ? fetched
            : synthesizeSpatialPlan(d);
      } catch {
        rawPlan = synthesizeSpatialPlan(d);
      }

      const decorated = decorateSpatialPlan(rawPlan);
      const prevId = this.data.selectedRoomId;
      const selectedRoom =
        decorated.flatRooms.find((r) => r.id === prevId) ||
        decorated.flatRooms[0] ||
        null;

      const waitingChange = d.changes.find(
        (c) => c.status === "awaiting_customer",
      );

      this.setData({
        summary: projectSummary(d),
        steps: renovationSteps(d, 1),
        spatialPlan: decorated.plan,
        spatialRows: decorated.rows,
        spatialSourceLabel: decorated.sourceLabel,
        selectedRoomId: selectedRoom ? selectedRoom.id : "",
        selectedRoom,
        firstWaitingChangeId: waitingChange ? waitingChange.id : "",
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
    } catch (e) {
      showError(e);
    } finally {
      this.setData({ busy: false });
    }
  },
  selectRoom(e: WechatMiniprogram.TouchEvent) {
    const roomId = String(e.currentTarget.dataset.id || "");
    const flat = this.data.spatialRows.reduce<DecoratedRoom[]>(
      (acc, row) => acc.concat(row),
      [],
    );
    const found = flat.find((r) => r.id === roomId) || null;
    if (found) {
      this.setData({ selectedRoomId: found.id, selectedRoom: found });
    }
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

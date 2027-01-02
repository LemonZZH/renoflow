import {
  assetDownloadUrl,
  authorizeMedia,
  createProjectSnag,
  downloadAuthedImage,
  ensureLogin,
  getProjectSnags,
  request,
  showError,
  updateSnagStatus,
  upload,
  type Project,
  type SnagItem,
} from "../../utils/api";
import { THEME_COLORS } from "../../utils/theme";
import { snagSourceLabel, snagStatusMeta } from "../../utils/v2";

type DecoratedSnag = SnagItem & {
  statusLabel: string;
  badgeClass: string;
  sourceLabel: string;
  photoUrl: string;
};

Page({
  data: {
    projectId: "",
    busy: false,
    actionBusyId: "",
    filter: "all" as "all" | "open" | "rectified" | "verified",
    counts: { all: 0, open: 0, rectified: 0, verified: 0 },
    rooms: [] as { id: string; name: string }[],
    items: [] as DecoratedSnag[],
    reportOpen: false,
    reportRoomId: "",
    reportTitle: "",
    reportDesc: "",
    reportPhotoPath: "",
    reportPhotoName: "",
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
        this.setData({ items: [], counts: { all: 0, open: 0, rectified: 0, verified: 0 } });
        return;
      }
      const res = await getProjectSnags(pid);
      const items: DecoratedSnag[] = (res.items || []).map((item) => {
        const meta = snagStatusMeta(item.status);
        return {
          ...item,
          statusLabel: meta.label,
          badgeClass: meta.badgeClass,
          sourceLabel: snagSourceLabel(item.source),
          photoUrl: item.asset_id ? assetDownloadUrl(item.asset_id) : "",
        };
      });
      this.setData({
        counts: res.counts,
        rooms: res.rooms || [],
        items,
        reportRoomId:
          this.data.reportRoomId ||
          (res.rooms && res.rooms[0] ? res.rooms[0].id : "living-dining"),
      });
    } catch (e) {
      showError(e);
    } finally {
      this.setData({ busy: false });
    }
  },
  setFilter(e: WechatMiniprogram.TouchEvent) {
    const f = String(e.currentTarget.dataset.filter || "all");
    if (f === "all" || f === "open" || f === "rectified" || f === "verified") {
      this.setData({ filter: f });
    }
  },
  async verifySnag(e: WechatMiniprogram.TouchEvent) {
    const id = String(e.currentTarget.dataset.id || "");
    if (!id || this.data.actionBusyId) return;
    const ok = await new Promise<boolean>((resolve) =>
      wx.showModal({
        title: "确认整改复验通过？",
        content: "确认后该整改单将标记为「已销项」并留存验收时间戳。",
        confirmText: "确认通过",
        confirmColor: THEME_COLORS.graphiteInk,
        success: (r) => resolve(r.confirm),
      }),
    );
    if (!ok) return;
    this.setData({ actionBusyId: id });
    try {
      await updateSnagStatus(id, {
        status: "verified",
        customer_note: "业主现场复验确认通过",
      });
      wx.showToast({ title: "已确认销项" });
      await this.load();
    } catch (err) {
      showError(err);
    } finally {
      this.setData({ actionBusyId: "" });
    }
  },
  async rejectSnag(e: WechatMiniprogram.TouchEvent) {
    const id = String(e.currentTarget.dataset.id || "");
    if (!id || this.data.actionBusyId) return;
    const ok = await new Promise<boolean>((resolve) =>
      wx.showModal({
        title: "退回施工方重改？",
        content: "退回后状态将恢复为「待整改」，项目组会重新跟进处理并再次提请复验。",
        confirmText: "确认退回",
        confirmColor: THEME_COLORS.vermilion,
        success: (r) => resolve(r.confirm),
      }),
    );
    if (!ok) return;
    this.setData({ actionBusyId: id });
    try {
      await updateSnagStatus(id, {
        status: "open",
        customer_note: "业主复验发现仍有瑕疵，请重新整改",
      });
      wx.showToast({ title: "已退回待整改" });
      await this.load();
    } catch (err) {
      showError(err);
    } finally {
      this.setData({ actionBusyId: "" });
    }
  },
  async previewPhoto(e: WechatMiniprogram.TouchEvent) {
    const url = String(e.currentTarget.dataset.url || "");
    if (!url) return;
    wx.showLoading({ title: "加载实拍图…" });
    try {
      const localPath = await downloadAuthedImage(url);
      wx.previewImage({ current: localPath, urls: [localPath] });
    } catch {
      wx.showToast({ title: "图片加载失败", icon: "none" });
    } finally {
      wx.hideLoading();
    }
  },
  openReport() {
    this.setData({ reportOpen: true });
  },
  closeReport() {
    this.setData({ reportOpen: false });
  },
  noop() {},
  pickRoom(e: WechatMiniprogram.TouchEvent) {
    this.setData({ reportRoomId: String(e.currentTarget.dataset.id || "") });
  },
  onInput(e: WechatMiniprogram.Input) {
    this.setData({ [String(e.currentTarget.dataset.field)]: e.detail.value });
  },
  async choosePhoto() {
    try {
      await authorizeMedia();
      const res = await new Promise<WechatMiniprogram.ChooseMediaSuccessCallbackResult>(
        (resolve, reject) =>
          wx.chooseMedia({
            count: 1,
            mediaType: ["image"],
            sourceType: ["camera", "album"],
            success: resolve,
            fail: reject,
          }),
      );
      const file = res.tempFiles && res.tempFiles[0];
      if (file && file.tempFilePath) {
        this.setData({
          reportPhotoPath: file.tempFilePath,
          reportPhotoName: `现场问题_${Date.now().toString().slice(-4)}.jpg`,
        });
      }
    } catch (err) {
      if (err && typeof err === "object" && "errMsg" in err) {
        const msg = String((err as { errMsg: string }).errMsg);
        if (msg.includes("cancel")) return;
      }
      showError(err);
    }
  },
  clearPhoto() {
    this.setData({ reportPhotoPath: "", reportPhotoName: "" });
  },
  async submitReport() {
    const title = this.data.reportTitle.trim();
    if (!title) {
      wx.showToast({ title: "请填写问题标题", icon: "none" });
      return;
    }
    if (!this.data.projectId || this.data.busy) return;
    this.setData({ busy: true });
    try {
      await ensureLogin();
      let assetId: string | null = null;
      if (this.data.reportPhotoPath) {
        const uploaded = await upload(
          this.data.reportPhotoPath,
          this.data.reportPhotoName || "snag.jpg",
        );
        assetId = uploaded.id;
      }
      const room = this.data.rooms.find((r) => r.id === this.data.reportRoomId);
      await createProjectSnag(this.data.projectId, {
        room_id: this.data.reportRoomId || "living-dining",
        room_name: room ? room.name : undefined,
        title,
        description: this.data.reportDesc.trim(),
        asset_id: assetId,
      });
      this.setData({
        reportOpen: false,
        reportTitle: "",
        reportDesc: "",
        reportPhotoPath: "",
        reportPhotoName: "",
      });
      wx.showToast({ title: "已上报给项目组" });
      await this.load();
    } catch (err) {
      showError(err);
    } finally {
      this.setData({ busy: false });
    }
  },
});

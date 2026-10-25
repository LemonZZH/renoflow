import { ensureLogin, request, showError, type Intake } from "../../utils/api";
import {
  selectFiles,
  uploadFiles,
  requestId,
  type SelectedFile,
} from "../../utils/form";
Page({
  data: {
    name: "",
    contact: "",
    text: "",
    area: "",
    budget: "",
    style: "",
    consent: false,
    marketing: false,
    files: [] as SelectedFile[],
    busy: false,
    projectId: "",
    requestId: "",
    pending: "",
  },
  onLoad(q: Record<string, string>) {
    this.setData({ projectId: q.project || "", requestId: requestId() });
  },
  input(e: WechatMiniprogram.Input) {
    this.setData({ [e.currentTarget.dataset.field]: e.detail.value });
  },
  consent(e: WechatMiniprogram.CheckboxGroupChange) {
    this.setData({ consent: e.detail.value.includes("yes") });
  },
  marketing(e: WechatMiniprogram.CheckboxGroupChange) {
    this.setData({ marketing: e.detail.value.includes("yes") });
  },
  async choose(e: WechatMiniprogram.TouchEvent) {
    try {
      const files = await selectFiles(
        e.currentTarget.dataset.kind,
        6 - this.data.files.length,
      );
      this.setData({ files: [...this.data.files, ...files] });
    } catch (e) {
      showError(e);
    }
  },
  remove(e: WechatMiniprogram.TouchEvent) {
    this.setData({
      files: this.data.files.filter(
        (_, i) => i !== Number(e.currentTarget.dataset.index),
      ),
    });
  },
  async submit() {
    if (this.data.busy) return;
    const d = this.data;
    if (
      !d.consent ||
      (!d.text.trim() && !d.files.length) ||
      (!d.projectId && !d.name.trim())
    ) {
      showError(new Error("请填写称呼和需求或选择附件，并同意资料处理说明"));
      return;
    }
    this.setData({ busy: true });
    try {
      await ensureLogin();
      const asset_ids = await uploadFiles(d.files, (files) =>
        this.setData({ files }),
      );
      const text = [
        d.text,
        d.area && "面积：" + d.area,
        d.budget && "预算：" + d.budget,
        d.style && "风格：" + d.style,
      ]
        .filter(Boolean)
        .join("\n");
      const intake = d.pending
        ? { id: d.pending }
        : await request<Intake>("/intakes", "POST", {
            request_id: d.requestId,
            customer_name: d.name || "项目客户",
            contact: d.contact || null,
            text,
            asset_ids,
            project_id: d.projectId || null,
            processing_consent: true,
            marketing_consent: d.marketing,
          });
      this.setData({ pending: intake.id });
      wx.redirectTo({
        url: "/pages/result/result?id=" + intake.id + "&analyze=1",
      });
    } catch (e) {
      showError(e);
    } finally {
      this.setData({ busy: false });
    }
  },
  privacy() {
    wx.switchTab({ url: "/pages/privacy/privacy" });
  },
});

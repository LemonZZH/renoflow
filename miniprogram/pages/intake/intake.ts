import {
  ensureLogin,
  request,
  showError,
  transcribeAudio,
  type Intake,
} from "../../utils/api";
import {
  appendTranscribedText,
  buildStructuredIntakeText,
  selectFiles,
  uploadFiles,
  requestId,
  type SelectedFile,
} from "../../utils/form";

const VOICE_PROMPT =
  "家庭装修需求：三室两厅、精装微改、开放式厨房、水电改造、全屋定制、收纳、环保材料、原木风、奶油风、预算、工期";

const RENO_TYPES = ["毛坯新房", "精装微改", "旧房翻新", "局部改造"];
const LAYOUT_TYPES = ["两室一厅", "三室两厅", "四室两厅", "复式 / 别墅"];
const AREA_PRESETS = ["89㎡", "108㎡", "125㎡", "145㎡+"];
const BUDGET_PRESETS = ["15万以内", "15-25万", "25-40万", "40万以上"];
const TIMELINE_OPTIONS = ["随时开工", "1-3个月内", "半年内", "先看方案"];
const STYLE_OPTIONS = [
  "现代原木奶油",
  "意式极简",
  "北欧暖木",
  "侘寂自然",
  "中古复古",
];
const HOUSEHOLD_LABELS = [
  "夫妻二人",
  "有学龄儿童",
  "老人同住",
  "有宠物",
  "居家办公",
];
const PRIORITY_LABELS = [
  "客餐厅一体化",
  "无主灯设计",
  "全屋高收纳",
  "厨房岩板与洗碗机",
  "主卫干湿分离",
  "全屋环保低VOC",
  "封阳台洗烘",
  "全屋智能",
];

type ToggleItem = { label: string; selected: boolean };

async function authorizeRecord(): Promise<boolean> {
  if (wx.requirePrivacyAuthorize) {
    try {
      await new Promise<void>((resolve, reject) =>
        wx.requirePrivacyAuthorize({
          success: () => resolve(),
          fail: () => reject(new Error("privacy_denied")),
        }),
      );
    } catch {
      wx.showToast({
        title: "请先同意隐私保护指引后再语音输入",
        icon: "none",
        duration: 2400,
      });
      return false;
    }
  }
  try {
    await new Promise<void>((resolve, reject) =>
      wx.authorize({
        scope: "scope.record",
        success: () => resolve(),
        fail: (err) => reject(err),
      }),
    );
    return true;
  } catch {
    wx.showToast({
      title: "未开启麦克风权限，请在设置中开启或直接打字",
      icon: "none",
      duration: 2600,
    });
    return false;
  }
}

Page({
  recorder: null as WechatMiniprogram.RecorderManager | null,
  discardNextRecording: false,
  pageActive: true,
  recordTimer: null as ReturnType<typeof setInterval> | null,
  data: {
    name: "",
    contact: "",
    address: "",
    text: "",
    renovationType: "",
    layoutType: "",
    area: "",
    budget: "",
    timeline: "",
    style: "",
    renoTypes: RENO_TYPES,
    layoutTypes: LAYOUT_TYPES,
    areaPresets: AREA_PRESETS,
    budgetPresets: BUDGET_PRESETS,
    timelineOptions: TIMELINE_OPTIONS,
    styleOptions: STYLE_OPTIONS,
    householdItems: HOUSEHOLD_LABELS.map((label) => ({
      label,
      selected: false,
    })) as ToggleItem[],
    priorityItems: PRIORITY_LABELS.map((label) => ({
      label,
      selected: false,
    })) as ToggleItem[],
    consent: false,
    marketing: false,
    files: [] as SelectedFile[],
    busy: false,
    recording: false,
    transcribing: false,
    recordingSeconds: 0,
    projectId: "",
    requestId: "",
    pending: "",
  },
  onLoad(q: Record<string, string>) {
    this.pageActive = true;
    this.setData({ projectId: q.project || "", requestId: requestId() });
  },
  onShow() {
    this.pageActive = true;
  },
  onHide() {
    this.pageActive = false;
    this.stopRecordingSilently();
  },
  onUnload() {
    this.pageActive = false;
    this.stopRecordingSilently();
  },
  clearRecordTimer() {
    if (this.recordTimer !== null) {
      clearInterval(this.recordTimer);
      this.recordTimer = null;
    }
  },
  stopRecordingSilently() {
    this.clearRecordTimer();
    if (this.data.recording) {
      this.discardNextRecording = true;
      try {
        this.recorder?.stop();
      } catch {
        // Ignore stop error if recorder is already idle.
      }
      this.setData({ recording: false, recordingSeconds: 0 });
    }
  },
  ensureRecorder(): WechatMiniprogram.RecorderManager | null {
    if (this.recorder) return this.recorder;
    if (typeof wx.getRecorderManager !== "function") return null;
    const manager = wx.getRecorderManager();
    manager.onStop((res) => {
      this.clearRecordTimer();
      if (this.discardNextRecording || !this.pageActive) {
        this.discardNextRecording = false;
        if (this.pageActive) {
          this.setData({ recording: false, recordingSeconds: 0 });
        }
        return;
      }
      this.setData({ recording: false, recordingSeconds: 0 });
      if (
        !res.tempFilePath ||
        (typeof res.duration === "number" && res.duration < 500)
      ) {
        wx.showToast({
          title: "说话时间太短，请再试一次",
          icon: "none",
          duration: 2000,
        });
        return;
      }
      void this.handleTranscribe(res.tempFilePath);
    });
    manager.onError((err) => {
      this.clearRecordTimer();
      this.discardNextRecording = false;
      if (this.pageActive) {
        this.setData({ recording: false, recordingSeconds: 0 });
      }
      const msg = (err && err.errMsg ? err.errMsg : "").toLowerCase();
      const denied =
        msg.includes("auth") ||
        msg.includes("deny") ||
        msg.includes("permission");
      wx.showToast({
        title: denied
          ? "未开启麦克风权限，请直接输入文字"
          : "录音未能启动，请直接输入文字",
        icon: "none",
        duration: 2400,
      });
    });
    if (typeof manager.onInterruptionBegin === "function") {
      manager.onInterruptionBegin(() => {
        this.stopRecordingSilently();
      });
    }
    this.recorder = manager;
    return manager;
  },
  async toggleVoice() {
    if (this.data.busy || this.data.transcribing) return;
    if (this.data.recording) {
      this.discardNextRecording = false;
      this.clearRecordTimer();
      try {
        this.recorder?.stop();
      } catch {
        this.setData({ recording: false, recordingSeconds: 0 });
      }
      return;
    }
    const allowed = await authorizeRecord();
    if (!allowed || !this.pageActive) return;
    if (this.data.busy || this.data.transcribing || this.data.recording) return;
    const recorder = this.ensureRecorder();
    if (!recorder) {
      wx.showToast({
        title: "当前环境不支持语音录制，请直接输入文字",
        icon: "none",
        duration: 2400,
      });
      return;
    }
    this.discardNextRecording = false;
    this.setData({ recording: true, recordingSeconds: 0 });
    this.clearRecordTimer();
    this.recordTimer = setInterval(() => {
      if (!this.pageActive || !this.data.recording) {
        this.clearRecordTimer();
        return;
      }
      const next = Math.min(60, this.data.recordingSeconds + 1);
      this.setData({ recordingSeconds: next });
    }, 1000);
    try {
      recorder.start({
        duration: 60000,
        sampleRate: 16000,
        numberOfChannels: 1,
        encodeBitRate: 48000,
        format: "mp3",
      });
    } catch {
      this.clearRecordTimer();
      this.setData({ recording: false, recordingSeconds: 0 });
      wx.showToast({
        title: "无法启动录音，请直接输入文字",
        icon: "none",
        duration: 2400,
      });
    }
  },
  async handleTranscribe(filePath: string) {
    this.setData({ transcribing: true });
    try {
      await ensureLogin();
      const result = await transcribeAudio(filePath, VOICE_PROMPT);
      if (!this.pageActive) return;
      if (result.text && result.text.trim()) {
        const nextText = appendTranscribedText(this.data.text, result.text);
        this.setData({ text: nextText });
        wx.showToast({
          title: "已转写并填入需求",
          icon: "success",
          duration: 1800,
        });
      } else {
        wx.showToast({
          title: "未识别到清晰语音，请再试一次",
          icon: "none",
          duration: 2200,
        });
      }
    } catch (e) {
      if (!this.pageActive) return;
      const msg =
        e instanceof Error ? e.message : "语音转写失败，请直接输入文字";
      if (msg.length <= 28) {
        wx.showToast({
          title: msg,
          icon: "none",
          duration: 2800,
        });
      } else {
        showError(e);
      }
    } finally {
      if (this.pageActive) {
        this.setData({ transcribing: false });
      }
    }
  },
  input(e: WechatMiniprogram.Input) {
    this.setData({ [e.currentTarget.dataset.field]: e.detail.value });
  },
  pickSingle(e: WechatMiniprogram.TouchEvent) {
    if (this.data.busy) return;
    const field = String(e.currentTarget.dataset.field || "");
    const value = String(e.currentTarget.dataset.value || "");
    if (!field) return;
    const current = String(
      (this.data as Record<string, unknown>)[field] || "",
    );
    this.setData({ [field]: current === value ? "" : value });
  },
  toggleHousehold(e: WechatMiniprogram.TouchEvent) {
    if (this.data.busy) return;
    const idx = Number(e.currentTarget.dataset.index);
    const item = this.data.householdItems[idx];
    if (!item) return;
    this.setData({ [`householdItems[${idx}].selected`]: !item.selected });
  },
  togglePriority(e: WechatMiniprogram.TouchEvent) {
    if (this.data.busy) return;
    const idx = Number(e.currentTarget.dataset.index);
    const item = this.data.priorityItems[idx];
    if (!item) return;
    this.setData({ [`priorityItems[${idx}].selected`]: !item.selected });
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
  toggleInspiration(e: WechatMiniprogram.TouchEvent) {
    const idx = Number(e.currentTarget.dataset.index);
    const next = this.data.files.map((item, i) =>
      i === idx
        ? { ...item, isInspiration: !(item as SelectedFile & { isInspiration?: boolean }).isInspiration }
        : item,
    );
    this.setData({ files: next });
  },
  async submit() {
    if (this.data.busy) return;
    if (this.data.recording) {
      wx.showToast({
        title: "请先点击结束录音，再提交需求",
        icon: "none",
        duration: 2200,
      });
      return;
    }
    if (this.data.transcribing) {
      wx.showToast({
        title: "语音正在转写，请稍候",
        icon: "none",
        duration: 2000,
      });
      return;
    }
    const d = this.data;
    const inspirationNames = d.files
      .filter((f) => Boolean((f as SelectedFile & { isInspiration?: boolean }).isInspiration))
      .map((f) => f.name);
    const inspirationSuffix = inspirationNames.length
      ? `\n[业主风格灵感参考图] ${inspirationNames.join("、")}（请按公司工艺边界矩阵提取风格基因并平替）`
      : "";
    const composedText = (
      d.projectId
        ? d.text.trim()
        : buildStructuredIntakeText({
            text: d.text,
            address: d.address,
            renovationType: d.renovationType,
            layoutType: d.layoutType,
            area: d.area,
            budget: d.budget,
            timeline: d.timeline,
            style: d.style,
            household: d.householdItems
              .filter((i) => i.selected)
              .map((i) => i.label),
            priorities: d.priorityItems
              .filter((i) => i.selected)
              .map((i) => i.label),
          })
    ) + inspirationSuffix;
    if (
      !d.consent ||
      (!composedText && !d.files.length) ||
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
      const intake = d.pending
        ? { id: d.pending }
        : await request<Intake>("/intakes", "POST", {
            request_id: d.requestId,
            customer_name: d.name || "项目客户",
            contact: d.contact || null,
            text: composedText,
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

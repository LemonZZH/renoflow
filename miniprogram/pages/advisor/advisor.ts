import {
  deleteKnowledgeSession,
  ensureLogin,
  getKnowledgeSession,
  listKnowledgeSessions,
  queryKnowledge,
  request,
  showError,
  statusLabel,
  type KnowledgeCitation,
  type KnowledgeSessionSummary,
  type Project,
} from "../../utils/api";
import { THEME_COLORS } from "../../utils/theme";

type ChatMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  citations: KnowledgeCitation[];
  verified: boolean;
  refused: boolean;
  refusalReason: string;
};

const QUICK_PROMPTS = [
  "主卫闭水试验要做多久？楼下漏水怎么判断？",
  "水电打压验收标准是多少公斤？强弱电间距要求？",
  "装修过程中遇到工程增项怎么核对避免被坑？",
  "墙面乳胶漆和腻子施工防开裂要注意什么？",
];

const QUICK_LABELS = [
  { label: "闭水试验标准", query: QUICK_PROMPTS[0] },
  { label: "水电打压验收", query: QUICK_PROMPTS[1] },
  { label: "增项避坑核对", query: QUICK_PROMPTS[2] },
  { label: "乳胶漆防开裂", query: QUICK_PROMPTS[3] },
];

Page({
  data: {
    projects: [] as Project[],
    activeProjectId: "",
    contextLabel: "通用装修工艺知识库",
    sessionId: "",
    sessions: [] as KnowledgeSessionSummary[],
    historyOpen: false,
    messages: [] as ChatMessage[],
    draft: "",
    busy: false,
    quickChips: QUICK_LABELS,
  },
  onShow() {
    this.bootstrap();
  },
  async bootstrap() {
    try {
      await ensureLogin();
      const ps = await request<Project[]>("/projects");
      if (ps.length && !this.data.activeProjectId) {
        const first = ps[0];
        this.setData({
          projects: ps,
          activeProjectId: first.id,
          contextLabel: `${first.name} · ${statusLabel(first.status)}`,
        });
      } else {
        this.setData({ projects: ps });
      }
    } catch {
      // Allow graceful fallback to general renovation knowledge base
    }
  },
  switchContext() {
    const items = [
      ...this.data.projects.map(
        (p) => `${p.name} · ${statusLabel(p.status)}`,
      ),
      "通用装修工艺知识库（不限项目）",
    ];
    wx.showActionSheet({
      itemList: items,
      success: (res) => {
        const idx = res.tapIndex;
        if (idx < this.data.projects.length) {
          const picked = this.data.projects[idx];
          this.setData({
            activeProjectId: picked.id,
            contextLabel: `${picked.name} · ${statusLabel(picked.status)}`,
          });
        } else {
          this.setData({
            activeProjectId: "",
            contextLabel: "通用装修工艺知识库",
          });
        }
      },
    });
  },
  onInput(e: WechatMiniprogram.Input) {
    this.setData({ draft: e.detail.value });
  },
  useQuickChip(e: WechatMiniprogram.TouchEvent) {
    const q = String(e.currentTarget.dataset.query || "").trim();
    if (!q || this.data.busy) return;
    this.setData({ draft: q });
    void this.send();
  },
  async send() {
    const q = this.data.draft.trim();
    if (!q || this.data.busy) return;

    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: "user",
      content: q,
      citations: [],
      verified: false,
      refused: false,
      refusalReason: "",
    };
    this.setData({
      messages: [...this.data.messages, userMsg],
      draft: "",
      busy: true,
    });

    try {
      await ensureLogin();
      const res = await queryKnowledge({
        query: q,
        project_id: this.data.activeProjectId || null,
        session_id: this.data.sessionId || null,
      });
      const aiMsg: ChatMessage = {
        id: `a-${Date.now()}`,
        role: "assistant",
        content: res.answer || "当前知识库未返回有效结果，请稍后重试或联系项目经理。",
        citations: Array.isArray(res.citations) ? res.citations : [],
        verified: Boolean(
          res.citation_check && res.citation_check.status === "verified",
        ),
        refused: Boolean(res.refused),
        refusalReason: res.refusal_reason || "",
      };
      this.setData({
        sessionId: res.session_id || this.data.sessionId,
        messages: [...this.data.messages, aiMsg],
      });
    } catch (e) {
      this.setData({ draft: q });
      showError(e);
    } finally {
      this.setData({ busy: false });
    }
  },
  previewCitation(e: WechatMiniprogram.TouchEvent) {
    const title = String(e.currentTarget.dataset.title || "参考规范");
    const snippet = String(
      e.currentTarget.dataset.snippet || "已通过系统引用核验，完整文档可在项目档案中查看。",
    );
    wx.showModal({
      title,
      content: snippet.slice(0, 480),
      showCancel: false,
      confirmText: "知道了",
      confirmColor: THEME_COLORS.graphiteInk,
    });
  },
  async openHistory() {
    this.setData({ historyOpen: true });
    try {
      await ensureLogin();
      const sessions = await listKnowledgeSessions();
      this.setData({ sessions });
    } catch (e) {
      showError(e);
    }
  },
  closeHistory() {
    this.setData({ historyOpen: false });
  },
  noop() {},
  newChat() {
    this.setData({
      sessionId: "",
      messages: [],
      historyOpen: false,
    });
  },
  async selectSession(e: WechatMiniprogram.TouchEvent) {
    const sid = String(e.currentTarget.dataset.id || "");
    if (!sid) return;
    this.setData({ historyOpen: false, busy: true });
    try {
      await ensureLogin();
      const detail = await getKnowledgeSession(sid);
      const mapped: ChatMessage[] = (detail.messages || []).map((msg) => ({
        id: msg.id,
        role: msg.role === "user" ? "user" : "assistant",
        content: msg.content,
        citations: Array.isArray(msg.citations) ? msg.citations : [],
        verified: Boolean(
          msg.citation_check && msg.citation_check.status === "verified",
        ),
        refused: Boolean(msg.refused),
        refusalReason: msg.refusal_reason || "",
      }));
      this.setData({ sessionId: sid, messages: mapped });
    } catch (e) {
      showError(e);
    } finally {
      this.setData({ busy: false });
    }
  },
  async removeSession(e: WechatMiniprogram.TouchEvent) {
    const sid = String(e.currentTarget.dataset.id || "");
    if (!sid) return;
    try {
      await deleteKnowledgeSession(sid);
      const next = this.data.sessions.filter((s) => s.id !== sid);
      this.setData({
        sessions: next,
        ...(this.data.sessionId === sid ? { sessionId: "", messages: [] } : {}),
      });
    } catch (e) {
      showError(e);
    }
  },
});

import {
  ClearOutlined,
  HistoryOutlined,
  RobotOutlined,
  SendOutlined,
  SettingOutlined,
} from '@ant-design/icons';
import { PageContainer } from '@ant-design/pro-components';
import { useModel } from '@umijs/max';
import {
  Alert,
  App,
  Button,
  Input,
  Segmented,
  Select,
  Space,
  Switch,
  Tag,
  Tooltip,
} from 'antd';
import { useEffect, useRef, useState } from 'react';
import { LoadError, useJob } from '@/components/common';
import DocManagerDrawer, {
  DocManagerActions,
} from '@/components/knowledge/DocManagerDrawer';
import KnowledgeHistoryDrawer from '@/components/knowledge/KnowledgeHistoryDrawer';
import KnowledgeMessageItem, {
  KNOWLEDGE_MODE_LABELS,
  type KnowledgeChatMessage,
} from '@/components/knowledge/KnowledgeMessageItem';
import { upsertStep } from '@/components/knowledge/TraceStepsPanel';
import VoiceInputButton, {
  appendTranscribedText,
} from '@/components/studio/VoiceInputButton';
import UserProfileDrawer from '@/components/UserProfileDrawer';
import {
  date,
  getKnowledgeSession,
  type KnowledgeChatTurn,
  type KnowledgeDoc,
  type KnowledgeQueryResponse,
  type KnowledgeSessionSummary,
  listKnowledgeDocs,
  listKnowledgeSessions,
  type PersistedKnowledgeMessage,
  queryKnowledgeStream,
} from '@/services/api';

type StarterPrompt = {
  tag: string;
  question: string;
};

const STARTER_PROMPTS: StarterPrompt[] = [
  {
    tag: '角色与审批权责',
    question: '单笔超过15000元的变更和P0漏水客诉分别由谁审批与处理？',
  },
  {
    tag: '施工工艺 + 标准工序',
    question: '卫生间防水闭水试验要做多少小时，淋浴区刷多高？标准工期几天？',
  },
  {
    tag: '机电点位预留',
    question: '13套嵌入式洗碗机水电阶段要怎么预留尺寸和插座？',
  },
  {
    tag: '团队名录查询',
    question: '工作室管理员、项目经理和主案设计师分别是谁？',
  },
];

function formatClock(d: Date): string {
  return d.toLocaleTimeString('zh-CN', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

export default function Knowledge() {
  const { initialState } = useModel('@@initialState');
  const workspace = useModel('workspace');
  const token = initialState?.token || '';
  const { message } = App.useApp();
  const { run, busy } = useJob();

  const [docs, setDocs] = useState<KnowledgeDoc[]>([]);
  const [loadingDocs, setLoadingDocs] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [version, setVersion] = useState(0);
  const [inspectUserId, setInspectUserId] = useState<string | null>(null);

  const [draft, setDraft] = useState<string>('');
  const [mode, setMode] = useState<'hybrid' | 'bm25' | 'vector'>('hybrid');
  const [useRerank, setUseRerank] = useState<boolean>(true);
  const [generateAnswer, setGenerateAnswer] = useState<boolean>(true);
  const [useTools, setUseTools] = useState<boolean>(true);
  const [projectScope, setProjectScope] = useState<string | undefined>(
    undefined,
  );
  const [topK, setTopK] = useState<number>(4);
  const [showSettings, setShowSettings] = useState<boolean>(false);
  const [sending, setSending] = useState<boolean>(false);
  const [messages, setMessages] = useState<KnowledgeChatMessage[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [sessions, setSessions] = useState<KnowledgeSessionSummary[]>([]);
  const [loadingSessions, setLoadingSessions] = useState<boolean>(false);
  const [historyOpen, setHistoryOpen] = useState<boolean>(false);
  const [historyScope, setHistoryScope] = useState<'mine' | 'all'>('mine');
  const [collapsedTrace, setCollapsedTrace] = useState<Record<string, boolean>>(
    {},
  );
  const [expandedTools, setExpandedTools] = useState<Record<string, boolean>>(
    {},
  );
  const [expandedEvidence, setExpandedEvidence] = useState<
    Record<string, boolean>
  >({});

  const isAdmin = initialState?.currentUser?.role === 'company_admin';
  const scrollEndRef = useRef<HTMLDivElement | null>(null);
  const reload = () => setVersion((v) => v + 1);

  const loadSessions = (scopeOverride?: 'mine' | 'all') => {
    if (!token) return;
    const scope = isAdmin ? (scopeOverride ?? historyScope) : 'mine';
    setLoadingSessions(true);
    listKnowledgeSessions(token, scope)
      .then(setSessions)
      .catch(() => {})
      .finally(() => setLoadingSessions(false));
  };

  useEffect(() => {
    if (!token) return;
    loadSessions(historyScope);
  }, [token, historyScope, isAdmin]);

  useEffect(() => {
    if (!token) return;
    let active = true;
    setLoadingDocs(true);
    setLoadError('');
    listKnowledgeDocs(token)
      .then((rows) => {
        if (active) setDocs(rows);
      })
      .catch((e: Error) => {
        if (active) setLoadError(e.message);
      })
      .finally(() => {
        if (active) setLoadingDocs(false);
      });
    return () => {
      active = false;
    };
  }, [token, version]);

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages, sending]);

  async function sendQuestion(customQuestion?: string) {
    const q = (customQuestion ?? draft).trim();
    if (!q) {
      message.warning('请输入要询问知识库的问题');
      return;
    }
    if (sending) return;

    const history: KnowledgeChatTurn[] = messages
      .filter((m) => !m.pending && !m.error && m.content.trim())
      .slice(-6)
      .map((m) => ({
        role: m.role,
        content: m.content.slice(0, 1200),
      }));

    const now = formatClock(new Date());
    const userMsgId = `u-${Date.now()}`;
    const assistantMsgId = `a-${Date.now() + 1}`;

    setDraft('');
    setMessages((prev) => [
      ...prev,
      { id: userMsgId, role: 'user', content: q, createdAt: now },
      {
        id: assistantMsgId,
        role: 'assistant',
        content: '',
        createdAt: now,
        pending: true,
        sourceQuery: q,
        steps: [],
      },
    ]);
    setSending(true);

    try {
      const res = await queryKnowledgeStream(
        token,
        {
          query: q,
          top_k: topK,
          mode,
          use_rerank: useRerank,
          generate_answer: generateAnswer,
          use_tools: useTools,
          project_id: projectScope || null,
          session_id: activeSessionId,
          save_history: true,
          history,
        },
        {
          onStep: (liveStep) => {
            setMessages((prev) =>
              prev.map((item) =>
                item.id === assistantMsgId
                  ? { ...item, steps: upsertStep(item.steps || [], liveStep) }
                  : item,
              ),
            );
          },
          onDelta: (deltaText) => {
            setMessages((prev) =>
              prev.map((item) =>
                item.id === assistantMsgId
                  ? { ...item, content: (item.content || '') + deltaText }
                  : item,
              ),
            );
          },
        },
      );
      if (res.session_id) {
        setActiveSessionId(res.session_id);
      }
      setMessages((prev) =>
        prev.map((item) =>
          item.id === assistantMsgId
            ? {
                ...item,
                pending: false,
                content: res.answer,
                createdAt: formatClock(new Date()),
                steps: res.steps || item.steps || [],
                response: res,
              }
            : item,
        ),
      );
      loadSessions();
    } catch (e) {
      const errText = (e as Error).message || '知识库检索失败，请稍后重试。';
      setMessages((prev) =>
        prev.map((item) =>
          item.id === assistantMsgId
            ? {
                ...item,
                pending: false,
                error: errText,
                createdAt: formatClock(new Date()),
              }
            : item,
        ),
      );
    } finally {
      setSending(false);
    }
  }

  function toggleTrace(msgId: string) {
    setCollapsedTrace((prev) => ({ ...prev, [msgId]: !prev[msgId] }));
  }

  function toggleToolDetail(toolKey: string) {
    setExpandedTools((prev) => ({ ...prev, [toolKey]: !prev[toolKey] }));
  }

  function toggleEvidence(msgId: string) {
    setExpandedEvidence((prev) => ({ ...prev, [msgId]: !prev[msgId] }));
  }

  function clearConversation() {
    setActiveSessionId(null);
    setMessages([]);
    setCollapsedTrace({});
    setExpandedTools({});
    setExpandedEvidence({});
  }

  async function openHistorySession(sessionId: string) {
    try {
      const detail = await getKnowledgeSession(token, sessionId);
      const restored: KnowledgeChatMessage[] = detail.messages.map(
        (m: PersistedKnowledgeMessage) => {
          const clock = date(m.created_at);
          if (m.role === 'user') {
            return {
              id: m.id,
              role: 'user',
              content: m.content,
              createdAt: clock,
            };
          }
          const resp: KnowledgeQueryResponse = {
            query: '',
            retrieval_query: m.retrieval_query || undefined,
            mode: (m.mode as 'hybrid' | 'bm25' | 'vector') || 'hybrid',
            reranked: m.reranked,
            backend: m.backend || 'sqlite',
            embedding_model: m.embedding_model || '',
            latency_ms: m.latency_ms,
            hits: m.hits,
            answer: m.content,
            citations: m.citations,
            answer_mode: m.answer_mode || 'llm_grounded',
            steps: m.steps,
            tool_calls: m.tool_calls,
            mentioned_users: m.mentioned_users,
            usage:
              m.total_tokens > 0
                ? {
                    prompt_tokens: m.prompt_tokens,
                    completion_tokens: m.completion_tokens,
                    total_tokens: m.total_tokens,
                    estimated_cost: m.estimated_cost,
                    model: m.model || '',
                  }
                : null,
            trace_id: m.trace_id || undefined,
            session_id: detail.session.id,
            session_title: detail.session.title,
          };
          return {
            id: m.id,
            role: 'assistant',
            content: m.content,
            createdAt: clock,
            steps: m.steps,
            response: resp,
          };
        },
      );
      setActiveSessionId(detail.session.id);
      setMessages(restored);
      setCollapsedTrace({});
      setExpandedTools({});
      setExpandedEvidence({});
      setHistoryOpen(false);
    } catch (e) {
      message.error((e as Error).message || '加载历史对话失败');
    }
  }

  const sessionTotalTokens = messages.reduce(
    (sum, item) => sum + (item.response?.usage?.total_tokens || 0),
    0,
  );
  const sessionTotalTools = messages.reduce(
    (sum, item) => sum + (item.response?.tool_calls?.length || 0),
    0,
  );
  const totalChunks = docs.reduce((acc, d) => acc + d.chunk_count, 0);
  const projectOptions = workspace.projects.map((p) => ({
    label: p.name,
    value: p.id,
  }));

  return (
    <PageContainer
      title="知识库与 RAG 对话"
      extra={[
        <DocManagerActions
          key="doc-actions"
          token={token}
          busy={busy}
          run={run}
          projectOptions={projectOptions}
          onReload={reload}
        />,
      ]}
    >
      {loadError && <LoadError error={loadError} reload={reload} />}

      <div className="rag-workspace">
        <div className="rag-main-column">
          <div className="rag-chat-shell">
            <div className="rag-chat-header">
              <div className="rag-chat-title">
                <span className="rag-chat-badge" aria-hidden="true">
                  <RobotOutlined />
                </span>
                <div>
                  <strong>知识库对话助手</strong>
                  <small>
                    {KNOWLEDGE_MODE_LABELS[mode]}，Top {topK}
                    {useTools ? '，已启用工具调用' : ''}
                    {useRerank ? '，Rerank' : ''}
                    {projectScope ? '，限定项目范围' : ''}
                  </small>
                </div>
              </div>
              <Space size={6}>
                {sessionTotalTokens > 0 && (
                  <Tag variant="outlined" style={{ marginInlineEnd: 0 }}>
                    本次 {sessionTotalTokens.toLocaleString()} tok
                    {sessionTotalTools > 0 ? `，${sessionTotalTools} 次工具` : ''}
                  </Tag>
                )}
                <Button
                  size="small"
                  icon={<HistoryOutlined aria-hidden="true" />}
                  onClick={() => {
                    loadSessions();
                    setHistoryOpen(true);
                  }}
                >
                  历史对话{sessions.length ? ` (${sessions.length})` : ''}
                </Button>
                <Button
                  size="small"
                  type={showSettings ? 'primary' : 'default'}
                  ghost={showSettings}
                  icon={<SettingOutlined aria-hidden="true" />}
                  onClick={() => setShowSettings((v) => !v)}
                >
                  检索参数
                </Button>
                {messages.length > 0 && (
                  <Button
                    size="small"
                    icon={<ClearOutlined aria-hidden="true" />}
                    disabled={sending}
                    onClick={clearConversation}
                  >
                    新对话
                  </Button>
                )}
              </Space>
            </div>

            {showSettings && (
              <div className="rag-chat-settings">
                <Segmented
                  aria-label="检索模式"
                  size="small"
                  value={mode}
                  onChange={(v) => setMode(v as 'hybrid' | 'bm25' | 'vector')}
                  options={[
                    { label: '混合 RRF', value: 'hybrid' },
                    { label: 'BM25 词法', value: 'bm25' },
                    { label: '向量语义', value: 'vector' },
                  ]}
                />
                <Tooltip title="由模型自主调用 search_knowledge_base / lookup_renovation_standard / list_workspace_knowledge_docs 只读工具，并在对话中实时展示执行轨迹">
                  <label className="rag-control-item">
                    <Switch
                      aria-label="启用 Agent 工具调用"
                      checked={useTools}
                      onChange={setUseTools}
                      size="small"
                    />
                    <span>Agent 工具调用</span>
                  </label>
                </Tooltip>
                <label className="rag-control-item">
                  <Switch
                    aria-label="启用 Rerank 重排"
                    checked={useRerank}
                    onChange={setUseRerank}
                    size="small"
                  />
                  <span>Rerank 重排</span>
                </label>
                <label className="rag-control-item">
                  <Switch
                    aria-label="生成带引用回答"
                    checked={generateAnswer}
                    onChange={setGenerateAnswer}
                    size="small"
                  />
                  <span>LLM 生成回答</span>
                </label>
                <Select
                  virtual={false}
                  aria-label="Top K"
                  size="small"
                  style={{ width: 92 }}
                  value={topK}
                  onChange={setTopK}
                  options={[3, 4, 5, 8].map((k) => ({
                    label: `Top ${k}`,
                    value: k,
                  }))}
                />
                {projectOptions.length > 0 && (
                  <Select
                    virtual={false}
                    aria-label="按项目范围筛选"
                    size="small"
                    allowClear
                    placeholder="全部可见项目"
                    style={{ minWidth: 140 }}
                    value={projectScope}
                    onChange={(v) => setProjectScope(v)}
                    options={projectOptions}
                  />
                )}
              </div>
            )}

            <div className="rag-chat-messages" role="log" aria-live="polite">
              {!docs.length && !loadingDocs && (
                <Alert
                  type="info"
                  showIcon
                  style={{ marginBottom: 16 }}
                  title="知识库当前为空"
                  description="可点击右上角「导入内置家装知识库」一键加载家装规范，或上传自己的 MD/PDF/DOCX 文件立即开始对话。"
                />
              )}

              {messages.length === 0 ? (
                <div className="rag-chat-welcome">
                  <h3>向家装知识库提问</h3>
                  <div className="rag-starter-grid">
                    {STARTER_PROMPTS.map((item) => (
                      <button
                        key={item.question}
                        type="button"
                        className="rag-starter-card"
                        disabled={sending}
                        onClick={() => sendQuestion(item.question)}
                      >
                        <span className="rag-starter-tag">{item.tag}</span>
                        <strong>{item.question}</strong>
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                messages.map((msg) => (
                  <KnowledgeMessageItem
                    key={msg.id}
                    msg={msg}
                    traceHidden={!!collapsedTrace[msg.id]}
                    isOpen={!!expandedEvidence[msg.id]}
                    expandedTools={expandedTools}
                    sendQuestion={sendQuestion}
                    setInspectUserId={setInspectUserId}
                    toggleTrace={toggleTrace}
                    toggleToolDetail={toggleToolDetail}
                    toggleEvidence={toggleEvidence}
                  />
                ))
              )}
              <div ref={scrollEndRef} />
            </div>

            <div className="rag-chat-composer-wrap">
              <div className="rag-composer-box">
                <Input.TextArea
                  aria-label="向知识库提问"
                  variant="borderless"
                  autoSize={{ minRows: 1, maxRows: 4 }}
                  placeholder="输入工艺规范、机电点位、报价口径或项目问题…"
                  value={draft}
                  disabled={sending}
                  onChange={(e) => setDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (
                      e.key === 'Enter' &&
                      !e.shiftKey &&
                      !e.nativeEvent.isComposing
                    ) {
                      e.preventDefault();
                      sendQuestion();
                    }
                  }}
                />
                <div className="rag-composer-bar">
                  <Space size={8} wrap>
                    <VoiceInputButton
                      token={token}
                      size="small"
                      compact
                      disabled={sending}
                      prompt="家装知识库问答，施工工艺规范、防水闭水、水电点位、审批流程"
                      onTranscribed={(text) =>
                        setDraft((prev) => appendTranscribedText(prev, text))
                      }
                    />
                    <span className="rag-composer-hint">
                      {docs.length} 篇文档，{totalChunks} 切片
                    </span>
                  </Space>
                  <Button
                    type="primary"
                    size="middle"
                    icon={<SendOutlined aria-hidden="true" />}
                    loading={sending}
                    disabled={!draft.trim()}
                    onClick={() => sendQuestion()}
                  >
                    发送
                  </Button>
                </div>
              </div>
            </div>
          </div>
        </div>

        <DocManagerDrawer
          token={token}
          docs={docs}
          loadingDocs={loadingDocs}
          sending={sending}
          busy={busy}
          run={run}
          projectOptions={projectOptions}
          onReload={reload}
          onAskDocument={(q) => void sendQuestion(q)}
        />
      </div>

      <KnowledgeHistoryDrawer
        open={historyOpen}
        token={token}
        isAdmin={isAdmin}
        historyScope={historyScope}
        loadingSessions={loadingSessions}
        sessions={sessions}
        activeSessionId={activeSessionId}
        setHistoryOpen={setHistoryOpen}
        setHistoryScope={setHistoryScope}
        openHistorySession={openHistorySession}
        clearConversation={clearConversation}
        loadSessions={loadSessions}
      />

      <UserProfileDrawer
        token={token}
        userId={inspectUserId}
        onClose={() => setInspectUserId(null)}
      />
    </PageContainer>
  );
}

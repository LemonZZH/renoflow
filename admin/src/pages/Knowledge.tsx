import {
  ClearOutlined,
  DeleteOutlined,
  DownOutlined,
  HistoryOutlined,
  ReloadOutlined,
  RobotOutlined,
  SendOutlined,
  SettingOutlined,
  UpOutlined,
  UserOutlined,
} from '@ant-design/icons';
import { PageContainer } from '@ant-design/pro-components';
import { useModel } from '@umijs/max';
import {
  Alert,
  App,
  Button,
  Drawer,
  Input,
  Popconfirm,
  Segmented,
  Select,
  Space,
  Switch,
  Tag,
  Tooltip,
} from 'antd';
import { useEffect, useRef, useState } from 'react';
import { Blank, LoadError, Loading, useJob } from '@/components/common';
import DocManagerDrawer, {
  DocManagerActions,
} from '@/components/knowledge/DocManagerDrawer';
import { renderFormattedAnswer } from '@/components/knowledge/markdownRender';
import TraceStepsPanel, {
  EvidenceHitsDrawer,
  upsertStep,
} from '@/components/knowledge/TraceStepsPanel';
import VoiceInputButton, {
  appendTranscribedText,
} from '@/components/studio/VoiceInputButton';
import UserProfileDrawer from '@/components/UserProfileDrawer';
import {
  date,
  deleteKnowledgeSession,
  getKnowledgeSession,
  type KnowledgeChatTurn,
  type KnowledgeDoc,
  type KnowledgeExecutionStep,
  type KnowledgeQueryResponse,
  type KnowledgeSessionSummary,
  label,
  listKnowledgeDocs,
  listKnowledgeSessions,
  type PersistedKnowledgeMessage,
  queryKnowledgeStream,
} from '@/services/api';

type StarterPrompt = {
  tag: string;
  question: string;
};

type ChatMessage = {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: string;
  pending?: boolean;
  error?: string;
  sourceQuery?: string;
  steps?: KnowledgeExecutionStep[];
  response?: KnowledgeQueryResponse;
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

const MODE_LABELS: Record<'hybrid' | 'bm25' | 'vector', string> = {
  hybrid: '混合 RRF',
  bm25: 'BM25 词法',
  vector: '向量语义',
};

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
  const [messages, setMessages] = useState<ChatMessage[]>([]);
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
      const restored: ChatMessage[] = detail.messages.map(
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
                    {MODE_LABELS[mode]} · Top {topK}
                    {useTools ? ' · Agent 工具' : ''}
                    {useRerank ? ' · Rerank' : ''}
                    {projectScope ? ' · 项目限定' : ''}
                  </small>
                </div>
              </div>
              <Space size={6}>
                {sessionTotalTokens > 0 && (
                  <Tag color="geekblue" style={{ marginInlineEnd: 0 }}>
                    本次 {sessionTotalTokens.toLocaleString()} tok
                    {sessionTotalTools > 0 ? ` · ${sessionTotalTools} 工具` : ''}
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
                  <div className="rag-welcome-icon" aria-hidden="true">
                    <RobotOutlined />
                  </div>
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
                messages.map((msg) => {
                  const res = msg.response;
                  const steps = msg.steps || res?.steps || [];
                  const traceHidden = !!collapsedTrace[msg.id];
                  const isOpen = !!expandedEvidence[msg.id];

                  if (msg.role === 'user') {
                    return (
                      <div key={msg.id} className="rag-msg-row rag-msg-user">
                        <div className="rag-msg-bubble-user">
                          <div className="rag-msg-user-text">{msg.content}</div>
                          <span className="rag-msg-time">{msg.createdAt}</span>
                        </div>
                        <span className="rag-avatar-user" aria-hidden="true">
                          <UserOutlined />
                        </span>
                      </div>
                    );
                  }

                  return (
                    <div key={msg.id} className="rag-msg-row rag-msg-assistant">
                      <span className="rag-avatar-ai" aria-hidden="true">
                        <RobotOutlined />
                      </span>
                      <div className="rag-msg-bubble-ai">
                        <TraceStepsPanel
                          messageId={msg.id}
                          steps={steps}
                          pending={msg.pending}
                          response={res}
                          collapsed={traceHidden}
                          expandedTools={expandedTools}
                          onToggleCollapse={() => toggleTrace(msg.id)}
                          onToggleToolDetail={toggleToolDetail}
                        />

                        {msg.pending && steps.length === 0 ? (
                          <div className="rag-typing">
                            <span
                              className="rag-typing-dots"
                              aria-hidden="true"
                            >
                              <i />
                              <i />
                              <i />
                            </span>
                            <span>正在连接知识库 Agent 并规划检索步骤…</span>
                          </div>
                        ) : msg.error ? (
                          <div className="rag-msg-error">
                            <Alert
                              type="error"
                              showIcon
                              title="检索回答失败"
                              description={msg.error}
                              action={
                                msg.sourceQuery && (
                                  <Button
                                    size="small"
                                    icon={<ReloadOutlined aria-hidden="true" />}
                                    onClick={() =>
                                      sendQuestion(msg.sourceQuery)
                                    }
                                  >
                                    重试
                                  </Button>
                                )
                              }
                            />
                          </div>
                        ) : msg.pending && msg.content ? (
                          <div className="rag-msg-body rag-msg-streaming">
                            {renderFormattedAnswer(
                              msg.content,
                              res?.mentioned_users || [],
                              setInspectUserId,
                            )}
                            <span
                              className="rag-stream-cursor"
                              aria-hidden="true"
                            />
                          </div>
                        ) : !msg.pending ? (
                          <>
                            <div className="rag-msg-body">
                              {renderFormattedAnswer(
                                msg.content,
                                res?.mentioned_users || [],
                                setInspectUserId,
                              )}
                            </div>

                            {res &&
                              res.mentioned_users &&
                              res.mentioned_users.length > 0 && (
                                <div className="rag-msg-users">
                                  <span className="rag-cite-label">
                                    相关成员
                                  </span>
                                  {res.mentioned_users.map((u) => (
                                    <button
                                      key={u.id}
                                      type="button"
                                      className="rag-user-chip"
                                      onClick={() => setInspectUserId(u.id)}
                                    >
                                      <UserOutlined aria-hidden="true" />
                                      <strong>{u.name}</strong>
                                      {u.real_name && (
                                        <span className="rag-user-chip-real">
                                          {u.real_name}
                                        </span>
                                      )}
                                      <span className="rag-user-chip-role">
                                        {u.role_label}
                                      </span>
                                    </button>
                                  ))}
                                </div>
                              )}

                            {res && res.citations.length > 0 && (
                              <div className="rag-msg-citations">
                                <span className="rag-cite-label">原文出处</span>
                                {res.citations.map((c) => (
                                  <button
                                    key={c.citation}
                                    type="button"
                                    className="rag-cite-pill"
                                    onClick={() => toggleEvidence(msg.id)}
                                  >
                                    {c.citation}
                                    {c.section ? ` · ${c.section}` : ''}
                                  </button>
                                ))}
                              </div>
                            )}

                            {res && (
                              <div className="rag-msg-footer">
                                <button
                                  type="button"
                                  className="rag-evidence-toggle"
                                  onClick={() => toggleEvidence(msg.id)}
                                >
                                  {isOpen ? (
                                    <UpOutlined aria-hidden="true" />
                                  ) : (
                                    <DownOutlined aria-hidden="true" />
                                  )}
                                  <span>
                                    {isOpen ? '收起' : '查看'}命中切片（
                                    {res.hits.length} 条）
                                  </span>
                                </button>
                                <div className="rag-msg-meta-pills">
                                  <span>
                                    {MODE_LABELS[res.mode] || res.mode}
                                  </span>
                                  {res.reranked && <span>Rerank</span>}
                                  <span>{res.latency_ms} ms</span>
                                  {res.usage?.total_tokens ? (
                                    <span>
                                      {res.usage.total_tokens} tokens
                                    </span>
                                  ) : null}
                                  <span>{label(res.answer_mode)}</span>
                                  {res.trace_id && (
                                    <span className="rag-trace-id-pill">
                                      {res.trace_id}
                                    </span>
                                  )}
                                  <span>{msg.createdAt}</span>
                                </div>
                              </div>
                            )}

                            {res && isOpen && (
                              <EvidenceHitsDrawer response={res} />
                            )}
                          </>
                        ) : null}
                      </div>
                    </div>
                  );
                })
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
                      {docs.length} 篇文档 · {totalChunks} 切片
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

      <Drawer
        title="历史对话与 Token 记录"
        open={historyOpen}
        onClose={() => setHistoryOpen(false)}
        width={420}
        extra={
          isAdmin && (
            <Segmented
              size="small"
              value={historyScope}
              onChange={(v) => setHistoryScope(v as 'mine' | 'all')}
              options={[
                { label: '我的对话', value: 'mine' },
                { label: '全员对话', value: 'all' },
              ]}
            />
          )
        }
      >
        {loadingSessions && !sessions.length ? (
          <Loading />
        ) : sessions.length ? (
          <div className="rag-history-list">
            {sessions.map((sess) => (
              <div
                key={sess.id}
                className={
                  'rag-history-row' +
                  (activeSessionId === sess.id ? ' is-active' : '')
                }
              >
                <button
                  type="button"
                  className="rag-history-main"
                  onClick={() => void openHistorySession(sess.id)}
                >
                  <strong>{sess.title}</strong>
                  <div className="rag-history-meta">
                    <span>{Math.ceil(sess.message_count / 2)} 轮对话</span>
                    <span>{sess.total_tokens.toLocaleString()} tok</span>
                    {sess.total_tool_calls > 0 && (
                      <span>{sess.total_tool_calls} 次工具</span>
                    )}
                    {historyScope === 'all' && sess.owner_name && (
                      <span>{sess.owner_name}</span>
                    )}
                    <span>{date(sess.updated_at)}</span>
                  </div>
                </button>
                <Popconfirm
                  title="删除这条历史对话？"
                  okText="删除"
                  cancelText="取消"
                  onConfirm={async () => {
                    await deleteKnowledgeSession(token, sess.id);
                    if (activeSessionId === sess.id) clearConversation();
                    loadSessions();
                  }}
                >
                  <Button
                    type="text"
                    danger
                    size="small"
                    aria-label="删除对话"
                    icon={<DeleteOutlined aria-hidden="true" />}
                  />
                </Popconfirm>
              </div>
            ))}
          </div>
        ) : (
          <Blank text="暂无历史对话，发送消息后将自动保存。" />
        )}
      </Drawer>

      <UserProfileDrawer
        token={token}
        userId={inspectUserId}
        onClose={() => setInspectUserId(null)}
      />
    </PageContainer>
  );
}

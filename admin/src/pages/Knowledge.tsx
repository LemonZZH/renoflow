import {
  BookOutlined,
  CheckCircleFilled,
  ClearOutlined,
  CloseCircleFilled,
  DatabaseOutlined,
  DeleteOutlined,
  DownOutlined,
  FileTextOutlined,
  HistoryOutlined,
  InboxOutlined,
  LoadingOutlined,
  MessageOutlined,
  PlusOutlined,
  ReloadOutlined,
  RobotOutlined,
  SafetyCertificateOutlined,
  SearchOutlined,
  SendOutlined,
  SettingOutlined,
  ToolOutlined,
  UploadOutlined,
  UpOutlined,
  UserOutlined,
} from '@ant-design/icons';
import {
  ModalForm,
  PageContainer,
  ProCard,
  ProFormSelect,
  ProFormText,
  ProFormTextArea,
} from '@ant-design/pro-components';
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
  Upload,
  type UploadFile,
} from 'antd';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { Blank, LoadError, Loading, useJob } from '@/components/common';
import UserProfileDrawer from '@/components/UserProfileDrawer';
import {
  createKnowledgeDoc,
  date,
  deleteKnowledgeDoc,
  deleteKnowledgeSession,
  type DirectoryUser,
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
  seedKnowledge,
  uploadKnowledgeDoc,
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

const VISIBILITY_OPTIONS = [
  { label: '组织共享（企业与客户均可见）', value: 'org_shared' },
  { label: '项目范围（仅关联项目可见）', value: 'project_scoped' },
  { label: '仅企业内部（客户不可检索）', value: 'staff_internal' },
];

const MODE_LABELS: Record<'hybrid' | 'bm25' | 'vector', string> = {
  hybrid: '混合 RRF',
  bm25: 'BM25 词法',
  vector: '向量语义',
};

const TOOL_LABELS: Record<string, string> = {
  search_knowledge_base: '检索知识库切片',
  lookup_renovation_standard: '查询标准工序与工期',
  list_workspace_knowledge_docs: '列出已授权文档清单',
  lookup_workspace_directory: '查询角色与成员名录',
};

function formatClock(d: Date): string {
  return d.toLocaleTimeString('zh-CN', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

function summarizeArgs(args?: Record<string, unknown>): string {
  if (!args || !Object.keys(args).length) return '无参数';
  return Object.entries(args)
    .map(([k, v]) => `${k}=${typeof v === 'string' ? `"${v}"` : JSON.stringify(v)}`)
    .join(' · ');
}

function upsertStep(
  list: KnowledgeExecutionStep[],
  next: KnowledgeExecutionStep,
): KnowledgeExecutionStep[] {
  const idx = list.findIndex((item) => item.id === next.id);
  if (idx === -1) return [...list, next];
  const copy = [...list];
  copy[idx] = next;
  return copy;
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function renderUserMentionsOnly(
  text: string,
  userLookup: Map<string, DirectoryUser>,
  nameRegex: RegExp | null,
  onSelectUser: (userId: string) => void,
  keyPrefix: string,
): ReactNode[] {
  if (!nameRegex) return [text];
  const parts = text.split(nameRegex);
  return parts.map((part, idx) => {
    if (!part) return null;
    const matched = userLookup.get(part);
    if (matched) {
      return (
        <button
          key={`${keyPrefix}-u-${idx}`}
          type="button"
          className="rag-inline-user"
          onClick={() => onSelectUser(matched.id)}
        >
          <UserOutlined aria-hidden="true" />
          <span>{part}</span>
        </button>
      );
    }
    return <span key={`${keyPrefix}-t-${idx}`}>{part}</span>;
  });
}

function renderInlineRichText(
  text: string,
  mentionedUsers: DirectoryUser[],
  onSelectUser: (userId: string) => void,
): ReactNode[] {
  const userLookup = new Map<string, DirectoryUser>();
  const names: string[] = [];
  for (const u of mentionedUsers) {
    if (u.name && u.name.length >= 2) {
      userLookup.set(u.name, u);
      names.push(u.name);
    }
    if (u.real_name && u.real_name.length >= 2) {
      userLookup.set(u.real_name, u);
      names.push(u.real_name);
    }
  }
  const uniqueNames = Array.from(new Set(names)).sort(
    (a, b) => b.length - a.length,
  );
  const nameRegex = uniqueNames.length
    ? new RegExp(`(${uniqueNames.map(escapeRegExp).join('|')})`, 'g')
    : null;
  const tokenRegex = /(\*\*[^*]+\*\*|\*[^*\n]+\*|`[^`]+`|\[[^\]]+\sp\.\d+\])/g;
  const parts = text.split(tokenRegex);
  return parts.map((part, idx) => {
    if (!part) return null;
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={`b-${idx}`}>
          {renderUserMentionsOnly(
            part.slice(2, -2),
            userLookup,
            nameRegex,
            onSelectUser,
            `b${idx}`,
          )}
        </strong>
      );
    }
    if (part.startsWith('*') && part.endsWith('*') && part.length > 2) {
      return (
        <em key={`em-${idx}`} className="rag-inline-em">
          {renderUserMentionsOnly(
            part.slice(1, -1),
            userLookup,
            nameRegex,
            onSelectUser,
            `em${idx}`,
          )}
        </em>
      );
    }
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      return (
        <code key={`code-${idx}`} className="rag-inline-code">
          {part.slice(1, -1)}
        </code>
      );
    }
    if (/^\[[^\]]+\sp\.\d+\]$/.test(part)) {
      return (
        <span key={`c-${idx}`} className="rag-inline-cite">
          {part}
        </span>
      );
    }
    return (
      <span key={`s-${idx}`}>
        {renderUserMentionsOnly(
          part,
          userLookup,
          nameRegex,
          onSelectUser,
          `s${idx}`,
        )}
      </span>
    );
  });
}

function isTableSeparator(line: string): boolean {
  const t = line.trim();
  if (!t.includes('-')) return false;
  return /^\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)+\|?$/.test(t);
}

function isTableRow(line: string): boolean {
  const t = line.trim();
  if (!t || !t.includes('|')) return false;
  const cells = splitTableCells(t);
  return cells.length >= 2;
}

function splitTableCells(line: string): string[] {
  let trimmed = line.trim();
  if (trimmed.startsWith('|')) trimmed = trimmed.slice(1);
  if (trimmed.endsWith('|') && !trimmed.endsWith('\\|')) {
    trimmed = trimmed.slice(0, -1);
  }
  return trimmed
    .split(/(?<!\\)\|/)
    .map((cell) => cell.replace(/\\\|/g, '|').trim());
}

function parseTableAlignments(sepLine: string): ('left' | 'center' | 'right')[] {
  return splitTableCells(sepLine).map((cell) => {
    const c = cell.trim();
    if (c.startsWith(':') && c.endsWith(':')) return 'center';
    if (c.endsWith(':')) return 'right';
    return 'left';
  });
}

function renderFormattedAnswer(
  text: string,
  mentionedUsers: DirectoryUser[],
  onSelectUser: (userId: string) => void,
): ReactNode {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const blocks: ReactNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const rawLine = lines[i];
    const trimmed = rawLine.trim();

    if (!trimmed) {
      if (blocks.length > 0) {
        blocks.push(<div key={`sp-${i}`} className="rag-msg-gap" />);
      }
      i += 1;
      continue;
    }

    // GFM Markdown Table: header row + separator row (allow an optional blank line between them)
    if (isTableRow(trimmed)) {
      let sepIdx = i + 1;
      if (sepIdx < lines.length && !lines[sepIdx].trim()) {
        sepIdx += 1;
      }
      if (sepIdx < lines.length && isTableSeparator(lines[sepIdx])) {
        const headers = splitTableCells(trimmed);
        const aligns = parseTableAlignments(lines[sepIdx]);
        const bodyRows: string[][] = [];
        let j = sepIdx + 1;
        while (j < lines.length) {
          const nextTrim = lines[j].trim();
          if (!nextTrim) {
            if (j + 1 < lines.length && isTableRow(lines[j + 1])) {
              j += 1;
              continue;
            }
            break;
          }
          if (!isTableRow(nextTrim) || isTableSeparator(nextTrim)) break;
          bodyRows.push(splitTableCells(nextTrim));
          j += 1;
        }
        blocks.push(
          <div key={`tbl-${i}`} className="rag-md-table-wrap">
            <table className="rag-md-table">
              <thead>
                <tr>
                  {headers.map((h, colIdx) => (
                    <th
                      key={`th-${colIdx}`}
                      style={{ textAlign: aligns[colIdx] || 'left' }}
                    >
                      {renderInlineRichText(h, mentionedUsers, onSelectUser)}
                    </th>
                  ))}
                </tr>
              </thead>
              {bodyRows.length > 0 && (
                <tbody>
                  {bodyRows.map((row, rowIdx) => (
                    <tr key={`tr-${rowIdx}`}>
                      {headers.map((_, colIdx) => (
                        <td
                          key={`td-${rowIdx}-${colIdx}`}
                          style={{ textAlign: aligns[colIdx] || 'left' }}
                        >
                          {renderInlineRichText(
                            row[colIdx] || '',
                            mentionedUsers,
                            onSelectUser,
                          )}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              )}
            </table>
          </div>,
        );
        i = j;
        continue;
      }
    }

    // Markdown heading
    const headingMatch = /^(#{1,4})\s+(.+)$/.exec(trimmed);
    if (headingMatch) {
      blocks.push(
        <div
          key={`h-${i}`}
          className={`rag-md-heading level-${headingMatch[1].length}`}
        >
          {renderInlineRichText(headingMatch[2], mentionedUsers, onSelectUser)}
        </div>,
      );
      i += 1;
      continue;
    }

    // Horizontal rule
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      blocks.push(<hr key={`hr-${i}`} className="rag-md-hr" />);
      i += 1;
      continue;
    }

    // Blockquote
    if (trimmed.startsWith('> ')) {
      blocks.push(
        <blockquote key={`bq-${i}`} className="rag-md-quote">
          {renderInlineRichText(trimmed.slice(2), mentionedUsers, onSelectUser)}
        </blockquote>,
      );
      i += 1;
      continue;
    }

    // Unordered list item
    if (
      trimmed.startsWith('- ') ||
      trimmed.startsWith('* ') ||
      trimmed.startsWith('• ')
    ) {
      blocks.push(
        <div key={`li-${i}`} className="rag-msg-bullet">
          <span className="rag-msg-dot" aria-hidden="true" />
          <div>
            {renderInlineRichText(
              trimmed.slice(2),
              mentionedUsers,
              onSelectUser,
            )}
          </div>
        </div>,
      );
      i += 1;
      continue;
    }

    // Ordered list item
    const orderedMatch = /^(\d+)\.\s+(.+)$/.exec(trimmed);
    if (orderedMatch) {
      blocks.push(
        <div key={`ol-${i}`} className="rag-msg-ordered">
          <span className="rag-msg-ord-num">{orderedMatch[1]}.</span>
          <div>
            {renderInlineRichText(
              orderedMatch[2],
              mentionedUsers,
              onSelectUser,
            )}
          </div>
        </div>,
      );
      i += 1;
      continue;
    }

    blocks.push(
      <p key={`p-${i}`} className="rag-msg-para">
        {renderInlineRichText(rawLine, mentionedUsers, onSelectUser)}
      </p>,
    );
    i += 1;
  }

  return blocks;
}

function renderStepIcon(step: KnowledgeExecutionStep): ReactNode {
  if (step.status === 'running') {
    return <LoadingOutlined className="rag-step-ico is-running" spin />;
  }
  if (step.status === 'error') {
    return <CloseCircleFilled className="rag-step-ico is-error" />;
  }
  if (step.kind === 'tool_call') {
    return <ToolOutlined className="rag-step-ico is-tool" />;
  }
  if (step.kind === 'retrieval') {
    return <SearchOutlined className="rag-step-ico is-done" />;
  }
  if (step.kind === 'prepare') {
    return <SafetyCertificateOutlined className="rag-step-ico is-done" />;
  }
  return <CheckCircleFilled className="rag-step-ico is-done" />;
}

export default function Knowledge() {
  const { initialState } = useModel('@@initialState');
  const workspace = useModel('workspace');
  const token = initialState?.token || '';
  const { message, modal } = App.useApp();
  const { run, busy } = useJob();

  const [docs, setDocs] = useState<KnowledgeDoc[]>([]);
  const [loadingDocs, setLoadingDocs] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [version, setVersion] = useState(0);
  const [inspectUserId, setInspectUserId] = useState<string | null>(null);

  const [visFilter, setVisFilter] = useState<string>('all');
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
  const [uploadFiles, setUploadFiles] = useState<UploadFile[]>([]);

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

  const filteredDocs = docs.filter(
    (d) => visFilter === 'all' || d.visibility === visFilter,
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
        <Button
          key="seed"
          icon={<DatabaseOutlined aria-hidden="true" />}
          loading={busy}
          onClick={() =>
            run(async () => {
              const seeded = await seedKnowledge(token);
              reload();
              message.success(`内置家装知识库已就绪（共 ${seeded.length} 篇）`);
            })
          }
        >
          导入内置家装知识库
        </Button>,
        <ModalForm
          key="upload"
          title="上传文件到知识库"
          width={560}
          trigger={
            <Button icon={<UploadOutlined aria-hidden="true" />}>
              上传文件入库
            </Button>
          }
          onOpenChange={(open) => {
            if (!open) setUploadFiles([]);
          }}
          onFinish={async (values) => {
            const file = uploadFiles[0]?.originFileObj;
            if (!file) {
              message.warning('请先选择要上传的 TXT、MD、PDF 或 DOCX 文件');
              return false;
            }
            return run(async () => {
              const form = new FormData();
              form.set('file', file);
              if (values.title) form.set('title', values.title);
              form.set('visibility', values.visibility || 'org_shared');
              if (values.project_id) form.set('project_id', values.project_id);
              await uploadKnowledgeDoc(token, form);
              setUploadFiles([]);
              reload();
            }, '文档已切片并写入知识库索引。');
          }}
        >
          <Upload.Dragger
            maxCount={1}
            accept=".txt,.md,.pdf,.docx"
            fileList={uploadFiles}
            beforeUpload={() => false}
            onChange={({ fileList }) => setUploadFiles(fileList.slice(-1))}
            style={{ marginBottom: 16 }}
          >
            <p className="ant-upload-drag-icon">
              <InboxOutlined aria-hidden="true" />
            </p>
            <p className="ant-upload-text">点击或拖拽上传知识库文件</p>
            <p className="ant-upload-hint">
              支持 TXT、MD、PDF（自动保留页码）、DOCX（自动拆分正文与表格）
            </p>
          </Upload.Dragger>
          <ProFormText
            name="title"
            label="文档标题（选填）"
            placeholder="留空默认使用文件名"
            fieldProps={{ maxLength: 240 }}
          />
          <ProFormSelect
            name="visibility"
            label="可见与权限范围"
            initialValue="org_shared"
            options={VISIBILITY_OPTIONS}
            fieldProps={{ virtual: false }}
            rules={[{ required: true }]}
          />
          <ProFormSelect
            name="project_id"
            label="关联项目（仅项目范围文档选填）"
            options={projectOptions}
            placeholder="留空表示不限定具体项目"
            fieldProps={{ virtual: false, allowClear: true }}
          />
        </ModalForm>,
        <ModalForm
          key="paste"
          title="粘贴 Markdown / 文本入库"
          width={620}
          trigger={
            <Button type="primary" icon={<PlusOutlined aria-hidden="true" />}>
              新建文档
            </Button>
          }
          onFinish={async (values) =>
            run(async () => {
              await createKnowledgeDoc(token, {
                title: values.title,
                content: values.content,
                visibility: values.visibility || 'org_shared',
                project_id: values.project_id || null,
              });
              reload();
            }, '知识库文档已切片入库。')
          }
        >
          <ProFormText
            name="title"
            label="文档标题"
            placeholder="例如：深圳旧房水电改造验收标准"
            rules={[{ required: true, message: '请填写文档标题' }]}
            fieldProps={{ maxLength: 240 }}
          />
          <ProFormSelect
            name="visibility"
            label="可见与权限范围"
            initialValue="org_shared"
            options={VISIBILITY_OPTIONS}
            fieldProps={{ virtual: false }}
            rules={[{ required: true }]}
          />
          <ProFormSelect
            name="project_id"
            label="关联项目（选填）"
            options={projectOptions}
            placeholder="留空表示不限定具体项目"
            fieldProps={{ virtual: false, allowClear: true }}
          />
          <ProFormTextArea
            name="content"
            label="文档正文（支持 Markdown 标题分节）"
            placeholder="# 章节标题&#10;输入工艺规范、报价口径或项目补充说明..."
            rules={[{ required: true, message: '请填写文档内容' }]}
            fieldProps={{ rows: 8, maxLength: 60000 }}
          />
        </ModalForm>,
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
                    {useTools ? 'Agent 工具调用开启' : '直接检索模式'} ·{' '}
                    {MODE_LABELS[mode]} · {useRerank ? 'Rerank 开启' : '无重排'}{' '}
                    · Top {topK}
                    {projectScope ? ' · 限定项目' : ''}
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
                  const toolCount = steps.filter(
                    (s) => s.kind === 'tool_call',
                  ).length;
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
                        {steps.length > 0 && (
                          <div className="rag-trace-panel">
                            <button
                              type="button"
                              className="rag-trace-head"
                              onClick={() => toggleTrace(msg.id)}
                            >
                              <span className="rag-trace-head-left">
                                {msg.pending ? (
                                  <LoadingOutlined
                                    className="rag-step-ico is-running"
                                    spin
                                  />
                                ) : (
                                  <ToolOutlined className="rag-step-ico is-tool" />
                                )}
                                <strong>
                                  {msg.pending
                                    ? 'Agent 正在执行检索与工具调用'
                                    : '执行轨迹与工具调用'}
                                </strong>
                                <span className="rag-trace-counts">
                                  {steps.length} 步
                                  {toolCount > 0
                                    ? ` · ${toolCount} 次工具调用`
                                    : ''}
                                </span>
                              </span>
                              <span className="rag-trace-chevron">
                                {traceHidden ? (
                                  <DownOutlined aria-hidden="true" />
                                ) : (
                                  <UpOutlined aria-hidden="true" />
                                )}
                              </span>
                            </button>

                            {!traceHidden && (
                              <div className="rag-trace-list">
                                {steps.map((step) => {
                                  const toolKey = `${msg.id}:${step.id}`;
                                  const toolOpen = !!expandedTools[toolKey];
                                  if (step.kind === 'tool_call') {
                                    return (
                                      <div
                                        key={step.id}
                                        className={`rag-tool-card is-${step.status}`}
                                      >
                                        <button
                                          type="button"
                                          className="rag-tool-card-head"
                                          onClick={() =>
                                            toggleToolDetail(toolKey)
                                          }
                                        >
                                          <span className="rag-tool-card-main">
                                            {renderStepIcon(step)}
                                            <code className="rag-tool-name">
                                              {step.tool_name}
                                            </code>
                                            <span className="rag-tool-alias">
                                              {TOOL_LABELS[
                                                step.tool_name || ''
                                              ] || step.title}
                                            </span>
                                            <span className="rag-tool-mode-pill">
                                              {step.tool_mode ===
                                              'write_proposal'
                                                ? '待审批写入'
                                                : '只读'}
                                            </span>
                                          </span>
                                          <span className="rag-tool-card-right">
                                            {step.status !== 'running' && (
                                              <span className="rag-step-ms">
                                                {step.latency_ms} ms
                                              </span>
                                            )}
                                            {toolOpen ? (
                                              <UpOutlined aria-hidden="true" />
                                            ) : (
                                              <DownOutlined aria-hidden="true" />
                                            )}
                                          </span>
                                        </button>

                                        <div className="rag-tool-card-sub">
                                          <span className="rag-tool-args-inline">
                                            参数：{summarizeArgs(step.arguments)}
                                          </span>
                                          <span className="rag-tool-summary-inline">
                                            {step.result_summary || step.detail}
                                          </span>
                                        </div>

                                        {toolOpen && (
                                          <div className="rag-tool-io">
                                            <div>
                                              <span className="rag-tool-io-label">
                                                输入参数 (Arguments)
                                              </span>
                                              <pre>
                                                {JSON.stringify(
                                                  step.arguments || {},
                                                  null,
                                                  2,
                                                )}
                                              </pre>
                                            </div>
                                            {step.result_preview && (
                                              <div>
                                                <span className="rag-tool-io-label">
                                                  返回摘要 (Result)
                                                </span>
                                                <pre>
                                                  {JSON.stringify(
                                                    step.result_preview,
                                                    null,
                                                    2,
                                                  )}
                                                </pre>
                                              </div>
                                            )}
                                          </div>
                                        )}
                                      </div>
                                    );
                                  }

                                  return (
                                    <div
                                      key={step.id}
                                      className={`rag-trace-step is-${step.status}`}
                                    >
                                      {renderStepIcon(step)}
                                      <span className="rag-step-title">
                                        {step.title}
                                      </span>
                                      <span className="rag-step-detail">
                                        {step.detail}
                                      </span>
                                      {step.status !== 'running' && (
                                        <span className="rag-step-ms">
                                          {step.latency_ms} ms
                                        </span>
                                      )}
                                    </div>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        )}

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
                              <div className="rag-evidence-drawer">
                                {res.retrieval_query &&
                                  res.retrieval_query !== res.query && (
                                    <div className="rag-rewrite-note">
                                      上下文补全检索词：{res.retrieval_query}
                                    </div>
                                  )}
                                {res.hits.length ? (
                                  <div className="rag-hits-list">
                                    {res.hits.map((hit, idx) => (
                                      <article
                                        className="rag-hit-card"
                                        key={hit.chunk_id}
                                      >
                                        <div className="rag-hit-head">
                                          <Space wrap size={6}>
                                            <Tag color="processing">
                                              #{idx + 1}
                                            </Tag>
                                            <strong>{hit.citation}</strong>
                                            {hit.section && (
                                              <Tag>{hit.section}</Tag>
                                            )}
                                            <Tag
                                              color={
                                                hit.visibility ===
                                                'staff_internal'
                                                  ? 'red'
                                                  : hit.visibility ===
                                                      'customer_private'
                                                    ? 'purple'
                                                    : 'default'
                                              }
                                            >
                                              {label(hit.visibility)}
                                            </Tag>
                                          </Space>
                                          <Space
                                            wrap
                                            size={4}
                                            className="rag-score-pills"
                                          >
                                            <Tag>
                                              Rerank{' '}
                                              {hit.rerank_score.toFixed(3)}
                                            </Tag>
                                            <Tag>
                                              RRF {hit.rrf_score.toFixed(4)}
                                            </Tag>
                                            <Tag>
                                              BM25 {hit.bm25_score.toFixed(2)}
                                            </Tag>
                                            <Tag>
                                              Vec {hit.vector_score.toFixed(3)}
                                            </Tag>
                                          </Space>
                                        </div>
                                        <p className="rag-hit-content">
                                          {hit.content}
                                        </p>
                                      </article>
                                    ))}
                                  </div>
                                ) : (
                                  <Blank text="当前权限范围内未命中相关切片。" />
                                )}
                              </div>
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
                  placeholder="输入家装工艺、机电点位、报价口径或质保问题… 支持连续追问与工具调用"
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
                  <span className="rag-composer-hint">
                    已索引 {docs.length} 篇文档 · {totalChunks} 个切片
                  </span>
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

        <div className="rag-side-column">
          <ProCard
            variant="outlined"
            title={
              <Space>
                <BookOutlined aria-hidden="true" />
                已索引文档库
              </Space>
            }
            extra={<Tag>{filteredDocs.length} 篇</Tag>}
          >
            <div style={{ marginBottom: 12 }}>
              <Select
                virtual={false}
                aria-label="按可见范围筛选文档"
                style={{ width: '100%' }}
                value={visFilter}
                onChange={setVisFilter}
                options={[
                  { label: '全部可见文档', value: 'all' },
                  { label: '组织共享', value: 'org_shared' },
                  { label: '项目范围', value: 'project_scoped' },
                  { label: '仅企业内部', value: 'staff_internal' },
                  { label: '客户私有附件', value: 'customer_private' },
                ]}
              />
            </div>

            {loadingDocs ? (
              <Loading />
            ) : filteredDocs.length ? (
              <div className="rag-doc-list rag-doc-list-scroll">
                {filteredDocs.map((doc) => (
                  <div className="rag-doc-row" key={doc.id}>
                    <FileTextOutlined
                      aria-hidden="true"
                      className="rag-doc-icon"
                    />
                    <div className="rag-doc-meta">
                      <strong>{doc.title}</strong>
                      <Space wrap size={4} style={{ marginTop: 4 }}>
                        <Tag>{label(doc.source_type)}</Tag>
                        <Tag
                          color={
                            doc.visibility === 'staff_internal'
                              ? 'red'
                              : doc.visibility === 'org_shared'
                                ? 'green'
                                : 'default'
                          }
                        >
                          {label(doc.visibility)}
                        </Tag>
                        <Tag>{doc.chunk_count} 切片</Tag>
                      </Space>
                      <small>{date(doc.created_at)}</small>
                    </div>
                    <div className="rag-doc-actions">
                      <Tooltip title="针对此文档提问">
                        <Button
                          type="text"
                          size="small"
                          aria-label={`询问 ${doc.title}`}
                          icon={<MessageOutlined aria-hidden="true" />}
                          disabled={sending}
                          onClick={() =>
                            sendQuestion(
                              `请结合原文总结《${doc.title}》的核心规范与关键注意事项。`,
                            )
                          }
                        />
                      </Tooltip>
                      {doc.source_type === 'kb' && (
                        <Button
                          type="text"
                          danger
                          size="small"
                          aria-label={`删除 ${doc.title}`}
                          icon={<DeleteOutlined aria-hidden="true" />}
                          loading={busy}
                          onClick={() =>
                            modal.confirm({
                              title: `删除知识库文档「${doc.title}」？`,
                              content:
                                '将同时删除该文档生成的全部向量与文本切片，无法恢复。',
                              okText: '确认删除',
                              cancelText: '取消',
                              okButtonProps: { danger: true },
                              onOk: () =>
                                run(async () => {
                                  await deleteKnowledgeDoc(token, doc.id);
                                  reload();
                                }, '文档已删除。'),
                            })
                          }
                        />
                      )}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <Blank
                text="暂无已索引文档"
                action={
                  <Button
                    type="primary"
                    loading={busy}
                    onClick={() =>
                      run(async () => {
                        await seedKnowledge(token);
                        reload();
                      }, '已导入内置家装知识库。')
                    }
                  >
                    一键导入内置知识库
                  </Button>
                }
              />
            )}
          </ProCard>
        </div>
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

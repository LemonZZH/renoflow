import {
  DownOutlined,
  ReloadOutlined,
  RobotOutlined,
  UpOutlined,
  UserOutlined,
} from '@ant-design/icons';
import { Alert, Button } from 'antd';
import {
  type KnowledgeExecutionStep,
  type KnowledgeQueryResponse,
  label,
} from '@/services/api';
import { renderFormattedAnswer } from './markdownRender';
import TraceStepsPanel, { EvidenceHitsDrawer } from './TraceStepsPanel';

export type KnowledgeChatMessage = {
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

export const KNOWLEDGE_MODE_LABELS: Record<'hybrid' | 'bm25' | 'vector', string> =
  {
    hybrid: '混合 RRF',
    bm25: 'BM25 词法',
    vector: '向量语义',
  };

export interface KnowledgeMessageItemProps {
  msg: KnowledgeChatMessage;
  traceHidden: boolean;
  isOpen: boolean;
  expandedTools: Record<string, boolean>;
  sendQuestion: (q?: string) => void;
  setInspectUserId: (id: string | null) => void;
  toggleTrace: (msgId: string) => void;
  toggleToolDetail: (toolKey: string) => void;
  toggleEvidence: (msgId: string) => void;
}

export default function KnowledgeMessageItem({
  msg,
  traceHidden,
  isOpen,
  expandedTools,
  sendQuestion,
  setInspectUserId,
  toggleTrace,
  toggleToolDetail,
  toggleEvidence,
}: KnowledgeMessageItemProps) {
  const res = msg.response;
  const steps = msg.steps || res?.steps || [];

  if (msg.role === 'user') {
    return (
      <div className="rag-msg-row rag-msg-user">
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
    <div className="rag-msg-row rag-msg-assistant">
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
            <span className="rag-typing-dots" aria-hidden="true">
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
                    onClick={() => sendQuestion(msg.sourceQuery)}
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
            <span className="rag-stream-cursor" aria-hidden="true" />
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

            {res && res.mentioned_users && res.mentioned_users.length > 0 && (
              <div className="rag-msg-users">
                <span className="rag-cite-label">相关成员</span>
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
                      <span className="rag-user-chip-real">{u.real_name}</span>
                    )}
                    <span className="rag-user-chip-role">{u.role_label}</span>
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
                    {c.section ? `，${c.section}` : ''}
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
                    {isOpen ? '收起' : '查看'}命中切片（{res.hits.length} 条）
                  </span>
                </button>
                <div className="rag-msg-meta-pills">
                  <span>{KNOWLEDGE_MODE_LABELS[res.mode] || res.mode}</span>
                  {res.reranked && <span>Rerank</span>}
                  <span>{res.latency_ms} ms</span>
                  {res.usage?.total_tokens ? (
                    <span>{res.usage.total_tokens} tokens</span>
                  ) : null}
                  <span>{label(res.answer_mode)}</span>
                  {res.trace_id && (
                    <span className="rag-trace-id-pill">{res.trace_id}</span>
                  )}
                  <span>{msg.createdAt}</span>
                </div>
              </div>
            )}

            {res && isOpen && <EvidenceHitsDrawer response={res} />}
          </>
        ) : null}
      </div>
    </div>
  );
}

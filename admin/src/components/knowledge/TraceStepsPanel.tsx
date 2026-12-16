import {
  CheckCircleFilled,
  CloseCircleFilled,
  DownOutlined,
  ExclamationCircleFilled,
  LoadingOutlined,
  SafetyCertificateOutlined,
  SearchOutlined,
  ToolOutlined,
  UpOutlined,
} from '@ant-design/icons';
import { Space, Tag, Tooltip } from 'antd';
import type { ReactNode } from 'react';
import { Blank } from '@/components/common';
import {
  type KnowledgeCitationCheck,
  type KnowledgeExecutionStep,
  type KnowledgeQueryResponse,
  label,
} from '@/services/api';

export const TOOL_LABELS: Record<string, string> = {
  search_knowledge_base: '检索知识库切片',
  lookup_renovation_standard: '查询标准工序与工期',
  list_workspace_knowledge_docs: '列出已授权文档清单',
  lookup_workspace_directory: '查询角色与成员名录',
};

export function upsertStep(
  list: KnowledgeExecutionStep[],
  next: KnowledgeExecutionStep,
): KnowledgeExecutionStep[] {
  const idx = list.findIndex((item) => item.id === next.id);
  if (idx === -1) return [...list, next];
  const copy = [...list];
  copy[idx] = next;
  return copy;
}

function summarizeArgs(args?: Record<string, unknown>): string {
  if (!args || !Object.keys(args).length) return '无参数';
  return Object.entries(args)
    .map(
      ([k, v]) =>
        `${k}=${typeof v === 'string' ? `"${v}"` : JSON.stringify(v)}`,
    )
    .join(' · ');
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

function renderCitationBadge(check?: KnowledgeCitationCheck): ReactNode {
  if (!check) return null;
  if (check.status === 'verified') {
    return (
      <Tooltip
        title={`正文共引用 ${check.total_refs} 处，已核验 ${check.verified_count} 处全部落盘`}
      >
        <Tag
          color="success"
          icon={<CheckCircleFilled aria-hidden="true" />}
          style={{ marginInlineEnd: 0 }}
        >
          引用已核验 {check.verified_count}/{check.total_refs}
        </Tag>
      </Tooltip>
    );
  }
  if (check.status === 'ungrounded_detected') {
    return (
      <Tooltip
        title={`检测到 ${check.ungrounded_count} 处未匹配检索切片的引用：${check.ungrounded_refs.join('、')}`}
      >
        <Tag
          color="warning"
          icon={<ExclamationCircleFilled aria-hidden="true" />}
          style={{ marginInlineEnd: 0 }}
        >
          未落盘引用 {check.ungrounded_count} 处
        </Tag>
      </Tooltip>
    );
  }
  if (check.status === 'refused') {
    return (
      <Tag color="error" style={{ marginInlineEnd: 0 }}>
        安全拒答
      </Tag>
    );
  }
  if (check.status === 'no_citations') {
    return (
      <Tag color="default" style={{ marginInlineEnd: 0 }}>
        无正文引用
      </Tag>
    );
  }
  return null;
}

export interface TraceStepsPanelProps {
  messageId: string;
  steps: KnowledgeExecutionStep[];
  pending?: boolean;
  response?: KnowledgeQueryResponse;
  collapsed: boolean;
  expandedTools: Record<string, boolean>;
  onToggleCollapse: () => void;
  onToggleToolDetail: (toolKey: string) => void;
}

export default function TraceStepsPanel({
  messageId,
  steps,
  pending,
  response,
  collapsed,
  expandedTools,
  onToggleCollapse,
  onToggleToolDetail,
}: TraceStepsPanelProps) {
  const isRefused =
    Boolean(response?.refused) || response?.answer_mode === 'refused';
  const citationCheck = response?.citation_check;
  const hasVerdictBadges = !pending && (isRefused || Boolean(citationCheck));

  if (!steps.length && !hasVerdictBadges) return null;

  const toolCount = steps.filter((s) => s.kind === 'tool_call').length;

  return (
    <div className="rag-trace-panel">
      {steps.length > 0 && (
        <button
          type="button"
          className="rag-trace-head"
          onClick={onToggleCollapse}
        >
          <span className="rag-trace-head-left">
            {pending ? (
              <LoadingOutlined className="rag-step-ico is-running" spin />
            ) : (
              <ToolOutlined className="rag-step-ico is-tool" />
            )}
            <strong>
              {pending ? 'Agent 正在执行检索与工具调用' : '执行轨迹与工具调用'}
            </strong>
            <span className="rag-trace-counts">
              {steps.length} 步
              {toolCount > 0 ? ` · ${toolCount} 次工具调用` : ''}
            </span>
          </span>
          <span className="rag-trace-chevron">
            {collapsed ? (
              <DownOutlined aria-hidden="true" />
            ) : (
              <UpOutlined aria-hidden="true" />
            )}
          </span>
        </button>
      )}

      {hasVerdictBadges && (
        <div
          style={{
            padding: '6px 12px',
            borderTop: steps.length > 0 ? '1px solid var(--line)' : undefined,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 6,
            background: 'var(--surface-subtle)',
          }}
        >
          <Space wrap size={6}>
            {isRefused ? (
              <Tooltip
                title={
                  response?.refusal_reason ||
                  '请求触发安全护栏或权限隔离策略，已拒绝执行'
                }
              >
                <Tag
                  color="error"
                  icon={<SafetyCertificateOutlined aria-hidden="true" />}
                  style={{ marginInlineEnd: 0 }}
                >
                  安全护栏已拦截
                </Tag>
              </Tooltip>
            ) : (
              <Tag
                color="geekblue"
                icon={<SafetyCertificateOutlined aria-hidden="true" />}
                style={{ marginInlineEnd: 0 }}
              >
                安全护栏通过
              </Tag>
            )}
            {renderCitationBadge(citationCheck)}
          </Space>
        </div>
      )}

      {steps.length > 0 && !collapsed && (
        <div className="rag-trace-list">
          {steps.map((step) => {
            const toolKey = `${messageId}:${step.id}`;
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
                    onClick={() => onToggleToolDetail(toolKey)}
                  >
                    <span className="rag-tool-card-main">
                      {renderStepIcon(step)}
                      <code className="rag-tool-name">{step.tool_name}</code>
                      <span className="rag-tool-alias">
                        {TOOL_LABELS[step.tool_name || ''] || step.title}
                      </span>
                      <span className="rag-tool-mode-pill">
                        {step.tool_mode === 'write_proposal'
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
                          {JSON.stringify(step.arguments || {}, null, 2)}
                        </pre>
                      </div>
                      {step.result_preview && (
                        <div>
                          <span className="rag-tool-io-label">
                            返回摘要 (Result)
                          </span>
                          <pre>
                            {JSON.stringify(step.result_preview, null, 2)}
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
                <span className="rag-step-title">{step.title}</span>
                <span className="rag-step-detail">{step.detail}</span>
                {step.status !== 'running' && (
                  <span className="rag-step-ms">{step.latency_ms} ms</span>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function EvidenceHitsDrawer({
  response,
}: {
  response: KnowledgeQueryResponse;
}) {
  return (
    <div className="rag-evidence-drawer">
      {response.retrieval_query &&
        response.retrieval_query !== response.query && (
          <div className="rag-rewrite-note">
            上下文补全检索词：{response.retrieval_query}
          </div>
        )}
      {response.hits.length ? (
        <div className="rag-hits-list">
          {response.hits.map((hit, idx) => (
            <article className="rag-hit-card" key={hit.chunk_id}>
              <div className="rag-hit-head">
                <Space wrap size={6}>
                  <Tag color="processing">#{idx + 1}</Tag>
                  <strong>{hit.citation}</strong>
                  {hit.section && <Tag>{hit.section}</Tag>}
                  <Tag
                    color={
                      hit.visibility === 'staff_internal'
                        ? 'red'
                        : hit.visibility === 'customer_private'
                          ? 'purple'
                          : 'default'
                    }
                  >
                    {label(hit.visibility)}
                  </Tag>
                </Space>
                <Space wrap size={4} className="rag-score-pills">
                  <Tag>Rerank {hit.rerank_score.toFixed(3)}</Tag>
                  <Tag>RRF {hit.rrf_score.toFixed(4)}</Tag>
                  <Tag>BM25 {hit.bm25_score.toFixed(2)}</Tag>
                  <Tag>Vec {hit.vector_score.toFixed(3)}</Tag>
                </Space>
              </div>
              <p className="rag-hit-content">{hit.content}</p>
            </article>
          ))}
        </div>
      ) : (
        <Blank text="当前权限范围内未命中相关切片。" />
      )}
    </div>
  );
}

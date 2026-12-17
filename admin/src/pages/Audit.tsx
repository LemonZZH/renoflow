import {
  NodeIndexOutlined,
  ReloadOutlined,
} from '@ant-design/icons';
import { PageContainer, ProCard, ProTable } from '@ant-design/pro-components';
import { useModel } from '@umijs/max';
import {
  Alert,
  Button,
  Descriptions,
  Drawer,
  Empty,
  Progress,
  Segmented,
  Space,
  Spin,
  Statistic,
  Tag,
  Timeline,
  Tooltip,
  Typography,
} from 'antd';
import dayjs from 'dayjs';
import { useCallback, useEffect, useState } from 'react';
import { LoadError, Status } from '@/components/common';
import {
  type Audit,
  date,
  getObservabilitySummary,
  getTraceDetail,
  type ObservabilitySummary,
  type StageTimings,
  type TraceDetail,
} from '@/services/api';

const names: Record<string, string> = {
  demo_login: '公开沙箱登录',
  seed_showcase_project: '加载旗舰样板间',
  password_login: '员工登录',
  wechat_login: '微信登录',
  bootstrap_admin_created: '创建初始管理员',
  create_intake: '提交需求',
  upload_asset: '上传附件',
  extract_project_facts: 'AI 整理资料',
  approve_analysis: '确认分析',
  convert_project: '创建项目',
  generate_client_update: '生成汇报',
  update_client_report: '编辑或发布汇报',
  generate_marketing_copy: '生成营销草稿',
  edit_marketing_copy: '编辑营销草稿',
  update_task: '更新任务',
  draft_change_order: '发起变更',
  update_change: '更新变更',
  marketing_consent: '营销授权变更',
  delete_customer_data: '删除客户资料',
  staff_created: '创建员工账号',
  staff_password_changed: '修改员工密码',
  staff_deactivated: '停用员工账号',
  staff_activated: '启用员工账号',
  knowledge_seed: '导入内置知识库',
  knowledge_ingest: '知识库文档入库',
  knowledge_delete: '删除知识库文档',
  knowledge_query: '知识库检索',
  rag_query: '知识库 RAG 检索',
  seed_knowledge_doc: '导入内置知识库',
  index_knowledge_doc: '知识库文本入库',
  upload_knowledge_doc: '上传知识库文件',
  delete_knowledge_doc: '删除知识库文档',
  delete_knowledge_session: '删除历史对话',
  update_spatial_plan: '更新 3D 空间沙盘',
};

const entityLabels: Record<string, string> = {
  users: '用户账号',
  leads: '客户线索',
  intakes: '客户提交',
  assets: '项目附件',
  analysis_runs: 'AI 分析任务',
  projects: '装修项目',
  tasks: '项目任务',
  change_requests: '变更申请',
  marketing_drafts: '营销草稿',
  client_updates: '客户汇报',
  knowledge_documents: '知识库文档',
  knowledge_sessions: '知识库对话',
};

function actionColor(action: string): string {
  if (action.includes('rag') || action.includes('knowledge')) return 'blue';
  if (action.includes('extract') || action.includes('generate')) return 'geekblue';
  if (action.includes('approve') || action.includes('convert') || action.includes('activated')) return 'green';
  if (action.includes('delete') || action.includes('deactivated')) return 'red';
  if (action.includes('login')) return 'default';
  return 'cyan';
}

function shortEntityId(value?: string | null): string {
  if (!value) return '-';
  if (value.length <= 16) return value;
  return `${value.slice(0, 8)}…${value.slice(-5)}`;
}

const errorLabels: Record<string, string> = {
  timeout: '调用超时',
  rate_limit: '限流 (429)',
  upstream_auth: '鉴权失败 (401/403)',
  upstream_5xx: '上游 5xx',
  upstream_http: '上游 HTTP 异常',
  upstream_network: '网络中断',
  output_truncated: '输出截断 (length)',
  schema_validation: 'Schema 校验失败',
  internal_error: '内部异常',
};

const stageLabels: Record<keyof StageTimings, string> = {
  prepare_ms: '准备',
  tool_ms: '工具调用',
  llm_ms: '模型生成',
  validate_ms: '校验/校准',
  repair_ms: '自动修复',
  total_ms: '总耗时',
};

function renderStageTags(timings?: StageTimings) {
  if (!timings) return null;
  const entries = Object.entries(timings).filter(
    ([, val]) => typeof val === 'number',
  ) as [keyof StageTimings, number][];
  if (!entries.length) return null;
  return (
    <Space size={4} wrap>
      {entries.map(([k, v]) => (
        <Tag key={k} color={k === 'total_ms' ? 'blue' : undefined}>
          {stageLabels[k] || k}: {v}ms
        </Tag>
      ))}
    </Space>
  );
}

export default function AuditPage() {
  const { initialState } = useModel('@@initialState');
  const token = initialState?.token || '';
  const w = useModel('workspace');
  const [query, setQuery] = useState<{
    action?: string;
    entity_type?: string;
    trace_id?: string;
    created_range?: [string, string];
  }>({});
  const [days, setDays] = useState<number>(7);
  const [summary, setSummary] = useState<ObservabilitySummary | null>(null);
  const [summaryLoading, setSummaryLoading] = useState(false);
  const [summaryError, setSummaryError] = useState<string | null>(null);
  const [drawerTraceId, setDrawerTraceId] = useState<string | null>(null);
  const [traceDetail, setTraceDetail] = useState<TraceDetail | null>(null);
  const [traceLoading, setTraceLoading] = useState(false);
  const [traceError, setTraceError] = useState<string | null>(null);

  const loadSummary = useCallback(
    async (windowDays = days) => {
      if (!token) return;
      setSummaryLoading(true);
      setSummaryError(null);
      try {
        const res = await getObservabilitySummary(token, windowDays);
        setSummary(res);
      } catch (err) {
        setSummaryError(err instanceof Error ? err.message : '观测指标加载失败');
      } finally {
        setSummaryLoading(false);
      }
    },
    [token, days],
  );

  useEffect(() => {
    void loadSummary(days);
  }, [days, loadSummary]);

  const openTrace = useCallback(
    async (traceId: string) => {
      const tid = traceId.trim();
      if (!tid || !token) return;
      setDrawerTraceId(tid);
      setTraceDetail(null);
      setTraceError(null);
      setTraceLoading(true);
      try {
        const res = await getTraceDetail(token, tid);
        setTraceDetail(res);
      } catch (err) {
        setTraceError(err instanceof Error ? err.message : '未找到该 Trace 记录');
      } finally {
        setTraceLoading(false);
      }
    },
    [token],
  );

  const errorEntries = Object.entries(summary?.error_breakdown || {});
  const dailyBudgetLimit = summary?.daily_token_budget_limit ?? 0;
  const todayTokensUsed = summary?.today_tokens_used ?? 0;
  const fallbackRuns = summary?.fallback_runs ?? 0;
  const budgetPct =
    dailyBudgetLimit > 0
      ? Math.min(100, Math.round((todayTokensUsed / dailyBudgetLimit) * 100))
      : 0;

  return (
    <PageContainer
      title="操作记录"
    >
      {w.error && <LoadError error={w.error} reload={w.refresh} />}
      <ProCard
        title={
          <Space>
            <NodeIndexOutlined aria-hidden="true" />
            <span>Agent 观测概览</span>
          </Space>
        }
        extra={
          <Space size="small" wrap>
            <Segmented
              size="small"
              value={days}
              onChange={(val) => setDays(Number(val))}
              options={[
                { label: '近 7 天', value: 7 },
                { label: '近 30 天', value: 30 },
              ]}
            />
            <Button
              size="small"
              icon={<ReloadOutlined />}
              loading={summaryLoading}
              onClick={() => void loadSummary(days)}
            >
              刷新观测
            </Button>
          </Space>
        }
        variant="outlined"
        style={{ marginBottom: 16 }}
        loading={summaryLoading && !summary}
      >
        {summaryError ? (
          <Alert type="warning" showIcon title={summaryError} />
        ) : summary ? (
          <Space direction="vertical" size="middle" style={{ width: '100%' }}>
            <div className="obs-metrics-grid">
              <div className="obs-metric-tile">
                <Statistic
                  title="AI 执行完成率"
                  value={Math.round(summary.completion_rate * 100)}
                  suffix="%"
                />
                <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                  共 {summary.total_runs} 次（分析{' '}
                  {summary.analysis_runs_count ?? 0}，对话{' '}
                  {summary.rag_chat_runs_count ?? 0}），会话{' '}
                  {summary.knowledge_sessions_count ?? 0}
                </Typography.Text>
              </div>
              <div className="obs-metric-tile">
                <Statistic
                  title="耗时 P50 / P95"
                  value={`${summary.latency_ms.p50} / ${summary.latency_ms.p95}`}
                  suffix="ms"
                />
                <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                  平均 {summary.latency_ms.avg}ms，最大 {summary.latency_ms.max}ms
                </Typography.Text>
              </div>
              <div className="obs-metric-tile">
                <Statistic
                  title="Token 累计消耗"
                  value={summary.total_tokens}
                />
                <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                  入 {summary.total_prompt_tokens} / 出{' '}
                  {summary.total_completion_tokens}，工具调用{' '}
                  {summary.tool_assisted_runs} 次
                </Typography.Text>
              </div>
              <div className="obs-metric-tile">
                <div className="ant-statistic-title">今日 Token 预算配额</div>
                <div className="obs-budget-value">
                  <strong>{todayTokensUsed.toLocaleString()}</strong>
                  <span>
                    {' / '}
                    {dailyBudgetLimit > 0
                      ? dailyBudgetLimit.toLocaleString()
                      : '不限额'}
                  </span>
                </div>
                {dailyBudgetLimit > 0 ? (
                  <Progress
                    percent={budgetPct}
                    size="small"
                    showInfo={false}
                    strokeColor={
                      budgetPct >= 90
                        ? '#DC2626'
                        : budgetPct >= 70
                          ? '#D97706'
                          : '#2563EB'
                    }
                    trailColor="#E2E8F0"
                    style={{ margin: '6px 0 4px' }}
                  />
                ) : null}
                <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                  {dailyBudgetLimit > 0
                    ? `今日已用 ${budgetPct}%（组织级日限额保护）`
                    : '未设置每日限额（可在服务端配置）'}
                </Typography.Text>
              </div>
              <div className="obs-metric-tile">
                <div className="ant-statistic-title">容灾降级 / 异常分布</div>
                <div style={{ marginTop: 6 }}>
                  <Space size={4} wrap>
                    <Tag color={fallbackRuns > 0 ? 'orange' : 'blue'}>
                      主备切换: {fallbackRuns} 次
                    </Tag>
                    {errorEntries.length ? (
                      errorEntries.map(([cat, count]) => (
                        <Tag key={cat} color="red">
                          {errorLabels[cat] || cat}: {count}
                        </Tag>
                      ))
                    ) : (
                      <Tag color="green">无异常降级</Tag>
                    )}
                  </Space>
                </div>
              </div>
            </div>
            {summary.recent_traces.some((item) => item.trace_id) && (
              <div>
                <Typography.Text type="secondary" style={{ marginRight: 8 }}>
                  最近 Trace（点击查看阶段耗时与事件链）：
                </Typography.Text>
                <Space size={6} wrap style={{ marginTop: 4 }}>
                  {summary.recent_traces
                    .filter((item) => item.trace_id)
                    .slice(0, 8)
                    .map((item) => (
                      <Button
                        key={`${item.analysis_id}-${item.trace_id}`}
                        size="small"
                        type="default"
                        onClick={() => void openTrace(item.trace_id)}
                      >
                        <Space size={4}>
                          <span>{item.trace_id}</span>
                          <Tag
                            color={
                              item.status === 'needs_review'
                                ? 'red'
                                : item.status === 'approved'
                                  ? 'green'
                                  : 'blue'
                            }
                            style={{ marginInlineEnd: 0 }}
                          >
                            {item.latency_ms}ms
                          </Tag>
                          {item.fallback_used && (
                            <Tag color="orange" style={{ marginInlineEnd: 0 }}>
                              备模
                            </Tag>
                          )}
                        </Space>
                      </Button>
                    ))}
                </Space>
              </div>
            )}
          </Space>
        ) : null}
      </ProCard>
      <ProTable<Audit>
        rowKey="id"
        className="audit-table"
        headerTitle="最近 200 条操作"
        columns={[
          {
            title: '操作',
            dataIndex: 'action',
            valueEnum: Object.fromEntries(
              Object.entries(names).map(([k, v]) => [k, { text: v }]),
            ),
            render: (_, r) => (
              <Tag color={actionColor(r.action)}>
                {names[r.action] || r.action}
              </Tag>
            ),
          },
          {
            title: '对象类型',
            dataIndex: 'entity_type',
            responsive: ['md'],
            render: (_, r) => (
              <span className="audit-entity-type">
                {entityLabels[r.entity_type] || r.entity_type}
              </span>
            ),
          },
          {
            title: 'Trace ID',
            dataIndex: 'trace_id',
            ellipsis: true,
            responsive: ['lg'],
            render: (_, r) =>
              r.trace_id ? (
                <Button
                  type="link"
                  size="small"
                  style={{ padding: 0, height: 'auto', fontFamily: 'monospace' }}
                  onClick={() => void openTrace(r.trace_id || '')}
                >
                  {r.trace_id}
                </Button>
              ) : (
                <Typography.Text type="secondary">-</Typography.Text>
              ),
          },
          {
            title: '操作人',
            dataIndex: 'actor_name',
            search: false,
            render: (_, r) => r.actor_name || '系统',
          },
          {
            title: '时间范围',
            dataIndex: 'created_range',
            valueType: 'dateRange',
            hideInTable: true,
          },
          {
            title: 'Token / 耗时',
            dataIndex: 'detail',
            search: false,
            responsive: ['lg'],
            render: (_, r) => {
              const tok = Number(r.detail?.total_tokens || 0);
              const ms = Number(r.detail?.latency_ms || 0);
              if (!tok && !ms) {
                return <Typography.Text type="secondary">-</Typography.Text>;
              }
              return (
                <Space size={4} wrap>
                  {tok > 0 && <Tag color="geekblue">{tok.toLocaleString()} tok</Tag>}
                  {ms > 0 && <Tag>{ms} ms</Tag>}
                </Space>
              );
            },
          },
          {
            title: '对象编号',
            dataIndex: 'entity_id',
            search: false,
            responsive: ['xl'],
            render: (_, r) =>
              r.entity_id ? (
                <Tooltip title={r.entity_id}>
                  <code className="audit-id-pill">
                    {shortEntityId(r.entity_id)}
                  </code>
                </Tooltip>
              ) : (
                <Typography.Text type="secondary">-</Typography.Text>
              ),
          },
          {
            title: '时间',
            dataIndex: 'created_at',
            search: false,
            render: (_, r) => date(r.created_at),
          },
        ]}
        dataSource={w.audits.filter(
          (a) =>
            (!query.action || a.action === query.action) &&
            (!query.entity_type || a.entity_type.includes(query.entity_type)) &&
            (!query.trace_id || (a.trace_id || '').includes(query.trace_id.trim())) &&
            (!query.created_range?.[0] ||
              !query.created_range?.[1] ||
              (() => {
                const day = dayjs(
                  /Z$|[+-]\d\d:\d\d$/.test(a.created_at)
                    ? a.created_at
                    : a.created_at + 'Z',
                ).format('YYYY-MM-DD');
                return (
                  day >= dayjs(query.created_range[0]).format('YYYY-MM-DD') &&
                  day <= dayjs(query.created_range[1]).format('YYYY-MM-DD')
                );
              })()),
        )}
        onSubmit={setQuery}
        onReset={() => setQuery({})}
        search={{ defaultCollapsed: false }}
        options={{
          reload: () => {
            w.refresh();
            void loadSummary(days);
          },
        }}
        loading={w.loading}
        pagination={{ defaultPageSize: 10 }}
      />
      <Drawer
        title={drawerTraceId ? `链路追踪 · ${drawerTraceId}` : '链路追踪'}
        open={Boolean(drawerTraceId)}
        onClose={() => setDrawerTraceId(null)}
        width={640}
      >
        {traceLoading ? (
          <div style={{ textAlign: 'center', padding: 32 }}>
            <Spin />
          </div>
        ) : traceError ? (
          <Alert type="error" showIcon title={traceError} />
        ) : traceDetail ? (
          <Space direction="vertical" size="large" style={{ width: '100%' }}>
            {traceDetail.analyses.length > 0 && (
              <div>
                <Typography.Title level={5} style={{ marginTop: 0 }}>
                  AI 执行记录（{traceDetail.analyses.length}）
                </Typography.Title>
                <Space direction="vertical" size="middle" style={{ width: '100%' }}>
                  {traceDetail.analyses.map((run) => (
                    <ProCard key={run.id} variant="outlined" size="small">
                      <Descriptions size="small" column={2}>
                        <Descriptions.Item label="状态">
                          <Status value={run.status} />
                        </Descriptions.Item>
                        <Descriptions.Item label="模型">
                          {run.meta_json?.model || run.provider}
                        </Descriptions.Item>
                        <Descriptions.Item label="Token / 成本">
                          {run.meta_json?.total_tokens || 0} tok / 约{' '}
                          {(run.meta_json?.estimated_cost || 0).toFixed(4)}
                        </Descriptions.Item>
                        <Descriptions.Item label="重试 / 修复">
                          {run.meta_json?.attempts || 1} 次
                          {run.meta_json?.repaired ? ' · 已自动修复' : ''}
                          {run.meta_json?.streamed ? ' · SSE' : ''}
                        </Descriptions.Item>
                        {run.meta_json?.error_category && (
                          <Descriptions.Item label="错误分类" span={2}>
                            <Tag color="red">
                              {errorLabels[run.meta_json.error_category] ||
                                run.meta_json.error_category}
                            </Tag>
                            {run.meta_json.error_type && (
                              <Typography.Text type="secondary">
                                ({run.meta_json.error_type})
                              </Typography.Text>
                            )}
                          </Descriptions.Item>
                        )}
                      </Descriptions>
                      {run.meta_json?.stage_timings_ms && (
                        <div style={{ marginTop: 8 }}>
                          <Typography.Text type="secondary" style={{ display: 'block', marginBottom: 4 }}>
                            分阶段耗时：
                          </Typography.Text>
                          {renderStageTags(run.meta_json.stage_timings_ms)}
                        </div>
                      )}
                      {run.meta_json?.tool_calls && run.meta_json.tool_calls.length > 0 && (
                        <div style={{ marginTop: 8 }}>
                          <Typography.Text type="secondary" style={{ display: 'block', marginBottom: 4 }}>
                            工具调用轨迹（{run.meta_json.tool_calls.length} 次）：
                          </Typography.Text>
                          <Space size={4} wrap>
                            {run.meta_json.tool_calls.map((tc, idx) => (
                              <Tag
                                key={`${tc.tool}-${idx}`}
                                color={tc.ok ? 'geekblue' : 'red'}
                              >
                                {tc.tool} ({tc.mode}
                                {tc.latency_ms !== undefined ? ` · ${tc.latency_ms}ms` : ''}
                                {tc.error_code ? ` · ${tc.error_code}` : ''})
                              </Tag>
                            ))}
                          </Space>
                        </div>
                      )}
                    </ProCard>
                  ))}
                </Space>
              </div>
            )}
            {traceDetail.rag_messages && traceDetail.rag_messages.length > 0 && (
              <div>
                <Typography.Title level={5} style={{ marginTop: 0 }}>
                  知识库对话记录（{traceDetail.rag_messages.length}）
                </Typography.Title>
                <Space direction="vertical" size="middle" style={{ width: '100%' }}>
                  {traceDetail.rag_messages.map((rm) => (
                    <ProCard key={rm.id} variant="outlined" size="small">
                      <Descriptions size="small" column={2}>
                        <Descriptions.Item label="提问" span={2}>
                          {rm.query}
                        </Descriptions.Item>
                        <Descriptions.Item label="模型">
                          {rm.model || '-'}
                        </Descriptions.Item>
                        <Descriptions.Item label="耗时">
                          {rm.latency_ms} ms
                        </Descriptions.Item>
                        <Descriptions.Item label="Token 消耗">
                          总计 {rm.total_tokens.toLocaleString()}（入{' '}
                          {rm.prompt_tokens} / 出 {rm.completion_tokens}）
                        </Descriptions.Item>
                        <Descriptions.Item label="估算成本">
                          {rm.estimated_cost.toFixed(5)}
                        </Descriptions.Item>
                      </Descriptions>
                      {rm.tool_calls && rm.tool_calls.length > 0 && (
                        <div style={{ marginTop: 8 }}>
                          <Typography.Text
                            type="secondary"
                            style={{ display: 'block', marginBottom: 4 }}
                          >
                            工具调用（{rm.tool_calls.length} 次）：
                          </Typography.Text>
                          <Space size={4} wrap>
                            {rm.tool_calls.map((tc, idx) => (
                              <Tag
                                key={`${tc.name}-${idx}`}
                                color={tc.ok ? 'geekblue' : 'red'}
                              >
                                {tc.name} · {tc.latency_ms}ms
                              </Tag>
                            ))}
                          </Space>
                        </div>
                      )}
                      {rm.answer_preview && (
                        <Typography.Paragraph
                          type="secondary"
                          style={{ marginTop: 8, marginBottom: 0, fontSize: 12.5 }}
                        >
                          {rm.answer_preview}
                        </Typography.Paragraph>
                      )}
                    </ProCard>
                  ))}
                </Space>
              </div>
            )}
            <div>
              <Typography.Title level={5} style={{ marginTop: 0 }}>
                链路事件时间线（{traceDetail.events.length}）
              </Typography.Title>
              {traceDetail.events.length ? (
                <Timeline
                  items={traceDetail.events.map((ev) => ({
                    key: ev.id,
                    color: ev.detail?.status === 'needs_review' ? 'red' : 'blue',
                    children: (
                      <div>
                        <Space size={6} wrap>
                          <Tag>{names[ev.action] || ev.action}</Tag>
                          <Typography.Text strong>{ev.actor_name || '系统'}</Typography.Text>
                          <Typography.Text type="secondary">{date(ev.created_at)}</Typography.Text>
                        </Space>
                        <div style={{ fontSize: 12, color: '#64748b', marginTop: 2 }}>
                          对象：{entityLabels[ev.entity_type] || ev.entity_type}
                          {ev.entity_id ? ` / ${shortEntityId(ev.entity_id)}` : ''}
                        </div>
                      </div>
                    ),
                  }))}
                />
              ) : (
                <Empty description="暂无关联审计事件" />
              )}
            </div>
          </Space>
        ) : null}
      </Drawer>
    </PageContainer>
  );
}

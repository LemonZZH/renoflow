import { request as umiRequest } from '@umijs/max';
export const API = '';
export type StaffRole =
  | 'company_admin'
  | 'project_manager'
  | 'designer'
  | 'staff';
export type User = {
  id: string;
  name: string;
  real_name?: string | null;
  job_title?: string | null;
  phone?: string | null;
  email?: string | null;
  role: string;
  organization_id: string;
};
export type Staff = User & {
  login_name: string | null;
  is_active: boolean;
  created_at: string;
  updated_at?: string | null;
};
export type UserPermissionItem = {
  key: string;
  label: string;
  allowed: boolean;
};
export type UserAccessScope = {
  viewer_role: string;
  viewer_role_label: string;
  can_view_real_name: boolean;
  contact_access: 'full' | 'masked' | 'hidden';
  can_view_audit_logs: boolean;
};
export type DirectoryUser = {
  id: string;
  name: string;
  real_name: string | null;
  role: string;
  role_label: string;
  job_title: string | null;
  phone: string | null;
  email: string | null;
  is_active: boolean;
  created_at: string | null;
  permissions: UserPermissionItem[];
  access_scope: UserAccessScope;
};
export type UserProfileAuditItem = {
  id: string;
  action: string;
  entity_type: string;
  entity_id: string | null;
  trace_id: string | null;
  created_at: string;
  detail: Record<string, unknown>;
};
export type UserProfileDetail = DirectoryUser & {
  recent_audits: UserProfileAuditItem[];
  audit_restricted_reason: string | null;
};
export type Session = { access_token: string; user: User };
export type DemoSession = Session & { sandbox_id: string };
export type Health = {
  status: string;
  provider: string;
  model?: string;
  db_backend?: string;
  embedding_provider?: string;
  embedding_model?: string;
  demo_mode?: boolean;
  demo_daily_limit?: number | null;
  staff_auth: 'demo' | 'password';
};
export type Lead = {
  id: string;
  customer_name: string;
  contact: string | null;
  status: string;
  source: string;
  marketing_consent: boolean;
  profile_json: Record<string, string>;
  created_at: string;
};
export type Project = {
  id: string;
  lead_id: string;
  name: string;
  address: string | null;
  status: string;
  created_at: string;
};
export type Task = {
  id: string;
  title: string;
  owner_role: string | null;
  due_date: string | null;
  status: string;
};
export type Change = {
  id: string;
  title: string;
  description: string;
  impact: string | null;
  status: string;
};
export type Facts = {
  summary: string;
  lead_profile: Record<string, string>;
  requirements: string[];
  decisions: string[];
  tasks: Omit<Task, 'id' | 'status'>[];
  risks: { description: string; severity: string }[];
  questions: string[];
  changes: Omit<Change, 'id' | 'status'>[];
  confidence: number;
  requires_human_review: true;
};
export type ToolCallTrace = {
  tool: string;
  mode: string;
  requires_approval: boolean;
  ok: boolean;
  error_code?: string | null;
  deduplicated?: boolean;
  latency_ms?: number;
};
export type StageTimings = {
  prepare_ms?: number;
  tool_ms?: number;
  llm_ms?: number;
  validate_ms?: number;
  repair_ms?: number;
  total_ms?: number;
};
export type AnalysisMeta = {
  trace_id?: string;
  provider?: string;
  model?: string;
  latency_ms?: number;
  stage_timings_ms?: StageTimings;
  attempts?: number;
  repaired?: boolean;
  prompt_tokens?: number;
  completion_tokens?: number;
  reasoning_tokens?: number;
  total_tokens?: number;
  estimated_cost?: number;
  streamed?: boolean;
  fallback_used?: boolean;
  fallback_from_model?: string | null;
  tool_rounds?: number;
  tool_calls?: ToolCallTrace[];
  error_type?: string | null;
  error_category?: string | null;
};
export type Analysis = {
  id: string;
  intake_id: string;
  status: string;
  result_json: Partial<Facts>;
  meta_json?: AnalysisMeta;
  error: string | null;
  created_at: string;
  provider: string;
};
export type Intake = {
  id: string;
  lead_id: string;
  text: string;
  asset_ids: string[];
  created_at: string;
};
export type Draft = {
  id: string;
  project_id: string;
  draft_type: string;
  title: string;
  body: string;
  tags_json: string[];
};
export type Update = { id: string; body: string; status: string };
export type Detail = {
  intakes: Intake[];
  assets: Asset[];
  project: Project;
  lead: Lead;
  tasks: Task[];
  changes: Change[];
  analyses: Analysis[];
  marketing_drafts: Draft[];
  updates: Update[];
};
export type LeadDetail = {
  lead: Lead;
  intakes: Intake[];
  analyses: Analysis[];
  project_id: string | null;
  assets: Asset[];
};
export type Audit = {
  id: string;
  action: string;
  entity_type: string;
  entity_id: string | null;
  actor_user_id?: string | null;
  actor_name?: string | null;
  trace_id?: string | null;
  created_at: string;
  detail: Record<string, unknown>;
};
export type RecentTraceItem = {
  kind?: 'analysis' | 'rag_chat' | string;
  trace_id: string;
  analysis_id: string;
  intake_id: string | null;
  status: string;
  provider: string;
  model: string;
  latency_ms: number;
  stage_timings_ms: StageTimings;
  total_tokens: number;
  estimated_cost: number;
  attempts: number;
  repaired: boolean;
  streamed: boolean;
  fallback_used?: boolean;
  fallback_from_model?: string | null;
  tool_calls_count: number;
  error_category: string | null;
  created_at: string;
};
export type ObservabilitySummary = {
  window_days: number;
  total_runs: number;
  analysis_runs_count?: number;
  rag_chat_runs_count?: number;
  knowledge_sessions_count?: number;
  completed_runs: number;
  approved_runs: number;
  needs_review_runs: number;
  completion_rate: number;
  repaired_runs: number;
  streamed_runs: number;
  tool_assisted_runs: number;
  fallback_runs?: number;
  daily_token_budget_limit?: number;
  today_tokens_used?: number;
  total_prompt_tokens: number;
  total_completion_tokens: number;
  total_reasoning_tokens: number;
  total_tokens: number;
  total_estimated_cost: number;
  latency_ms: { avg: number; p50: number; p95: number; max: number };
  error_breakdown: Record<string, number>;
  recent_traces: RecentTraceItem[];
};
export type TraceRagMessage = {
  id: string;
  session_id: string;
  actor_name?: string | null;
  query: string;
  answer_preview: string;
  model?: string | null;
  mode?: string | null;
  answer_mode?: string | null;
  latency_ms: number;
  prompt_tokens: number;
  completion_tokens: number;
  total_tokens: number;
  estimated_cost: number;
  tool_calls: KnowledgeToolCall[];
  citations: KnowledgeCitation[];
  created_at: string;
};
export type TraceDetail = {
  trace_id: string;
  events: {
    id: string;
    action: string;
    entity_type: string;
    entity_id: string | null;
    actor_name?: string | null;
    detail: Record<string, unknown>;
    created_at: string;
  }[];
  analyses: Analysis[];
  rag_messages?: TraceRagMessage[];
};
export type Asset = { id: string; filename: string; parse_note: string | null };
export type KnowledgeDoc = {
  id: string;
  asset_id: string | null;
  lead_id: string | null;
  project_id: string | null;
  visibility: 'org_shared' | 'project_scoped' | 'staff_internal' | 'customer_private' | string;
  source_type: 'kb' | 'asset' | string;
  title: string;
  chunk_count: number;
  created_at: string;
};
export type KnowledgeHit = {
  chunk_id: string;
  document_id: string;
  document_title: string;
  source_type: string;
  visibility: string;
  page_number: number;
  section: string | null;
  citation: string;
  content: string;
  bm25_score: number;
  vector_score: number;
  rrf_score: number;
  rerank_score: number;
};
export type KnowledgeCitation = {
  document_id: string;
  title: string;
  page_number: number;
  section: string | null;
  citation: string;
  snippet: string;
};
export type KnowledgeChatTurn = {
  role: 'user' | 'assistant';
  content: string;
};
export type KnowledgeExecutionStep = {
  id: string;
  kind: 'prepare' | 'tool_call' | 'retrieval' | 'llm' | string;
  title: string;
  status: 'running' | 'done' | 'error' | string;
  detail: string;
  latency_ms: number;
  tool_name?: string;
  tool_mode?: 'read' | 'write_proposal' | string;
  arguments?: Record<string, unknown>;
  result_summary?: string;
  result_preview?: Record<string, unknown>;
};
export type KnowledgeToolCall = {
  name: string;
  mode: string;
  arguments: Record<string, unknown>;
  ok: boolean;
  latency_ms: number;
  summary: string;
  result: Record<string, unknown>;
};
export type KnowledgeUsage = {
  prompt_tokens: number;
  completion_tokens: number;
  total_tokens: number;
  estimated_cost: number;
  model: string;
};
export type KnowledgeCitationCheck = {
  status: 'verified' | 'ungrounded_detected' | 'no_citations' | 'refused' | string;
  total_refs: number;
  verified_count: number;
  ungrounded_count: number;
  verified_citations: Array<{
    raw: string;
    canonical: string;
    document_id: string;
    title: string;
    page_number: number;
  }>;
  ungrounded_citations: Array<{
    raw: string;
    title: string;
    page_number: number;
    reason: string;
  }>;
  ungrounded_refs: string[];
  citation_precision?: number | null;
};
export type KnowledgeQueryResponse = {
  query: string;
  retrieval_query?: string;
  mode: 'hybrid' | 'bm25' | 'vector';
  reranked: boolean;
  backend: string;
  embedding_model: string;
  latency_ms: number;
  hits: KnowledgeHit[];
  answer: string;
  citations: KnowledgeCitation[];
  citation_check?: KnowledgeCitationCheck;
  refused?: boolean;
  refusal_reason?: string | null;
  answer_mode: 'llm_agent' | 'llm_grounded' | 'extractive' | 'no_match' | 'refused' | string;
  steps?: KnowledgeExecutionStep[];
  tool_calls?: KnowledgeToolCall[];
  mentioned_users?: DirectoryUser[];
  usage?: KnowledgeUsage | null;
  trace_id?: string;
  session_id?: string;
  session_title?: string;
  session_totals?: {
    message_count: number;
    total_tokens: number;
    total_estimated_cost: number;
    total_tool_calls: number;
  };
};
export type KnowledgeSessionSummary = {
  id: string;
  user_id: string;
  owner_name?: string | null;
  title: string;
  message_count: number;
  total_prompt_tokens: number;
  total_completion_tokens: number;
  total_tokens: number;
  total_estimated_cost: number;
  total_tool_calls: number;
  created_at: string;
  updated_at: string;
};
export type PersistedKnowledgeMessage = {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  trace_id?: string | null;
  model?: string | null;
  mode?: 'hybrid' | 'bm25' | 'vector' | string | null;
  answer_mode?: string | null;
  latency_ms: number;
  prompt_tokens: number;
  completion_tokens: number;
  total_tokens: number;
  estimated_cost: number;
  tool_calls_count: number;
  steps: KnowledgeExecutionStep[];
  tool_calls: KnowledgeToolCall[];
  hits: KnowledgeHit[];
  citations: KnowledgeCitation[];
  mentioned_users: DirectoryUser[];
  retrieval_query?: string | null;
  reranked: boolean;
  backend?: string | null;
  embedding_model?: string | null;
  created_at: string;
};
export type KnowledgeSessionDetail = {
  session: KnowledgeSessionSummary;
  messages: PersistedKnowledgeMessage[];
};

export type SpatialPinCategory = 'checkpoint' | 'risk' | 'change' | 'material';
export type SpatialPinSeverity = 'info' | 'warning' | 'critical';
export type SpatialPin = {
  id: string;
  label: string;
  category: SpatialPinCategory;
  severity: SpatialPinSeverity;
  x: number;
  y: number;
  z: number;
  detail: string;
};
export type SpatialRoomType =
  | 'living'
  | 'kitchen'
  | 'bathroom'
  | 'bedroom'
  | 'balcony'
  | 'study';
export type SpatialPhase =
  | 'demolition'
  | 'mep'
  | 'waterproof'
  | 'carpentry'
  | 'finishing'
  | 'done';
export type SpatialRoom = {
  id: string;
  name: string;
  room_type: SpatialRoomType;
  x: number;
  z: number;
  width: number;
  depth: number;
  height: number;
  area_sqm: number;
  budget_estimate_yuan?: number;
  phase: SpatialPhase;
  progress_pct: number;
  material_note: string;
  color_hint?: string | null;
  pins: SpatialPin[];
};
export type SpatialPlanSummary = {
  overall_progress_pct?: number;
  active_phase?: string;
  room_count?: number;
  pin_count?: number;
  risk_count?: number;
  change_count?: number;
  [key: string]: unknown;
};
export type SpatialPlan = {
  project_id: string;
  version: number;
  source: 'custom' | 'auto_generated' | string;
  unit: string;
  total_area_sqm: number;
  style: string;
  rooms: SpatialRoom[];
  summary?: SpatialPlanSummary;
};
export type SpatialPlanUpdatePayload = {
  style?: string;
  total_area_sqm?: number;
  unit?: string;
  rooms: SpatialRoom[];
};

export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}
export async function api<T>(
  path: string,
  token = '',
  method = 'GET',
  data?: unknown,
): Promise<T> {
  try {
    return await umiRequest<T>('/api/v1' + path, {
      method,
      headers: {
        ...(token ? { Authorization: 'Bearer ' + token } : {}),
        ...(data !== undefined && !(data instanceof FormData)
          ? { 'Content-Type': 'application/json' }
          : {}),
      },
      data,
      skipErrorHandler: true,
    });
  } catch (error) {
    const e = error as {
      response?: { status: number; data?: { detail?: unknown } };
    };
    const status = e.response?.status || 0;
    if (status === 401)
      window.dispatchEvent(
        new CustomEvent('renoflow:session-expired', { detail: token }),
      );
    if (status === 403)
      window.dispatchEvent(new Event('renoflow:refresh-identity'));
    const detail = e.response?.data?.detail;
    throw new ApiError(
      status === 401
        ? '登录已失效，请重新登录。'
        : typeof detail === 'string'
          ? detail
          : status
            ? '请求未完成，请检查填写内容后重试。'
            : '无法连接服务，请检查网络后重试。',
      status,
    );
  }
}
export const health = () => umiRequest<Health>('/healthz');
export const listDirectory = (token: string, params?: { role?: string; q?: string }) => {
  const qs = new URLSearchParams();
  if (params?.role) qs.set('role', params.role);
  if (params?.q) qs.set('q', params.q);
  const query = qs.toString();
  return api<DirectoryUser[]>('/directory' + (query ? '?' + query : ''), token);
};
export const getUserProfile = (token: string, userId: string) =>
  api<UserProfileDetail>('/users/' + encodeURIComponent(userId) + '/profile', token);
export const listStaff = (token: string) => api<Staff[]>('/staff', token);
export const createStaff = (
  token: string,
  data: {
    login: string;
    password: string;
    name: string;
    real_name?: string;
    job_title?: string;
    phone?: string;
    email?: string;
    role?: StaffRole;
  },
) => post<Staff>('/staff', token, data);
export const changeStaffPassword = (
  token: string,
  id: string,
  data: { password: string },
) => patch<Staff>('/staff/' + id + '/password', token, data);
export const setStaffStatus = (token: string, id: string, is_active: boolean) =>
  patch<Staff>('/staff/' + id + '/status', token, { active: is_active });
export const post = <T>(path: string, token: string, data: unknown = {}) =>
  api<T>(path, token, 'POST', data);
export const put = <T>(path: string, token: string, data: unknown = {}) =>
  api<T>(path, token, 'PUT', data);
export const patch = <T>(path: string, token: string, data: unknown) =>
  api<T>(path, token, 'PATCH', data);
export const getSpatialPlan = (token: string, projectId: string) =>
  api<SpatialPlan>(
    '/projects/' + encodeURIComponent(projectId) + '/spatial-plan',
    token,
  );
export const updateSpatialPlan = (
  token: string,
  projectId: string,
  data: SpatialPlanUpdatePayload,
) =>
  put<SpatialPlan>(
    '/projects/' + encodeURIComponent(projectId) + '/spatial-plan',
    token,
    data,
  );
export const listKnowledgeDocs = (token: string, projectId?: string) =>
  api<KnowledgeDoc[]>(
    '/knowledge/documents' + (projectId ? '?project_id=' + encodeURIComponent(projectId) : ''),
    token,
  );
export const seedKnowledge = (token: string) =>
  post<KnowledgeDoc[]>('/knowledge/seed', token, {});
export const createKnowledgeDoc = (
  token: string,
  data: {
    title: string;
    content: string;
    visibility?: 'org_shared' | 'project_scoped' | 'staff_internal';
    project_id?: string | null;
  },
) => post<KnowledgeDoc>('/knowledge/documents', token, data);
export const uploadKnowledgeDoc = (token: string, formData: FormData) =>
  post<KnowledgeDoc>('/knowledge/documents/upload', token, formData);
export const deleteKnowledgeDoc = (token: string, docId: string) =>
  api<void>('/knowledge/documents/' + docId, token, 'DELETE');
export type KnowledgeQueryInput = {
  query: string;
  top_k?: number;
  mode?: 'hybrid' | 'bm25' | 'vector';
  use_rerank?: boolean;
  generate_answer?: boolean;
  use_tools?: boolean;
  project_id?: string | null;
  session_id?: string | null;
  save_history?: boolean;
  history?: KnowledgeChatTurn[];
};
export const listKnowledgeSessions = (token: string, scope: 'mine' | 'all' = 'mine') =>
  api<KnowledgeSessionSummary[]>('/knowledge/sessions?scope=' + scope, token);
export const getKnowledgeSession = (token: string, sessionId: string) =>
  api<KnowledgeSessionDetail>('/knowledge/sessions/' + encodeURIComponent(sessionId), token);
export const deleteKnowledgeSession = (token: string, sessionId: string) =>
  api<void>('/knowledge/sessions/' + encodeURIComponent(sessionId), token, 'DELETE');
export const queryKnowledge = (token: string, data: KnowledgeQueryInput) =>
  post<KnowledgeQueryResponse>('/knowledge/query', token, data);

export async function queryKnowledgeStream(
  token: string,
  data: KnowledgeQueryInput,
  callbacks?: {
    onStep?: (step: KnowledgeExecutionStep) => void;
    onDelta?: (text: string) => void;
  },
): Promise<KnowledgeQueryResponse> {
  const res = await fetch('/api/v1/knowledge/query/stream', {
    method: 'POST',
    headers: {
      Authorization: 'Bearer ' + token,
      Accept: 'text/event-stream',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(data),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(
      typeof body.detail === 'string' ? body.detail : '知识库对话请求失败',
    );
  }
  if (!res.body) return queryKnowledge(token, data);

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let finalResult: KnowledgeQueryResponse | null = null;
  let streamError = '';

  const handleFrame = (frame: string) => {
    let eventName = 'message';
    const dataLines: string[] = [];
    for (const line of frame.split(/\r?\n/)) {
      if (line.startsWith('event:')) eventName = line.slice(6).trim();
      else if (line.startsWith('data:')) dataLines.push(line.slice(5).trim());
    }
    if (!dataLines.length) return;
    let payload: Record<string, unknown> = {};
    try {
      payload = JSON.parse(dataLines.join('\n')) as Record<string, unknown>;
    } catch {
      return;
    }
    if (eventName === 'step') {
      callbacks?.onStep?.(payload as unknown as KnowledgeExecutionStep);
    } else if (eventName === 'delta') {
      if (typeof payload.text === 'string' && payload.text) {
        callbacks?.onDelta?.(payload.text);
      }
    } else if (eventName === 'result') {
      finalResult = payload as unknown as KnowledgeQueryResponse;
    } else if (eventName === 'error') {
      streamError =
        typeof payload.detail === 'string'
          ? payload.detail
          : '知识库流式检索失败';
    }
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let split = buffer.indexOf('\n\n');
    while (split !== -1) {
      handleFrame(buffer.slice(0, split));
      buffer = buffer.slice(split + 2);
      split = buffer.indexOf('\n\n');
    }
  }
  if (buffer.trim()) handleFrame(buffer);
  if (streamError) throw new Error(streamError);
  if (finalResult) return finalResult;
  throw new Error('知识库流式检索未返回结果');
}
export const getObservabilitySummary = (token: string, days = 7) =>
  api<ObservabilitySummary>('/observability/summary?days=' + days, token);
export const getTraceDetail = (token: string, traceId: string) =>
  api<TraceDetail>('/observability/traces/' + encodeURIComponent(traceId), token);

export type StreamProgress = {
  stage: string;
  chars: number;
  lastTool?: string;
};

export async function analyzeIntakeStream(
  intakeId: string,
  token: string,
  onProgress?: (progress: StreamProgress) => void,
): Promise<Analysis> {
  const response = await fetch('/api/v1/intakes/' + intakeId + '/analyze/stream', {
    method: 'POST',
    headers: {
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
      Accept: 'text/event-stream',
    },
  });
  if (!response.ok) {
    if (response.status === 401) {
      window.dispatchEvent(
        new CustomEvent('renoflow:session-expired', { detail: token }),
      );
      throw new ApiError('登录已失效，请重新进入演示。', 401);
    }
    if (response.status === 403) {
      window.dispatchEvent(new Event('renoflow:refresh-identity'));
    }
    let detail = '请求未完成，请检查填写内容后重试。';
    try {
      const err = (await response.json()) as { detail?: unknown };
      if (typeof err.detail === 'string') detail = err.detail;
    } catch {
      // ignore non-JSON error body
    }
    throw new ApiError(detail, response.status);
  }
  if (!response.body) {
    return post<Analysis>('/intakes/' + intakeId + '/analyze', token);
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let stage = 'preparing';
  let chars = 0;
  let finalResult: Analysis | null = null;
  const parseBlock = (block: string) => {
    let eventName = 'message';
    const dataLines: string[] = [];
    for (const line of block.split(/\r?\n/)) {
      if (line.startsWith('event:')) eventName = line.slice(6).trim();
      else if (line.startsWith('data:')) dataLines.push(line.slice(5).trim());
    }
    if (!dataLines.length) return;
    const payload = JSON.parse(dataLines.join('\n')) as Record<string, unknown>;
    if (eventName === 'stage') {
      stage = String(payload.stage || stage);
      onProgress?.({ stage, chars });
    } else if (eventName === 'tool_call') {
      onProgress?.({ stage: 'tool_call', chars, lastTool: String(payload.tool || '') });
    } else if (eventName === 'delta') {
      chars += String(payload.delta || '').length;
      onProgress?.({ stage: 'generating', chars });
    } else if (eventName === 'result') {
      finalResult = payload as unknown as Analysis;
    } else if (eventName === 'error') {
      throw new ApiError(String(payload.detail || '分析流中断'), 500);
    }
  };
  while (true) {
    const { value, done } = await reader.read();
    if (value) buffer += decoder.decode(value, { stream: !done });
    const parts = buffer.split(/\r?\n\r?\n/);
    buffer = parts.pop() || '';
    for (const part of parts) {
      if (part.trim()) parseBlock(part);
    }
    if (done) {
      if (buffer.trim()) parseBlock(buffer);
      break;
    }
  }
  if (!finalResult) {
    throw new ApiError('流式分析未返回结果，请重试。', 502);
  }
  return finalResult;
}
export const label = (value: string) =>
  ({
    new: '新线索',
    qualified: '已核对',
    converted: '已转项目',
    planning: '方案阶段',
    todo: '待处理',
    doing: '进行中',
    done: '已完成',
    cancelled: '已取消',
    draft: '草稿',
    completed: '待确认',
    approved: '已确认',
    needs_review: '待人工处理',
    requested: '客户申请',
    awaiting_customer: '待客户确认',
    confirmed: '已确认',
    rejected: '已拒绝',
    published: '已发布',
    moments: '朋友圈短文',
    case_study: '装修案例',
    follow_up: '客户跟进',
    org_shared: '组织共享',
    project_scoped: '项目范围',
    staff_internal: '仅企业内部',
    customer_private: '客户私有',
    kb: '知识库',
    asset: '附件索引',
    company_admin: '企业管理员',
    project_manager: '项目经理',
    designer: '主案设计师',
    staff: '工程/客服顾问',
    customer: '客户',
    llm_agent: 'Agent 工具协作回答',
    llm_grounded: 'LLM 原文引用回答',
    extractive: '原文摘录回答',
    no_match: '无匹配依据',
    refused: '安全拒答',
    demolition: '拆改砌筑',
    mep: '水电布管',
    waterproof: '防水隐蔽',
    carpentry: '泥木安装',
    finishing: '油漆软装',
    checkpoint: '验收节点',
    risk: '施工风险',
    change: '待定变更',
    material: '主材备注',
  })[value] || value;
export const date = (value: string) =>
  new Date(
    /Z$|[+-]\d\d:\d\d$/.test(value) ? value : value + 'Z',
  ).toLocaleString('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
export const sample =
  '我们准备改造一套89平米两居室，喜欢原木奶油风。厨房希望增加收纳，台面想换成岩板，颜色未确认，可能影响安装时间。阳台需要洗烘一体柜。预算20到25万元，计划下个月开始。';

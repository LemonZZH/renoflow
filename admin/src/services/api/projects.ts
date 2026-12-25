import { ApiError, api, post } from './core';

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
export type ServiceTier = 'standard' | 'vip_patrol';
export type Project = {
  id: string;
  lead_id: string;
  name: string;
  address: string | null;
  status: string;
  service_tier?: ServiceTier;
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

export type Asset = { id: string; filename: string; parse_note: string | null };

export type ShowcaseSeedResult = {
  project_id: string;
  project_name: string;
  created: boolean;
  renders_count: number;
  inspections_count: number;
  tasks_count: number;
  changes_count: number;
};
export const seedShowcaseProject = (token: string) =>
  post<ShowcaseSeedResult>('/projects/seed-showcase', token, {});

export const listProjectDetails = (token: string) =>
  api<Detail[]>('/projects/details', token);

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

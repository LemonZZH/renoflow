import { api } from './core';
import type { KnowledgeCitation, KnowledgeToolCall } from './knowledge';
import type { Analysis, StageTimings } from './projects';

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

export const getObservabilitySummary = (token: string, days = 7) =>
  api<ObservabilitySummary>('/observability/summary?days=' + days, token);
export const getTraceDetail = (token: string, traceId: string) =>
  api<TraceDetail>('/observability/traces/' + encodeURIComponent(traceId), token);

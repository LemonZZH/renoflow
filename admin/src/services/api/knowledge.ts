import { api, post } from './core';
import type { DirectoryUser } from './users';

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

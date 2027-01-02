import { API_BASE } from "./config";

export type Intake = {
  id: string;
  lead_id: string;
  text: string;
  asset_ids: string[];
  project_id: string | null;
};

export type Asset = {
  id: string;
  filename: string;
  parse_note: string | null;
};

export type TranscriptionResult = {
  text: string;
  model?: string;
  language?: string;
  duration_seconds?: number;
  latency_ms?: number;
  trace_id?: string;
};

export type Analysis = {
  id: string;
  status: string;
  error: string | null;
  provider: string;
  result_json: {
    summary?: string;
    requirements?: string[];
    questions?: string[];
    risks?: { description: string }[];
  };
};

export type Lead = {
  id: string;
  marketing_consent: boolean;
};

export type ServiceTier = "standard" | "vip_patrol";

export type Project = {
  id: string;
  name: string;
  address: string | null;
  status: string;
  service_tier?: ServiceTier | string;
};

export type ProjectDetail = {
  project: Project;
  lead: Lead;
  tasks: {
    id: string;
    title: string;
    status: string;
    owner_role: string | null;
    due_date: string | null;
  }[];
  changes: {
    id: string;
    title: string;
    description: string;
    impact: string | null;
    status: string;
  }[];
  updates: { id: string; body: string; status: string }[];
};

export type SpatialPinCategory = "checkpoint" | "risk" | "change" | "material";
export type SpatialPinSeverity = "info" | "warning" | "critical";
export type SpatialRoomType =
  | "living"
  | "kitchen"
  | "bathroom"
  | "bedroom"
  | "balcony"
  | "study";
export type SpatialPhase =
  | "demolition"
  | "mep"
  | "waterproof"
  | "carpentry"
  | "finishing"
  | "done";

export type SpatialPin = {
  id: string;
  label: string;
  category: SpatialPinCategory | string;
  severity: SpatialPinSeverity | string;
  x: number;
  y: number;
  z: number;
  detail?: string | null;
};

export type RoomHardFinish = {
  preset_id?: string | null;
  preset_name?: string | null;
  floor_material?: string | null;
  wall_finish?: string | null;
  ceiling_type?: string | null;
  style_palette?: string | null;
  unit_price_per_sqm?: number | null;
};

export type CatalogCategory =
  | "appliance"
  | "furniture"
  | "fixed_cabinetry"
  | "hard_finish";

export type RoomCatalogItem = {
  id: string;
  sku_id: string;
  name: string;
  category: CatalogCategory | string;
  glb_model?: string | null;
  variant?: string | null;
  quantity?: number;
  unit_price_yuan?: number;
  width_m?: number;
  depth_m?: number;
  height_m?: number;
  x?: number;
  z?: number;
  rotation_y?: number;
};

export type ConcealedSystemType =
  | "water_supply"
  | "drainage"
  | "electrical"
  | "waterproofing"
  | "gas"
  | "fixed_cabinetry";

export type ConcealedSystemStatus =
  | "planned"
  | "in_progress"
  | "verified"
  | "issue";

export type ConcealedSystem = {
  id: string;
  system_type: ConcealedSystemType | string;
  label: string;
  spec?: string | null;
  status: ConcealedSystemStatus | string;
  checkpoint_note?: string | null;
};

export type SpatialRoom = {
  id: string;
  name: string;
  room_type: SpatialRoomType | string;
  x: number;
  z: number;
  width: number;
  depth: number;
  height?: number;
  area_sqm: number;
  phase: SpatialPhase | string;
  progress_pct: number;
  budget_estimate_yuan?: number;
  material_note?: string | null;
  color_hint?: string | null;
  pins: SpatialPin[];
  hard_finish?: RoomHardFinish | null;
  catalog_items?: RoomCatalogItem[];
  concealed_systems?: ConcealedSystem[];
};

export type SpatialPlanSummary = {
  room_count?: number;
  avg_progress_pct?: number;
  estimated_budget_yuan?: number;
  concealed_verified_count?: number;
  concealed_total_count?: number;
  [key: string]: unknown;
};

export type SpatialDesignScheme = {
  id: string;
  name: string;
  note?: string;
  style?: string;
  total_area_sqm: number;
  estimated_budget_yuan: number;
  validation_score: number;
  demolished_walls?: string[];
  rooms?: SpatialRoom[];
};

export type SpatialPlan = {
  project_id: string;
  version: number;
  source: "custom" | "auto_generated" | "fallback" | string;
  unit: string;
  total_area_sqm: number;
  style?: string | null;
  rooms: SpatialRoom[];
  demolished_walls?: string[];
  schemes?: SpatialDesignScheme[];
  summary?: string | SpatialPlanSummary | null;
};

export type RoomRenderSource =
  | "ai_generated"
  | "prompt_ready"
  | "uploaded_render";

export type RoomRenderStatus =
  | "draft"
  | "published"
  | "approved"
  | "revision_requested";

export type RoomRenderProjectionMode = "perspective" | "equirectangular_360";

export type RoomRender = {
  id: string;
  project_id: string;
  room_id: string;
  room_name: string;
  style?: string | null;
  prompt_zh?: string | null;
  prompt_en?: string | null;
  projection_mode?: RoomRenderProjectionMode | string;
  spec_json?: {
    hard_finish?: RoomHardFinish | null;
    catalog_items?: {
      name?: string;
      variant?: string | null;
      category?: string;
      quantity?: number;
    }[];
    furniture_skus?: { name?: string; variant?: string | null; quantity?: number }[];
    appliance_skus?: { name?: string; variant?: string | null; quantity?: number }[];
    cabinetry_skus?: { name?: string; variant?: string | null; quantity?: number }[];
    concealed_highlights?: string[];
    highlights?: string[];
    [key: string]: unknown;
  } | null;
  source: RoomRenderSource | string;
  status: RoomRenderStatus | string;
  image_path?: string | null;
  snapshot_path?: string | null;
  image_url?: string | null;
  snapshot_url?: string | null;
  has_image?: boolean;
  has_snapshot?: boolean;
  model?: string | null;
  latency_ms?: number | null;
  customer_feedback?: string | null;
  created_by?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
};

export type SiteInspectionPassStatus = "pending" | "pass" | "warning" | "fail";

export type SiteInspectionAIResult = {
  ai_mode?: string | null;
  detected_phase?: string | null;
  estimated_progress_pct?: number | null;
  pass_status?: SiteInspectionPassStatus | string;
  summary?: string | null;
  notice?: string | null;
  checklist_items?: (
    | string
    | { item?: string; label?: string; title?: string; status?: string; note?: string }
  )[];
  detected_defects?: (
    | string
    | { title?: string; label?: string; detail?: string; description?: string; severity?: string }
  )[];
  concealed_findings?: (
    | string
    | {
        system_type?: ConcealedSystemType | string;
        system?: string;
        label?: string;
        note?: string;
        status?: ConcealedSystemStatus | string;
      }
  )[];
};

export type SiteInspection = {
  id: string;
  project_id: string;
  room_id: string;
  room_name: string;
  phase: SpatialPhase | string;
  inspector_user_id?: string | null;
  inspector_name?: string | null;
  asset_id?: string | null;
  notes?: string | null;
  ai_vision_json?: SiteInspectionAIResult | null;
  pass_status: SiteInspectionPassStatus | string;
  published_to_customer?: boolean;
  service_tier?: ServiceTier | string | null;
  created_at?: string | null;
};

export type ServicePackage = {
  project_id: string;
  service_tier: ServiceTier | string;
  tier_label?: string | null;
  label?: string | null;
  description?: string | null;
  inspection_cadence?: string | null;
  features?: string[];
  inspection_count?: number;
  published_inspection_count?: number;
  render_count?: number;
  published_render_count?: number;
  daily_patrol_enabled?: boolean;
  ai_vision_enabled?: boolean;
  concealed_archive_enabled?: boolean;
};

export const statusLabel = (v: string) =>
  (
    ({
      planning: "方案核对中",
      active: "施工交付中",
      in_progress: "施工交付中",
      construction: "施工交付中",
      delivered: "已竣工验收",
      todo: "待推进",
      doing: "进行中",
      done: "已完成",
      cancelled: "已取消",
      requested: "已申请",
      awaiting_customer: "待您确认",
      confirmed: "已确认",
      rejected: "未采用",
      completed: "待工作人员核对",
      approved: "已核对",
      needs_review: "待人工核对",
    }) as Record<string, string>
  )[v] || v;

export const statusBadgeClass = (v: string) => {
  if (v === "done" || v === "confirmed" || v === "approved" || v === "delivered")
    return "badge-sage";
  if (v === "awaiting_customer" || v === "needs_review" || v === "completed")
    return "badge-amber";
  if (v === "doing" || v === "active" || v === "in_progress" || v === "construction")
    return "badge-terracotta";
  if (v === "rejected") return "badge-danger";
  return "";
};

export const phaseLabel = (phase: string) =>
  (
    ({
      demolition: "拆改阶段",
      mep: "水电隐蔽",
      waterproof: "防水验收",
      carpentry: "泥木施工",
      finishing: "饰面安装",
      done: "已完工",
    }) as Record<string, string>
  )[phase] || phase;

export const pinCategoryLabel = (category: string) =>
  (
    ({
      checkpoint: "验收节点",
      risk: "风险提示",
      change: "变更确认",
      material: "主材工艺",
    }) as Record<string, string>
  )[category] || "空间标记";

export const catalogCategoryLabel = (category: string) =>
  (
    ({
      appliance: "家电设备",
      furniture: "软装家具",
      fixed_cabinetry: "定制柜体",
      hard_finish: "硬装材质",
    }) as Record<string, string>
  )[category] || "空间配置";

export const concealedTypeLabel = (systemType: string) =>
  (
    ({
      water_supply: "给水管道",
      drainage: "排水系统",
      electrical: "强弱电布线",
      waterproofing: "防水工程",
      gas: "天然气管道",
      fixed_cabinetry: "固定定制柜",
    }) as Record<string, string>
  )[systemType] || "隐蔽工程";

export const concealedStatusLabel = (status: string) =>
  (
    ({
      verified: "已验收建档",
      in_progress: "施工中",
      issue: "待整改",
      planned: "待施工",
    }) as Record<string, string>
  )[status] || status;

export const concealedStatusClass = (status: string) => {
  if (status === "verified") return "badge-sage";
  if (status === "in_progress") return "badge-terracotta";
  if (status === "issue") return "badge-danger";
  return "";
};

export const renderStatusLabel = (status: string) =>
  (
    ({
      approved: "已确认满意",
      revision_requested: "已反馈调整",
      published: "待您确认",
      draft: "方案筹备中",
    }) as Record<string, string>
  )[status] || status;

export const renderStatusClass = (status: string) => {
  if (status === "approved") return "badge-sage";
  if (status === "published") return "badge-amber";
  if (status === "revision_requested") return "badge-terracotta";
  return "";
};

export const renderSourceLabel = (source: string) =>
  (
    ({
      ai_generated: "AI 空间出图",
      uploaded_render: "设计师精修",
      prompt_ready: "3D 构图底图",
    }) as Record<string, string>
  )[source] || "空间效果图";

export const inspectionPassLabel = (status: string) =>
  (
    ({
      pass: "质检通过",
      warning: "需重点关注",
      fail: "待整改复验",
      pending: "质检中",
    }) as Record<string, string>
  )[status] || status;

export const inspectionPassClass = (status: string) => {
  if (status === "pass") return "badge-sage";
  if (status === "warning") return "badge-amber";
  if (status === "fail") return "badge-danger";
  return "";
};

export function request<T>(
  path: string,
  method: "GET" | "POST" | "PATCH" | "DELETE" = "GET",
  data?: object,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const token = wx.getStorageSync("renoflow_token") as string;
    wx.request({
      url: API_BASE + "/api/v1" + path,
      method: method === "PATCH" ? "POST" : method,
      data,
      header: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: "Bearer " + token } : {}),
      },
      timeout: 150000,
      success(res) {
        if (res.statusCode >= 200 && res.statusCode < 300) {
          resolve(res.data as T);
        } else {
          if (res.statusCode === 401) {
            wx.removeStorageSync("renoflow_token");
            reject(new Error("登录状态已过期，请回首页重新登录。"));
            return;
          }
          const err = res.data as { detail?: unknown };
          reject(
            new Error(
              typeof err.detail === "string"
                ? err.detail
                : "请求未成功，请检查填写内容",
            ),
          );
        }
      },
      fail() {
        reject(
          new Error("无法连接服务，请检查后端、API 地址和小程序域名配置。"),
        );
      },
    });
  });
}

export function getSpatialPlan(projectId: string): Promise<SpatialPlan> {
  return request<SpatialPlan>(`/projects/${projectId}/spatial-plan`, "GET");
}

export function getProjectRenders(projectId: string): Promise<RoomRender[]> {
  return request<RoomRender[]>(`/projects/${projectId}/renders`, "GET");
}

export function reviewRoomRender(
  renderId: string,
  status: "approved" | "revision_requested",
  feedback?: string,
): Promise<RoomRender> {
  const payload: { status: "approved" | "revision_requested"; customer_feedback?: string } = {
    status,
  };
  if (feedback !== undefined) {
    payload.customer_feedback = feedback;
  }
  return request<RoomRender>(`/renders/${renderId}`, "PATCH", payload);
}

export function getProjectInspections(
  projectId: string,
): Promise<SiteInspection[]> {
  return request<SiteInspection[]>(`/projects/${projectId}/inspections`, "GET");
}

export function getServicePackage(projectId: string): Promise<ServicePackage> {
  return request<ServicePackage>(
    `/projects/${projectId}/service-package`,
    "GET",
  );
}

export function renderImageUrl(
  renderId: string,
  kind?: "render" | "snapshot",
): string {
  const base = `${API_BASE}/api/v1/renders/${encodeURIComponent(renderId)}/image`;
  return kind === "snapshot" ? `${base}?kind=snapshot` : base;
}

export function assetDownloadUrl(assetId: string): string {
  return `${API_BASE}/api/v1/assets/${encodeURIComponent(assetId)}/download`;
}

export function downloadAuthedImage(url: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const token = wx.getStorageSync("renoflow_token") as string;
    wx.downloadFile({
      url,
      header: token ? { Authorization: "Bearer " + token } : {},
      timeout: 30000,
      success(res) {
        if (res.statusCode >= 200 && res.statusCode < 300 && res.tempFilePath) {
          resolve(res.tempFilePath);
        } else {
          reject(new Error("效果图加载未成功"));
        }
      },
      fail() {
        reject(new Error("效果图下载失败"));
      },
    });
  });
}

export async function ensureLogin() {
  if (wx.getStorageSync("renoflow_token")) return;
  const code = await new Promise<string>((resolve, reject) =>
    wx.login({ success: (r) => resolve(r.code), fail: reject }),
  );
  const session = await request<{ access_token: string }>(
    "/auth/wechat-login",
    "POST",
    { code },
  );
  wx.setStorageSync("renoflow_token", session.access_token);
}

export function upload(path: string, name: string): Promise<Asset> {
  return new Promise((resolve, reject) =>
    wx.uploadFile({
      url: API_BASE + "/api/v1/assets",
      filePath: path,
      name: "file",
      header: {
        Authorization: "Bearer " + wx.getStorageSync("renoflow_token"),
      },
      formData: { processing_consent: "true", original_filename: name },
      timeout: 60000,
      success(res) {
        try {
          const data = JSON.parse(res.data);
          if (res.statusCode >= 400) throw new Error(data.detail || "上传失败");
          resolve(data);
        } catch (e) {
          reject(e);
        }
      },
      fail() {
        reject(new Error("附件上传失败，请检查网络和 uploadFile 合法域名。"));
      },
    }),
  );
}

export function transcribeAudio(
  filePath: string,
  prompt?: string,
): Promise<TranscriptionResult> {
  return new Promise((resolve, reject) => {
    const token = wx.getStorageSync("renoflow_token") as string;
    wx.uploadFile({
      url: API_BASE + "/api/v1/audio/transcriptions",
      filePath,
      name: "file",
      header: token ? { Authorization: "Bearer " + token } : {},
      formData: {
        language: "zh",
        prompt: prompt || "",
      },
      timeout: 60000,
      success(res) {
        if (res.statusCode === 503) {
          reject(new Error("服务端尚未配置语音识别服务，请直接输入文字"));
          return;
        }
        if (res.statusCode === 401) {
          wx.removeStorageSync("renoflow_token");
          reject(new Error("登录状态已过期，请回首页重新登录。"));
          return;
        }
        let parsed: Record<string, unknown> | null = null;
        try {
          parsed = JSON.parse(res.data || "{}") as Record<string, unknown>;
        } catch {
          parsed = null;
        }
        if (res.statusCode >= 200 && res.statusCode < 300) {
          const text =
            parsed && typeof parsed.text === "string" ? parsed.text.trim() : "";
          resolve({
            text,
            model:
              parsed && typeof parsed.model === "string"
                ? parsed.model
                : undefined,
            language:
              parsed && typeof parsed.language === "string"
                ? parsed.language
                : undefined,
            duration_seconds:
              parsed && typeof parsed.duration_seconds === "number"
                ? parsed.duration_seconds
                : undefined,
            latency_ms:
              parsed && typeof parsed.latency_ms === "number"
                ? parsed.latency_ms
                : undefined,
            trace_id:
              parsed && typeof parsed.trace_id === "string"
                ? parsed.trace_id
                : undefined,
          });
          return;
        }
        const detail =
          parsed && typeof parsed.detail === "string" ? parsed.detail : "";
        reject(new Error(detail || "语音转写失败，请重试或直接输入文字"));
      },
      fail() {
        reject(
          new Error("语音上传失败，请检查网络连接和 uploadFile 合法域名。"),
        );
      },
    });
  });
}

export function showError(e: unknown) {
  wx.showModal({
    title: "暂时未完成",
    content: e instanceof Error ? e.message : "请稍后重试",
    showCancel: false,
  });
}

export async function authorizeMedia() {
  if (wx.requirePrivacyAuthorize)
    await new Promise<void>((resolve, reject) =>
      wx.requirePrivacyAuthorize({
        success: () => resolve(),
        fail: () => reject(new Error("请同意小程序隐私保护指引后选择资料")),
      }),
    );
}

/* ---------------- Mini Program v2 P0 APIs ---------------- */

export type KnowledgeCitation = {
  ref?: number;
  title?: string;
  page?: number;
  section?: string | null;
  snippet?: string;
  score?: number;
};

export type KnowledgeQueryResponse = {
  session_id?: string | null;
  answer: string;
  citations?: KnowledgeCitation[];
  citation_check?: {
    status?: string;
    verified_count?: number;
    total_count?: number;
  } | null;
  refused?: boolean;
  refusal_reason?: string | null;
  trace_id?: string | null;
  latency_ms?: number;
};

export type KnowledgeSessionSummary = {
  id: string;
  title: string;
  message_count: number;
  updated_at?: string;
};

export type KnowledgeSessionDetail = {
  session: KnowledgeSessionSummary;
  messages: {
    id: string;
    role: "user" | "assistant" | string;
    content: string;
    citations?: KnowledgeCitation[];
    citation_check?: { status?: string } | null;
    refused?: boolean;
    refusal_reason?: string | null;
    created_at?: string;
  }[];
};

export function queryKnowledge(payload: {
  query: string;
  project_id?: string | null;
  session_id?: string | null;
  top_k?: number;
}): Promise<KnowledgeQueryResponse> {
  return request<KnowledgeQueryResponse>("/knowledge/query", "POST", {
    query: payload.query,
    project_id: payload.project_id || null,
    session_id: payload.session_id || null,
    top_k: payload.top_k ?? 5,
    mode: "hybrid",
    use_rerank: true,
    generate_answer: true,
    use_tools: false,
    save_history: true,
  });
}

export function listKnowledgeSessions(): Promise<KnowledgeSessionSummary[]> {
  return request<KnowledgeSessionSummary[]>("/knowledge/sessions", "GET");
}

export function getKnowledgeSession(
  sessionId: string,
): Promise<KnowledgeSessionDetail> {
  return request<KnowledgeSessionDetail>(
    `/knowledge/sessions/${sessionId}`,
    "GET",
  );
}

export function deleteKnowledgeSession(sessionId: string): Promise<void> {
  return request<void>(`/knowledge/sessions/${sessionId}`, "DELETE");
}

export type BudgetMilestone = {
  id: string;
  project_id: string;
  title: string;
  stage_key: string;
  ratio_pct: number;
  amount_yuan: number;
  status: "planned" | "awaiting_acceptance" | "due" | "paid" | string;
  due_date?: string | null;
  paid_at?: string | null;
  sort_order: number;
  note?: string | null;
};

export type BudgetChangeRow = {
  id: string;
  title: string;
  impact?: string | null;
  status: string;
  cost_delta_yuan: number;
  created_at?: string | null;
};

export type BudgetRoomEstimate = {
  room_id: string;
  room_name: string;
  area_sqm: number;
  phase: string;
  budget_estimate_yuan: number;
};

export type ProjectBudgetLedger = {
  project_id: string;
  project_name: string;
  project_status: string;
  has_contract_budget: boolean;
  contract_budget_yuan: number | null;
  spatial_estimate_yuan: number;
  base_budget_yuan: number;
  confirmed_changes_delta_yuan: number;
  pending_changes_delta_yuan: number;
  current_total_yuan: number;
  paid_yuan: number;
  pending_yuan: number;
  paid_pct: number;
  milestones: BudgetMilestone[];
  changes: BudgetChangeRow[];
  room_estimates: BudgetRoomEstimate[];
};

export function getProjectBudget(
  projectId: string,
): Promise<ProjectBudgetLedger> {
  return request<ProjectBudgetLedger>(`/projects/${projectId}/budget`, "GET");
}

export type SnagItem = {
  id: string;
  project_id: string;
  inspection_id?: string | null;
  room_id: string;
  room_name: string;
  title: string;
  description: string;
  severity: "info" | "warning" | "critical" | string;
  source: "ai_vision" | "staff" | "customer_report" | string;
  status: "open" | "rectified" | "verified" | string;
  asset_id?: string | null;
  resolution_note?: string | null;
  customer_note?: string | null;
  due_date?: string | null;
  verified_at?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
};

export type ProjectSnagsResponse = {
  project_id: string;
  project_name: string;
  counts: { all: number; open: number; rectified: number; verified: number };
  rooms: { id: string; name: string }[];
  items: SnagItem[];
};

export function getProjectSnags(
  projectId: string,
): Promise<ProjectSnagsResponse> {
  return request<ProjectSnagsResponse>(`/projects/${projectId}/snags`, "GET");
}

export function createProjectSnag(
  projectId: string,
  payload: {
    room_id: string;
    room_name?: string;
    title: string;
    description?: string;
    asset_id?: string | null;
  },
): Promise<SnagItem> {
  return request<SnagItem>(`/projects/${projectId}/snags`, "POST", payload);
}

export function updateSnagStatus(
  snagId: string,
  payload: { status: "verified" | "open"; customer_note?: string },
): Promise<SnagItem> {
  return request<SnagItem>(`/snags/${snagId}`, "PATCH", payload);
}

export type HandoverDossier = {
  archive_code: string;
  generated_at?: string | null;
  project: {
    id: string;
    name: string;
    address?: string | null;
    status: string;
    service_tier: string;
    service_tier_label: string;
    style?: string | null;
    total_area_sqm: number;
    budget_yuan: number;
    organization_name: string;
  };
  customer: {
    name: string;
    marketing_consent: boolean;
    phone_masked?: string | null;
  };
  spatial_validation: {
    status?: string;
    score?: number;
    rules_checked?: number;
    error_count?: number;
    warning_count?: number;
    issues?: {
      rule_code?: string;
      severity?: string;
      message?: string;
      room_name?: string;
    }[];
  };
  concealed_archive: {
    id: string;
    room_id: string;
    room_name: string;
    system_type: string;
    system_label: string;
    label: string;
    spec: string;
    status: string;
    checkpoint_note: string;
    maintenance_tip: string;
  }[];
  concealed_summary: {
    total: number;
    verified: number;
    in_progress: number;
    planned: number;
    issue: number;
  };
  warranty_terms: string[];
};

export function getHandoverDossier(
  projectId: string,
): Promise<HandoverDossier> {
  return request<HandoverDossier>(
    `/projects/${projectId}/handover-dossier`,
    "GET",
  );
}

export type ProposalCraftInterception = {
  craft_code: string;
  original_element: string;
  verdict: string;
  verdict_label: string;
  reason: string;
  fallback_title: string;
  surcharge_yuan: number;
  extra_days: number;
  citation: string;
};

export type ProposalClientPriceView = {
  price_visible: boolean;
  price_mode: string;
  display_price_yuan: number | null;
  display_range_min_yuan: number | null;
  display_range_max_yuan: number | null;
  display_price_label: string;
  boq_visible: boolean;
  disclaimer: string;
  validity_days: number;
};

export type DesignProposalItem = {
  id: string;
  variant_key: string;
  title: string;
  summary: string;
  style_name: string;
  budget_tier: string;
  price_release_status: string;
  client_price_view: ProposalClientPriceView;
  craft_interceptions: ProposalCraftInterception[];
  citations: { citation: string; title?: string }[];
  compliance_score: number;
  status: string;
};

export type ProjectProposalsResponse = {
  project_id: string;
  price_display_mode: string;
  proposals: DesignProposalItem[];
};

export function getProjectProposals(
  projectId: string,
): Promise<ProjectProposalsResponse> {
  return request<ProjectProposalsResponse>(
    `/projects/${projectId}/proposals`,
    "GET",
  );
}

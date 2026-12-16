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

export type Project = {
  id: string;
  name: string;
  address: string | null;
  status: string;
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
  material_note?: string | null;
  color_hint?: string | null;
  pins: SpatialPin[];
};

export type SpatialPlan = {
  project_id: string;
  version: number;
  source: "custom" | "auto_generated" | "fallback" | string;
  unit: string;
  total_area_sqm: number;
  style?: string | null;
  rooms: SpatialRoom[];
  summary?: string | null;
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

import { request as umiRequest } from '@umijs/max';
export const API = '';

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
  asr_enabled?: boolean;
  image_gen_enabled?: boolean;
  rerank_enabled?: boolean;
  semantic_guardrail_enabled?: boolean;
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

export const post = <T>(path: string, token: string, data: unknown = {}) =>
  api<T>(path, token, 'POST', data);

export const put = <T>(path: string, token: string, data: unknown = {}) =>
  api<T>(path, token, 'PUT', data);
export const patch = <T>(path: string, token: string, data: unknown) =>
  api<T>(path, token, 'PATCH', data);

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
    standard: '标准节点播报',
    vip_patrol: 'VIP 每日云监理',
    seed_showcase_project: '加载旗舰样板间',
    ai_generated: 'AI 实景生成',
    prompt_ready: '提示词已编译',
    uploaded_render: '设计师精修图',
    perspective: '普通透视图',
    equirectangular_360: '360° 全景',
    revision_requested: '需调整修改',
    pass: '质检通过',
    warning: '存在提醒项',
    fail: '发现整改隐患',
    pending: '待核验',
    not_visible: '待现场核验',
    planned: '规划预留',
    in_progress: '施工中',
    verified: '验收通过',
    issue: '待整改',
    water_supply: '给水管路',
    drainage: '排水管路',
    electrical: '强弱电管线',
    waterproofing: '防水涂层',
    gas: '燃气管道',
    fixed_cabinetry: '固定定制柜',
    appliance: '家用电器',
    furniture: '家具软装',
    hard_finish: '硬装套装',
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

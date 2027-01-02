import { api, post, put } from './core';

export type PriceDisplayMode =
  | 'manual_approval_only'
  | 'conservative_range_only'
  | 'rule_engine_itemized';

export type CompanyPricingPolicy = {
  id: string;
  organization_id: string;
  price_display_mode: PriceDisplayMode;
  floor_lite_yuan_sqm: number;
  floor_standard_yuan_sqm: number;
  floor_bespoke_yuan_sqm: number;
  old_house_surcharge_yuan_sqm: number;
  concealed_base_yuan_sqm: number;
  management_fee_pct: number;
  tax_pct: number;
  min_gross_margin_pct: number;
  range_buffer_min_pct: number;
  range_buffer_max_pct: number;
  validity_days: number;
  disclaimer_text: string;
  updated_at?: string | null;
  can_edit?: boolean;
};

export type CompanyStylebook = {
  id: string;
  style_code: string;
  name: string;
  summary: string;
  applicable_tiers: string[];
  color_palette: {
    primary?: string;
    secondary?: string;
    accent?: string;
    ratio?: string;
  };
  default_hard_finish_map: Record<string, string>;
  banned_elements: string[];
  prompt_template_en: string;
  negative_prompt_en: string;
  kb_citation_hint?: string | null;
  is_active: boolean;
};

export type CraftCapability = {
  id: string;
  craft_code: string;
  name: string;
  capability_level: 'standard' | 'conditional_surcharge' | 'unsupported_blocked' | string;
  rule_expr: Record<string, unknown>;
  surcharge_per_sqm_yuan: number;
  flat_surcharge_yuan: number;
  extra_days: number;
  fallback_craft_code?: string | null;
  fallback_title: string;
  fallback_explanation: string;
  negative_prompt_en?: string;
  kb_citation_hint?: string | null;
  is_active: boolean;
};

export type CompanyCapabilities = {
  stylebooks: CompanyStylebook[];
  crafts: CraftCapability[];
  policy: Partial<CompanyPricingPolicy>;
};

export type ReferenceDNA = {
  source: string;
  reference_count: number;
  reference_filenames: string[];
  suggested_style_code: string;
  color_palette: {
    primary?: string;
    secondary?: string;
    accent?: string;
    ratio?: string;
    tone?: string;
  };
  detected_materials: string[];
  detected_crafts: string[];
  lighting_mood: string;
  furniture_vibe: string[];
  summary_zh: string;
};

export type CraftInterception = {
  craft_code: string;
  original_element: string;
  verdict: 'blocked_translated' | 'budget_translated' | 'conditional_approved' | string;
  verdict_label: string;
  reason: string;
  fallback_title: string;
  surcharge_yuan: number;
  extra_days: number;
  citation: string;
};

export type ProposalClientPriceView = {
  price_visible: boolean;
  price_mode:
    | 'released_official'
    | 'manual_approval_only'
    | 'conservative_range_only'
    | 'rule_engine_itemized'
    | string;
  display_price_yuan: number | null;
  display_range_min_yuan: number | null;
  display_range_max_yuan: number | null;
  display_price_label: string;
  boq_visible: boolean;
  disclaimer: string;
  validity_days: number;
};

export type ProposalCitation = {
  ref?: number;
  doc_id?: string | null;
  title?: string;
  page?: number;
  snippet?: string;
  citation: string;
};

export type ProposalBOQ = {
  pricing_engine?: string;
  llm_pricing_allowed?: boolean;
  total_area_sqm?: number;
  budget_tier?: string;
  is_old_house?: boolean;
  floor_per_sqm_yuan?: number;
  floor_total_yuan?: number;
  floor_guard_triggered?: boolean;
  floor_adjustment_yuan?: number;
  line_items?: {
    hard_finish_yuan?: number;
    material_waste_yuan?: number;
    catalog_sku_yuan?: number;
    concealed_base_yuan?: number;
    old_house_demolition_yuan?: number;
    craft_surcharge_yuan?: number;
    management_fee_yuan?: number;
    tax_yuan?: number;
    floor_adjustment_yuan?: number;
  };
  craft_lines?: {
    craft_code?: string;
    name?: string;
    amount_yuan?: number;
    extra_days?: number;
  }[];
  estimated_total_yuan?: number;
  guard_flags?: string[];
};

export type DesignProposal = {
  id: string;
  project_id: string;
  variant_key: string;
  title: string;
  summary: string;
  style_code: string;
  style_name: string;
  budget_tier: string;
  target_budget_yuan?: number | null;
  price_release_status: 'unreleased' | 'released' | string;
  client_price_view: ProposalClientPriceView;
  reference_asset_ids: string[];
  reference_dna: Partial<ReferenceDNA>;
  craft_interceptions: CraftInterception[];
  citations: ProposalCitation[];
  citation_status: string;
  compliance_score: number;
  status: string;
  boq: ProposalBOQ | null;
  created_at?: string | null;
  updated_at?: string | null;
  // Staff-only fields (never present for customer role)
  estimated_total_yuan?: number;
  internal_cost_yuan?: number;
  estimated_margin_pct?: number;
  floor_guard_triggered?: boolean;
  margin_escalation_required?: boolean;
  released_price_yuan?: number | null;
  price_release_note?: string | null;
  can_release_price?: boolean;
  spatial_patch?: Record<string, unknown>;
};

export type RenderAuditReport = {
  id: string;
  render_id: string;
  audit_mode: string;
  has_image: boolean;
  has_snapshot: boolean;
  geometry_lock_status: string;
  geometry_score: number;
  bom_coverage_score: number;
  craft_compliance_score: number;
  overall_score: number;
  audit_status: 'pass' | 'warning' | 'fail' | string;
  missing_skus: string[];
  redline_violations: string[];
  notes: string;
  created_at?: string | null;
};

export const getCompanyPricingPolicy = (token: string) =>
  api<CompanyPricingPolicy>('/company/pricing-policy', token);

export const updateCompanyPricingPolicy = (
  token: string,
  data: Partial<CompanyPricingPolicy>,
) => put<CompanyPricingPolicy>('/company/pricing-policy', token, data);

export const getCompanyCapabilities = (token: string) =>
  api<CompanyCapabilities>('/company/capabilities', token);

export const uploadReferenceAsset = (token: string, file: File) => {
  const fd = new FormData();
  fd.set('file', file);
  fd.set('processing_consent', 'true');
  return post<{ id: string; filename: string; mime_type: string }>(
    '/assets',
    token,
    fd,
  );
};

export const analyzeProjectReference = (
  token: string,
  projectId: string,
  data: {
    reference_asset_ids: string[];
    style_note?: string;
    requested_crafts?: string[];
    preferred_style_code?: string;
  },
) =>
  post<{ project_id: string; reference_dna: ReferenceDNA }>(
    '/projects/' + encodeURIComponent(projectId) + '/proposals/analyze-reference',
    token,
    data,
  );

export const generateProjectProposals = (
  token: string,
  projectId: string,
  data: {
    target_budget_yuan?: number | null;
    ceiling_height_m?: number;
    is_old_house?: boolean;
    household_tags?: string[];
    preferred_style_code?: string;
    style_note?: string;
    reference_asset_ids?: string[];
    requested_crafts?: string[];
  },
) =>
  post<{
    project_id: string;
    price_display_mode: PriceDisplayMode;
    proposals: DesignProposal[];
  }>(
    '/projects/' + encodeURIComponent(projectId) + '/proposals/generate',
    token,
    data,
  );

export const getProjectProposals = (token: string, projectId: string) =>
  api<{
    project_id: string;
    price_display_mode: PriceDisplayMode;
    proposals: DesignProposal[];
  }>('/projects/' + encodeURIComponent(projectId) + '/proposals', token);

export const approveAndApplyProposal = (
  token: string,
  projectId: string,
  proposalId: string,
) =>
  post<{
    proposal: DesignProposal;
    spatial_plan: Record<string, unknown>;
    validation: Record<string, unknown>;
  }>(
    '/projects/' +
      encodeURIComponent(projectId) +
      '/proposals/' +
      encodeURIComponent(proposalId) +
      '/approve-and-apply',
    token,
    {},
  );

export const releaseProposalPrice = (
  token: string,
  projectId: string,
  proposalId: string,
  data: { released_price_yuan?: number; note?: string },
) =>
  post<{ proposal: DesignProposal }>(
    '/projects/' +
      encodeURIComponent(projectId) +
      '/proposals/' +
      encodeURIComponent(proposalId) +
      '/release-price',
    token,
    data,
  );

export const auditProjectRoomRender = (
  token: string,
  projectId: string,
  renderId: string,
) =>
  post<RenderAuditReport>(
    '/projects/' +
      encodeURIComponent(projectId) +
      '/renders/' +
      encodeURIComponent(renderId) +
      '/audit',
    token,
    {},
  );

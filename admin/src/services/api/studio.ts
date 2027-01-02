import { api, patch, post, put } from './core';

import type { ServiceTier } from './projects';

export type TranscriptionResult = {
  text: string;
  model: string;
  language?: string | null;
  duration_seconds?: number | null;
  latency_ms: number;
  trace_id?: string | null;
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
export type CatalogCategory =
  | 'appliance'
  | 'furniture'
  | 'fixed_cabinetry'
  | 'hard_finish';
export type CatalogItem = {
  sku_id: string;
  name: string;
  category: CatalogCategory;
  glb_model?: string | null;
  variant?: string | null;
  room_types?: SpatialRoomType[];
  unit_price_yuan?: number;
  unit_price_per_sqm?: number;
  width_m?: number;
  depth_m?: number;
  height_m?: number;
  floor_material?: string;
  wall_finish?: string;
  ceiling_type?: string;
  style_palette?: string;
  material_desc?: string;
  clearance_note?: string;
  description?: string;
  render_prompt_en?: string;
};
export type RoomHardFinish = {
  sku_id?: string;
  name?: string;
  floor_material?: string;
  wall_finish?: string;
  ceiling_type?: string;
  style_palette?: string;
  unit_price_per_sqm?: number;
};
export type RoomCatalogItem = {
  id: string;
  sku_id: string;
  name: string;
  category: Exclude<CatalogCategory, 'hard_finish'> | string;
  glb_model: string;
  variant?: string;
  quantity: number;
  unit_price_yuan: number;
  width_m?: number;
  depth_m?: number;
  height_m?: number;
  x?: number;
  z?: number;
  rotation_y?: number;
};
export type ConcealedSystemType =
  | 'water_supply'
  | 'drainage'
  | 'electrical'
  | 'waterproofing'
  | 'gas'
  | 'fixed_cabinetry';
export type ConcealedSystemStatus =
  | 'planned'
  | 'in_progress'
  | 'verified'
  | 'issue';
export type ConcealedSystem = {
  id: string;
  system_type: ConcealedSystemType;
  label: string;
  spec: string;
  status: ConcealedSystemStatus;
  checkpoint_note?: string;
};
export type SpatialDoorKind = 'entry' | 'hinged' | 'sliding' | 'archway';
export type SpatialDoor = {
  id: string;
  kind: SpatialDoorKind;
  label?: string;
  from_room_id: string;
  to_room_id: string;
  wall_axis: 'x' | 'z';
  x: number;
  z: number;
  width_m: number;
  floor_level?: number;
  swing_dir?: number;
  hinge_side?: number;
};
export type SpatialTemplateMeta = {
  id: string;
  name: string;
  category: 'single' | 'multi' | 'duplex' | 'villa' | string;
  category_label: string;
  layout_tag: string;
  area_sqm: number;
  floors_count: number;
  room_count: number;
  door_count: number;
  style: string;
  highlights: string[];
};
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
  floor_level?: number;
  has_stairs?: boolean;
  budget_estimate_yuan?: number;
  phase: SpatialPhase;
  progress_pct: number;
  material_note: string;
  color_hint?: string | null;
  hard_finish?: RoomHardFinish;
  catalog_items?: RoomCatalogItem[];
  concealed_systems?: ConcealedSystem[];
  pins: SpatialPin[];
};
export type SpatialPlanSummary = {
  overall_progress_pct?: number;
  active_phase?: string;
  room_count?: number;
  pin_count?: number;
  risk_count?: number;
  change_count?: number;
  concealed_verified_count?: number;
  concealed_total_count?: number;
  [key: string]: unknown;
};
export type RenderSource = 'ai_generated' | 'prompt_ready' | 'uploaded_render';
export type RenderStatus =
  | 'draft'
  | 'published'
  | 'approved'
  | 'revision_requested';
export type RenderProjectionMode = 'perspective' | 'equirectangular_360';
export type RoomRender = {
  id: string;
  project_id: string;
  room_id: string;
  room_name: string;
  style: string;
  prompt_zh: string;
  prompt_en: string;
  spec_json: Record<string, unknown>;
  source: RenderSource | string;
  status: RenderStatus | string;
  projection_mode?: RenderProjectionMode;
  has_image?: boolean;
  has_snapshot?: boolean;
  image_url?: string | null;
  snapshot_url?: string | null;
  model?: string | null;
  latency_ms?: number | null;
  customer_feedback?: string | null;
  created_by?: string | null;
  created_at: string;
  updated_at?: string | null;
};
export type InspectionPassStatus = 'pending' | 'pass' | 'warning' | 'fail';
export type SiteInspectionDefect = {
  title?: string;
  severity?: 'info' | 'warning' | 'critical' | string;
  detail?: string;
  suggestion?: string;
};
export type SiteInspectionChecklistItem = {
  item: string;
  status: 'pass' | 'warning' | 'fail' | 'not_visible' | 'pending' | string;
  note?: string;
};
export type SiteInspectionConcealedFinding = {
  system_type: ConcealedSystemType | string;
  status: ConcealedSystemStatus | string;
  note?: string;
};
export type SiteInspectionAIResult = {
  ai_mode?: 'vision_vlm' | 'checklist_fallback' | string;
  detected_phase?: string;
  estimated_progress_pct?: number;
  pass_status?: InspectionPassStatus | string;
  summary?: string;
  checklist_items?: (SiteInspectionChecklistItem | string)[];
  detected_defects?: (SiteInspectionDefect | string)[];
  concealed_findings?: (SiteInspectionConcealedFinding | string)[];
  model?: string | null;
  notice?: string | null;
  [key: string]: unknown;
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
  asset_filename?: string | null;
  notes: string;
  ai_vision_json?: SiteInspectionAIResult | null;
  pass_status: InspectionPassStatus | string;
  published_to_customer: boolean;
  service_tier?: ServiceTier | string;
  spatial_synced?: boolean;
  created_at: string;
};
export type ServicePackage = {
  project_id: string;
  service_tier: ServiceTier;
  label?: string;
  description?: string;
  inspection_cadence?: string;
  features?: string[];
  inspection_count?: number;
  published_inspection_count?: number;
  render_count?: number;
  published_render_count?: number;
};
export type SpatialValidationSeverity = 'error' | 'warning' | 'info';
export type SpatialValidationIssue = {
  id: string;
  room_id: string;
  room_name?: string;
  rule_code: string;
  severity: SpatialValidationSeverity | string;
  title: string;
  detail?: string;
  suggestion?: string;
  item_ids?: string[];
};
export type SpatialValidationReport = {
  score: number;
  status: 'pass' | 'warning' | 'error' | string;
  total_issues: number;
  error_count: number;
  warning_count: number;
  rules_checked: number;
  issues: SpatialValidationIssue[];
  checked_at?: string;
};
export type HandoverBomSku = {
  sku_id?: string;
  name?: string;
  category?: string;
  quantity?: number;
  unit_price_yuan?: number;
  subtotal_yuan?: number;
};
export type HandoverBomRoom = {
  room_id?: string;
  room_name?: string;
  area_sqm?: number;
  budget_yuan?: number;
  items?: HandoverBomSku[];
};
export type HandoverConcealedItem = Partial<ConcealedSystem> & {
  room_id?: string;
  room_name?: string;
  system_label?: string;
  maintenance_tip?: string;
  drilling_tip?: string;
};
export type HandoverConcealedRoom = {
  room_id?: string;
  room_name?: string;
  systems?: HandoverConcealedItem[];
};
export type HandoverRenderItem = {
  id: string;
  room_id?: string;
  room_name?: string;
  style?: string;
  status?: string;
  image_url?: string | null;
  created_at?: string;
};
export type HandoverInspectionItem = {
  id: string;
  room_name?: string;
  phase?: string;
  pass_status?: string;
  notes?: string;
  summary?: string;
  asset_id?: string | null;
  image_url?: string | null;
  created_at?: string;
};
export type HandoverChangeItem = {
  id?: string;
  title?: string;
  description?: string;
  status?: string;
  impact?: string | null;
  cost_delta_yuan?: number | null;
  created_at?: string;
  confirmed_at?: string | null;
};
export type HandoverDossier = {
  archive_code: string;
  generated_at: string;
  project?: {
    id?: string;
    name?: string;
    address?: string;
    area_sqm?: number;
    style?: string;
    service_tier?: string;
    stage?: string;
    budget_yuan?: number;
    [key: string]: unknown;
  };
  customer?: { name?: string; phone_masked?: string; [key: string]: unknown };
  budget_bom?: {
    total_budget_yuan?: number;
    hard_finish_base_yuan?: number;
    optional_sku_total_yuan?: number;
    sku_summary?: HandoverBomSku[];
    rooms?: HandoverBomRoom[];
    [key: string]: unknown;
  };
  spatial_validation?: SpatialValidationReport | null;
  concealed_archive?: (HandoverConcealedRoom | HandoverConcealedItem)[];
  concealed_rooms?: HandoverConcealedRoom[];
  concealed_summary?: {
    total?: number;
    verified?: number;
    issue?: number;
    in_progress?: number;
    planned?: number;
    [key: string]: unknown;
  };
  renders?: HandoverRenderItem[];
  inspections?: HandoverInspectionItem[];
  tasks_summary?: {
    total?: number;
    done?: number;
    in_progress?: number;
    progress_pct?: number;
    [key: string]: unknown;
  };
  changes?: HandoverChangeItem[];
  warranty_terms?: string[];
};
export type SpatialDesignScheme = {
  id: string;
  name: string;
  note?: string;
  style?: string;
  total_area_sqm: number;
  estimated_budget_yuan: number;
  validation_score: number;
  demolished_walls: string[];
  rooms: SpatialRoom[];
  doors?: SpatialDoor[];
  floors_count?: number;
  created_at?: string;
};
export type SpatialPlan = {
  project_id: string;
  version: number;
  source: 'custom' | 'auto_generated' | string;
  unit: string;
  template_id?: string;
  floors_count?: number;
  total_area_sqm: number;
  style: string;
  rooms: SpatialRoom[];
  doors?: SpatialDoor[];
  demolished_walls?: string[];
  schemes?: SpatialDesignScheme[];
  summary?: SpatialPlanSummary;
  validation?: SpatialValidationReport;
};
export type SpatialPlanUpdatePayload = {
  template_id?: string;
  floors_count?: number;
  style?: string;
  total_area_sqm?: number;
  unit?: string;
  rooms: SpatialRoom[];
  doors?: SpatialDoor[];
  demolished_walls?: string[];
  schemes?: SpatialDesignScheme[];
};
export type FloorplanImportResult = {
  extraction_mode: 'vision_vlm' | 'aspect_template_fallback';
  template_name: string;
  image_width: number;
  image_height: number;
  aspect_ratio: number;
  total_area_sqm: number;
  style: string;
  notice: string;
  rooms: SpatialRoom[];
  doors?: SpatialDoor[];
  demolished_walls: string[];
  corrections?: string[];
  validation?: SpatialValidationReport;
  applied: boolean;
};
export type SpatialAiCommandAction = {
  op: string;
  room_id: string;
  room_name: string;
  description: string;
};
export type SpatialAiCommandPayload = {
  command: string;
  rooms?: SpatialRoom[];
  demolished_walls?: string[];
  style?: string;
  apply?: boolean;
};
export type SpatialAiCommandResult = {
  command: string;
  understood: boolean;
  summary: string;
  actions: SpatialAiCommandAction[];
  warnings: string[];
  budget_before_yuan: number;
  budget_after_yuan: number;
  budget_delta_yuan: number;
  rooms: SpatialRoom[];
  demolished_walls: string[];
  validation?: SpatialValidationReport;
};


export const getSpatialPlan = (token: string, projectId: string) =>
  api<SpatialPlan>(
    '/projects/' + encodeURIComponent(projectId) + '/spatial-plan',
    token,
  );
export const listSpatialTemplates = (token: string) =>
  api<{ templates: SpatialTemplateMeta[]; total: number }>(
    '/spatial/templates',
    token,
  );
export const applySpatialTemplate = (
  token: string,
  projectId: string,
  templateId: string,
  style?: string,
) =>
  post<SpatialPlan>(
    '/projects/' + encodeURIComponent(projectId) + '/spatial-plan/apply-template',
    token,
    { template_id: templateId, ...(style ? { style } : {}) },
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
export const validateSpatialPlan = (
  projectId: string,
  token: string,
  payload?: SpatialPlanUpdatePayload,
) =>
  post<SpatialValidationReport>(
    '/projects/' + encodeURIComponent(projectId) + '/spatial-plan/validate',
    token,
    payload ?? {},
  );
export const runSpatialAiCommand = (
  token: string,
  projectId: string,
  payload: SpatialAiCommandPayload,
) =>
  post<SpatialAiCommandResult>(
    '/projects/' + encodeURIComponent(projectId) + '/spatial-plan/ai-command',
    token,
    payload,
  );
export const importFloorplanImage = (
  token: string,
  projectId: string,
  formData: FormData,
) =>
  post<FloorplanImportResult>(
    '/projects/' +
      encodeURIComponent(projectId) +
      '/spatial-plan/import-floorplan',
    token,
    formData,
  );
export const getHandoverDossier = (projectId: string, token: string) =>
  api<HandoverDossier>(
    '/projects/' + encodeURIComponent(projectId) + '/handover-dossier',
    token,
  );
export type CatalogItemsResponse = {
  items: CatalogItem[];
  total: number;
  categories?: string[];
};
export const getCatalogItems = async (
  token: string,
  params?: { category?: string; room_type?: string; q?: string },
): Promise<CatalogItem[]> => {
  const qs = new URLSearchParams();
  if (params?.category) qs.set('category', params.category);
  if (params?.room_type) qs.set('room_type', params.room_type);
  if (params?.q) qs.set('q', params.q);
  const query = qs.toString();
  const res = await api<CatalogItemsResponse | CatalogItem[]>(
    '/catalog/items' + (query ? '?' + query : ''),
    token,
  );
  return Array.isArray(res) ? res : Array.isArray(res?.items) ? res.items : [];
};
export const getServicePackage = (token: string, projectId: string) =>
  api<ServicePackage>(
    '/projects/' + encodeURIComponent(projectId) + '/service-package',
    token,
  );
export const updateServicePackage = (
  token: string,
  projectId: string,
  data: { service_tier: ServiceTier },
) =>
  patch<ServicePackage>(
    '/projects/' + encodeURIComponent(projectId) + '/service-package',
    token,
    data,
  );
export const getProjectRenders = (token: string, projectId: string) =>
  api<RoomRender[]>(
    '/projects/' + encodeURIComponent(projectId) + '/renders',
    token,
  );
export const generateRoomRender = (
  token: string,
  projectId: string,
  data: {
    room_id: string;
    snapshot_b64?: string | null;
    extra_notes?: string;
    style?: string;
    reference_render_id?: string | null;
    projection_mode?: RenderProjectionMode;
  },
) =>
  post<RoomRender>(
    '/projects/' + encodeURIComponent(projectId) + '/renders/generate',
    token,
    data,
  );
export const transcribeAudio = (
  token: string,
  file: Blob | File,
  filename?: string,
  prompt?: string,
) => {
  const formData = new FormData();
  const resolvedName =
    filename ||
    (file instanceof File && file.name ? file.name : 'recording.webm');
  formData.set('file', file, resolvedName);
  formData.set('language', 'zh');
  if (prompt?.trim()) {
    formData.set('prompt', prompt.trim());
  }
  return post<TranscriptionResult>('/audio/transcriptions', token, formData);
};
export const uploadRoomRender = (
  token: string,
  projectId: string,
  formData: FormData,
) =>
  post<RoomRender>(
    '/projects/' + encodeURIComponent(projectId) + '/renders/upload',
    token,
    formData,
  );
export const patchRoomRender = (
  token: string,
  renderId: string,
  data: {
    status?: RenderStatus;
    customer_feedback?: string | null;
    style?: string;
    prompt_zh?: string;
    prompt_en?: string;
  },
) => patch<RoomRender>('/renders/' + encodeURIComponent(renderId), token, data);
export const renderImageUrl = (
  renderId: string,
  kind?: 'render' | 'image' | 'snapshot',
) =>
  '/api/v1/renders/' +
  encodeURIComponent(renderId) +
  '/image' +
  (kind === 'snapshot' ? '?kind=snapshot' : '');
export const assetDownloadUrl = (assetId: string) =>
  '/api/v1/assets/' + encodeURIComponent(assetId) + '/download';
export const getProjectInspections = (token: string, projectId: string) =>
  api<SiteInspection[]>(
    '/projects/' + encodeURIComponent(projectId) + '/inspections',
    token,
  );
export const createSiteInspection = (
  token: string,
  projectId: string,
  data: {
    room_id: string;
    phase: string;
    asset_id?: string | null;
    notes: string;
    run_ai_vision?: boolean;
    publish_to_customer?: boolean;
    sync_spatial_plan?: boolean;
  },
) =>
  post<SiteInspection>(
    '/projects/' + encodeURIComponent(projectId) + '/inspections',
    token,
    data,
  );
export const patchSiteInspection = (
  token: string,
  inspectionId: string,
  data: {
    published_to_customer?: boolean;
    notes?: string;
    pass_status?: InspectionPassStatus;
  },
) =>
  patch<SiteInspection>(
    '/inspections/' + encodeURIComponent(inspectionId),
    token,
    data,
  );

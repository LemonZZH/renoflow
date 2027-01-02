from datetime import datetime
from typing import Any, Literal
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator


class Input(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class ORMModel(BaseModel):
    model_config = ConfigDict(from_attributes=True)


StaffRole = Literal["company_admin", "project_manager", "designer", "staff"]


class DemoLoginRequest(Input):
    name: str = Field(default="面试官体验", min_length=1, max_length=120)
    role: Literal["company_admin", "project_manager", "designer", "staff", "customer"] = "company_admin"
    sandbox_id: str | None = Field(default=None, min_length=6, max_length=64)
    seed_showcase: bool = False


class WechatLoginRequest(Input):
    code: str = Field(min_length=1, max_length=512)


class PasswordLoginRequest(Input):
    login: str = Field(min_length=1, max_length=120)
    password: str = Field(min_length=1, max_length=256)


class UserOut(ORMModel):
    id: str
    name: str
    real_name: str | None = None
    job_title: str | None = None
    phone: str | None = None
    email: str | None = None
    role: str
    organization_id: str


class StaffOut(ORMModel):
    id: str
    name: str
    real_name: str | None = None
    job_title: str | None = None
    phone: str | None = None
    email: str | None = None
    role: StaffRole
    organization_id: str
    login_name: str | None
    is_active: bool
    created_at: datetime


class StaffCreate(Input):
    login: str = Field(min_length=1, max_length=120)
    name: str = Field(min_length=1, max_length=120)
    real_name: str | None = Field(default=None, max_length=120)
    job_title: str | None = Field(default=None, max_length=120)
    phone: str | None = Field(default=None, max_length=40)
    email: str | None = Field(default=None, max_length=160)
    password: str = Field(min_length=12, max_length=256)
    role: StaffRole = "staff"


class StaffPasswordUpdate(Input):
    password: str = Field(min_length=12, max_length=256)


class StaffStatusUpdate(Input):
    active: bool


class LoginResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserOut


class DemoLoginResponse(LoginResponse):
    sandbox_id: str


class IntakeCreate(Input):
    request_id: str | None = Field(default=None, min_length=1, max_length=80)
    lead_id: str | None = None
    project_id: str | None = None
    customer_name: str = Field(default="未命名客户", min_length=1, max_length=120)
    contact: str | None = Field(default=None, max_length=160)
    text: str = Field(default="", max_length=20000)
    asset_ids: list[str] = Field(default_factory=list, max_length=6)
    processing_consent: Literal[True]
    marketing_consent: bool = False

    @model_validator(mode="after")
    def content_required(self):
        if not self.text and not self.asset_ids:
            raise ValueError("请填写需求或上传资料")
        if len(set(self.asset_ids)) != len(self.asset_ids):
            raise ValueError("附件不能重复")
        if self.lead_id and self.project_id:
            raise ValueError("请选择线索或项目中的一个")
        return self


class IntakeOut(ORMModel):
    id: str
    lead_id: str | None
    project_id: str | None
    text: str
    asset_ids: list[str]
    status: str
    created_at: datetime


class LeadOut(ORMModel):
    id: str
    customer_name: str
    contact: str | None
    source: str
    status: str
    profile_json: dict[str, Any]
    marketing_consent: bool
    created_at: datetime


class ProjectCreate(Input):
    name: str = Field(min_length=1, max_length=160)
    address: str | None = Field(default=None, max_length=240)


class TaskResult(Input):
    title: str = Field(min_length=1, max_length=240)
    owner_role: str | None = Field(default=None, max_length=80)
    due_date: str | None = Field(default=None, max_length=40)


class RiskResult(Input):
    description: str = Field(min_length=1, max_length=1000)
    severity: Literal["low", "medium", "high"] = "medium"


class ChangeResult(Input):
    title: str = Field(min_length=1, max_length=240)
    description: str = Field(default="", max_length=3000)
    impact: str | None = Field(default=None, max_length=1000)


class AnalysisResult(Input):
    summary: str = Field(min_length=1, max_length=3000)
    lead_profile: dict[str, str] = Field(default_factory=dict)
    requirements: list[str] = Field(max_length=30)
    decisions: list[str] = Field(max_length=30)
    tasks: list[TaskResult] = Field(max_length=30)
    risks: list[RiskResult] = Field(max_length=30)
    questions: list[str] = Field(max_length=30)
    changes: list[ChangeResult] = Field(default_factory=list, max_length=20)
    confidence: float = Field(ge=0, le=1)
    requires_human_review: Literal[True] = True

    @field_validator("lead_profile", mode="before")
    @classmethod
    def _clean_lead_profile(cls, value: Any) -> Any:
        if not isinstance(value, dict):
            return value
        cleaned: dict[str, str] = {}
        for k, v in value.items():
            if v is None:
                continue
            key_str = str(k).strip()
            val_str = str(v).strip()
            if key_str and val_str:
                cleaned[key_str] = val_str
        return cleaned


class AnalysisOut(ORMModel):
    id: str
    intake_id: str | None
    project_id: str | None
    status: str
    result_json: dict[str, Any]
    meta_json: dict[str, Any] = Field(default_factory=dict)
    error: str | None
    approved_at: datetime | None
    provider: str
    created_at: datetime


class Approval(Input):
    result: AnalysisResult | None = None


class ProjectOut(ORMModel):
    id: str
    lead_id: str | None
    name: str
    address: str | None
    status: str
    service_tier: str = "standard"
    contract_budget_yuan: int | None = None
    created_at: datetime


class TaskOut(ORMModel):
    id: str
    project_id: str
    title: str
    owner_role: str | None
    status: str
    due_date: str | None
    created_at: datetime


class TaskUpdate(Input):
    status: Literal["todo", "doing", "done", "cancelled"] | None = None
    owner_role: str | None = Field(default=None, max_length=80)
    due_date: str | None = Field(default=None, max_length=40)


class ChangeRequestCreate(ChangeResult):
    pass


class ChangeRequestOut(ORMModel):
    id: str
    project_id: str
    title: str
    description: str
    impact: str | None
    cost_delta_yuan: int | None = None
    status: str
    created_at: datetime


class ChangeUpdate(Input):
    status: Literal["draft", "awaiting_customer", "confirmed", "rejected"]
    description: str | None = Field(default=None, max_length=3000)
    impact: str | None = Field(default=None, max_length=1000)
    cost_delta_yuan: int | None = Field(default=None, ge=-10000000, le=10000000)


class MarketingDraftCreate(Input):
    draft_type: Literal["moments", "case_study", "follow_up"] = "moments"


class CopyResult(Input):
    title: str = Field(min_length=1, max_length=240)
    body: str = Field(min_length=1, max_length=10000)
    tags: list[str] = Field(default_factory=list, max_length=10)


class MarketingEdit(Input):
    title: str = Field(min_length=1, max_length=240)
    body: str = Field(min_length=1, max_length=10000)


class MarketingDraftOut(ORMModel):
    id: str
    project_id: str
    draft_type: str
    title: str
    body: str
    tags_json: list[str]
    status: str
    consent_required: bool
    created_at: datetime


class ConsentUpdate(Input):
    marketing_consent: bool


class UploadOut(ORMModel):
    id: str
    filename: str
    mime_type: str
    size_bytes: int
    parse_note: str | None


class UpdateEdit(Input):
    body: str = Field(min_length=1, max_length=10000)
    status: Literal["draft", "published"] = "draft"


class KnowledgeDocCreate(Input):
    title: str = Field(min_length=1, max_length=240)
    content: str = Field(min_length=1, max_length=60000)
    visibility: Literal["org_shared", "project_scoped", "staff_internal"] = "org_shared"
    project_id: str | None = None


class KnowledgeDocOut(ORMModel):
    id: str
    asset_id: str | None
    lead_id: str | None
    project_id: str | None
    visibility: str
    source_type: str
    title: str
    chunk_count: int
    created_at: datetime


class KnowledgeChatTurn(Input):
    role: Literal["user", "assistant"]
    content: str = Field(min_length=1, max_length=2000)


class KnowledgeQueryRequest(Input):
    query: str = Field(min_length=1, max_length=1000)
    top_k: int = Field(default=5, ge=1, le=20)
    mode: Literal["hybrid", "bm25", "vector"] = "hybrid"
    use_rerank: bool = True
    generate_answer: bool = True
    use_tools: bool = False
    project_id: str | None = None
    session_id: str | None = Field(default=None, max_length=64)
    save_history: bool = True
    history: list[KnowledgeChatTurn] = Field(default_factory=list, max_length=12)


class KnowledgeSessionOut(ORMModel):
    id: str
    user_id: str
    title: str
    message_count: int
    total_prompt_tokens: int
    total_completion_tokens: int
    total_tokens: int
    total_estimated_cost: float
    total_tool_calls: int
    created_at: datetime
    updated_at: datetime


SpatialPinCategory = Literal["checkpoint", "risk", "change", "material"]
SpatialPinSeverity = Literal["info", "warning", "critical"]
SpatialRoomType = Literal["living", "kitchen", "bathroom", "bedroom", "balcony", "study"]
SpatialPhase = Literal["demolition", "mep", "waterproof", "carpentry", "finishing", "done"]
SpatialDoorKind = Literal["entry", "hinged", "sliding", "archway"]


class SpatialDoor(BaseModel):
    id: str = Field(min_length=1, max_length=64)
    kind: SpatialDoorKind = "hinged"
    label: str = Field(default="", max_length=80)
    from_room_id: str = Field(min_length=1, max_length=64)
    to_room_id: str = Field(min_length=1, max_length=64)
    wall_axis: Literal["x", "z"] = "x"
    x: float
    z: float
    width_m: float = Field(default=0.9, gt=0.4, le=6.0)
    floor_level: int = Field(default=1, ge=1, le=5)
    swing_dir: int = Field(default=1)
    hinge_side: int = Field(default=-1)


class SpatialPinIn(Input):
    id: str = Field(min_length=1, max_length=64)
    label: str = Field(min_length=1, max_length=120)
    category: SpatialPinCategory = "checkpoint"
    severity: SpatialPinSeverity = "info"
    x: float
    y: float = 1.2
    z: float
    detail: str | None = Field(default="", max_length=600)


class SpatialPinOut(BaseModel):
    id: str
    label: str
    category: SpatialPinCategory
    severity: SpatialPinSeverity = "info"
    x: float
    y: float = 1.2
    z: float
    detail: str = ""


class SpatialRoom(Input):
    id: str = Field(min_length=1, max_length=64)
    name: str = Field(min_length=1, max_length=80)
    room_type: SpatialRoomType
    x: float
    z: float
    width: float = Field(gt=0, le=50)
    depth: float = Field(gt=0, le=50)
    height: float = Field(default=2.8, gt=0, le=10)
    area_sqm: float = Field(gt=0, le=500)
    floor_level: int = Field(default=1, ge=1, le=5)
    has_stairs: bool = Field(default=False)
    phase: SpatialPhase = "mep"
    progress_pct: int = Field(default=0, ge=0, le=100)
    budget_estimate_yuan: int = Field(default=0, ge=0, le=50_000_000)
    material_note: str | None = Field(default="", max_length=300)
    color_hint: str | None = Field(default="#E8DFD3", max_length=32)
    pins: list[SpatialPinIn] = Field(default_factory=list, max_length=20)
    hard_finish: dict[str, Any] = Field(default_factory=dict)
    catalog_items: list[dict[str, Any]] = Field(default_factory=list, max_length=40)
    concealed_systems: list[dict[str, Any]] = Field(default_factory=list, max_length=20)


class SpatialDesignScheme(BaseModel):
    id: str = Field(min_length=1, max_length=64)
    name: str = Field(min_length=1, max_length=80)
    note: str = Field(default="", max_length=240)
    style: str = Field(default="现代原木简约", max_length=80)
    total_area_sqm: float = Field(gt=0, le=2000)
    estimated_budget_yuan: int = Field(default=0, ge=0)
    validation_score: int = Field(default=100, ge=0, le=100)
    demolished_walls: list[str] = Field(default_factory=list, max_length=64)
    rooms: list[SpatialRoom] = Field(min_length=1, max_length=36)
    doors: list[SpatialDoor] = Field(default_factory=list, max_length=80)
    floors_count: int = Field(default=1, ge=1, le=5)
    created_at: str = Field(default="", max_length=64)


class SpatialPlanOut(BaseModel):
    project_id: str
    version: int = 1
    source: Literal["custom", "auto_generated"]
    unit: str = "m"
    template_id: str = "flat-108-3br"
    floors_count: int = 1
    total_area_sqm: float
    style: str
    rooms: list[SpatialRoom]
    doors: list[SpatialDoor] = Field(default_factory=list)
    demolished_walls: list[str] = Field(default_factory=list)
    schemes: list[SpatialDesignScheme] = Field(default_factory=list)
    summary: dict[str, Any] = Field(default_factory=dict)
    validation: dict[str, Any] = Field(default_factory=dict)


class SpatialPlanUpdate(Input):
    version: int | None = Field(default=None, ge=1)
    unit: str = Field(default="m", max_length=16)
    template_id: str | None = Field(default=None, max_length=64)
    floors_count: int | None = Field(default=None, ge=1, le=5)
    total_area_sqm: float | None = Field(default=None, gt=0, le=2000)
    style: str | None = Field(default=None, max_length=80)
    rooms: list[SpatialRoom] = Field(min_length=1, max_length=36)
    doors: list[SpatialDoor] | None = Field(default=None, max_length=80)
    demolished_walls: list[str] = Field(default_factory=list, max_length=64)
    schemes: list[SpatialDesignScheme] | None = Field(default=None, max_length=8)


class SpatialTemplateApplyIn(Input):
    template_id: str = Field(min_length=1, max_length=64)
    style: str | None = Field(default=None, max_length=80)


class FloorplanImportOut(BaseModel):
    extraction_mode: Literal["vision_vlm", "aspect_template_fallback"]
    template_name: str
    image_width: int
    image_height: int
    aspect_ratio: float
    total_area_sqm: float
    style: str
    notice: str
    rooms: list[SpatialRoom]
    doors: list[SpatialDoor] = Field(default_factory=list)
    demolished_walls: list[str] = Field(default_factory=list)
    corrections: list[str] = Field(default_factory=list)
    validation: dict[str, Any] = Field(default_factory=dict)
    applied: bool = False


class SpatialAiCommandIn(Input):
    command: str = Field(min_length=2, max_length=400)
    rooms: list[SpatialRoom] | None = Field(default=None, max_length=24)
    demolished_walls: list[str] | None = Field(default=None, max_length=64)
    style: str | None = Field(default=None, max_length=80)
    apply: bool = False


class SpatialAiCommandOut(BaseModel):
    command: str
    understood: bool
    planner_mode: Literal["deterministic_fastpath", "llm_fallback", "hybrid"] = "deterministic_fastpath"
    summary: str
    actions: list[dict[str, Any]] = Field(default_factory=list)
    warnings: list[str] = Field(default_factory=list)
    budget_before_yuan: int = 0
    budget_after_yuan: int = 0
    budget_delta_yuan: int = 0
    rooms: list[SpatialRoom] = Field(default_factory=list)
    demolished_walls: list[str] = Field(default_factory=list)
    validation: dict[str, Any] = Field(default_factory=dict)


ServiceTier = Literal["standard", "vip_patrol"]
RenderSource = Literal["ai_generated", "prompt_ready", "uploaded_render"]
RenderStatus = Literal["draft", "published", "approved", "revision_requested"]
RenderProjectionMode = Literal["perspective", "equirectangular_360"]
InspectionPassStatus = Literal["pending", "pass", "warning", "fail"]
ConcealedSystemType = Literal[
    "water_supply", "drainage", "electrical", "waterproofing", "gas", "fixed_cabinetry"
]
ConcealedSystemStatus = Literal["planned", "in_progress", "verified", "issue"]


class ServicePackageOut(BaseModel):
    project_id: str
    service_tier: ServiceTier = "standard"
    label: str
    description: str
    inspection_cadence: str
    features: list[str] = Field(default_factory=list)
    inspection_count: int = 0
    published_inspection_count: int = 0
    render_count: int = 0
    published_render_count: int = 0


class ServicePackageUpdate(Input):
    service_tier: ServiceTier


class RoomRenderGenerateRequest(Input):
    room_id: str = Field(min_length=1, max_length=64)
    style: str | None = Field(default=None, max_length=80)
    style_code: str | None = Field(default=None, max_length=64)
    budget_tier: str | None = Field(default=None, max_length=32)
    extra_negative_prompts: list[str] = Field(default_factory=list, max_length=16)
    extra_notes: str = Field(default="", max_length=1000)
    snapshot_b64: str | None = Field(default=None, max_length=12_000_000)
    reference_render_id: str | None = Field(default=None, max_length=64)
    projection_mode: RenderProjectionMode = "perspective"
    publish_to_customer: bool = False


class TranscriptionOut(BaseModel):
    text: str
    model: str
    language: str | None = None
    duration_seconds: float | None = None
    latency_ms: int = 0
    trace_id: str | None = None


class RoomRenderPatch(Input):
    status: RenderStatus | None = None
    style: str | None = Field(default=None, max_length=80)
    prompt_zh: str | None = Field(default=None, max_length=4000)
    prompt_en: str | None = Field(default=None, max_length=4000)
    customer_feedback: str | None = Field(default=None, max_length=1000)


class RoomRenderOut(ORMModel):
    id: str
    project_id: str
    room_id: str
    room_name: str
    style: str
    prompt_zh: str
    prompt_en: str
    spec_json: dict[str, Any] = Field(default_factory=dict)
    source: str
    status: str
    projection_mode: RenderProjectionMode = "perspective"
    has_image: bool = False
    has_snapshot: bool = False
    image_url: str | None = None
    snapshot_url: str | None = None
    model: str | None = None
    latency_ms: int = 0
    customer_feedback: str | None = None
    created_by: str | None = None
    created_at: datetime
    updated_at: datetime


class SiteInspectionChecklistItem(BaseModel):
    item: str = Field(min_length=1, max_length=200)
    status: Literal["pass", "warning", "fail", "not_visible"] = "pass"
    note: str = Field(default="", max_length=400)


class SiteInspectionDefect(BaseModel):
    title: str = Field(min_length=1, max_length=160)
    severity: SpatialPinSeverity = "warning"
    detail: str = Field(default="", max_length=500)


class SiteInspectionConcealedFinding(BaseModel):
    system_type: ConcealedSystemType
    status: ConcealedSystemStatus
    note: str = Field(default="", max_length=400)


class SiteInspectionAIResult(BaseModel):
    ai_mode: Literal["vision_vlm", "checklist_fallback"] = "checklist_fallback"
    detected_phase: SpatialPhase = "mep"
    estimated_progress_pct: int = Field(default=50, ge=0, le=100)
    pass_status: InspectionPassStatus = "pending"
    summary: str = Field(min_length=1, max_length=1500)
    checklist_items: list[SiteInspectionChecklistItem] = Field(default_factory=list, max_length=20)
    detected_defects: list[SiteInspectionDefect] = Field(default_factory=list, max_length=12)
    concealed_findings: list[SiteInspectionConcealedFinding] = Field(default_factory=list, max_length=10)
    notice: str | None = Field(default=None, max_length=400)


class SiteInspectionCreate(Input):
    room_id: str = Field(min_length=1, max_length=64)
    phase: SpatialPhase | None = None
    asset_id: str | None = None
    notes: str = Field(default="", max_length=2000)
    run_ai_vision: bool = True
    publish_to_customer: bool = False
    sync_spatial_plan: bool = False


class SiteInspectionPatch(Input):
    published_to_customer: bool | None = None
    notes: str | None = Field(default=None, max_length=2000)
    pass_status: InspectionPassStatus | None = None


class SiteInspectionOut(ORMModel):
    id: str
    project_id: str
    room_id: str
    room_name: str
    phase: str
    inspector_user_id: str | None = None
    inspector_name: str
    asset_id: str | None = None
    notes: str
    ai_vision_json: dict[str, Any] = Field(default_factory=dict)
    pass_status: str
    published_to_customer: bool
    service_tier: str
    created_at: datetime


MilestoneStatus = Literal["planned", "awaiting_acceptance", "due", "paid"]
SnagStatus = Literal["open", "rectified", "verified"]
SnagSource = Literal["ai_vision", "staff", "customer_report"]


class ContractBudgetUpdate(Input):
    contract_budget_yuan: int = Field(ge=0, le=100000000)


class BudgetMilestoneCreate(Input):
    title: str = Field(min_length=1, max_length=120)
    stage_key: str = Field(default="deposit", min_length=1, max_length=32)
    ratio_pct: float = Field(default=0.0, ge=0.0, le=100.0)
    amount_yuan: int = Field(ge=0, le=100000000)
    status: MilestoneStatus = "planned"
    due_date: str | None = Field(default=None, max_length=32)
    sort_order: int = Field(default=0, ge=0, le=100)
    note: str | None = Field(default=None, max_length=300)


class BudgetMilestoneUpdate(Input):
    title: str | None = Field(default=None, min_length=1, max_length=120)
    amount_yuan: int | None = Field(default=None, ge=0, le=100000000)
    status: MilestoneStatus | None = None
    due_date: str | None = Field(default=None, max_length=32)
    note: str | None = Field(default=None, max_length=300)


class BudgetMilestoneOut(ORMModel):
    id: str
    project_id: str
    title: str
    stage_key: str
    ratio_pct: float
    amount_yuan: int
    status: str
    due_date: str | None = None
    paid_at: datetime | None = None
    sort_order: int
    note: str | None = None
    created_at: datetime


class SnagCreate(Input):
    room_id: str = Field(default="living-dining", min_length=1, max_length=64)
    room_name: str | None = Field(default=None, max_length=120)
    title: str = Field(min_length=1, max_length=160)
    description: str = Field(default="", max_length=2000)
    severity: SpatialPinSeverity = "warning"
    source: SnagSource = "staff"
    inspection_id: str | None = None
    asset_id: str | None = None
    due_date: str | None = Field(default=None, max_length=32)


class SnagUpdate(Input):
    status: SnagStatus
    resolution_note: str | None = Field(default=None, max_length=2000)
    customer_note: str | None = Field(default=None, max_length=2000)
    asset_id: str | None = None
    due_date: str | None = Field(default=None, max_length=32)


class SnagOut(ORMModel):
    id: str
    project_id: str
    inspection_id: str | None = None
    room_id: str
    room_name: str
    title: str
    description: str
    severity: str
    source: str
    status: str
    asset_id: str | None = None
    resolution_note: str | None = None
    customer_note: str | None = None
    due_date: str | None = None
    created_by: str | None = None
    verified_at: datetime | None = None
    created_at: datetime
    updated_at: datetime

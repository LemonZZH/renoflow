import uuid
from datetime import datetime

from sqlalchemy import Boolean, DateTime, Float, ForeignKey, Index, Integer, JSON, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from .db import Base


def new_id() -> str:
    return str(uuid.uuid4())


def now() -> datetime:
    from datetime import timezone
    return datetime.now(timezone.utc).replace(tzinfo=None)


class Organization(Base):
    __tablename__ = "organizations"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    name: Mapped[str] = mapped_column(String(120), default="RenoFlow Demo Workspace")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=now)


class User(Base):
    __tablename__ = "users"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    organization_id: Mapped[str] = mapped_column(ForeignKey("organizations.id"), index=True)
    name: Mapped[str] = mapped_column(String(120))
    real_name: Mapped[str | None] = mapped_column(String(120), nullable=True)
    job_title: Mapped[str | None] = mapped_column(String(120), nullable=True)
    phone: Mapped[str | None] = mapped_column(String(40), nullable=True)
    email: Mapped[str | None] = mapped_column(String(160), nullable=True)
    role: Mapped[str] = mapped_column(String(40), default="staff")
    external_id: Mapped[str | None] = mapped_column(String(120), nullable=True, index=True)
    login_name: Mapped[str | None] = mapped_column(String(120), nullable=True, index=True)
    password_hash: Mapped[str | None] = mapped_column(String(240), nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=now)


class Lead(Base):
    __tablename__ = "leads"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    organization_id: Mapped[str] = mapped_column(ForeignKey("organizations.id"), index=True)
    customer_user_id: Mapped[str] = mapped_column(ForeignKey("users.id"), index=True)
    customer_name: Mapped[str] = mapped_column(String(120), default="未命名客户")
    contact: Mapped[str | None] = mapped_column(String(160), nullable=True)
    source: Mapped[str] = mapped_column(String(40), default="mini_program")
    status: Mapped[str] = mapped_column(String(40), default="new")
    profile_json: Mapped[dict] = mapped_column(JSON, default=dict)
    marketing_consent: Mapped[bool] = mapped_column(Boolean, default=False)
    consent_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=now)


class Project(Base):
    __tablename__ = "projects"
    __table_args__ = (UniqueConstraint("lead_id"),)
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    organization_id: Mapped[str] = mapped_column(ForeignKey("organizations.id"), index=True)
    lead_id: Mapped[str | None] = mapped_column(ForeignKey("leads.id"), nullable=True, index=True)
    name: Mapped[str] = mapped_column(String(160))
    address: Mapped[str | None] = mapped_column(String(240), nullable=True)
    status: Mapped[str] = mapped_column(String(40), default="planning")
    service_tier: Mapped[str] = mapped_column(String(40), default="standard")
    contract_budget_yuan: Mapped[int | None] = mapped_column(Integer, nullable=True)
    spatial_plan_json: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=now)


class Asset(Base):
    __tablename__ = "assets"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    organization_id: Mapped[str] = mapped_column(ForeignKey("organizations.id"), index=True)
    uploaded_by: Mapped[str] = mapped_column(ForeignKey("users.id"), index=True)
    lead_id: Mapped[str | None] = mapped_column(ForeignKey("leads.id"), nullable=True, index=True)
    project_id: Mapped[str | None] = mapped_column(ForeignKey("projects.id"), nullable=True, index=True)
    filename: Mapped[str] = mapped_column(String(240))
    mime_type: Mapped[str] = mapped_column(String(120))
    path: Mapped[str] = mapped_column(String(500))
    extracted_text: Mapped[str | None] = mapped_column(Text, nullable=True)
    parse_note: Mapped[str | None] = mapped_column(Text, nullable=True)
    size_bytes: Mapped[int] = mapped_column(Integer, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=now)


class Intake(Base):
    __tablename__ = "intakes"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    organization_id: Mapped[str] = mapped_column(ForeignKey("organizations.id"), index=True)
    lead_id: Mapped[str | None] = mapped_column(ForeignKey("leads.id"), nullable=True, index=True)
    project_id: Mapped[str | None] = mapped_column(ForeignKey("projects.id"), nullable=True, index=True)
    text: Mapped[str] = mapped_column(Text, default="")
    asset_ids: Mapped[list] = mapped_column(JSON, default=list)
    status: Mapped[str] = mapped_column(String(40), default="submitted")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=now)


class AnalysisRun(Base):
    __tablename__ = "analysis_runs"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    organization_id: Mapped[str] = mapped_column(ForeignKey("organizations.id"), index=True)
    intake_id: Mapped[str | None] = mapped_column(ForeignKey("intakes.id"), nullable=True, index=True)
    project_id: Mapped[str | None] = mapped_column(ForeignKey("projects.id"), nullable=True, index=True)
    status: Mapped[str] = mapped_column(String(40), default="completed")
    result_json: Mapped[dict] = mapped_column(JSON, default=dict)
    meta_json: Mapped[dict] = mapped_column(JSON, default=dict)
    error: Mapped[str | None] = mapped_column(Text, nullable=True)
    approved_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    provider: Mapped[str] = mapped_column(String(40), default="mock")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=now)


class Task(Base):
    __tablename__ = "tasks"
    __table_args__ = (UniqueConstraint("source_analysis_id", "title"),)
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    organization_id: Mapped[str] = mapped_column(ForeignKey("organizations.id"), index=True)
    project_id: Mapped[str] = mapped_column(ForeignKey("projects.id"), index=True)
    title: Mapped[str] = mapped_column(String(240))
    owner_role: Mapped[str | None] = mapped_column(String(80), nullable=True)
    status: Mapped[str] = mapped_column(String(40), default="todo")
    due_date: Mapped[str | None] = mapped_column(String(40), nullable=True)
    source_analysis_id: Mapped[str | None] = mapped_column(ForeignKey("analysis_runs.id"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=now)


class ChangeRequest(Base):
    __tablename__ = "change_requests"
    __table_args__ = (UniqueConstraint("source_analysis_id", "title"),)
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    organization_id: Mapped[str] = mapped_column(ForeignKey("organizations.id"), index=True)
    project_id: Mapped[str] = mapped_column(ForeignKey("projects.id"), index=True)
    title: Mapped[str] = mapped_column(String(240))
    description: Mapped[str] = mapped_column(Text, default="")
    impact: Mapped[str | None] = mapped_column(Text, nullable=True)
    cost_delta_yuan: Mapped[int | None] = mapped_column(Integer, nullable=True)
    status: Mapped[str] = mapped_column(String(40), default="draft")
    source_analysis_id: Mapped[str | None] = mapped_column(ForeignKey("analysis_runs.id"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=now)


class MarketingDraft(Base):
    __tablename__ = "marketing_drafts"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    organization_id: Mapped[str] = mapped_column(ForeignKey("organizations.id"), index=True)
    project_id: Mapped[str] = mapped_column(ForeignKey("projects.id"), index=True)
    draft_type: Mapped[str] = mapped_column(String(40))
    title: Mapped[str] = mapped_column(String(240), default="")
    body: Mapped[str] = mapped_column(Text, default="")
    tags_json: Mapped[list] = mapped_column(JSON, default=list)
    status: Mapped[str] = mapped_column(String(40), default="draft")
    consent_required: Mapped[bool] = mapped_column(Boolean, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=now)


class ClientUpdate(Base):
    __tablename__ = "client_updates"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    organization_id: Mapped[str] = mapped_column(ForeignKey("organizations.id"), index=True)
    project_id: Mapped[str] = mapped_column(ForeignKey("projects.id"), index=True)
    body: Mapped[str] = mapped_column(Text)
    status: Mapped[str] = mapped_column(String(40), default="draft")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=now)


class AuditEvent(Base):
    __tablename__ = "audit_events"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    organization_id: Mapped[str] = mapped_column(ForeignKey("organizations.id"), index=True)
    actor_user_id: Mapped[str | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    action: Mapped[str] = mapped_column(String(120))
    entity_type: Mapped[str] = mapped_column(String(80))
    entity_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    detail_json: Mapped[dict] = mapped_column(JSON, default=dict)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=now)



class IntakeReceipt(Base):
    """Durable retry key; separate table keeps existing demo databases compatible."""
    __tablename__ = "intake_receipts"
    __table_args__ = (UniqueConstraint("user_id", "request_id"),)
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id"))
    request_id: Mapped[str] = mapped_column(String(80))
    intake_id: Mapped[str] = mapped_column(ForeignKey("intakes.id"))
    digest: Mapped[str] = mapped_column(String(64))


class KnowledgeDocument(Base):
    __tablename__ = "knowledge_documents"
    __table_args__ = (Index("ix_knowledge_docs_org_vis", "organization_id", "visibility"),)
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    organization_id: Mapped[str] = mapped_column(ForeignKey("organizations.id"), index=True)
    asset_id: Mapped[str | None] = mapped_column(ForeignKey("assets.id"), nullable=True, index=True)
    lead_id: Mapped[str | None] = mapped_column(ForeignKey("leads.id"), nullable=True, index=True)
    project_id: Mapped[str | None] = mapped_column(ForeignKey("projects.id"), nullable=True, index=True)
    uploaded_by: Mapped[str | None] = mapped_column(ForeignKey("users.id"), nullable=True, index=True)
    visibility: Mapped[str] = mapped_column(String(40), default="org_shared")
    source_type: Mapped[str] = mapped_column(String(40), default="kb")
    title: Mapped[str] = mapped_column(String(240))
    content_sha256: Mapped[str] = mapped_column(String(64), index=True)
    chunk_count: Mapped[int] = mapped_column(Integer, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=now)


class KnowledgeChunk(Base):
    __tablename__ = "knowledge_chunks"
    __table_args__ = (Index("ix_knowledge_chunks_org_doc", "organization_id", "document_id"),)
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    organization_id: Mapped[str] = mapped_column(ForeignKey("organizations.id"), index=True)
    document_id: Mapped[str] = mapped_column(ForeignKey("knowledge_documents.id"), index=True)
    chunk_index: Mapped[int] = mapped_column(Integer, default=0)
    page_number: Mapped[int] = mapped_column(Integer, default=1)
    section: Mapped[str | None] = mapped_column(String(160), nullable=True)
    content: Mapped[str] = mapped_column(Text)
    embedding_json: Mapped[list] = mapped_column(JSON, default=list)
    embedding_model: Mapped[str] = mapped_column(String(120), default="hash-1024")
    embedding_dim: Mapped[int] = mapped_column(Integer, default=1024)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=now)


class KnowledgeSession(Base):
    __tablename__ = "knowledge_sessions"
    __table_args__ = (Index("ix_knowledge_sessions_org_user", "organization_id", "user_id"),)
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    organization_id: Mapped[str] = mapped_column(ForeignKey("organizations.id"), index=True)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id"), index=True)
    title: Mapped[str] = mapped_column(String(160), default="新对话")
    message_count: Mapped[int] = mapped_column(Integer, default=0)
    total_prompt_tokens: Mapped[int] = mapped_column(Integer, default=0)
    total_completion_tokens: Mapped[int] = mapped_column(Integer, default=0)
    total_tokens: Mapped[int] = mapped_column(Integer, default=0)
    total_estimated_cost: Mapped[float] = mapped_column(Float, default=0.0)
    total_tool_calls: Mapped[int] = mapped_column(Integer, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=now)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=now)


class KnowledgeMessage(Base):
    __tablename__ = "knowledge_messages"
    __table_args__ = (
        Index("ix_knowledge_messages_session", "session_id", "created_at"),
        Index("ix_knowledge_messages_org_trace", "organization_id", "trace_id"),
    )
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    organization_id: Mapped[str] = mapped_column(ForeignKey("organizations.id"), index=True)
    session_id: Mapped[str] = mapped_column(ForeignKey("knowledge_sessions.id"), index=True)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id"), index=True)
    role: Mapped[str] = mapped_column(String(20))
    content: Mapped[str] = mapped_column(Text, default="")
    trace_id: Mapped[str | None] = mapped_column(String(64), nullable=True, index=True)
    model: Mapped[str | None] = mapped_column(String(120), nullable=True)
    mode: Mapped[str | None] = mapped_column(String(24), nullable=True)
    answer_mode: Mapped[str | None] = mapped_column(String(32), nullable=True)
    latency_ms: Mapped[int] = mapped_column(Integer, default=0)
    prompt_tokens: Mapped[int] = mapped_column(Integer, default=0)
    completion_tokens: Mapped[int] = mapped_column(Integer, default=0)
    total_tokens: Mapped[int] = mapped_column(Integer, default=0)
    estimated_cost: Mapped[float] = mapped_column(Float, default=0.0)
    tool_calls_count: Mapped[int] = mapped_column(Integer, default=0)
    meta_json: Mapped[dict] = mapped_column(JSON, default=dict)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=now)


class RoomRender(Base):
    __tablename__ = "room_renders"
    __table_args__ = (Index("ix_room_renders_proj_room", "project_id", "room_id"),)
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    organization_id: Mapped[str] = mapped_column(ForeignKey("organizations.id"), index=True)
    project_id: Mapped[str] = mapped_column(ForeignKey("projects.id"), index=True)
    room_id: Mapped[str] = mapped_column(String(64), index=True)
    room_name: Mapped[str] = mapped_column(String(120))
    style: Mapped[str] = mapped_column(String(80), default="现代原木简约")
    prompt_zh: Mapped[str] = mapped_column(Text, default="")
    prompt_en: Mapped[str] = mapped_column(Text, default="")
    spec_json: Mapped[dict] = mapped_column(JSON, default=dict)
    source: Mapped[str] = mapped_column(String(32), default="prompt_ready")
    status: Mapped[str] = mapped_column(String(32), default="draft")
    projection_mode: Mapped[str] = mapped_column(String(32), default="perspective")
    image_path: Mapped[str | None] = mapped_column(String(500), nullable=True)
    snapshot_path: Mapped[str | None] = mapped_column(String(500), nullable=True)
    model: Mapped[str | None] = mapped_column(String(120), nullable=True)
    latency_ms: Mapped[int] = mapped_column(Integer, default=0)
    customer_feedback: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_by: Mapped[str | None] = mapped_column(ForeignKey("users.id"), nullable=True, index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=now)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=now)


class SiteInspection(Base):
    __tablename__ = "site_inspections"
    __table_args__ = (Index("ix_site_inspections_proj_created", "project_id", "created_at"),)
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    organization_id: Mapped[str] = mapped_column(ForeignKey("organizations.id"), index=True)
    project_id: Mapped[str] = mapped_column(ForeignKey("projects.id"), index=True)
    room_id: Mapped[str] = mapped_column(String(64), index=True)
    room_name: Mapped[str] = mapped_column(String(120))
    phase: Mapped[str] = mapped_column(String(40), default="mep")
    inspector_user_id: Mapped[str | None] = mapped_column(ForeignKey("users.id"), nullable=True, index=True)
    inspector_name: Mapped[str] = mapped_column(String(120), default="项目巡检员")
    asset_id: Mapped[str | None] = mapped_column(ForeignKey("assets.id"), nullable=True, index=True)
    notes: Mapped[str] = mapped_column(Text, default="")
    ai_vision_json: Mapped[dict] = mapped_column(JSON, default=dict)
    pass_status: Mapped[str] = mapped_column(String(32), default="pending")
    published_to_customer: Mapped[bool] = mapped_column(Boolean, default=False)
    service_tier: Mapped[str] = mapped_column(String(40), default="standard")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=now)


class BudgetMilestone(Base):
    """Installment payment milestone & project budget ledger row."""
    __tablename__ = "budget_milestones"
    __table_args__ = (Index("ix_budget_milestones_proj_sort", "project_id", "sort_order"),)
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    organization_id: Mapped[str] = mapped_column(ForeignKey("organizations.id"), index=True)
    project_id: Mapped[str] = mapped_column(ForeignKey("projects.id"), index=True)
    title: Mapped[str] = mapped_column(String(120))
    stage_key: Mapped[str] = mapped_column(String(32), default="deposit")
    ratio_pct: Mapped[float] = mapped_column(Float, default=0.0)
    amount_yuan: Mapped[int] = mapped_column(Integer, default=0)
    status: Mapped[str] = mapped_column(String(32), default="planned")
    due_date: Mapped[str | None] = mapped_column(String(32), nullable=True)
    paid_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    sort_order: Mapped[int] = mapped_column(Integer, default=0)
    note: Mapped[str | None] = mapped_column(String(300), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=now)


class SnagItem(Base):
    """Acceptance defect & rectification punch-list item (Snag List)."""
    __tablename__ = "snag_items"
    __table_args__ = (Index("ix_snag_items_proj_status", "project_id", "status"),)
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    organization_id: Mapped[str] = mapped_column(ForeignKey("organizations.id"), index=True)
    project_id: Mapped[str] = mapped_column(ForeignKey("projects.id"), index=True)
    inspection_id: Mapped[str | None] = mapped_column(ForeignKey("site_inspections.id"), nullable=True, index=True)
    room_id: Mapped[str] = mapped_column(String(64), default="living-dining", index=True)
    room_name: Mapped[str] = mapped_column(String(120), default="客厅 / 餐厅")
    title: Mapped[str] = mapped_column(String(160))
    description: Mapped[str] = mapped_column(Text, default="")
    severity: Mapped[str] = mapped_column(String(20), default="warning")
    source: Mapped[str] = mapped_column(String(32), default="staff")
    status: Mapped[str] = mapped_column(String(24), default="open")
    asset_id: Mapped[str | None] = mapped_column(ForeignKey("assets.id"), nullable=True, index=True)
    resolution_note: Mapped[str | None] = mapped_column(Text, nullable=True)
    customer_note: Mapped[str | None] = mapped_column(Text, nullable=True)
    due_date: Mapped[str | None] = mapped_column(String(32), nullable=True)
    created_by: Mapped[str | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    verified_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=now)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=now)


class CompanyStylebook(Base):
    """Organization-curated design style DNA used by smart proposals & render studio."""
    __tablename__ = "company_stylebooks"
    __table_args__ = (Index("ix_company_stylebooks_org_code", "organization_id", "style_code", unique=True),)
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    organization_id: Mapped[str] = mapped_column(ForeignKey("organizations.id"), index=True)
    style_code: Mapped[str] = mapped_column(String(64))
    name: Mapped[str] = mapped_column(String(120))
    summary: Mapped[str] = mapped_column(Text, default="")
    applicable_tiers_json: Mapped[list] = mapped_column(JSON, default=list)
    color_palette_json: Mapped[dict] = mapped_column(JSON, default=dict)
    default_hard_finish_map_json: Mapped[dict] = mapped_column(JSON, default=dict)
    banned_elements_json: Mapped[list] = mapped_column(JSON, default=list)
    prompt_template_en: Mapped[str] = mapped_column(Text, default="")
    negative_prompt_en: Mapped[str] = mapped_column(Text, default="")
    kb_citation_hint: Mapped[str | None] = mapped_column(String(240), nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=now)


class CraftCapability(Base):
    """Organization construction craft capability matrix & automatic fallback translation."""
    __tablename__ = "craft_capabilities"
    __table_args__ = (Index("ix_craft_capabilities_org_code", "organization_id", "craft_code", unique=True),)
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    organization_id: Mapped[str] = mapped_column(ForeignKey("organizations.id"), index=True)
    craft_code: Mapped[str] = mapped_column(String(64))
    name: Mapped[str] = mapped_column(String(120))
    capability_level: Mapped[str] = mapped_column(String(32), default="supported")
    rule_expr_json: Mapped[dict] = mapped_column(JSON, default=dict)
    surcharge_per_sqm_yuan: Mapped[int] = mapped_column(Integer, default=0)
    flat_surcharge_yuan: Mapped[int] = mapped_column(Integer, default=0)
    extra_days: Mapped[int] = mapped_column(Integer, default=0)
    fallback_craft_code: Mapped[str | None] = mapped_column(String(64), nullable=True)
    fallback_title: Mapped[str] = mapped_column(String(160), default="")
    fallback_explanation: Mapped[str] = mapped_column(Text, default="")
    negative_prompt_en: Mapped[str] = mapped_column(Text, default="")
    kb_citation_hint: Mapped[str | None] = mapped_column(String(240), nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=now)


class OrganizationPricingPolicy(Base):
    """Enterprise pricing governance: zero-LLM pricing, 3 visibility modes, floor & margin redlines."""
    __tablename__ = "organization_pricing_policies"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    organization_id: Mapped[str] = mapped_column(ForeignKey("organizations.id"), unique=True, index=True)
    price_display_mode: Mapped[str] = mapped_column(String(36), default="manual_approval_only")
    floor_lite_yuan_sqm: Mapped[int] = mapped_column(Integer, default=1600)
    floor_standard_yuan_sqm: Mapped[int] = mapped_column(Integer, default=2200)
    floor_bespoke_yuan_sqm: Mapped[int] = mapped_column(Integer, default=3200)
    old_house_surcharge_yuan_sqm: Mapped[int] = mapped_column(Integer, default=220)
    concealed_base_yuan_sqm: Mapped[int] = mapped_column(Integer, default=260)
    management_fee_pct: Mapped[float] = mapped_column(Float, default=8.0)
    tax_pct: Mapped[float] = mapped_column(Float, default=3.3)
    min_gross_margin_pct: Mapped[float] = mapped_column(Float, default=28.0)
    range_buffer_min_pct: Mapped[float] = mapped_column(Float, default=0.0)
    range_buffer_max_pct: Mapped[float] = mapped_column(Float, default=15.0)
    validity_days: Mapped[int] = mapped_column(Integer, default=7)
    disclaimer_text: Mapped[str] = mapped_column(
        String(400),
        default="按公司现行标准价目表确定性测算，仅供意向参考，最终以现场量房复尺与人工审核正式报价单为准。",
    )
    updated_by: Mapped[str | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=now)


class DesignProposal(Base):
    """KB-grounded, capability-checked renovation design proposal with strict pricing governance."""
    __tablename__ = "design_proposals"
    __table_args__ = (Index("ix_design_proposals_proj_created", "project_id", "created_at"),)
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    organization_id: Mapped[str] = mapped_column(ForeignKey("organizations.id"), index=True)
    project_id: Mapped[str] = mapped_column(ForeignKey("projects.id"), index=True)
    variant_key: Mapped[str] = mapped_column(String(48), default="budget_faithful")
    title: Mapped[str] = mapped_column(String(180))
    summary: Mapped[str] = mapped_column(Text, default="")
    style_code: Mapped[str] = mapped_column(String(64), default="warm_cream_wood")
    style_name: Mapped[str] = mapped_column(String(120), default="现代原木奶油风")
    budget_tier: Mapped[str] = mapped_column(String(24), default="standard")
    target_budget_yuan: Mapped[int | None] = mapped_column(Integer, nullable=True)
    estimated_total_yuan: Mapped[int] = mapped_column(Integer, default=0)
    internal_cost_yuan: Mapped[int] = mapped_column(Integer, default=0)
    estimated_margin_pct: Mapped[float] = mapped_column(Float, default=30.0)
    floor_guard_triggered: Mapped[bool] = mapped_column(Boolean, default=False)
    margin_escalation_required: Mapped[bool] = mapped_column(Boolean, default=False)
    price_release_status: Mapped[str] = mapped_column(String(32), default="unreleased")
    released_price_yuan: Mapped[int | None] = mapped_column(Integer, nullable=True)
    price_released_by: Mapped[str | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    price_released_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    price_release_note: Mapped[str | None] = mapped_column(String(300), nullable=True)
    reference_asset_ids_json: Mapped[list] = mapped_column(JSON, default=list)
    reference_dna_json: Mapped[dict] = mapped_column(JSON, default=dict)
    craft_interceptions_json: Mapped[list] = mapped_column(JSON, default=list)
    boq_json: Mapped[dict] = mapped_column(JSON, default=dict)
    spatial_patch_json: Mapped[dict] = mapped_column(JSON, default=dict)
    citations_json: Mapped[list] = mapped_column(JSON, default=list)
    citation_status: Mapped[str] = mapped_column(String(32), default="verified")
    compliance_score: Mapped[int] = mapped_column(Integer, default=100)
    status: Mapped[str] = mapped_column(String(32), default="pending_review")
    created_by: Mapped[str | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    reviewed_by: Mapped[str | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=now)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=now)


class RenderAuditLog(Base):
    """VLM Render-to-BOM consistency & craft redline audit record."""
    __tablename__ = "render_audit_logs"
    __table_args__ = (Index("ix_render_audit_logs_render_created", "render_id", "created_at"),)
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    organization_id: Mapped[str] = mapped_column(ForeignKey("organizations.id"), index=True)
    render_id: Mapped[str] = mapped_column(ForeignKey("room_renders.id"), index=True)
    geometry_score: Mapped[int] = mapped_column(Integer, default=80)
    bom_coverage_score: Mapped[int] = mapped_column(Integer, default=80)
    craft_compliance_score: Mapped[int] = mapped_column(Integer, default=100)
    overall_score: Mapped[int] = mapped_column(Integer, default=85)
    redline_violations_json: Mapped[list] = mapped_column(JSON, default=list)
    missing_skus_json: Mapped[list] = mapped_column(JSON, default=list)
    summary: Mapped[str] = mapped_column(Text, default="")
    audit_status: Mapped[str] = mapped_column(String(24), default="passed")
    model: Mapped[str] = mapped_column(String(80), default="deterministic-guard")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=now)

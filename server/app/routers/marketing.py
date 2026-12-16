import httpx
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from .. import models as m, schemas as s
from ..deps import (
    PREFIX,
    CurrentUser,
    approved_facts,
    audit,
    get_current_user,
    get_db,
    get_provider,
    owned,
    require_staff,
)
from ..services.agent import generate_marketing_copy, redact

router = APIRouter(prefix=PREFIX, tags=["marketing"])


@router.post("/leads/{lead_id}/consent", response_model=s.LeadOut)
@router.patch("/leads/{lead_id}/consent", response_model=s.LeadOut)
def consent(
    lead_id: str,
    body: s.ConsentUpdate,
    user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    lead = owned(db, m.Lead, lead_id, user)
    if user.role != "customer" or lead.customer_user_id != user.id:
        raise HTTPException(403, "营销授权必须由客户本人操作")
    lead.marketing_consent = body.marketing_consent
    lead.consent_at = m.now() if body.marketing_consent else None
    if not body.marketing_consent:
        projects = select(m.Project.id).where(m.Project.lead_id == lead.id)
        db.execute(delete(m.MarketingDraft).where(m.MarketingDraft.project_id.in_(projects)))
    audit(db, user, "marketing_consent", lead, {"granted": body.marketing_consent})
    db.commit()
    return lead


@router.post("/projects/{project_id}/marketing-drafts", response_model=s.MarketingDraftOut, status_code=201)
def marketing(
    project_id: str,
    body: s.MarketingDraftCreate,
    user: CurrentUser = Depends(require_staff),
    db: Session = Depends(get_db),
    provider=Depends(get_provider),
):
    project = owned(db, m.Project, project_id, user)
    lead = db.get(m.Lead, project.lead_id)
    if not lead.marketing_consent:
        raise HTTPException(403, "客户尚未授权使用资料进行营销")
    facts = approved_facts(db, project)
    private = [lead.customer_name, lead.contact, project.address, project.name]
    context = redact("\n".join(facts), private)
    try:
        result = generate_marketing_copy(provider, context, body.draft_type)
    except (httpx.HTTPError, ValueError, TypeError, KeyError, IndexError):
        audit(db, user, "marketing_failed", project)
        db.commit()
        raise HTTPException(502, "模型未返回有效文案，请重试或检查模型配置")
    # Consent may be withdrawn while the model request is in flight.
    db.refresh(lead)
    if not lead.marketing_consent:
        raise HTTPException(403, "客户已撤回营销授权")
    draft = m.MarketingDraft(
        organization_id=user.organization_id,
        project_id=project.id,
        draft_type=body.draft_type,
        title=redact(result.title, private),
        body=redact(result.body, private),
        tags_json=[redact(t, private) for t in result.tags],
    )
    db.add(draft)
    db.flush()
    audit(db, user, "generate_marketing_copy", draft, {"type": body.draft_type})
    db.commit()
    return draft


@router.get("/marketing-drafts", response_model=list[s.MarketingDraftOut])
def drafts(user: CurrentUser = Depends(require_staff), db: Session = Depends(get_db)):
    return db.scalars(
        select(m.MarketingDraft)
        .where(m.MarketingDraft.organization_id == user.organization_id)
        .order_by(m.MarketingDraft.created_at.desc())
    ).all()


@router.patch("/marketing-drafts/{draft_id}", response_model=s.MarketingDraftOut)
def edit_draft(
    draft_id: str,
    body: s.MarketingEdit,
    user: CurrentUser = Depends(require_staff),
    db: Session = Depends(get_db),
):
    draft = owned(db, m.MarketingDraft, draft_id, user)
    project = db.get(m.Project, draft.project_id)
    lead = db.get(m.Lead, project.lead_id)
    if not lead.marketing_consent:
        raise HTTPException(403, "客户已撤回授权")
    private = [lead.customer_name, lead.contact, project.address, project.name]
    draft.title, draft.body = redact(body.title, private), redact(body.body, private)
    audit(db, user, "edit_marketing_copy", draft)
    db.commit()
    return draft

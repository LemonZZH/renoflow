from pathlib import Path
import time

import httpx
from fastapi import APIRouter, Depends, File, Form, HTTPException, Request, UploadFile
from fastapi.responses import FileResponse, StreamingResponse
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from .. import models as m, schemas as s
from ..config import settings
from ..deps import (
    PREFIX,
    CurrentUser,
    SessionLocal,
    audit,
    check_demo_analysis_quota,
    check_demo_rate_limit,
    check_org_token_budget,
    create_intake,
    failure_metrics,
    get_current_user,
    get_db,
    get_provider,
    materialize,
    owned,
    require_staff,
    run_analysis,
    sse_frame,
)
from ..services.agent import stream_analysis
from ..services.files import save_upload
from ..services.rag import index_document
from ..services.tools import ToolExecutor
from ..tracing import get_trace_id, set_trace_id

router = APIRouter(prefix=PREFIX, tags=["intakes"])


@router.post("/assets", response_model=s.UploadOut, status_code=201)
async def upload_asset(
    file: UploadFile = File(...),
    processing_consent: bool = Form(False),
    original_filename: str | None = Form(None),
    user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if not processing_consent:
        raise HTTPException(422, "请先同意资料处理说明")
    if original_filename:
        file.filename = original_filename[:240]
    path, mime, size, text, note, segments = await save_upload(file)
    asset = m.Asset(
        organization_id=user.organization_id,
        uploaded_by=user.id,
        filename=(file.filename or "附件")[:240],
        mime_type=mime,
        path=path,
        size_bytes=size,
        extracted_text=text,
        parse_note=note,
    )
    try:
        db.add(asset)
        db.flush()
        if segments:
            index_document(
                db,
                organization_id=user.organization_id,
                title=asset.filename,
                segments=segments,
                visibility="customer_private" if user.role == "customer" else "project_scoped",
                source_type="asset",
                asset_id=asset.id,
                uploaded_by=user.id,
            )
        audit(db, user, "upload_asset", asset, {"size_bytes": size})
        db.commit()
    except Exception:
        Path(path).unlink(missing_ok=True)
        raise
    return asset


@router.get("/assets/{asset_id}/download")
def download_asset(
    asset_id: str,
    user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    asset = owned(db, m.Asset, asset_id, user)
    if not Path(asset.path).is_file():
        raise HTTPException(404, "附件文件不存在")
    return FileResponse(asset.path, media_type=asset.mime_type, filename=asset.filename)


@router.post("/intakes", response_model=s.IntakeOut, status_code=201)
def submit_intake(
    body: s.IntakeCreate,
    user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return create_intake(body, user, db)


@router.get("/me/intakes", response_model=list[s.IntakeOut])
def my_intakes(
    user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    query = select(m.Intake).join(m.Lead).where(
        m.Intake.organization_id == user.organization_id,
        m.Lead.customer_user_id == user.id,
    )
    query = query.where(m.Intake.id.in_(select(m.AuditEvent.entity_id).where(
        m.AuditEvent.action == "create_intake",
        m.AuditEvent.actor_user_id == user.id,
    )))
    return db.scalars(query.order_by(m.Intake.created_at.desc())).all()


@router.get("/intakes/{intake_id}")
def intake_detail(
    intake_id: str,
    user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    intake = owned(db, m.Intake, intake_id, user)
    return {
        "intake": s.IntakeOut.model_validate(intake),
        "lead": s.LeadOut.model_validate(owned(db, m.Lead, intake.lead_id, user)),
        "assets": [s.UploadOut.model_validate(owned(db, m.Asset, aid, user)) for aid in intake.asset_ids],
        "analyses": [
            s.AnalysisOut.model_validate(r)
            for r in db.scalars(
                select(m.AnalysisRun).where(m.AnalysisRun.intake_id == intake.id).order_by(m.AnalysisRun.created_at.desc())
            )
        ],
    }


@router.post("/intakes/{intake_id}/analyze", response_model=s.AnalysisOut)
def analyze_intake(
    intake_id: str,
    request: Request,
    user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
    provider=Depends(get_provider),
):
    intake = owned(db, m.Intake, intake_id, user)
    cached = db.scalar(select(m.AnalysisRun).where(
        m.AnalysisRun.intake_id == intake.id,
        m.AnalysisRun.status.in_(["completed", "approved"]),
    ))
    if not cached:
        check_demo_rate_limit(request, "analyze")
        check_demo_analysis_quota(db, user)
        check_org_token_budget(db, user)
    return run_analysis(intake, user, db, provider)


@router.post("/intakes/{intake_id}/analyze/stream")
def analyze_intake_stream(
    intake_id: str,
    request: Request,
    user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
    provider=Depends(get_provider),
):
    intake = owned(db, m.Intake, intake_id, user)
    cached = db.scalar(select(m.AnalysisRun).where(
        m.AnalysisRun.intake_id == intake.id,
        m.AnalysisRun.status.in_(["completed", "approved"]),
    ))
    if not cached:
        check_demo_rate_limit(request, "analyze")
        check_demo_analysis_quota(db, user)
        check_org_token_budget(db, user)

    stream_trace_id = get_trace_id()

    def event_stream():
        # Starlette iterates sync generators via anyio.to_thread.run_sync, where each
        # next() runs in a fresh copy of the parent Context; avoid ContextVar.reset()
        # across yield boundaries and re-bind stream_trace_id when resuming work.
        set_trace_id(stream_trace_id)
        try:
            with SessionLocal() as stream_db:
                intake_row = stream_db.get(m.Intake, intake_id)
                if intake_row is None:
                    yield sse_frame("error", {"detail": "记录不存在", "trace_id": stream_trace_id})
                    return
                existing = stream_db.scalar(select(m.AnalysisRun).where(
                    m.AnalysisRun.intake_id == intake_row.id,
                    m.AnalysisRun.status.in_(["completed", "approved"]),
                ))
                if existing:
                    yield sse_frame("stage", {"stage": "cached", "provider": existing.provider})
                    payload = s.AnalysisOut.model_validate(existing).model_dump(mode="json")
                    yield sse_frame("result", payload)
                    yield sse_frame("done", {"status": existing.status, "analysis_id": existing.id, "trace_id": stream_trace_id})
                    return
                assets = [a for aid in intake_row.asset_ids if (a := stream_db.get(m.Asset, aid)) is not None]
                text = "\n".join([intake_row.text] + [a.extracted_text for a in assets if a.extracted_text])
                run = m.AnalysisRun(
                    organization_id=user.organization_id,
                    intake_id=intake_row.id,
                    project_id=intake_row.project_id,
                    provider=settings.ai_provider,
                )
                started = time.perf_counter()
                if hasattr(provider, "last_metrics"):
                    provider.last_metrics = None
                tool_executor = ToolExecutor(db=stream_db, user=user, intake=intake_row)
                model_name = settings.ai_model
                yield sse_frame("stage", {"stage": "preparing", "provider": settings.ai_provider, "model": model_name, "trace_id": stream_trace_id})
                set_trace_id(stream_trace_id)
                try:
                    if len(text) > 80000:
                        raise ValueError("资料总文本过长，请拆成多次提交")
                    yield sse_frame("stage", {"stage": "generating", "provider": settings.ai_provider, "model": model_name})
                    set_trace_id(stream_trace_id)
                    final_result = None
                    final_metrics = None
                    for kind, item in stream_analysis(provider, text, assets, tool_executor=tool_executor):
                        set_trace_id(stream_trace_id)
                        if kind == "delta":
                            yield sse_frame("delta", {"delta": item})
                        elif kind == "tool_call":
                            yield sse_frame("tool_call", item)
                        elif kind == "stage":
                            yield sse_frame("stage", {"stage": item})
                        elif kind == "done":
                            final_result, final_metrics = item
                        set_trace_id(stream_trace_id)
                    if final_result is None or final_metrics is None:
                        raise ValueError("流式响应未返回有效结果")
                    if not final_metrics.trace_id:
                        final_metrics.trace_id = stream_trace_id
                    run.result_json = final_result.model_dump()
                    run.meta_json = final_metrics.to_dict()
                    run.status = "completed"
                    intake_row.status = "analyzed"
                except (httpx.HTTPError, ValueError, TypeError, KeyError, IndexError, OSError) as exc:
                    set_trace_id(stream_trace_id)
                    run.status = "needs_review"
                    run.result_json = {}
                    run.meta_json = failure_metrics(provider, exc, started, streamed=True)
                    if tool_executor.trace:
                        run.meta_json["tool_calls"] = list(tool_executor.trace)
                    err_cat = run.meta_json.get("error_category")
                    if err_cat in {"vision_disabled", "invalid_image"}:
                        run.error = str(exc) + " 未生成任何任务。"
                    elif err_cat == "vision_unsupported":
                        run.error = "当前配置的模型不支持图片输入，请切换支持多模态视觉的模型或关闭 AI_VISION 并补充文字。未生成任何任务。"
                    else:
                        run.error = "模型调用或格式校验失败，请检查模型/视觉配置、缩短资料或手动填写分析。未生成任何任务。"
                    intake_row.status = "needs_review"
                set_trace_id(stream_trace_id)
                stream_db.add(run)
                stream_db.flush()
                audit(stream_db, user, "extract_project_facts", run, {
                    "status": run.status,
                    "provider": settings.ai_provider,
                    **run.meta_json,
                })
                stream_db.commit()
                stream_db.refresh(run)
                payload = s.AnalysisOut.model_validate(run).model_dump(mode="json")
                yield sse_frame("result", payload)
                yield sse_frame("done", {"status": run.status, "analysis_id": run.id, "trace_id": stream_trace_id})
        finally:
            set_trace_id("")

    return StreamingResponse(
        event_stream(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


@router.get("/leads", response_model=list[s.LeadOut])
def leads(user: CurrentUser = Depends(require_staff), db: Session = Depends(get_db)):
    return db.scalars(
        select(m.Lead)
        .where(m.Lead.organization_id == user.organization_id)
        .order_by(m.Lead.created_at.desc())
    ).all()


@router.get("/leads/{lead_id}")
def lead_detail(lead_id: str, user: CurrentUser = Depends(require_staff), db: Session = Depends(get_db)):
    lead = owned(db, m.Lead, lead_id, user)
    intakes = db.scalars(select(m.Intake).where(m.Intake.lead_id == lead.id).order_by(m.Intake.created_at.desc())).all()
    runs = db.scalars(
        select(m.AnalysisRun)
        .where(m.AnalysisRun.intake_id.in_([i.id for i in intakes]))
        .order_by(m.AnalysisRun.created_at.desc())
    ).all()
    project = db.scalar(select(m.Project).where(m.Project.lead_id == lead.id))
    return {
        "lead": s.LeadOut.model_validate(lead),
        "intakes": [s.IntakeOut.model_validate(i) for i in intakes],
        "assets": [s.UploadOut.model_validate(a) for a in db.scalars(select(m.Asset).where(m.Asset.lead_id == lead.id))],
        "analyses": [s.AnalysisOut.model_validate(r) for r in runs],
        "project_id": project.id if project else None,
    }


@router.post("/analyses/{run_id}/approve", response_model=s.AnalysisOut)
def approve(
    run_id: str,
    body: s.Approval,
    user: CurrentUser = Depends(require_staff),
    db: Session = Depends(get_db),
):
    run = owned(db, m.AnalysisRun, run_id, user)
    if run.approved_at:
        return run
    result = body.result
    if result is None:
        if run.status != "completed":
            raise HTTPException(409, "请先补充有效的人工分析结果")
        result = s.AnalysisResult.model_validate(run.result_json)
    changed = db.execute(
        update(m.AnalysisRun)
        .where(m.AnalysisRun.id == run.id, m.AnalysisRun.approved_at.is_(None))
        .values(approved_at=m.now(), status="approved", result_json=result.model_dump(), error=None)
    )
    if changed.rowcount:
        db.refresh(run)
        intake = db.get(m.Intake, run.intake_id)
        lead = db.get(m.Lead, intake.lead_id)
        lead.profile_json = {**lead.profile_json, **result.lead_profile}
        if lead.status != "converted":
            lead.status = "qualified"
        intake.status = "approved"
        materialize(db, run)
        audit(db, user, "approve_analysis", run, {"edited": body.result is not None})
    db.commit()
    return run

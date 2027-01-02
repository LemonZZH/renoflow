"""Router #9 (studio): Renovation Catalog, Service Packages, AI Room Render Studio & Daily AI Site Inspections."""
from __future__ import annotations

from pathlib import Path
from typing import Literal

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, Request, UploadFile
from fastapi.responses import FileResponse
import httpx
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .. import models as m, schemas as s
from ..deps import (
    PREFIX,
    CurrentUser,
    audit,
    check_demo_rate_limit,
    get_current_user,
    get_db,
    get_provider,
    owned,
    require_staff,
)
from ..services.asr import ASRNotConfiguredError, MAX_ASR_AUDIO_BYTES, transcribe_audio
from ..services.catalog import CATALOG_CATEGORIES, list_catalog
from ..services.render_studio import (
    compile_room_render_spec,
    generate_room_render,
    prepare_equirectangular_image,
    save_validated_image_bytes,
    serialize_room_render,
)
from ..services.spatial import get_project_spatial_plan
from ..services.vision_inspector import inspect_site_photo, sync_inspection_to_spatial_plan

router = APIRouter(prefix=PREFIX, tags=["studio"])

_SERVICE_TIER_META: dict[str, dict] = {
    "standard": {
        "label": "标准节点交付",
        "description": "按水电、防水、木瓦、油漆与竣工五大关键节点同步图文验收与 3D 空间进度。",
        "inspection_cadence": "关键验收节点播报（约每周 1–2 次）",
        "features": [
            "3D 空间沙盘与硬软装选品清单",
            "关键节点隐蔽工程验收归档",
            "效果图方案线上确认闭环",
            "项目变更透明留痕与风险提醒",
        ],
    },
    "vip_patrol": {
        "label": "VIP 每日云监理",
        "description": "面向远程监工与高品质交付业主的增值服务：每日工地实拍打卡 + AI 视觉主动质检 + 隐蔽工程全套数字档案。",
        "inspection_cadence": "每日工地巡检打卡 + AI 视觉实时质检",
        "features": [
            "每日工地实拍照片打卡与实时同步业主端",
            "多模态 AI 视觉识图主动质检（工序/隐患/防水/水电）",
            "隐患自动落点 3D 空间沙盘并联动整改闭环",
            "水电/防水/燃气/固定柜 X-Ray 隐蔽工程 10 年维保档案",
            "重点空间多版本高清效果图精修与确认",
        ],
    },
}

_EXT_MIME: dict[str, str] = {
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".webp": "image/webp",
}


def _build_service_package(db: Session, project: m.Project) -> s.ServicePackageOut:
    tier: s.ServiceTier = "vip_patrol" if project.service_tier == "vip_patrol" else "standard"
    meta = _SERVICE_TIER_META[tier]
    inspection_count = int(
        db.scalar(select(func.count(m.SiteInspection.id)).where(m.SiteInspection.project_id == project.id)) or 0
    )
    published_inspection_count = int(
        db.scalar(
            select(func.count(m.SiteInspection.id)).where(
                m.SiteInspection.project_id == project.id,
                m.SiteInspection.published_to_customer.is_(True),
            )
        )
        or 0
    )
    render_count = int(
        db.scalar(select(func.count(m.RoomRender.id)).where(m.RoomRender.project_id == project.id)) or 0
    )
    published_render_count = int(
        db.scalar(
            select(func.count(m.RoomRender.id)).where(
                m.RoomRender.project_id == project.id,
                m.RoomRender.status.in_(["published", "approved", "revision_requested"]),
            )
        )
        or 0
    )
    return s.ServicePackageOut(
        project_id=project.id,
        service_tier=tier,
        label=meta["label"],
        description=meta["description"],
        inspection_cadence=meta["inspection_cadence"],
        features=list(meta["features"]),
        inspection_count=inspection_count,
        published_inspection_count=published_inspection_count,
        render_count=render_count,
        published_render_count=published_render_count,
    )


def _find_spatial_room(db: Session, project: m.Project, room_id: str) -> tuple[s.SpatialPlanOut, s.SpatialRoom]:
    plan = get_project_spatial_plan(db, project, include_draft_changes=True)
    room = next((r for r in plan.rooms if r.id == room_id), None)
    if room is None:
        raise HTTPException(404, f"房间不存在：{room_id}")
    return plan, room


@router.post("/audio/transcriptions", response_model=s.TranscriptionOut)
async def create_audio_transcription(
    request: Request,
    file: UploadFile = File(...),
    language: str = Form("zh"),
    prompt: str = Form(""),
    user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    check_demo_rate_limit(request, "asr")
    raw_bytes = await file.read(MAX_ASR_AUDIO_BYTES + 1)
    try:
        result = transcribe_audio(
            raw_bytes,
            filename=file.filename,
            content_type=file.content_type,
            language=language,
            prompt=prompt,
        )
    except ASRNotConfiguredError as exc:
        raise HTTPException(503, str(exc)) from exc
    except httpx.TimeoutException as exc:
        raise HTTPException(504, "语音识别服务响应超时，请缩短录音或稍后重试") from exc
    except httpx.HTTPStatusError as exc:
        status = exc.response.status_code if exc.response is not None else 502
        raise HTTPException(502, f"语音识别服务返回异常（HTTP {status}），请检查 AI_ASR_BASE_URL 配置") from exc
    except httpx.HTTPError as exc:
        raise HTTPException(502, "无法连接语音识别服务，请检查 AI_ASR_BASE_URL 配置") from exc

    actor = db.get(m.User, user.id)
    if actor is not None:
        audit(
            db,
            user,
            "transcribe_audio",
            actor,
            {
                "model": result["model"],
                "language": result["language"],
                "audio_bytes": len(raw_bytes),
                "text_length": len(result["text"]),
                "duration_seconds": result["duration_seconds"],
                "latency_ms": result["latency_ms"],
            },
        )
        db.commit()
    return result


@router.get("/catalog/items")
def get_catalog_items(
    category: str | None = Query(default=None),
    room_type: str | None = Query(default=None),
    q: str | None = Query(default=None),
    _user: CurrentUser = Depends(get_current_user),
):
    items = list_catalog(category=category, room_type=room_type, query=q)
    return {
        "items": items,
        "total": len(items),
        "categories": list(CATALOG_CATEGORIES),
    }


@router.get("/projects/{project_id}/service-package", response_model=s.ServicePackageOut)
def get_service_package(
    project_id: str,
    user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    project = owned(db, m.Project, project_id, user)
    return _build_service_package(db, project)


@router.patch("/projects/{project_id}/service-package", response_model=s.ServicePackageOut)
def update_service_package(
    project_id: str,
    body: s.ServicePackageUpdate,
    user: CurrentUser = Depends(require_staff),
    db: Session = Depends(get_db),
):
    project = owned(db, m.Project, project_id, user)
    project.service_tier = body.service_tier
    audit(db, user, "update_service_package", project, {"service_tier": body.service_tier})
    db.commit()
    return _build_service_package(db, project)


@router.get("/projects/{project_id}/renders", response_model=list[s.RoomRenderOut])
def list_project_renders(
    project_id: str,
    room_id: str | None = Query(default=None),
    user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    project = owned(db, m.Project, project_id, user)
    stmt = select(m.RoomRender).where(m.RoomRender.project_id == project.id)
    if room_id:
        stmt = stmt.where(m.RoomRender.room_id == room_id)
    if user.role == "customer":
        stmt = stmt.where(m.RoomRender.status.in_(["published", "approved", "revision_requested"]))
    rows = db.scalars(stmt.order_by(m.RoomRender.created_at.desc())).all()
    return [serialize_room_render(r) for r in rows]


@router.post("/projects/{project_id}/renders/generate", response_model=s.RoomRenderOut, status_code=201)
def create_ai_room_render(
    project_id: str,
    body: s.RoomRenderGenerateRequest,
    user: CurrentUser = Depends(require_staff),
    db: Session = Depends(get_db),
):
    project = owned(db, m.Project, project_id, user)
    plan, room = _find_spatial_room(db, project, body.room_id)
    reference_render: m.RoomRender | None = None
    if body.reference_render_id:
        reference_render = owned(db, m.RoomRender, body.reference_render_id, user)
        if reference_render.project_id != project.id:
            raise HTTPException(400, "风格参照效果图必须属于当前项目")
    resolved_style = (body.style or "").strip() or plan.style
    render = generate_room_render(
        db,
        user,
        project,
        room,
        style=resolved_style,
        snapshot_b64=body.snapshot_b64,
        extra_notes=body.extra_notes,
        reference_render=reference_render,
        projection_mode=body.projection_mode,
        publish_to_customer=body.publish_to_customer,
        style_code=body.style_code,
        budget_tier=body.budget_tier,
        extra_negative_prompts=body.extra_negative_prompts,
    )
    audit(
        db,
        user,
        "generate_room_render",
        render,
        {
            "room_id": room.id,
            "source": render.source,
            "status": render.status,
            "projection_mode": render.projection_mode,
            "generation_mode": (render.spec_json or {}).get("generation_mode"),
            "reference_render_id": reference_render.id if reference_render else None,
        },
    )
    db.commit()
    return serialize_room_render(render)


@router.post("/projects/{project_id}/renders/upload", response_model=s.RoomRenderOut, status_code=201)
async def upload_room_render(
    project_id: str,
    file: UploadFile = File(...),
    room_id: str = Form(...),
    style: str | None = Form(None),
    notes: str = Form(""),
    projection_mode: Literal["perspective", "equirectangular_360"] = Form("perspective"),
    publish_to_customer: bool = Form(False),
    user: CurrentUser = Depends(require_staff),
    db: Session = Depends(get_db),
):
    project = owned(db, m.Project, project_id, user)
    plan, room = _find_spatial_room(db, project, room_id)
    raw_bytes = await file.read()
    pano_meta: dict | None = None
    if projection_mode == "equirectangular_360":
        blended_bytes, pano_meta = prepare_equirectangular_image(raw_bytes)
        image_path, _ = save_validated_image_bytes(blended_bytes, prefix="uploaded_pano")
    else:
        image_path, _ = save_validated_image_bytes(raw_bytes, prefix="uploaded_render")
    compiled = compile_room_render_spec(
        project,
        room,
        style=(style or "").strip() or plan.style,
        extra_notes=notes,
        projection_mode=projection_mode,
    )
    spec_json = dict(compiled["spec_json"])
    spec_json["uploaded_filename"] = (file.filename or "render.png")[:200]
    spec_json["image_generation_mode"] = "designer_uploaded"
    if pano_meta is not None:
        spec_json["panorama_meta"] = pano_meta

    now_ts = m.now()
    render = m.RoomRender(
        organization_id=user.organization_id,
        project_id=project.id,
        room_id=room.id,
        room_name=room.name,
        style=compiled["style"],
        prompt_zh=compiled["prompt_zh"],
        prompt_en=compiled["prompt_en"],
        spec_json=spec_json,
        source="uploaded_render",
        status="published" if publish_to_customer else "draft",
        projection_mode=projection_mode,
        image_path=image_path,
        snapshot_path=None,
        model=None,
        latency_ms=0,
        created_by=user.id,
        created_at=now_ts,
        updated_at=now_ts,
    )
    try:
        db.add(render)
        db.flush()
        audit(
            db,
            user,
            "upload_room_render",
            render,
            {"room_id": room.id, "status": render.status, "projection_mode": projection_mode},
        )
        db.commit()
    except Exception:
        Path(image_path).unlink(missing_ok=True)
        raise
    return serialize_room_render(render)


@router.post("/renders/{render_id}", response_model=s.RoomRenderOut)
@router.patch("/renders/{render_id}", response_model=s.RoomRenderOut)
def update_room_render(
    render_id: str,
    body: s.RoomRenderPatch,
    user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    render = owned(db, m.RoomRender, render_id, user)
    if user.role == "customer":
        if render.status == "draft":
            raise HTTPException(404, "记录不存在")
        if (
            body.status not in {"approved", "revision_requested"}
            or body.style is not None
            or body.prompt_zh is not None
            or body.prompt_en is not None
        ):
            raise HTTPException(403, "客户只能对已发布的效果图进行确认或提出修改意见")
        render.status = body.status
        if body.customer_feedback is not None:
            render.customer_feedback = body.customer_feedback
    else:
        for field in ("status", "style", "prompt_zh", "prompt_en", "customer_feedback"):
            val = getattr(body, field)
            if val is not None:
                setattr(render, field, val)
    render.updated_at = m.now()
    audit(
        db,
        user,
        "update_room_render",
        render,
        {"status": render.status, "has_feedback": bool(render.customer_feedback)},
    )
    db.commit()
    return serialize_room_render(render)


@router.get("/renders/{render_id}/image")
def get_room_render_image(
    render_id: str,
    kind: Literal["render", "snapshot"] = Query(default="render"),
    user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    render = owned(db, m.RoomRender, render_id, user)
    if user.role == "customer" and render.status == "draft":
        raise HTTPException(404, "记录不存在")
    target = render.snapshot_path if kind == "snapshot" else render.image_path
    if not target or not Path(target).is_file():
        raise HTTPException(404, "效果图文件不存在")
    path_obj = Path(target)
    mime = _EXT_MIME.get(path_obj.suffix.lower(), "image/png")
    return FileResponse(str(path_obj), media_type=mime, filename=path_obj.name)


@router.get("/projects/{project_id}/inspections", response_model=list[s.SiteInspectionOut])
def list_project_inspections(
    project_id: str,
    room_id: str | None = Query(default=None),
    user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    project = owned(db, m.Project, project_id, user)
    stmt = select(m.SiteInspection).where(m.SiteInspection.project_id == project.id)
    if room_id:
        stmt = stmt.where(m.SiteInspection.room_id == room_id)
    if user.role == "customer":
        stmt = stmt.where(m.SiteInspection.published_to_customer.is_(True))
    return db.scalars(stmt.order_by(m.SiteInspection.created_at.desc())).all()


@router.post("/projects/{project_id}/inspections", response_model=s.SiteInspectionOut, status_code=201)
def create_site_inspection(
    project_id: str,
    body: s.SiteInspectionCreate,
    user: CurrentUser = Depends(require_staff),
    db: Session = Depends(get_db),
    provider=Depends(get_provider),
):
    project = owned(db, m.Project, project_id, user)
    _, room = _find_spatial_room(db, project, body.room_id)
    asset: m.Asset | None = None
    if body.asset_id:
        asset = owned(db, m.Asset, body.asset_id, user)
        if asset.project_id is None:
            asset.project_id = project.id
            if asset.lead_id is None and project.lead_id:
                asset.lead_id = project.lead_id
        elif asset.project_id != project.id:
            raise HTTPException(409, "所选附件已归属其他项目")

    phase: s.SpatialPhase = body.phase or room.phase
    ai_result = inspect_site_photo(
        provider,
        asset.path if asset else None,
        room.name,
        phase,
        body.notes,
        run_ai_vision=body.run_ai_vision,
    )

    inspection = m.SiteInspection(
        organization_id=user.organization_id,
        project_id=project.id,
        room_id=room.id,
        room_name=room.name,
        phase=ai_result.detected_phase if ai_result.ai_mode == "vision_vlm" else phase,
        inspector_user_id=user.id,
        inspector_name=user.name,
        asset_id=asset.id if asset else None,
        notes=body.notes,
        ai_vision_json=ai_result.model_dump(mode="json"),
        pass_status=ai_result.pass_status,
        published_to_customer=body.publish_to_customer,
        service_tier=project.service_tier or "standard",
    )
    db.add(inspection)
    db.flush()

    synced = False
    if body.sync_spatial_plan:
        synced = sync_inspection_to_spatial_plan(
            db,
            project,
            room_id=room.id,
            ai_result=ai_result,
            inspection_id=inspection.id,
        )

    audit(
        db,
        user,
        "create_site_inspection",
        inspection,
        {
            "room_id": room.id,
            "pass_status": inspection.pass_status,
            "ai_mode": ai_result.ai_mode,
            "published_to_customer": inspection.published_to_customer,
            "synced_spatial_plan": synced,
        },
    )
    db.commit()
    return inspection


@router.patch("/inspections/{inspection_id}", response_model=s.SiteInspectionOut)
def update_site_inspection(
    inspection_id: str,
    body: s.SiteInspectionPatch,
    user: CurrentUser = Depends(require_staff),
    db: Session = Depends(get_db),
):
    inspection = owned(db, m.SiteInspection, inspection_id, user)
    if body.published_to_customer is not None:
        inspection.published_to_customer = body.published_to_customer
    if body.notes is not None:
        inspection.notes = body.notes
    if body.pass_status is not None:
        inspection.pass_status = body.pass_status
    audit(
        db,
        user,
        "update_site_inspection",
        inspection,
        {
            "published_to_customer": inspection.published_to_customer,
            "pass_status": inspection.pass_status,
        },
    )
    db.commit()
    return inspection

"""AI Room Render Studio: compiles 3D room BOM + hard finishes into architectural prompts & photorealistic renders."""
from __future__ import annotations

import base64
from io import BytesIO
from pathlib import Path
import time
from typing import Any
from uuid import uuid4

from fastapi import HTTPException
import httpx
from PIL import Image
from sqlalchemy.orm import Session

from .. import models as m, schemas as s
from ..config import settings
from ..security import CurrentUser
from .catalog import get_catalog_item

_ROOM_EN_LABELS: dict[str, str] = {
    "living": "modern open-plan living and dining room",
    "kitchen": "contemporary functional home kitchen",
    "bathroom": "spa-inspired modern residential bathroom",
    "bedroom": "serene master bedroom sanctuary",
    "study": "bright minimalist home office and guest study",
    "balcony": "enclosed sunlit utility and leisure balcony",
}

_STYLE_EN_HINTS: tuple[tuple[str, str], ...] = (
    ("原木奶油", "warm Japanese-Scandinavian cream-wood minimalist style, soft matte textures, natural white oak"),
    ("奶油", "soft cream minimalist residential interior, gentle curved edges, warm diffused daylight"),
    ("意式", "Italian modern minimalist luxury interior, architectural stone veining, smoked walnut accents"),
    ("北欧", "bright Scandinavian Nordic residential interior, airy oak wood, crisp linen textiles"),
    ("侘寂", "wabi-sabi organic minimalist interior, microcement plaster texture, tranquil earthy palette"),
    ("现代", "contemporary architectural minimalist residential interior, clean lines, balanced warm neutrals"),
)


def _style_to_en(style: str) -> str:
    text = (style or "").strip()
    for kw, en in _STYLE_EN_HINTS:
        if kw in text:
            return en
    return "warm modern minimalist residential interior with refined natural materials"


def _renders_dir() -> Path:
    root = Path(settings.upload_dir) / "renders"
    root.mkdir(parents=True, exist_ok=True)
    return root


def save_validated_image_bytes(raw: bytes, *, prefix: str = "render") -> tuple[str, str]:
    """Validate PNG/JPEG/WEBP bytes via Pillow and write into UPLOAD_DIR/renders/."""
    if not raw:
        raise HTTPException(400, "图片内容为空")
    if len(raw) > settings.max_upload_bytes:
        raise HTTPException(413, "图片大小超过系统上限")
    try:
        with Image.open(BytesIO(raw)) as img:
            fmt = (img.format or "").upper()
            if fmt not in {"PNG", "JPEG", "WEBP"}:
                raise ValueError(f"unsupported format {fmt}")
            if img.width * img.height > 25_000_000:
                raise ValueError("image dimensions exceed 25MP limit")
            img.verify()
    except Exception as exc:
        raise HTTPException(422, "无效的图片文件，仅支持 PNG、JPEG 或 WebP") from exc

    ext_map = {"PNG": (".png", "image/png"), "JPEG": (".jpg", "image/jpeg"), "WEBP": (".webp", "image/webp")}
    ext, mime = ext_map[fmt]
    out_path = _renders_dir() / f"{prefix}_{uuid4().hex}{ext}"
    out_path.write_bytes(raw)
    return str(out_path), mime


def _save_snapshot_b64(snapshot_b64: str) -> str:
    raw_str = snapshot_b64.strip()
    if raw_str.startswith("data:"):
        if "," not in raw_str:
            raise HTTPException(422, "3D 底图 base64 格式无效")
        raw_str = raw_str.split(",", 1)[1]
    try:
        raw_bytes = base64.b64decode(raw_str, validate=True)
    except Exception as exc:
        raise HTTPException(422, "3D 底图 base64 解码失败") from exc
    path, _ = save_validated_image_bytes(raw_bytes, prefix="snap")
    return path


def compile_room_render_spec(
    project: m.Project,
    room: s.SpatialRoom,
    *,
    style: str | None = None,
    extra_notes: str = "",
) -> dict[str, Any]:
    """Compile a room's hard finishes, catalog SKUs, fixed cabinetry & lighting into bilingual render prompts + spec."""
    resolved_style = (style or "").strip() or "现代原木奶油风"
    hf = room.hard_finish if isinstance(room.hard_finish, dict) else {}
    floor_mat = str(hf.get("floor_material") or room.material_note or "柔光砖/实木地板")
    wall_mat = str(hf.get("wall_finish") or "低 VOC 环保哑光乳胶漆")
    ceiling_mat = str(hf.get("ceiling_type") or "无主灯双眼皮边吊 + 3500K 射灯")
    palette = str(hf.get("style_palette") or "奶油白 · 原木浅橡 · 暖灰")

    furniture_items: list[dict[str, Any]] = []
    appliance_items: list[dict[str, Any]] = []
    cabinetry_items: list[dict[str, Any]] = []
    en_item_phrases: list[str] = []
    zh_item_phrases: list[str] = []

    for item in room.catalog_items or []:
        if not isinstance(item, dict):
            continue
        sku_id = str(item.get("sku_id") or "")
        sku_ref = get_catalog_item(sku_id) if sku_id else None
        name = str(item.get("name") or (sku_ref or {}).get("name") or sku_id or "定制单品")
        category = str(item.get("category") or (sku_ref or {}).get("category") or "furniture")
        variant = str(item.get("variant") or (sku_ref or {}).get("variant") or "")
        qty = max(1, int(item.get("quantity") or 1))
        entry = {
            "sku_id": sku_id,
            "name": name,
            "category": category,
            "variant": variant,
            "quantity": qty,
            "unit_price_yuan": int(item.get("unit_price_yuan") or (sku_ref or {}).get("unit_price_yuan") or 0),
        }
        if category == "appliance":
            appliance_items.append(entry)
        elif category == "fixed_cabinetry":
            cabinetry_items.append(entry)
        else:
            furniture_items.append(entry)

        qty_zh = f"{qty}组" if qty > 1 else ""
        zh_item_phrases.append(f"{qty_zh}{name}" + (f"（{variant}）" if variant else ""))
        en_phrase = (sku_ref or {}).get("render_prompt_en") or name
        en_item_phrases.append(f"{qty}x {en_phrase}" if qty > 1 else en_phrase)

    hf_preset = get_catalog_item(str(hf.get("preset_id") or ""))
    hf_en = (hf_preset or {}).get("render_prompt_en") or (
        f"floor finish: {floor_mat}; wall finish: {wall_mat}; ceiling: {ceiling_mat}"
    )

    concealed_highlights = [
        f"{cs.get('label')}（{cs.get('status', 'planned')}）"
        for cs in (room.concealed_systems or [])
        if isinstance(cs, dict) and cs.get("label")
    ]

    notes_clean = (extra_notes or "").strip()

    prompt_zh_parts = [
        f"【项目】{project.name} · {room.name}（约 {room.area_sqm}㎡，净尺寸 {room.width:.1f}m×{room.depth:.1f}m×高 {room.height:.1f}m）",
        f"【整体风格】{resolved_style}；色彩体系：{palette}",
        f"【硬装基调】地面：{floor_mat}；墙面：{wall_mat}；吊顶与灯光：{ceiling_mat}",
    ]
    if zh_item_phrases:
        prompt_zh_parts.append(f"【锁定家具/家电/定制柜】{'、'.join(zh_item_phrases)}")
    if notes_clean:
        prompt_zh_parts.append(f"【补充要求】{notes_clean}")
    prompt_zh_parts.append(
        "【摄影质感】真实建筑室内精装摄影，24mm 移轴广角平视构图，柔和自然窗光叠加 3500K 暖色氛围洗墙光，材质纹理真实无畸变，无水印文字。"
    )
    prompt_zh = "\n".join(prompt_zh_parts)

    room_en = _ROOM_EN_LABELS.get(room.room_type, "modern residential room")
    style_en = _style_to_en(resolved_style)
    items_en_clause = (
        f"Furnished and equipped strictly with: {', '.join(en_item_phrases)}."
        if en_item_phrases
        else "Thoughtfully styled with clean built-in storage and minimalist residential furnishings."
    )
    extra_en_clause = f" Additional designer note: {notes_clean}." if notes_clean else ""
    prompt_en = (
        f"Architectural interior photography of a {room_en} ({room.area_sqm:.1f} sqm, "
        f"{room.width:.1f}m x {room.depth:.1f}m, ceiling height {room.height:.1f}m), {style_en}. "
        f"Hard finishes: {hf_en}. "
        f"{items_en_clause}{extra_en_clause} "
        "Shot on full-frame 24mm tilt-shift architectural lens at eye level, balanced soft natural daylight "
        "blended with warm 3500K indirect cove and recessed lighting, ultra-realistic wood grain, matte plaster, "
        "fabric and stone reflections, editorial Architectural Digest quality, photorealistic, no text, no watermark."
    )

    spec_json: dict[str, Any] = {
        "project_name": project.name,
        "room_id": room.id,
        "room_name": room.name,
        "room_type": room.room_type,
        "area_sqm": room.area_sqm,
        "dimensions_m": {"width": room.width, "depth": room.depth, "height": room.height},
        "style": resolved_style,
        "hard_finish": {
            "preset_id": hf.get("preset_id"),
            "preset_name": hf.get("preset_name"),
            "floor_material": floor_mat,
            "wall_finish": wall_mat,
            "ceiling_type": ceiling_mat,
            "style_palette": palette,
            "unit_price_per_sqm": hf.get("unit_price_per_sqm"),
        },
        "furniture_skus": furniture_items,
        "appliance_skus": appliance_items,
        "cabinetry_skus": cabinetry_items,
        "concealed_highlights": concealed_highlights,
        "lighting_camera": "24mm 移轴平视 · 自然窗光 + 3500K 暖色洗墙灯",
        "extra_notes": notes_clean,
        "estimated_budget_yuan": room.budget_estimate_yuan,
    }
    return {
        "style": resolved_style,
        "prompt_zh": prompt_zh,
        "prompt_en": prompt_en,
        "spec_json": spec_json,
    }


def _call_openai_image_api(prompt_en: str) -> tuple[bytes, str, int]:
    base_url = settings.ai_image_base_url.strip().rstrip("/")
    model = settings.ai_image_model.strip()
    api_key = settings.ai_image_api_key.strip() or settings.ai_api_key.strip()
    headers = {"Authorization": f"Bearer {api_key}"} if api_key else {}
    payload = {
        "model": model,
        "prompt": prompt_en,
        "size": settings.ai_image_size or "1536x1024",
        "n": 1,
        "response_format": "b64_json",
    }
    started = time.perf_counter()
    resp = httpx.post(
        f"{base_url}/images/generations",
        headers=headers,
        json=payload,
        timeout=max(30.0, float(settings.ai_timeout)),
    )
    resp.raise_for_status()
    body = resp.json()
    items = body.get("data") or []
    if not items:
        raise ValueError("图像生成接口未返回 data 结果")
    first = items[0]
    if first.get("b64_json"):
        img_bytes = base64.b64decode(first["b64_json"])
    elif first.get("url"):
        dl = httpx.get(str(first["url"]), timeout=max(20.0, float(settings.ai_timeout)))
        dl.raise_for_status()
        img_bytes = dl.content
    else:
        raise ValueError("图像生成响应缺少 b64_json 或 url 字段")
    latency_ms = round((time.perf_counter() - started) * 1000)
    return img_bytes, model, latency_ms


def generate_room_render(
    db: Session,
    user: CurrentUser,
    project: m.Project,
    room: s.SpatialRoom,
    *,
    style: str | None = None,
    snapshot_b64: str | None = None,
    extra_notes: str = "",
    publish_to_customer: bool = False,
) -> m.RoomRender:
    """Compile room spec, persist optional 3D snapshot, and invoke OpenAI-compatible image API if configured."""
    compiled = compile_room_render_spec(project, room, style=style, extra_notes=extra_notes)
    snapshot_path = _save_snapshot_b64(snapshot_b64) if snapshot_b64 else None

    image_path: str | None = None
    source = "prompt_ready"
    model_used: str | None = None
    latency_ms = 0
    spec_json = dict(compiled["spec_json"])

    if settings.ai_image_base_url.strip() and settings.ai_image_model.strip():
        try:
            raw_bytes, model_used, latency_ms = _call_openai_image_api(compiled["prompt_en"])
            image_path, _ = save_validated_image_bytes(raw_bytes, prefix="ai_render")
            source = "ai_generated"
            spec_json["image_generation_mode"] = "openai_compatible_api"
        except Exception as exc:
            source = "prompt_ready"
            spec_json["image_generation_mode"] = "fallback_prompt_ready"
            spec_json["generation_notice"] = (
                f"图像生成接口调用失败（{type(exc).__name__}），已保留完整建筑摄影提示词与 3D 构图底图，可重试或手动上传设计师精修图。"
            )
    else:
        spec_json["image_generation_mode"] = "prompt_ready_unconfigured"
        spec_json["generation_notice"] = (
            "未配置 AI_IMAGE_BASE_URL / AI_IMAGE_MODEL，已生成精准建筑摄影级中英文 Prompt 与 3D 底图；"
            "配置任意 OpenAI 兼容生图模型后即可一键直出高清效果图，或直接上传设计师精修图。"
        )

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
        source=source,
        status="published" if publish_to_customer else "draft",
        image_path=image_path,
        snapshot_path=snapshot_path,
        model=model_used,
        latency_ms=latency_ms,
        created_by=user.id,
        created_at=now_ts,
        updated_at=now_ts,
    )
    db.add(render)
    db.flush()
    return render


def serialize_room_render(render: m.RoomRender) -> s.RoomRenderOut:
    has_image = bool(render.image_path and Path(render.image_path).is_file())
    has_snapshot = bool(render.snapshot_path and Path(render.snapshot_path).is_file())
    return s.RoomRenderOut(
        id=render.id,
        project_id=render.project_id,
        room_id=render.room_id,
        room_name=render.room_name,
        style=render.style,
        prompt_zh=render.prompt_zh,
        prompt_en=render.prompt_en,
        spec_json=render.spec_json or {},
        source=render.source,
        status=render.status,
        has_image=has_image,
        has_snapshot=has_snapshot,
        image_url=f"/api/v1/renders/{render.id}/image" if has_image else None,
        snapshot_url=f"/api/v1/renders/{render.id}/image?kind=snapshot" if has_snapshot else None,
        model=render.model,
        latency_ms=render.latency_ms,
        customer_feedback=render.customer_feedback,
        created_by=render.created_by,
        created_at=render.created_at,
        updated_at=render.updated_at,
    )


__all__ = [
    "compile_room_render_spec",
    "generate_room_render",
    "save_validated_image_bytes",
    "serialize_room_render",
]

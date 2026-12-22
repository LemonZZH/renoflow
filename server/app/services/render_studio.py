"""AI Room Render Studio: compiles 3D room BOM + hard finishes into architectural prompts & photorealistic renders."""
from __future__ import annotations

import base64
from io import BytesIO
import math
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


def prepare_equirectangular_image(
    raw: bytes,
    *,
    blend_px: int = 32,
) -> tuple[bytes, dict[str, Any]]:
    """Normalize an image to 2:1 equirectangular aspect ratio and cosine-feather the horizontal wrap seam."""
    if not raw:
        raise HTTPException(400, "图片内容为空")
    if len(raw) > settings.max_upload_bytes:
        raise HTTPException(413, "图片大小超过系统上限")
    try:
        with Image.open(BytesIO(raw)) as src:
            fmt = (src.format or "").upper()
            if fmt not in {"PNG", "JPEG", "WEBP"}:
                raise ValueError(f"unsupported format {fmt}")
            if src.width * src.height > 25_000_000:
                raise ValueError("image dimensions exceed 25MP limit")
            rgb = src.convert("RGB")
    except Exception as exc:
        raise HTTPException(422, "无效的图片文件，仅支持 PNG、JPEG 或 WebP") from exc

    width, height = rgb.size
    ratio = width / max(1, height)
    normalized = False

    # Normalize to 2:1 equirectangular framing without stretching furniture geometry.
    if ratio < 1.88:
        target_h = max(64, int(round(width / 2.0)))
        if target_h < height:
            top = (height - target_h) // 2
            rgb = rgb.crop((0, top, width, top + target_h))
            height = target_h
            normalized = True
    elif ratio > 2.12:
        target_w = max(128, int(round(height * 2.0)))
        if target_w < width:
            left = (width - target_w) // 2
            rgb = rgb.crop((left, 0, left + target_w, height))
            width = target_w
            normalized = True

    half = min(max(0, blend_px), width // 16)
    if half >= 2:
        pixels = bytearray(rgb.tobytes())
        stride = width * 3
        weights = [0.25 * (1.0 + math.cos(math.pi * i / half)) for i in range(half)]
        for y in range(height):
            row_off = y * stride
            for i, alpha in enumerate(weights):
                inv = 1.0 - alpha
                l_idx = row_off + i * 3
                r_idx = row_off + (width - 1 - i) * 3
                lr, lg, lb = pixels[l_idx], pixels[l_idx + 1], pixels[l_idx + 2]
                rr, rg, rb = pixels[r_idx], pixels[r_idx + 1], pixels[r_idx + 2]
                pixels[l_idx] = int(round(inv * lr + alpha * rr))
                pixels[l_idx + 1] = int(round(inv * lg + alpha * rg))
                pixels[l_idx + 2] = int(round(inv * lb + alpha * rb))
                pixels[r_idx] = int(round(inv * rr + alpha * lr))
                pixels[r_idx + 1] = int(round(inv * rg + alpha * lg))
                pixels[r_idx + 2] = int(round(inv * rb + alpha * lb))
        rgb = Image.frombytes("RGB", (width, height), bytes(pixels))

    out = BytesIO()
    rgb.save(out, format="JPEG", quality=90, optimize=True)
    return out.getvalue(), {
        "width": width,
        "height": height,
        "aspect_ratio": round(width / max(1, height), 2),
        "seam_blended_px": half,
        "normalized_2_to_1": normalized,
    }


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
    reference_render: m.RoomRender | None = None,
    projection_mode: s.RenderProjectionMode = "perspective",
) -> dict[str, Any]:
    """Compile a room's hard finishes, catalog SKUs, fixed cabinetry & lighting into bilingual render prompts + spec."""
    resolved_projection: s.RenderProjectionMode = (
        "equirectangular_360" if projection_mode == "equirectangular_360" else "perspective"
    )
    is_panorama = resolved_projection == "equirectangular_360"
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

    style_reference: dict[str, Any] | None = None
    if reference_render is not None and reference_render.project_id == project.id:
        ref_spec = reference_render.spec_json if isinstance(reference_render.spec_json, dict) else {}
        ref_hf = ref_spec.get("hard_finish") if isinstance(ref_spec.get("hard_finish"), dict) else {}
        ref_style = str(reference_render.style or ref_spec.get("style") or resolved_style)
        ref_floor = str(ref_hf.get("floor_material") or floor_mat)
        ref_wall = str(ref_hf.get("wall_finish") or wall_mat)
        ref_ceiling = str(ref_hf.get("ceiling_type") or ceiling_mat)
        ref_palette = str(ref_hf.get("style_palette") or palette)
        ref_lighting = str(ref_spec.get("lighting_camera") or "24mm 移轴平视 · 自然窗光 + 3500K 暖色洗墙灯")
        style_reference = {
            "render_id": reference_render.id,
            "room_id": reference_render.room_id,
            "room_name": reference_render.room_name,
            "style": ref_style,
            "floor_material": ref_floor,
            "wall_finish": ref_wall,
            "ceiling_type": ref_ceiling,
            "style_palette": ref_palette,
            "lighting_camera": ref_lighting,
        }

    prompt_zh_parts = [
        f"【项目】{project.name} · {room.name}（约 {room.area_sqm}㎡，净尺寸 {room.width:.1f}m×{room.depth:.1f}m×高 {room.height:.1f}m）",
        f"【整体风格】{resolved_style}；色彩体系：{palette}",
        f"【硬装基调】地面：{floor_mat}；墙面：{wall_mat}；吊顶与灯光：{ceiling_mat}",
    ]
    if zh_item_phrases:
        prompt_zh_parts.append(f"【锁定家具/家电/定制柜】{'、'.join(zh_item_phrases)}")
    if style_reference is not None:
        prompt_zh_parts.append(
            f"【多房间风格一致性约束（参照：{style_reference['room_name']}）】"
            f"严格继承参照空间「{style_reference['room_name']}」（{style_reference['style']}）的"
            f"木纹与地面基调（{style_reference['floor_material']}）、墙面色号与漆面质感（{style_reference['wall_finish']}）、"
            f"统一色彩体系（{style_reference['style_palette']}）及灯光色温（{style_reference['lighting_camera']}），"
            "确保跨房间材质质感、木色与暖光色温连贯一致。"
        )
    if notes_clean:
        prompt_zh_parts.append(f"【补充要求】{notes_clean}")
    if is_panorama:
        prompt_zh_parts.append(
            "【360° 全景投影要求】2:1 等距柱状投影（Equirectangular 360° 全景室内摄影），相机位于房间中心 1.5m 视平线，"
            "四面墙体、顶面线性灯槽与地面材质完整连续环绕，左右边缘无缝衔接，柔和自然窗光叠加 3500K 暖色洗墙灯，无水印文字。"
        )
    else:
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
    style_ref_en_clause = ""
    if style_reference is not None:
        ref_style_en = _style_to_en(style_reference["style"])
        style_ref_en_clause = (
            f" Multi-room style consistency lock (referencing {style_reference['room_name']}, {ref_style_en}): "
            f"strictly match the reference room's exact wood grain and flooring tone ({style_reference['floor_material']}), "
            f"wall paint tone and matte plaster texture ({style_reference['wall_finish']}), "
            f"color palette ({style_reference['style_palette']}), and 3500K lighting temperature/exposure "
            "so both rooms belong seamlessly to the same residence."
        )
    extra_en_clause = f" Additional designer note: {notes_clean}." if notes_clean else ""
    if is_panorama:
        prompt_en = (
            f"360-degree equirectangular interior panorama (2:1 spherical projection) of a {room_en} ({room.area_sqm:.1f} sqm, "
            f"{room.width:.1f}m x {room.depth:.1f}m, ceiling height {room.height:.1f}m), {style_en}. "
            f"Hard finishes: {hf_en}. "
            f"{items_en_clause}{style_ref_en_clause}{extra_en_clause} "
            "Camera centered in the room at 1.5m eye level capturing all four walls, continuous ceiling and flooring with "
            "seamless horizontal 360-degree wrap-around edges, balanced soft natural daylight blended with warm 3500K indirect "
            "cove lighting, ultra-realistic wood grain, matte plaster, fabric and stone reflections, photorealistic, no text, no watermark."
        )
    else:
        prompt_en = (
            f"Architectural interior photography of a {room_en} ({room.area_sqm:.1f} sqm, "
            f"{room.width:.1f}m x {room.depth:.1f}m, ceiling height {room.height:.1f}m), {style_en}. "
            f"Hard finishes: {hf_en}. "
            f"{items_en_clause}{style_ref_en_clause}{extra_en_clause} "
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
        "projection_mode": resolved_projection,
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
        "lighting_camera": (
            "360° 等距柱状全景（2:1） · 室内中心 1.5m 视平线 + 3500K 暖色洗墙灯"
            if is_panorama
            else "24mm 移轴平视 · 自然窗光 + 3500K 暖色洗墙灯"
        ),
        "extra_notes": notes_clean,
        "estimated_budget_yuan": room.budget_estimate_yuan,
    }
    if style_reference is not None:
        spec_json["style_reference"] = style_reference
    return {
        "style": resolved_style,
        "projection_mode": resolved_projection,
        "prompt_zh": prompt_zh,
        "prompt_en": prompt_en,
        "spec_json": spec_json,
    }


def _extract_image_bytes(body: dict[str, Any]) -> bytes:
    items = body.get("data") or []
    if not items:
        raise ValueError("图像生成接口未返回 data 结果")
    first = items[0]
    if first.get("b64_json"):
        return base64.b64decode(first["b64_json"])
    if first.get("url"):
        dl = httpx.get(str(first["url"]), timeout=max(20.0, float(settings.ai_timeout)))
        dl.raise_for_status()
        return dl.content
    raise ValueError("图像生成响应缺少 b64_json 或 url 字段")


def _snapshot_to_png_bytes(snapshot_path: str) -> bytes:
    raw = Path(snapshot_path).read_bytes()
    if Path(snapshot_path).suffix.lower() == ".png":
        return raw
    with Image.open(BytesIO(raw)) as img:
        buf = BytesIO()
        img.convert("RGBA").save(buf, format="PNG")
        return buf.getvalue()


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
    img_bytes = _extract_image_bytes(resp.json())
    latency_ms = round((time.perf_counter() - started) * 1000)
    return img_bytes, model, latency_ms


def _call_openai_image_edits_api(prompt_en: str, snapshot_path: str) -> tuple[bytes, str, int]:
    base_url = settings.ai_image_base_url.strip().rstrip("/")
    model = settings.ai_image_model.strip()
    api_key = settings.ai_image_api_key.strip() or settings.ai_api_key.strip()
    headers = {"Authorization": f"Bearer {api_key}"} if api_key else {}
    png_bytes = _snapshot_to_png_bytes(snapshot_path)
    form_data = {
        "model": model,
        "prompt": prompt_en,
        "size": settings.ai_image_size or "1536x1024",
        "n": "1",
        "response_format": "b64_json",
    }
    started = time.perf_counter()
    resp = httpx.post(
        f"{base_url}/images/edits",
        headers=headers,
        data=form_data,
        files={"image": ("snapshot.png", png_bytes, "image/png")},
        timeout=max(30.0, float(settings.ai_timeout)),
    )
    resp.raise_for_status()
    img_bytes = _extract_image_bytes(resp.json())
    latency_ms = round((time.perf_counter() - started) * 1000)
    return img_bytes, model, latency_ms


_EDITS_FALLBACK_STATUSES: frozenset[int] = frozenset({400, 404, 405, 422, 501})


def generate_room_render(
    db: Session,
    user: CurrentUser,
    project: m.Project,
    room: s.SpatialRoom,
    *,
    style: str | None = None,
    snapshot_b64: str | None = None,
    extra_notes: str = "",
    reference_render: m.RoomRender | None = None,
    projection_mode: s.RenderProjectionMode = "perspective",
    publish_to_customer: bool = False,
) -> m.RoomRender:
    """Compile room spec, persist optional 3D snapshot, and invoke OpenAI-compatible image API (I2I or T2I) if configured."""
    compiled = compile_room_render_spec(
        project,
        room,
        style=style,
        extra_notes=extra_notes,
        reference_render=reference_render,
        projection_mode=projection_mode,
    )
    resolved_projection: s.RenderProjectionMode = compiled["projection_mode"]
    snapshot_path = _save_snapshot_b64(snapshot_b64) if snapshot_b64 else None

    image_path: str | None = None
    source = "prompt_ready"
    model_used: str | None = None
    latency_ms = 0
    spec_json = dict(compiled["spec_json"])

    def _persist_generated_bytes(raw_bytes: bytes) -> str:
        if resolved_projection == "equirectangular_360":
            blended_bytes, pano_meta = prepare_equirectangular_image(raw_bytes)
            spec_json["panorama_meta"] = pano_meta
            path, _ = save_validated_image_bytes(blended_bytes, prefix="ai_pano")
            return path
        path, _ = save_validated_image_bytes(raw_bytes, prefix="ai_render")
        return path

    if settings.ai_image_base_url.strip() and settings.ai_image_model.strip():
        edit_mode = settings.ai_image_edit_mode
        use_edits = bool(snapshot_path and edit_mode in {"auto", "edits"})
        try:
            if use_edits and snapshot_path is not None:
                try:
                    raw_bytes, model_used, latency_ms = _call_openai_image_edits_api(
                        compiled["prompt_en"],
                        snapshot_path,
                    )
                    image_path = _persist_generated_bytes(raw_bytes)
                    source = "ai_generated"
                    spec_json["generation_mode"] = "image_to_image"
                    spec_json["image_generation_mode"] = "image_to_image"
                except httpx.HTTPStatusError as edits_exc:
                    status_code = edits_exc.response.status_code if edits_exc.response is not None else 0
                    if edit_mode == "auto" and status_code in _EDITS_FALLBACK_STATUSES:
                        raw_bytes, model_used, latency_ms = _call_openai_image_api(compiled["prompt_en"])
                        image_path = _persist_generated_bytes(raw_bytes)
                        source = "ai_generated"
                        spec_json["generation_mode"] = "text_to_image_fallback"
                        spec_json["image_generation_mode"] = "text_to_image_fallback"
                        spec_json["generation_notice"] = (
                            f"图像服务不支持 /images/edits（HTTP {status_code}），已自动回退文生图 /images/generations 完成生成。"
                        )
                    else:
                        raise
            else:
                raw_bytes, model_used, latency_ms = _call_openai_image_api(compiled["prompt_en"])
                image_path = _persist_generated_bytes(raw_bytes)
                source = "ai_generated"
                spec_json["generation_mode"] = "text_to_image"
                spec_json["image_generation_mode"] = "openai_compatible_api"
        except Exception as exc:
            source = "prompt_ready"
            spec_json["generation_mode"] = "prompt_ready"
            spec_json["image_generation_mode"] = "fallback_prompt_ready"
            spec_json["generation_notice"] = (
                f"图像生成接口调用失败（{type(exc).__name__}），已保留完整建筑摄影提示词与 3D 构图底图，可重试或手动上传设计师精修图。"
            )
    else:
        spec_json["generation_mode"] = "prompt_ready"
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
        projection_mode=resolved_projection,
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
    proj: s.RenderProjectionMode = (
        "equirectangular_360"
        if getattr(render, "projection_mode", "perspective") == "equirectangular_360"
        else "perspective"
    )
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
        projection_mode=proj,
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
    "prepare_equirectangular_image",
    "save_validated_image_bytes",
    "serialize_room_render",
]

"""Structured extraction, repair loop, vision preprocessing, streaming, marketing & client updates."""
from __future__ import annotations

import inspect
import json
import re
import time
from typing import Any, Iterator, TypeVar

from pydantic import BaseModel, ValidationError

from ...config import settings
from ...schemas import AnalysisResult, ChangeResult, CopyResult, TaskResult
from ...tracing import get_trace_id
from ..parsers import prepare_image_for_vision
from ..tools import ToolExecutor, _compact_schema
from .calibration import calibrate_confidence
from .client import get_provider
from .metrics import CallMetrics, _snapshot_metrics, logger

T = TypeVar("T", bound=BaseModel)


def _merge_tool_proposals(result: AnalysisResult, tool_executor: ToolExecutor | None) -> AnalysisResult:
    if tool_executor is None or (not tool_executor.pending_tasks and not tool_executor.pending_changes):
        return result
    tasks = list(result.tasks)
    seen_tasks = {t.title for t in tasks}
    for item in tool_executor.pending_tasks:
        if item["title"] not in seen_tasks and len(tasks) < 30:
            tasks.append(TaskResult.model_validate(item))
            seen_tasks.add(item["title"])
    changes = list(result.changes)
    seen_changes = {c.title for c in changes}
    for item in tool_executor.pending_changes:
        if item["title"] not in seen_changes and len(changes) < 20:
            changes.append(ChangeResult.model_validate(item))
            seen_changes.add(item["title"])
    return result.model_copy(update={"tasks": tasks, "changes": changes, "requires_human_review": True})


def _parse_schema(value: Any, schema: type[T]) -> T:
    if isinstance(value, str):
        value = re.sub(r"^```(?:json)?\s*|\s*```$", "", value.strip())
        value = json.loads(value)
    return schema.model_validate(value)


def validate_with_repair(provider: Any, raw: Any, schema: type[T]) -> T:
    result, _ = validate_with_repair_with_metrics(provider, raw, schema)
    return result


def validate_with_repair_with_metrics(
    provider: Any, raw: Any, schema: type[T], base_metrics: CallMetrics | None = None
) -> tuple[T, CallMetrics]:
    metrics = base_metrics or _snapshot_metrics(provider)
    val_started = time.perf_counter()
    try:
        parsed = _parse_schema(raw, schema)
        metrics.stage_timings_ms["validate_ms"] = round((time.perf_counter() - val_started) * 1000)
        return parsed, metrics
    except (ValidationError, ValueError, TypeError) as error:
        metrics.stage_timings_ms["validate_ms"] = round((time.perf_counter() - val_started) * 1000)
        repair_started = time.perf_counter()
        repaired_raw = provider.repair(raw, str(error), _compact_schema(schema.model_json_schema()))
        repair_metrics = getattr(provider, "last_metrics", None)
        if isinstance(repair_metrics, CallMetrics):
            metrics.merge(repair_metrics)
        metrics.repaired = True
        metrics.stage_timings_ms["repair_ms"] = round((time.perf_counter() - repair_started) * 1000)
        return _parse_schema(repaired_raw, schema), metrics


def _collect_images_with_meta(assets: list) -> tuple[list[dict], dict[str, Any]]:
    image_assets = [a for a in assets if str(getattr(a, "mime_type", "") or "").startswith("image/")]
    meta: dict[str, Any] = {
        "enabled": bool(settings.ai_vision),
        "total_image_assets": len(image_assets),
        "attached_count": 0,
        "skipped_count": 0,
        "truncated_count": 0,
        "corrupted_count": 0,
        "items": [],
        "notice": None,
    }
    if not image_assets:
        return [], meta

    if not settings.ai_vision:
        meta["skipped_count"] = len(image_assets)
        meta["items"] = [
            {"filename": getattr(a, "filename", "图片"), "status": "skipped_vision_disabled"}
            for a in image_assets
        ]
        meta["notice"] = (
            f"当前未启用 AI_VISION 视觉识别，已跳过 {len(image_assets)} 张图片附件，图片内容须人工核对。"
        )
        return [], meta

    max_images = max(1, int(settings.ai_vision_max_images))
    images: list[dict] = []
    for idx, asset in enumerate(image_assets):
        fname = getattr(asset, "filename", f"image-{idx + 1}")
        if len(images) >= max_images:
            meta["truncated_count"] += 1
            meta["items"].append({"filename": fname, "status": "truncated_max_images"})
            continue
        try:
            data_url, _, stats = prepare_image_for_vision(
                asset.path,
                max_edge=settings.ai_vision_max_edge,
                max_bytes=settings.ai_vision_max_bytes,
                jpeg_quality=settings.ai_vision_jpeg_quality,
            )
            images.append({"type": "image_url", "image_url": {"url": data_url}})
            meta["attached_count"] += 1
            meta["items"].append({"filename": fname, "status": "attached", **stats})
        except Exception as exc:
            meta["corrupted_count"] += 1
            meta["items"].append({"filename": fname, "status": "corrupted", "error": type(exc).__name__})
            logger.warning(json.dumps({
                "event": "vision_image_prepare_failed",
                "trace_id": get_trace_id(),
                "filename": fname,
                "error": type(exc).__name__,
            }, ensure_ascii=False))

    notices: list[str] = []
    if meta["truncated_count"] > 0:
        notices.append(
            f"本次仅处理前 {max_images} 张图片，另有 {meta['truncated_count']} 张超出视觉单次上限已跳过，请人工核对。"
        )
    if meta["corrupted_count"] > 0:
        notices.append(f"有 {meta['corrupted_count']} 张图片损坏或无法读取，请人工核对原图或重新上传。")
    if notices:
        meta["notice"] = " ".join(notices)
    return images, meta


def _collect_images(assets: list) -> list[dict]:
    images, _ = _collect_images_with_meta(assets)
    return images


def _apply_vision_guardrails(result: AnalysisResult, vision_meta: dict[str, Any]) -> AnalysisResult:
    """Surface honest degradation notices and clamp confidence when any image could not be inspected."""
    notice = vision_meta.get("notice")
    if not notice:
        return result
    questions = list(result.questions)
    if notice not in questions and len(questions) < 30:
        questions.append(notice)
    updated_conf = min(result.confidence, 0.7)
    return result.model_copy(update={"questions": questions, "confidence": round(updated_conf, 2)})


def _validate_vision_inputs(text: str, images: list[dict], vision_meta: dict[str, Any]) -> None:
    if text.strip() or images or vision_meta.get("total_image_assets", 0) == 0:
        return
    if not settings.ai_vision:
        raise ValueError("仅收到图片附件但未启用 AI_VISION 视觉识别；请补充文字说明或开启 AI_VISION 后重试。")
    raise ValueError("上传的图片附件损坏或无法读取，请重新上传清晰图片后重试。")


def _accepts_tool_executor(fn: Any) -> bool:
    try:
        return "tool_executor" in inspect.signature(fn).parameters
    except (TypeError, ValueError):
        return False


def _call_provider_analyze(provider: Any, text: str, images: list[dict], tool_executor: ToolExecutor | None) -> Any:
    if _accepts_tool_executor(provider.analyze):
        return provider.analyze(text, images, tool_executor=tool_executor)
    return provider.analyze(text, images)


def parse_analysis_with_metrics(
    provider: Any, text: str, assets: list, tool_executor: ToolExecutor | None = None
) -> tuple[AnalysisResult, CallMetrics]:
    total_started = time.perf_counter()
    prep_started = time.perf_counter()
    images, vision_meta = _collect_images_with_meta(assets)
    prepare_ms = round((time.perf_counter() - prep_started) * 1000)
    _validate_vision_inputs(text, images, vision_meta)
    llm_started = time.perf_counter()
    raw = _call_provider_analyze(provider, text, images, tool_executor)
    llm_elapsed = round((time.perf_counter() - llm_started) * 1000)
    metrics = _snapshot_metrics(provider)
    if metrics.latency_ms == 0:
        metrics.latency_ms = llm_elapsed
    if tool_executor and not metrics.tool_calls:
        metrics.tool_calls = list(tool_executor.trace)
    tool_ms = sum(int(tc.get("latency_ms") or 0) for tc in metrics.tool_calls)
    metrics.stage_timings_ms["prepare_ms"] = prepare_ms
    metrics.stage_timings_ms["tool_ms"] = tool_ms
    metrics.stage_timings_ms["llm_ms"] = max(0, llm_elapsed - tool_ms)
    if vision_meta["total_image_assets"] > 0:
        metrics.vision = vision_meta
    result, metrics = validate_with_repair_with_metrics(provider, raw, AnalysisResult, metrics)
    merged = _merge_tool_proposals(result, tool_executor)
    guarded = _apply_vision_guardrails(merged, vision_meta)
    calibrated = calibrate_confidence(guarded, text, image_count=len(images))
    metrics.stage_timings_ms["total_ms"] = round((time.perf_counter() - total_started) * 1000)
    if not metrics.trace_id:
        metrics.trace_id = get_trace_id()
    return calibrated, metrics


def parse_analysis(provider: Any, text: str, assets: list, tool_executor: ToolExecutor | None = None) -> AnalysisResult:
    result, _ = parse_analysis_with_metrics(provider, text, assets, tool_executor=tool_executor)
    return result


def stream_analysis(
    provider: Any, text: str, assets: list, tool_executor: ToolExecutor | None = None
) -> Iterator[tuple[str, Any]]:
    total_started = time.perf_counter()
    prep_started = time.perf_counter()
    images, vision_meta = _collect_images_with_meta(assets)
    prepare_ms = round((time.perf_counter() - prep_started) * 1000)
    _validate_vision_inputs(text, images, vision_meta)
    llm_started = time.perf_counter()
    chunks: list[str] = []
    if hasattr(provider, "analyze_stream"):
        stream_iter = (
            provider.analyze_stream(text, images, tool_executor=tool_executor)
            if _accepts_tool_executor(provider.analyze_stream)
            else provider.analyze_stream(text, images)
        )
        for item in stream_iter:
            if isinstance(item, tuple) and len(item) == 2:
                ev_kind, ev_val = item
                if ev_kind == "delta":
                    chunks.append(ev_val)
                    yield ("delta", ev_val)
                elif ev_kind == "tool_call":
                    yield ("tool_call", ev_val)
            else:
                chunks.append(str(item))
                yield ("delta", str(item))
        raw: Any = "".join(chunks)
        metrics = _snapshot_metrics(provider, streamed=True)
    else:
        raw = _call_provider_analyze(provider, text, images, tool_executor)
        metrics = _snapshot_metrics(provider, streamed=False)
    llm_elapsed = round((time.perf_counter() - llm_started) * 1000)
    if metrics.latency_ms == 0:
        metrics.latency_ms = llm_elapsed
    if tool_executor and not metrics.tool_calls:
        metrics.tool_calls = list(tool_executor.trace)
    tool_ms = sum(int(tc.get("latency_ms") or 0) for tc in metrics.tool_calls)
    metrics.stage_timings_ms["prepare_ms"] = prepare_ms
    metrics.stage_timings_ms["tool_ms"] = tool_ms
    metrics.stage_timings_ms["llm_ms"] = max(0, llm_elapsed - tool_ms)
    if vision_meta["total_image_assets"] > 0:
        metrics.vision = vision_meta
    yield ("stage", "validating")
    val_started = time.perf_counter()
    try:
        parsed = _parse_schema(raw, AnalysisResult)
        metrics.stage_timings_ms["validate_ms"] = round((time.perf_counter() - val_started) * 1000)
    except (ValidationError, ValueError, TypeError) as error:
        metrics.stage_timings_ms["validate_ms"] = round((time.perf_counter() - val_started) * 1000)
        yield ("stage", "repairing")
        repair_started = time.perf_counter()
        repaired_raw = provider.repair(raw, str(error), _compact_schema(AnalysisResult.model_json_schema()))
        repair_metrics = getattr(provider, "last_metrics", None)
        if isinstance(repair_metrics, CallMetrics):
            metrics.merge(repair_metrics)
        metrics.repaired = True
        metrics.stage_timings_ms["repair_ms"] = round((time.perf_counter() - repair_started) * 1000)
        parsed = _parse_schema(repaired_raw, AnalysisResult)
    merged = _merge_tool_proposals(parsed, tool_executor)
    guarded = _apply_vision_guardrails(merged, vision_meta)
    calibrated = calibrate_confidence(guarded, text, image_count=len(images))
    metrics.stage_timings_ms["total_ms"] = round((time.perf_counter() - total_started) * 1000)
    if not metrics.trace_id:
        metrics.trace_id = get_trace_id()
    yield ("done", (calibrated, metrics))


def redact(text: str, private_values: list[str | None]) -> str:
    for value in sorted((v.strip() for v in private_values if v and v.strip()), key=len, reverse=True):
        text = text.replace(value, "[已隐去]")
    text = re.sub(r"(?<!\d)(?:\+?86[- ]?)?1[3-9]\d{9}(?!\d)", "[电话已隐去]", text)
    return re.sub(r"[\w.+-]+@[\w.-]+\.[a-zA-Z]{2,}", "[邮箱已隐去]", text)


def generate_marketing_copy(provider: Any, context: str, draft_type: str) -> CopyResult:
    return validate_with_repair(provider, provider.marketing(context, draft_type), CopyResult)


def parse_marketing(provider: Any, context: str, draft_type: str) -> CopyResult:
    """Alias for generate_marketing_copy."""
    return generate_marketing_copy(provider, context, draft_type)


def generate_client_update(facts: list[str], tasks: list, changes: list) -> str:
    lines = ["本期装修项目进度", "", "已核对的需求", *["• " + f for f in facts[:10]], "", "任务进展"]
    labels = {"todo": "待处理", "doing": "进行中", "done": "已完成", "cancelled": "已取消"}
    lines += [f"• {t.title}：{labels[t.status]}" for t in tasks] or ["• 暂无任务更新"]
    lines += ["", "待确认变更"]
    lines += [f"• {c.title}：{c.impact or '影响待核对'}" for c in changes if c.status == "awaiting_customer"] or ["• 暂无待确认变更"]
    return "\n".join(lines)


__all__ = [
    "T",
    "_merge_tool_proposals",
    "_parse_schema",
    "validate_with_repair",
    "validate_with_repair_with_metrics",
    "_collect_images_with_meta",
    "_collect_images",
    "_apply_vision_guardrails",
    "_validate_vision_inputs",
    "_accepts_tool_executor",
    "_call_provider_analyze",
    "parse_analysis_with_metrics",
    "parse_analysis",
    "stream_analysis",
    "redact",
    "generate_marketing_copy",
    "parse_marketing",
    "generate_client_update",
    "get_provider",
]

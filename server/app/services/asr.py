"""OpenAI-compatible Whisper ASR transcription service (local GPU Hub / cloud Whisper)."""
from __future__ import annotations

from pathlib import Path
import time
from typing import Any

from fastapi import HTTPException
import httpx

from ..config import settings
from ..tracing import get_trace_id

ALLOWED_AUDIO_EXTENSIONS: frozenset[str] = frozenset({
    ".wav",
    ".mp3",
    ".m4a",
    ".webm",
    ".ogg",
    ".flac",
    ".aac",
    ".mp4",
    ".mpeg",
    ".oga",
})

MAX_ASR_AUDIO_BYTES: int = 25 * 1024 * 1024

_EXT_TO_MIME: dict[str, str] = {
    ".wav": "audio/wav",
    ".mp3": "audio/mpeg",
    ".m4a": "audio/mp4",
    ".webm": "audio/webm",
    ".ogg": "audio/ogg",
    ".oga": "audio/ogg",
    ".flac": "audio/flac",
    ".aac": "audio/aac",
    ".mp4": "audio/mp4",
    ".mpeg": "audio/mpeg",
}

_MIME_TO_EXT: dict[str, str] = {
    "audio/wav": ".wav",
    "audio/x-wav": ".wav",
    "audio/wave": ".wav",
    "audio/mpeg": ".mp3",
    "audio/mp3": ".mp3",
    "audio/mp4": ".m4a",
    "audio/x-m4a": ".m4a",
    "audio/m4a": ".m4a",
    "audio/webm": ".webm",
    "video/webm": ".webm",
    "audio/ogg": ".ogg",
    "audio/flac": ".flac",
    "audio/x-flac": ".flac",
    "audio/aac": ".aac",
    "video/mp4": ".mp4",
}


class ASRNotConfiguredError(RuntimeError):
    """Raised when AI_ASR_BASE_URL is not configured (never fakes transcription)."""


def validate_audio_upload(
    audio_bytes: bytes,
    filename: str | None = None,
    content_type: str | None = None,
) -> tuple[str, str]:
    """Validate audio extension & size (<= 25 MB), returning (safe_filename, mime_type)."""
    raw_name = Path(filename or "").name.strip()
    ext = Path(raw_name).suffix.lower() if raw_name else ""
    if not ext and content_type:
        base_mime = content_type.split(";", 1)[0].strip().lower()
        ext = _MIME_TO_EXT.get(base_mime, "")

    if ext not in ALLOWED_AUDIO_EXTENSIONS:
        allowed_str = "/".join(sorted(ALLOWED_AUDIO_EXTENSIONS))
        raise HTTPException(422, f"不支持的音频格式，仅支持 {allowed_str}")

    if not audio_bytes:
        raise HTTPException(422, "音频文件内容为空，请重新录音或选择有效音频文件")

    if len(audio_bytes) > MAX_ASR_AUDIO_BYTES:
        raise HTTPException(413, "音频文件超过 25 MB 大小上限，请分段录音或压缩后上传")

    safe_stem = Path(raw_name).stem[:80] if raw_name else "recording"
    safe_filename = f"{safe_stem or 'recording'}{ext}"
    mime_type = _EXT_TO_MIME.get(ext, "application/octet-stream")
    return safe_filename, mime_type


def transcribe_audio(
    audio_bytes: bytes,
    *,
    filename: str | None = None,
    content_type: str | None = None,
    language: str | None = "zh",
    prompt: str | None = None,
) -> dict[str, Any]:
    """Validate and transcribe audio via OpenAI-compatible POST {AI_ASR_BASE_URL}/audio/transcriptions."""
    safe_filename, mime_type = validate_audio_upload(
        audio_bytes,
        filename=filename,
        content_type=content_type,
    )

    base_url = settings.ai_asr_base_url.strip().rstrip("/")
    if not base_url:
        raise ASRNotConfiguredError(
            "服务端尚未配置语音识别服务（AI_ASR_BASE_URL），暂无法转写语音；"
            "请在服务端配置 OpenAI Whisper 兼容地址（如本地 GPU Hub http://192.168.1.253:18081/v1）后重试。"
        )

    model = settings.ai_asr_model.strip() or "large-v3-turbo"
    api_key = settings.ai_asr_api_key.strip()
    headers = {"Authorization": f"Bearer {api_key}"} if api_key else {}

    form_data: dict[str, str] = {
        "model": model,
        "response_format": "verbose_json",
    }
    clean_lang = (language or "").strip()[:16]
    if clean_lang:
        form_data["language"] = clean_lang
    clean_prompt = (prompt or "").strip()[:500]
    if clean_prompt:
        form_data["prompt"] = clean_prompt

    url = f"{base_url}/audio/transcriptions"
    started = time.perf_counter()
    resp = httpx.post(
        url,
        headers=headers,
        data=form_data,
        files={"file": (safe_filename, audio_bytes, mime_type)},
        timeout=max(5.0, float(settings.ai_asr_timeout)),
    )
    resp.raise_for_status()
    latency_ms = round((time.perf_counter() - started) * 1000)

    resp_ct = (resp.headers.get("content-type") or "").lower()
    body: dict[str, Any]
    if "application/json" in resp_ct or resp.text.lstrip().startswith("{"):
        parsed = resp.json()
        body = parsed if isinstance(parsed, dict) else {"text": str(parsed)}
    else:
        body = {"text": resp.text}

    text = str(body.get("text") or "").strip()
    detected_lang = str(body.get("language") or clean_lang or "zh")
    raw_duration = body.get("duration")
    if raw_duration is None:
        raw_duration = body.get("duration_seconds")
    duration_seconds: float | None = None
    if raw_duration is not None:
        try:
            duration_seconds = round(float(raw_duration), 2)
        except (TypeError, ValueError):
            duration_seconds = None

    return {
        "text": text,
        "model": str(body.get("model") or model),
        "language": detected_lang,
        "duration_seconds": duration_seconds,
        "latency_ms": latency_ms,
        "trace_id": get_trace_id() or "",
    }


__all__ = [
    "ALLOWED_AUDIO_EXTENSIONS",
    "ASRNotConfiguredError",
    "MAX_ASR_AUDIO_BYTES",
    "transcribe_audio",
    "validate_audio_upload",
]

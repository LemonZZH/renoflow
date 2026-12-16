"""Request-scoped trace_id propagation and structured error classification."""
from __future__ import annotations

from contextvars import ContextVar
import re
from uuid import uuid4

import httpx
from pydantic import ValidationError

_TRACE_ID_VAR: ContextVar[str] = ContextVar("renoflow_trace_id", default="")
_SAFE_TRACE_RE = re.compile(r"^[A-Za-z0-9._:-]{4,64}$")


def get_trace_id() -> str:
    return _TRACE_ID_VAR.get()


def set_trace_id(trace_id: str) -> object:
    return _TRACE_ID_VAR.set(trace_id)


def reset_trace_id(token: object) -> None:
    _TRACE_ID_VAR.reset(token)  # type: ignore[arg-type]


def resolve_trace_id(incoming: str | None = None) -> str:
    candidate = (incoming or "").strip()
    if candidate and _SAFE_TRACE_RE.match(candidate):
        return candidate
    return f"tr-{uuid4().hex[:12]}"


def classify_error(exc: Exception | str | None) -> str:
    """Bucket runtime / LLM exceptions into stable observability error categories."""
    if exc is None:
        return "none"
    if isinstance(exc, str):
        text = exc.lower()
        if "timeout" in text:
            return "timeout"
        if "finish_reason=length" in text or "截断" in text:
            return "output_truncated"
        if "429" in text or "rate" in text:
            return "rate_limit"
        return "internal_error"
    if isinstance(exc, httpx.TimeoutException):
        return "timeout"
    if isinstance(exc, httpx.HTTPStatusError) and exc.response is not None:
        code = exc.response.status_code
        if code == 429:
            return "rate_limit"
        if code == 413:
            return "payload_too_large"
        if code in {401, 403}:
            return "upstream_auth"
        if code in {400, 422}:
            body_low = (exc.response.text or "")[:400].lower()
            if any(k in body_low for k in ("context size has been exceeded", "context_length_exceeded", "maximum context length")):
                return "output_truncated"
            if any(k in body_low for k in ("image_url", "vision", "multimodal", "does not support image")):
                return "vision_unsupported"
        if code >= 500:
            return "upstream_5xx"
        return "upstream_http"
    if isinstance(exc, (httpx.NetworkError, httpx.RemoteProtocolError, httpx.HTTPError)):
        return "upstream_network"
    if isinstance(exc, ValidationError):
        return "schema_validation"
    msg = str(exc)
    msg_low = msg.lower()
    if "finish_reason=length" in msg or "截断" in msg:
        return "output_truncated"
    if "ai_vision" in msg_low or "视觉识别" in msg or "视觉模型" in msg:
        return "vision_disabled"
    if "图片" in msg and any(k in msg for k in ("损坏", "无法读取", "格式", "像素")):
        return "invalid_image"
    if isinstance(exc, (ValueError, TypeError, KeyError, IndexError)):
        return "schema_validation"
    return "internal_error"

"""LLM call telemetry, retry classification, backoff, and structured logging."""
from __future__ import annotations

from dataclasses import asdict, dataclass, field
import json
import logging
from typing import Any

import httpx

from ...config import settings
from ...tracing import get_trace_id

logger = logging.getLogger("renoflow.agent")
_RETRYABLE_STATUS_CODES = {408, 429, 500, 502, 503, 504}


@dataclass
class CallMetrics:
    provider: str
    model: str
    trace_id: str = ""
    latency_ms: int = 0
    attempts: int = 1
    repaired: bool = False
    prompt_tokens: int = 0
    completion_tokens: int = 0
    reasoning_tokens: int = 0
    total_tokens: int = 0
    estimated_cost: float = 0.0
    streamed: bool = False
    tool_rounds: int = 0
    tool_calls: list[dict[str, Any]] = field(default_factory=list)
    stage_timings_ms: dict[str, int] = field(default_factory=dict)
    vision: dict[str, Any] | None = None
    fallback_used: bool = False
    fallback_from_model: str | None = None
    error_type: str | None = None
    error_category: str | None = None

    def __post_init__(self) -> None:
        if not self.trace_id:
            self.trace_id = get_trace_id()

    def add_usage(self, usage: dict[str, Any] | None) -> None:
        if not isinstance(usage, dict):
            return
        prompt_t = int(usage.get("prompt_tokens") or 0)
        completion_t = int(usage.get("completion_tokens") or 0)
        total_t = int(usage.get("total_tokens") or (prompt_t + completion_t))
        details = usage.get("completion_tokens_details") or {}
        reasoning_t = int(details.get("reasoning_tokens") or 0) if isinstance(details, dict) else 0
        self.prompt_tokens += prompt_t
        self.completion_tokens += completion_t
        self.reasoning_tokens += reasoning_t
        self.total_tokens += total_t
        self.estimated_cost = round(
            (self.prompt_tokens * settings.ai_input_cost_per_1m
             + self.completion_tokens * settings.ai_output_cost_per_1m) / 1_000_000,
            6,
        )

    def merge(self, other: "CallMetrics | None") -> "CallMetrics":
        if other is None:
            return self
        self.latency_ms += other.latency_ms
        self.attempts += other.attempts
        self.repaired = self.repaired or other.repaired
        self.prompt_tokens += other.prompt_tokens
        self.completion_tokens += other.completion_tokens
        self.reasoning_tokens += other.reasoning_tokens
        self.total_tokens += other.total_tokens
        self.estimated_cost = round(self.estimated_cost + other.estimated_cost, 6)
        self.streamed = self.streamed or other.streamed
        self.tool_rounds += other.tool_rounds
        if other.tool_calls:
            self.tool_calls.extend(other.tool_calls)
        for stage, ms in (other.stage_timings_ms or {}).items():
            self.stage_timings_ms[stage] = self.stage_timings_ms.get(stage, 0) + int(ms)
        if not self.trace_id and other.trace_id:
            self.trace_id = other.trace_id
        if self.vision is None and other.vision is not None:
            self.vision = other.vision
        if other.fallback_used:
            self.fallback_used = True
            if not self.fallback_from_model:
                self.fallback_from_model = other.fallback_from_model or self.model
            self.model = other.model
        if other.error_type:
            self.error_type = other.error_type
        if other.error_category:
            self.error_category = other.error_category
        return self

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


def _is_retryable(exc: Exception) -> bool:
    if isinstance(exc, (httpx.TimeoutException, httpx.NetworkError, httpx.RemoteProtocolError)):
        return True
    if isinstance(exc, httpx.HTTPStatusError) and exc.response is not None:
        return exc.response.status_code in _RETRYABLE_STATUS_CODES
    return False


def _retry_delay(attempt: int, exc: Exception) -> float:
    if isinstance(exc, httpx.HTTPStatusError) and exc.response is not None:
        retry_after = exc.response.headers.get("Retry-After")
        if retry_after:
            try:
                val = float(retry_after)
                if val > 0:
                    return min(val, 5.0)
            except ValueError:
                pass
    base = max(0.0, settings.ai_retry_backoff_seconds)
    return min(base * (2 ** attempt), 8.0)


def _log_llm_call(operation: str, metrics: CallMetrics) -> None:
    logger.info(json.dumps({"event": "llm_call", "operation": operation, **metrics.to_dict()}, ensure_ascii=False))


def _snapshot_metrics(provider: Any, *, streamed: bool = False) -> CallMetrics:
    existing = getattr(provider, "last_metrics", None)
    if isinstance(existing, CallMetrics):
        data = existing.to_dict()
        data["tool_calls"] = list(data.get("tool_calls") or [])
        data["stage_timings_ms"] = dict(data.get("stage_timings_ms") or {})
        if not data.get("trace_id"):
            data["trace_id"] = get_trace_id()
        return CallMetrics(**data)
    return CallMetrics(
        provider=settings.ai_provider,
        model=settings.ai_model,
        trace_id=get_trace_id(),
        streamed=streamed,
    )

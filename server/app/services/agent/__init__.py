"""Bounded Agent workflow package: extract -> validate -> review -> execute approved tools.

Re-exports all public and internal symbols previously defined in ``app.services.agent``
(including ``httpx``, ``time``, and ``settings`` for monkeypatch compatibility).
"""
from __future__ import annotations

import time

import httpx

from ...config import settings
from .calibration import (
    _AREA_RE,
    _BUDGET_RE,
    _CONCRETE_SCOPE_RE,
    _CONFLICT_RE,
    _EXACT_UNCERTAIN_VALUES,
    _STYLE_RE,
    _UNCERTAIN_VALUE_MARKERS,
    _is_concrete_value,
    _profile_signals,
    calibrate_confidence,
    detect_change_request,
    extract_lead_profile,
    extract_project_facts,
    flag_project_risk,
    max_confidence_limit,
)
from .client import (
    PROMPTS,
    OpenAICompatibleProvider,
    _prompt_schema_json,
    get_provider,
    prompt,
)
from .extractor import (
    T,
    _accepts_tool_executor,
    _apply_vision_guardrails,
    _call_provider_analyze,
    _collect_images,
    _collect_images_with_meta,
    _merge_tool_proposals,
    _parse_schema,
    _validate_vision_inputs,
    generate_client_update,
    generate_marketing_copy,
    parse_analysis,
    parse_analysis_with_metrics,
    parse_marketing,
    redact,
    stream_analysis,
    validate_with_repair,
    validate_with_repair_with_metrics,
)
from .metrics import (
    _RETRYABLE_STATUS_CODES,
    CallMetrics,
    _is_retryable,
    _log_llm_call,
    _retry_delay,
    _snapshot_metrics,
    logger,
)

__all__ = [
    "httpx",
    "time",
    "settings",
    "logger",
    "PROMPTS",
    "T",
    "_RETRYABLE_STATUS_CODES",
    "CallMetrics",
    "_is_retryable",
    "_retry_delay",
    "_log_llm_call",
    "_snapshot_metrics",
    "prompt",
    "_prompt_schema_json",
    "OpenAICompatibleProvider",
    "get_provider",
    "extract_lead_profile",
    "detect_change_request",
    "flag_project_risk",
    "_UNCERTAIN_VALUE_MARKERS",
    "_EXACT_UNCERTAIN_VALUES",
    "_AREA_RE",
    "_BUDGET_RE",
    "_STYLE_RE",
    "_CONCRETE_SCOPE_RE",
    "_CONFLICT_RE",
    "_is_concrete_value",
    "_profile_signals",
    "max_confidence_limit",
    "calibrate_confidence",
    "extract_project_facts",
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
]

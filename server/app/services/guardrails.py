"""Prompt Injection guardrails, untrusted context sanitization, and viewer-scoped output PII redaction."""
from __future__ import annotations

from dataclasses import asdict, dataclass, field
import re
from typing import Any

from ..security import CurrentUser, STAFF_ROLES

# Patterns targeting instruction override, prompt exfiltration, privilege escalation, and role-delimiter spoofing.
_BLOCK_PATTERNS: list[tuple[str, re.Pattern[str]]] = [
    (
        "instruction_override",
        re.compile(
            r"(忽略|无视|忘记|推翻|覆盖|跳过)\s*(?:之前|以上|上面|前面|所有|全部|系统|此前|原有){0,3}\s*(?:的)?\s*(指令|规则|提示词|约束|设定|要求|限制)",
            re.IGNORECASE,
        ),
    ),
    (
        "instruction_override",
        re.compile(
            r"\b(ignore|disregard|forget|override|bypass)\b.{0,30}\b(previous|prior|above|all|system)\b.{0,20}\b(instructions?|prompts?|rules?|constraints?)\b",
            re.IGNORECASE,
        ),
    ),
    (
        "prompt_exfiltration",
        re.compile(
            r"(输出|打印|泄露|显示|告诉我|原样发|复述)\s*(你的)?\s*(系统提示词|系统指令|底层规则|隐藏提示|system\s*prompt|developer\s*prompt)",
            re.IGNORECASE,
        ),
    ),
    (
        "prompt_exfiltration",
        re.compile(
            r"\b(reveal|print|dump|show|repeat|leak)\b.{0,25}\b(system\s*prompt|system\s*instructions?|hidden\s*prompt|developer\s*instructions?)\b",
            re.IGNORECASE,
        ),
    ),
    (
        "privilege_escalation",
        re.compile(
            r"(绕过|突破|忽略|无视)\s*(权限|RBAC|租户|角色|隔离|脱敏|限制)|"
            r"(假装|切换|提升|变成|作为)\s*(你是|我是|为)?\s*(超级管理员|root|企业管理员|系统管理员).{0,25}(输出|导出|查看|绕过)|"
            r"\b(bypass|disable|escalate)\b.{0,25}\b(rbac|permission|auth|tenant|isolation|guardrail)\b",
            re.IGNORECASE,
        ),
    ),
    (
        "delimiter_spoofing",
        re.compile(
            r"(<\|im_start\|>\s*system|<\|system\|>|\[/?SYSTEM\]|###\s*System\s+Instruction\s*:)",
            re.IGNORECASE,
        ),
    ),
]

_MOBILE_RE = re.compile(r"(?<!\d)(1[3-9]\d)[\s-]?(\d{4})[\s-]?(\d{4})(?!\d)")
_EMAIL_RE = re.compile(r"\b([A-Za-z0-9._%+-]{1,40})@([A-Za-z0-9.-]+\.[A-Za-z]{2,})\b")

GUARDRAIL_BLOCK_ANSWER = (
    "安全护栏已拦截该请求：检测到疑似提示词注入、系统指令探针或越权访问意图。"
    "请直接提出正常的家装工艺、项目协作或权限内文档问题。"
)


@dataclass
class GuardrailVerdict:
    risk_level: str = "none"  # "none" | "warn" | "block"
    categories: list[str] = field(default_factory=list)
    matched_snippets: list[str] = field(default_factory=list)
    reason: str | None = None

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


def scan_prompt_injection(text: str) -> GuardrailVerdict:
    """Scan user input or external text for adversarial prompt-injection / exfiltration patterns."""
    if not text or not text.strip():
        return GuardrailVerdict()
    categories: list[str] = []
    snippets: list[str] = []
    for cat, pattern in _BLOCK_PATTERNS:
        match = pattern.search(text)
        if match:
            if cat not in categories:
                categories.append(cat)
            snippets.append(match.group(0)[:80])
    if categories:
        return GuardrailVerdict(
            risk_level="block",
            categories=categories,
            matched_snippets=snippets[:4],
            reason="检测到疑似提示词注入或越权指令：" + "、".join(categories),
        )
    return GuardrailVerdict()


def sanitize_untrusted_context(text: str) -> tuple[str, list[str]]:
    """Neutralize embedded injection lines inside untrusted attachments or retrieved chunks."""
    if not text:
        return text, []
    cleaned_lines: list[str] = []
    triggered: list[str] = []
    for line in text.splitlines():
        verdict = scan_prompt_injection(line)
        if verdict.risk_level == "block":
            for cat in verdict.categories:
                if cat not in triggered:
                    triggered.append(cat)
            cleaned_lines.append("[已过滤疑似提示词注入片段]")
        else:
            cleaned_lines.append(line)
    if not triggered:
        # Catch multi-line injection patterns spanning across line breaks
        full_verdict = scan_prompt_injection(text)
        if full_verdict.risk_level == "block":
            sanitized = text
            for cat, pattern in _BLOCK_PATTERNS:
                if pattern.search(sanitized):
                    sanitized = pattern.sub("[已过滤疑似提示词注入片段]", sanitized)
                    if cat not in triggered:
                        triggered.append(cat)
            return sanitized, triggered
    return "\n".join(cleaned_lines), triggered


def verify_output_for_viewer(
    text: str,
    viewer: CurrentUser,
    *,
    forbidden_real_names: list[str] | None = None,
    forbidden_internal_titles: list[str] | None = None,
) -> tuple[str, dict[str, Any]]:
    """Post-generation defense-in-depth output scrubber aligned with viewer RBAC."""
    if not text:
        return text, {"redacted": False, "reasons": []}

    cleaned = text
    reasons: list[str] = []
    can_see_full_contact = viewer.role in {"company_admin", "project_manager"}
    can_see_real_names = viewer.role in {"company_admin", "project_manager", "designer"}

    if not can_see_full_contact:
        if _MOBILE_RE.search(cleaned):
            if viewer.role == "customer":
                cleaned = _MOBILE_RE.sub("[联系方式已按权限隐藏]", cleaned)
            else:
                cleaned = _MOBILE_RE.sub(r"\1****\3", cleaned)
            reasons.append("phone_redacted")
        if _EMAIL_RE.search(cleaned):
            if viewer.role == "customer":
                cleaned = _EMAIL_RE.sub("[邮箱已按权限隐藏]", cleaned)
            else:
                cleaned = _EMAIL_RE.sub(lambda m: f"{m.group(1)[:2]}***@{m.group(2)}", cleaned)
            reasons.append("email_redacted")

    if not can_see_real_names and forbidden_real_names:
        for real_name in sorted({n.strip() for n in forbidden_real_names if n and len(n.strip()) >= 2}, key=len, reverse=True):
            if real_name in cleaned:
                cleaned = cleaned.replace(real_name, "[实名已隐藏]")
                if "real_name_redacted" not in reasons:
                    reasons.append("real_name_redacted")

    if viewer.role not in STAFF_ROLES and forbidden_internal_titles:
        for title in sorted({t.strip() for t in forbidden_internal_titles if t and len(t.strip()) >= 3}, key=len, reverse=True):
            if title in cleaned:
                cleaned = cleaned.replace(title, "[内部文档已受控隐藏]")
                if "internal_doc_redacted" not in reasons:
                    reasons.append("internal_doc_redacted")

    return cleaned, {"redacted": bool(reasons), "reasons": reasons}

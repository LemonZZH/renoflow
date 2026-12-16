"""Deterministic renovation fact extraction and confidence calibration."""
from __future__ import annotations

import re
from typing import Any

from ...schemas import AnalysisResult

_UNCERTAIN_VALUE_MARKERS = (
    "未定", "未确定", "还没定", "还没算", "未知", "待定", "待确认",
    "未明确", "暂无", "不详", "不多", "无预算", "unknown", "tbd", "unsure",
)
_EXACT_UNCERTAIN_VALUES = {"", "无", "none", "null", "n/a", "-"}
_AREA_RE = re.compile(r"\d+(?:\.\d+)?\s*(?:平米|平方米|平方|㎡|sqm|sq\.?\s*m|m2|m²)", re.IGNORECASE)
_BUDGET_RE = re.compile(
    r"(?:预算|budget)[^。\n；;，,]{0,20}\d|\d+(?:\.\d+)?\s*(?:万(?:元)?|k\s*(?:rmb|cny)|(?:rmb|cny)\s*k)",
    re.IGNORECASE,
)
_STYLE_RE = re.compile(
    r"现代简约|现代|简约|原木风?|北欧|日式|轻奢|新?中式|美式|法式|极简|奶油风?|工业风?|地中海|侘寂|混搭"
    r"|Nordic|modern|minimalist|Japanese|Scandinavian|industrial",
    re.IGNORECASE,
)
_CONCRETE_SCOPE_RE = re.compile(
    r"厨房|卫生间|洗手间|客厅|卧室|主卧|次卧|书房|阳台|玄关|餐厅|吊顶|墙体|墙面|地面|水电|电路|水路|防水|下水管"
    r"|地砖|瓷砖|木地板|地板|橱柜|衣柜|定制柜|阳台柜|收纳柜|鞋柜|门板|木门|卧室门|封窗|窗户|台面|岩板|木饰面"
    r"|乳胶漆|插座|灯具|报价|单价|展开面积|投影面积|工期|延期|超预算|超支|空鼓|拆改"
    r"|kitchen|bathroom|cabinet|living\s+room|bedroom|plumbing|electrical|tile|countertop",
    re.IGNORECASE,
)
_CONFLICT_RE = re.compile(r"矛盾|冲突|不一致|到底是哪个|没弄清|前后不同|待核实哪")


def extract_lead_profile(text: str) -> dict[str, str]:
    patterns = {
        "area": r"\d+(?:\.\d+)?\s*(?:平米|平方米|㎡)",
        "budget": r"预算[^。\n，,]{0,40}",
        "style": r"(?:喜欢|风格[:：]?)\s*([^。\n，,]{1,30})",
    }
    return {key: m.group(0) for key, pat in patterns.items() if (m := re.search(pat, text))}


def detect_change_request(sentences: list[str]) -> list[dict]:
    return [
        {"title": s[:120], "description": s, "impact": "费用和工期影响待双方核对"}
        for s in sentences
        if any(w in s for w in ("改成", "换成", "更换", "调整方案", "变更"))
    ][:10]


def flag_project_risk(sentences: list[str]) -> list[dict]:
    return [
        {"description": s, "severity": "medium"}
        for s in sentences
        if any(w in s for w in ("可能影响", "延期", "超预算", "未确认", "没确认", "没有确认"))
    ][:10]


def _is_concrete_value(raw: Any) -> bool:
    low = str(raw or "").strip().lower()
    if low in _EXACT_UNCERTAIN_VALUES:
        return False
    return not any(marker in low for marker in _UNCERTAIN_VALUE_MARKERS)


def _profile_signals(profile: dict[str, str], text: str) -> tuple[bool, bool, bool]:
    has_area = bool(_AREA_RE.search(text))
    has_budget = bool(_BUDGET_RE.search(text))
    has_style = bool(_STYLE_RE.search(text))
    for key, raw_val in profile.items():
        val = str(raw_val or "").strip()
        if not _is_concrete_value(val):
            continue
        k = key.lower()
        if ("area" in k or "面积" in k or "sqm" in k) and re.search(r"\d", val):
            has_area = True
        if ("budget" in k or "预算" in k) and re.search(r"\d", val):
            has_budget = True
        if "style" in k or "风格" in k:
            has_style = True
        if _AREA_RE.search(val):
            has_area = True
        if _BUDGET_RE.search(val):
            has_budget = True
        if _STYLE_RE.search(val):
            has_style = True
    return has_area, has_budget, has_style


def max_confidence_limit(result: AnalysisResult, text: str = "", image_count: int = 0) -> float:
    """Upper bound for analysis confidence based on grounded renovation facts."""
    has_area, has_budget, has_style = _profile_signals(result.lead_profile, text)
    profile_hits = int(has_area) + int(has_budget) + int(has_style)
    has_concrete_scope = bool(
        result.decisions
        or result.changes
        or _CONCRETE_SCOPE_RE.search(text)
        or (image_count > 0 and result.requirements)
    )
    if profile_hits == 0 and not has_concrete_scope:
        cap = 0.3
    elif profile_hits == 1 and not has_concrete_scope:
        cap = 0.55
    elif profile_hits < 3:
        cap = 0.7
    else:
        cap = 1.0
    if _CONFLICT_RE.search(text):
        cap = min(cap, 0.5)
    return cap


def calibrate_confidence(result: AnalysisResult, text: str = "", image_count: int = 0) -> AnalysisResult:
    """Clamp inflated model confidence when renovation facts are missing or conflicting."""
    cap = max_confidence_limit(result, text, image_count=image_count)
    if result.confidence > cap:
        return result.model_copy(update={"confidence": round(cap, 2)})
    return result


def extract_project_facts(text: str) -> dict:
    # ponytail: deterministic demo only; real semantic extraction uses the provider below.
    sentences = [s.strip()[:1000] for s in re.split(r"[。\n；]", text) if s.strip()][:25]
    lead_profile = extract_lead_profile(text)
    decisions = [s for s in sentences if "已确认" in s and "未确认" not in s]
    changes = detect_change_request(sentences)
    profile_hits = sum(_profile_signals(lead_profile, text))
    base_confidence = 0.85 if profile_hits == 3 else (0.65 if profile_hits or changes or decisions else 0.5)
    raw = {
        "summary": "；".join(sentences)[:1000] or "仅收到附件，请补充文字或启用视觉模型后分析。",
        "lead_profile": lead_profile,
        "requirements": sentences,
        "decisions": decisions,
        "tasks": ([{"title": "与客户核对需求、待确认事项和下一步安排", "owner_role": "设计师", "due_date": None}] if sentences else []),
        "risks": flag_project_risk(sentences),
        "changes": changes,
        "questions": ["材料、尺寸、施工时间和预算是否已最终确认？"],
        "confidence": base_confidence,
        "requires_human_review": True,
    }
    return calibrate_confidence(AnalysisResult.model_validate(raw), text).model_dump()

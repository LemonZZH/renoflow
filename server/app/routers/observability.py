from collections import Counter
from datetime import timedelta
import statistics

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .. import models as m, schemas as s
from ..config import settings
from ..deps import PREFIX, CurrentUser, get_db, org_tokens_used_today, require_staff
from ..tracing import classify_error

router = APIRouter(prefix=PREFIX, tags=["observability"])


@router.get("/audit-events")
def events(user: CurrentUser = Depends(require_staff), db: Session = Depends(get_db)):
    rows = db.scalars(
        select(m.AuditEvent)
        .where(m.AuditEvent.organization_id == user.organization_id)
        .order_by(m.AuditEvent.created_at.desc())
        .limit(200)
    )
    audit_rows = list(rows)
    actor_ids = {e.actor_user_id for e in audit_rows if e.actor_user_id}
    actors = {
        actor.id: actor.name
        for actor in db.scalars(select(m.User).where(m.User.id.in_(actor_ids))).all()
    } if actor_ids else {}
    return [
        {
            "id": e.id,
            "action": e.action,
            "entity_type": e.entity_type,
            "entity_id": e.entity_id,
            "actor_user_id": e.actor_user_id,
            "actor_name": actors.get(e.actor_user_id),
            "trace_id": (e.detail_json or {}).get("trace_id"),
            "detail": e.detail_json,
            "created_at": e.created_at,
        }
        for e in audit_rows
    ]


@router.get("/observability/summary")
def observability_summary(
    days: int = 30,
    user: CurrentUser = Depends(require_staff),
    db: Session = Depends(get_db),
):
    days = max(1, min(days, 365))
    since = m.now() - timedelta(days=days)
    runs = list(db.scalars(
        select(m.AnalysisRun)
        .where(m.AnalysisRun.organization_id == user.organization_id, m.AnalysisRun.created_at >= since)
        .order_by(m.AnalysisRun.created_at.desc())
        .limit(500)
    ).all())
    rag_msgs = list(db.scalars(
        select(m.KnowledgeMessage)
        .where(
            m.KnowledgeMessage.organization_id == user.organization_id,
            m.KnowledgeMessage.role == "assistant",
            m.KnowledgeMessage.created_at >= since,
        )
        .order_by(m.KnowledgeMessage.created_at.desc())
        .limit(500)
    ).all())
    session_count = int(db.scalar(
        select(func.count(m.KnowledgeSession.id)).where(
            m.KnowledgeSession.organization_id == user.organization_id,
            m.KnowledgeSession.updated_at >= since,
        )
    ) or 0)

    latencies: list[int] = []
    errors: Counter[str] = Counter()
    total_prompt = total_completion = total_reasoning = total_tokens = 0
    total_cost = 0.0
    repaired_runs = streamed_runs = tool_runs = fallback_runs = 0
    completed_runs = approved_runs = needs_review_runs = 0
    recent_traces: list[dict] = []

    for run in runs:
        if run.status == "completed":
            completed_runs += 1
        elif run.status == "approved":
            approved_runs += 1
        elif run.status == "needs_review":
            needs_review_runs += 1
        meta = run.meta_json or {}
        lat = int((meta.get("stage_timings_ms") or {}).get("total_ms") or meta.get("latency_ms") or 0)
        if lat > 0:
            latencies.append(lat)
        total_prompt += int(meta.get("prompt_tokens") or 0)
        total_completion += int(meta.get("completion_tokens") or 0)
        total_reasoning += int(meta.get("reasoning_tokens") or 0)
        total_tokens += int(meta.get("total_tokens") or 0)
        total_cost += float(meta.get("estimated_cost") or 0.0)
        if meta.get("repaired"):
            repaired_runs += 1
        if meta.get("streamed"):
            streamed_runs += 1
        if meta.get("fallback_used"):
            fallback_runs += 1
        tcs = meta.get("tool_calls") or []
        if tcs:
            tool_runs += 1
        err_cat = meta.get("error_category") or (classify_error(meta.get("error_type")) if meta.get("error_type") else None)
        if run.status == "needs_review":
            errors[err_cat or "unknown_error"] += 1
        recent_traces.append({
            "kind": "analysis",
            "trace_id": meta.get("trace_id") or "",
            "analysis_id": run.id,
            "intake_id": run.intake_id,
            "status": run.status,
            "provider": run.provider,
            "model": meta.get("model") or run.provider,
            "latency_ms": lat,
            "stage_timings_ms": meta.get("stage_timings_ms") or {},
            "total_tokens": int(meta.get("total_tokens") or 0),
            "estimated_cost": round(float(meta.get("estimated_cost") or 0.0), 6),
            "attempts": int(meta.get("attempts") or 1),
            "repaired": bool(meta.get("repaired")),
            "streamed": bool(meta.get("streamed")),
            "fallback_used": bool(meta.get("fallback_used")),
            "fallback_from_model": meta.get("fallback_from_model"),
            "tool_calls_count": len(tcs),
            "error_category": err_cat,
            "created_at": run.created_at,
        })

    for msg in rag_msgs:
        completed_runs += 1
        lat = int(msg.latency_ms or 0)
        if lat > 0:
            latencies.append(lat)
        total_prompt += int(msg.prompt_tokens or 0)
        total_completion += int(msg.completion_tokens or 0)
        total_tokens += int(msg.total_tokens or 0)
        total_cost += float(msg.estimated_cost or 0.0)
        if (msg.meta_json or {}).get("streamed"):
            streamed_runs += 1
        if (msg.meta_json or {}).get("fallback_used"):
            fallback_runs += 1
        if int(msg.tool_calls_count or 0) > 0:
            tool_runs += 1
        recent_traces.append({
            "kind": "rag_chat",
            "trace_id": msg.trace_id or "",
            "analysis_id": msg.id,
            "intake_id": msg.session_id,
            "status": "completed",
            "provider": settings.ai_provider,
            "model": msg.model or settings.ai_model,
            "latency_ms": lat,
            "stage_timings_ms": {},
            "total_tokens": int(msg.total_tokens or 0),
            "estimated_cost": round(float(msg.estimated_cost or 0.0), 6),
            "attempts": 1,
            "repaired": False,
            "streamed": bool((msg.meta_json or {}).get("streamed")),
            "fallback_used": bool((msg.meta_json or {}).get("fallback_used")),
            "fallback_from_model": (msg.meta_json or {}).get("fallback_from_model"),
            "tool_calls_count": int(msg.tool_calls_count or 0),
            "error_category": None,
            "created_at": msg.created_at,
        })

    recent_traces.sort(key=lambda item: item["created_at"], reverse=True)
    recent_traces = recent_traces[:20]

    sorted_lat = sorted(latencies)
    p50 = round(statistics.median(sorted_lat)) if sorted_lat else 0
    p95 = sorted_lat[min(len(sorted_lat) - 1, max(0, int((len(sorted_lat) * 95 + 99) // 100) - 1))] if sorted_lat else 0
    avg_lat = round(statistics.mean(sorted_lat)) if sorted_lat else 0
    total = len(runs) + len(rag_msgs)
    ok_count = completed_runs + approved_runs
    return {
        "window_days": days,
        "total_runs": total,
        "analysis_runs_count": len(runs),
        "rag_chat_runs_count": len(rag_msgs),
        "knowledge_sessions_count": session_count,
        "completed_runs": completed_runs,
        "approved_runs": approved_runs,
        "needs_review_runs": needs_review_runs,
        "completion_rate": round(ok_count / total, 4) if total else 0.0,
        "repaired_runs": repaired_runs,
        "streamed_runs": streamed_runs,
        "tool_assisted_runs": tool_runs,
        "fallback_runs": fallback_runs,
        "daily_token_budget_limit": int(settings.daily_token_budget_per_org or 0),
        "today_tokens_used": org_tokens_used_today(db, user.organization_id),
        "total_prompt_tokens": total_prompt,
        "total_completion_tokens": total_completion,
        "total_reasoning_tokens": total_reasoning,
        "total_tokens": total_tokens,
        "total_estimated_cost": round(total_cost, 6),
        "latency_ms": {"avg": avg_lat, "p50": p50, "p95": p95, "max": max(sorted_lat) if sorted_lat else 0},
        "error_breakdown": dict(errors),
        "recent_traces": recent_traces,
    }


@router.get("/observability/traces/{trace_id}")
def trace_detail(
    trace_id: str,
    user: CurrentUser = Depends(require_staff),
    db: Session = Depends(get_db),
):
    tid = trace_id.strip()
    if not tid:
        raise HTTPException(422, "trace_id 不能为空")
    all_events = db.scalars(
        select(m.AuditEvent)
        .where(m.AuditEvent.organization_id == user.organization_id)
        .order_by(m.AuditEvent.created_at.desc())
        .limit(1000)
    ).all()
    matched_events = list(reversed([e for e in all_events if (e.detail_json or {}).get("trace_id") == tid]))
    all_runs = db.scalars(
        select(m.AnalysisRun)
        .where(m.AnalysisRun.organization_id == user.organization_id)
        .order_by(m.AnalysisRun.created_at.desc())
        .limit(500)
    ).all()
    matched_runs = list(reversed([r for r in all_runs if (r.meta_json or {}).get("trace_id") == tid]))
    matched_rag = list(db.scalars(
        select(m.KnowledgeMessage)
        .where(
            m.KnowledgeMessage.organization_id == user.organization_id,
            m.KnowledgeMessage.trace_id == tid,
            m.KnowledgeMessage.role == "assistant",
        )
        .order_by(m.KnowledgeMessage.created_at.asc())
    ).all())
    if not matched_events and not matched_runs and not matched_rag:
        raise HTTPException(404, "未找到该 trace_id 的记录")
    actor_ids = {e.actor_user_id for e in matched_events if e.actor_user_id} | {r.user_id for r in matched_rag}
    actors = {
        a.id: a.name
        for a in db.scalars(select(m.User).where(m.User.id.in_(actor_ids))).all()
    } if actor_ids else {}
    return {
        "trace_id": tid,
        "events": [
            {
                "id": e.id,
                "action": e.action,
                "entity_type": e.entity_type,
                "entity_id": e.entity_id,
                "actor_name": actors.get(e.actor_user_id),
                "detail": e.detail_json,
                "created_at": e.created_at,
            }
            for e in matched_events
        ],
        "analyses": [s.AnalysisOut.model_validate(r) for r in matched_runs],
        "rag_messages": [
            {
                "id": rm.id,
                "session_id": rm.session_id,
                "actor_name": actors.get(rm.user_id),
                "query": (rm.meta_json or {}).get("query") or "",
                "answer_preview": rm.content[:320],
                "model": rm.model,
                "mode": rm.mode,
                "answer_mode": rm.answer_mode,
                "latency_ms": rm.latency_ms,
                "prompt_tokens": rm.prompt_tokens,
                "completion_tokens": rm.completion_tokens,
                "total_tokens": rm.total_tokens,
                "estimated_cost": rm.estimated_cost,
                "tool_calls": (rm.meta_json or {}).get("tool_calls") or [],
                "citations": (rm.meta_json or {}).get("citations") or [],
                "citation_check": (rm.meta_json or {}).get("citation_check"),
                "refused": bool((rm.meta_json or {}).get("refused")),
                "refusal_reason": (rm.meta_json or {}).get("refusal_reason"),
                "created_at": rm.created_at,
            }
            for rm in matched_rag
        ],
    }

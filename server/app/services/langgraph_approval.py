"""LangGraph 1.x Human-in-the-Loop (HITL) approval workflow counterpart to RenoFlow's native DB state machine.

Demonstrates the exact same renovation intake -> standard lookup -> human approval gate -> materialize/reject
pipeline using LangGraph `StateGraph`, `MemorySaver` checkpointer, `interrupt()`, and `Command(resume=...)`,
enabling a reproducible apples-to-apples engineering comparison in `docs/LANGGRAPH_COMPARISON.md`.
"""
from __future__ import annotations

from typing import Any, Literal, TypedDict

from ..schemas import AnalysisResult
from .agent import calibrate_confidence, extract_project_facts
from .guardrails import sanitize_untrusted_context
from .rag import _lookup_standard_topics

try:
    from langgraph.checkpoint.memory import MemorySaver
    from langgraph.graph import END, START, StateGraph
    from langgraph.types import Command, interrupt

    LANGGRAPH_AVAILABLE = True
except ImportError:  # pragma: no cover - optional dependency
    MemorySaver = None  # type: ignore[assignment]
    END = "__end__"  # type: ignore[assignment]
    START = "__start__"  # type: ignore[assignment]
    StateGraph = None  # type: ignore[assignment]
    Command = None  # type: ignore[assignment]
    interrupt = None  # type: ignore[assignment]
    LANGGRAPH_AVAILABLE = False


class ApprovalGraphState(TypedDict, total=False):
    intake_id: str
    raw_text: str
    sanitized_text: str
    sanitized_categories: list[str]
    analysis: dict[str, Any]
    matched_standards: list[dict[str, Any]]
    decision: Literal["approve", "reject"]
    reviewer: str
    review_note: str
    status: Literal["draft", "approved", "rejected"]
    materialized_tasks: list[dict[str, Any]]
    materialized_changes: list[dict[str, Any]]
    audit_log: list[dict[str, Any]]


def _extract_facts_node(state: ApprovalGraphState) -> dict[str, Any]:
    raw_text = state["raw_text"]
    safe_text, removed_cats = sanitize_untrusted_context(raw_text)
    raw = extract_project_facts(safe_text)
    validated = calibrate_confidence(AnalysisResult.model_validate(raw), safe_text)
    audit = list(state.get("audit_log") or [])
    audit.append({
        "step": "extract_facts",
        "confidence": validated.confidence,
        "sanitized_categories": removed_cats,
    })
    return {
        "sanitized_text": safe_text,
        "sanitized_categories": removed_cats,
        "analysis": validated.model_dump(),
        "status": "draft",
        "audit_log": audit,
    }


def _tool_lookup_node(state: ApprovalGraphState) -> dict[str, Any]:
    text = state.get("sanitized_text") or state["raw_text"]
    matched: list[dict[str, Any]] = []
    seen_topics: set[str] = set()
    for kw in ("防水", "岩板", "定制柜", "水电", "瓷砖", "吊顶", "木门", "拆改"):
        if kw in text:
            for item in _lookup_standard_topics(kw):
                t = item["trade"]
                if t not in seen_topics:
                    seen_topics.add(t)
                    matched.append(item)
    audit = list(state.get("audit_log") or [])
    audit.append({"step": "tool_lookup", "matched_standards": [m["trade"] for m in matched]})
    return {"matched_standards": matched, "audit_log": audit}


def _human_approval_gate_node(state: ApprovalGraphState) -> dict[str, Any]:
    """Pause execution via LangGraph interrupt() and await human reviewer decision."""
    review_payload = {
        "intake_id": state["intake_id"],
        "summary": state["analysis"].get("summary"),
        "confidence": state["analysis"].get("confidence"),
        "tasks_count": len(state["analysis"].get("tasks") or []),
        "changes_count": len(state["analysis"].get("changes") or []),
        "matched_standards": [s["trade"] for s in (state.get("matched_standards") or [])],
    }
    human_response = interrupt(review_payload)
    decision: Literal["approve", "reject"] = (
        "approve" if str((human_response or {}).get("decision", "")).lower() == "approve" else "reject"
    )
    reviewer = str((human_response or {}).get("reviewer") or "unknown")
    note = str((human_response or {}).get("note") or "")
    analysis = dict(state["analysis"])
    if isinstance((human_response or {}).get("edited_summary"), str) and human_response["edited_summary"].strip():
        analysis["summary"] = human_response["edited_summary"].strip()
    audit = list(state.get("audit_log") or [])
    audit.append({"step": "human_approval_gate", "decision": decision, "reviewer": reviewer, "note": note})
    return {
        "analysis": analysis,
        "decision": decision,
        "reviewer": reviewer,
        "review_note": note,
        "audit_log": audit,
    }


def _route_after_approval(state: ApprovalGraphState) -> Literal["materialize_work", "reject_and_archive"]:
    return "materialize_work" if state.get("decision") == "approve" else "reject_and_archive"


def _materialize_work_node(state: ApprovalGraphState) -> dict[str, Any]:
    analysis = state["analysis"]
    tasks = [
        {
            "title": t["title"],
            "owner_role": t.get("owner_role") or "设计师",
            "status": "todo",
        }
        for t in (analysis.get("tasks") or [])
    ]
    changes = [
        {
            "title": c["title"],
            "description": c.get("description") or c["title"],
            "impact": c.get("impact") or "费用和工期影响待双方核对",
            "status": "awaiting_customer",
        }
        for c in (analysis.get("changes") or [])
    ]
    audit = list(state.get("audit_log") or [])
    audit.append({
        "step": "materialize_work",
        "tasks_created": len(tasks),
        "changes_awaiting_customer": len(changes),
    })
    return {
        "status": "approved",
        "materialized_tasks": tasks,
        "materialized_changes": changes,
        "audit_log": audit,
    }


def _reject_and_archive_node(state: ApprovalGraphState) -> dict[str, Any]:
    audit = list(state.get("audit_log") or [])
    audit.append({
        "step": "reject_and_archive",
        "reviewer": state.get("reviewer"),
        "note": state.get("review_note") or "",
        "tasks_created": 0,
        "changes_awaiting_customer": 0,
    })
    return {
        "status": "rejected",
        "materialized_tasks": [],
        "materialized_changes": [],
        "audit_log": audit,
    }


def build_approval_graph(checkpointer: Any = None):
    """Compile the LangGraph HITL approval workflow with a checkpointer (default MemorySaver)."""
    if not LANGGRAPH_AVAILABLE:
        raise RuntimeError("langgraph 未安装；请先执行 pip install -r server/requirements-langgraph.txt")
    graph = StateGraph(ApprovalGraphState)
    graph.add_node("extract_facts", _extract_facts_node)
    graph.add_node("tool_lookup", _tool_lookup_node)
    graph.add_node("human_approval_gate", _human_approval_gate_node)
    graph.add_node("materialize_work", _materialize_work_node)
    graph.add_node("reject_and_archive", _reject_and_archive_node)

    graph.add_edge(START, "extract_facts")
    graph.add_edge("extract_facts", "tool_lookup")
    graph.add_edge("tool_lookup", "human_approval_gate")
    graph.add_conditional_edges(
        "human_approval_gate",
        _route_after_approval,
        {
            "materialize_work": "materialize_work",
            "reject_and_archive": "reject_and_archive",
        },
    )
    graph.add_edge("materialize_work", END)
    graph.add_edge("reject_and_archive", END)
    return graph.compile(checkpointer=checkpointer or MemorySaver())


def start_approval_run(graph: Any, *, thread_id: str, intake_id: str, raw_text: str) -> dict[str, Any]:
    """Run until the human_approval_gate interrupt and return the paused snapshot + interrupt payload."""
    config = {"configurable": {"thread_id": thread_id}}
    result = graph.invoke({"intake_id": intake_id, "raw_text": raw_text}, config=config)
    snapshot = graph.get_state(config)
    interrupts = [item.value for item in (result.get("__interrupt__") or [])]
    return {
        "thread_id": thread_id,
        "interrupted": bool(interrupts),
        "interrupt_payload": interrupts[0] if interrupts else None,
        "next_nodes": tuple(snapshot.next),
        "state": dict(snapshot.values),
    }


def resume_approval_run(
    graph: Any,
    *,
    thread_id: str,
    decision: Literal["approve", "reject"],
    reviewer: str,
    note: str = "",
    edited_summary: str | None = None,
) -> dict[str, Any]:
    """Resume a paused thread with an explicit human approval or rejection decision."""
    if not LANGGRAPH_AVAILABLE:
        raise RuntimeError("langgraph 未安装")
    config = {"configurable": {"thread_id": thread_id}}
    payload: dict[str, Any] = {"decision": decision, "reviewer": reviewer, "note": note}
    if edited_summary:
        payload["edited_summary"] = edited_summary
    final_state = graph.invoke(Command(resume=payload), config=config)
    snapshot = graph.get_state(config)
    return {
        "thread_id": thread_id,
        "next_nodes": tuple(snapshot.next),
        "state": dict(final_state),
    }

#!/usr/bin/env python3
"""Reproducible benchmark: RenoFlow Native DB State Machine vs LangGraph 1.x HITL StateGraph.

Usage:
    cd server && PYTHONPATH=. .venv/bin/python ../scripts/compare_langgraph_vs_native.py --runs 50
"""
from __future__ import annotations

import argparse
import json
import statistics
import sys
import tempfile
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SERVER_DIR = ROOT / "server"
if str(SERVER_DIR) not in sys.path:
    sys.path.insert(0, str(SERVER_DIR))

from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app import models as m
from app.db import Base
from app.schemas import AnalysisResult
from app.security import CurrentUser
from app.services.agent import calibrate_confidence, extract_project_facts
from app.services.guardrails import sanitize_untrusted_context
from app.services.langgraph_approval import (
    LANGGRAPH_AVAILABLE,
    build_approval_graph,
    resume_approval_run,
    start_approval_run,
)
from app.services.rag import _lookup_standard_topics
from app.workflow import materialize

CASES = [
    {
        "id": "case-approve-waterproof-slate",
        "text": (
            "南山海岸城 95 平米全屋翻新，预算 26 万，风格现代简约。"
            "卫生间防水重做并闭水验收，厨房台面由石英石改成岩板，可能影响工期 5 天。"
        ),
        "decision": "approve",
    },
    {
        "id": "case-reject-incomplete",
        "text": "客户初步咨询 80 平米北欧风格，预算 15 万，全屋定制柜体计划更换门板但尺寸未确认。",
        "decision": "reject",
    },
]


def _percentile(values: list[float], pct: int) -> float:
    if not values:
        return 0.0
    s = sorted(values)
    idx = min(len(s) - 1, max(0, int((len(s) * pct + 99) // 100) - 1))
    return round(s[idx], 3)


def bench_native(runs: int) -> dict:
    with tempfile.TemporaryDirectory(prefix="renoflow-bench-") as tmp:
        eng = create_engine(f"sqlite:///{tmp}/bench.db", connect_args={"check_same_thread": False})
        Base.metadata.create_all(eng)
        Session = sessionmaker(bind=eng, autoflush=False, autocommit=False)
        with Session() as db:
            org = m.Organization(id="bench-org", name="Bench Org")
            staff = m.User(organization_id="bench-org", name="Bench Staff", role="company_admin")
            cust = m.User(organization_id="bench-org", name="Bench Customer", role="customer")
            db.add_all([org, staff, cust])
            db.flush()
            lead = m.Lead(organization_id="bench-org", customer_user_id=cust.id, customer_name=cust.name)
            db.add(lead)
            db.flush()
            proj = m.Project(organization_id="bench-org", lead_id=lead.id, name="Bench Project")
            db.add(proj)
            db.commit()
            cu = CurrentUser(staff.id, staff.organization_id, staff.name, staff.role)

            stage1_ms: list[float] = []
            stage2_ms: list[float] = []
            total_ms: list[float] = []

            for i in range(runs):
                case = CASES[i % len(CASES)]
                t0 = time.perf_counter()
                safe_text, _ = sanitize_untrusted_context(case["text"])
                raw = extract_project_facts(safe_text)
                validated = calibrate_confidence(AnalysisResult.model_validate(raw), safe_text)
                for kw in ("防水", "岩板", "定制柜", "水电", "瓷砖", "吊顶", "木门", "拆改"):
                    if kw in safe_text:
                        _lookup_standard_topics(kw)
                intake = m.Intake(
                    organization_id="bench-org",
                    lead_id=lead.id,
                    project_id=proj.id,
                    text=case["text"],
                    status="analyzed",
                )
                db.add(intake)
                db.flush()
                run = m.AnalysisRun(
                    organization_id="bench-org",
                    intake_id=intake.id,
                    project_id=proj.id,
                    provider="benchmark",
                    status="completed",
                    result_json=validated.model_dump(),
                    meta_json={"case": case["id"]},
                )
                db.add(run)
                db.commit()
                t1 = time.perf_counter()

                if case["decision"] == "approve":
                    run.status = "approved"
                    run.approved_by = staff.id
                    run.approved_at = m.now()
                    materialize(db, run)
                    db.commit()
                else:
                    run.status = "needs_review"
                    db.commit()
                t2 = time.perf_counter()

                stage1_ms.append((t1 - t0) * 1000)
                stage2_ms.append((t2 - t1) * 1000)
                total_ms.append((t2 - t0) * 1000)

        eng.dispose()
    return {
        "approach": "native_db_state_machine",
        "runs": runs,
        "durable_across_restart": True,
        "stage1_extract_pause_ms": {
            "avg": round(statistics.mean(stage1_ms), 3),
            "p50": round(statistics.median(stage1_ms), 3),
            "p95": _percentile(stage1_ms, 95),
        },
        "stage2_resume_commit_ms": {
            "avg": round(statistics.mean(stage2_ms), 3),
            "p50": round(statistics.median(stage2_ms), 3),
            "p95": _percentile(stage2_ms, 95),
        },
        "total_end_to_end_ms": {
            "avg": round(statistics.mean(total_ms), 3),
            "p50": round(statistics.median(total_ms), 3),
            "p95": _percentile(total_ms, 95),
        },
    }


def bench_langgraph(runs: int) -> dict:
    if not LANGGRAPH_AVAILABLE:
        raise RuntimeError("langgraph not installed; install server/requirements-langgraph.txt first")
    graph = build_approval_graph()
    stage1_ms: list[float] = []
    stage2_ms: list[float] = []
    total_ms: list[float] = []
    checkpoint_bytes: list[int] = []

    for i in range(runs):
        case = CASES[i % len(CASES)]
        tid = f"bench-thread-{i}"
        t0 = time.perf_counter()
        paused = start_approval_run(graph, thread_id=tid, intake_id=f"intake-{i}", raw_text=case["text"])
        assert paused["interrupted"] is True
        t1 = time.perf_counter()
        resumed = resume_approval_run(
            graph,
            thread_id=tid,
            decision=case["decision"],
            reviewer="Bench Reviewer",
            note="benchmark decision",
        )
        assert resumed["next_nodes"] == ()
        t2 = time.perf_counter()

        stage1_ms.append((t1 - t0) * 1000)
        stage2_ms.append((t2 - t1) * 1000)
        total_ms.append((t2 - t0) * 1000)
        checkpoint_bytes.append(len(json.dumps(resumed["state"], ensure_ascii=False).encode("utf-8")))

    return {
        "approach": "langgraph_stategraph_memorysaver",
        "runs": runs,
        "durable_across_restart": False,
        "avg_checkpoint_state_bytes": round(statistics.mean(checkpoint_bytes)),
        "stage1_extract_interrupt_ms": {
            "avg": round(statistics.mean(stage1_ms), 3),
            "p50": round(statistics.median(stage1_ms), 3),
            "p95": _percentile(stage1_ms, 95),
        },
        "stage2_resume_command_ms": {
            "avg": round(statistics.mean(stage2_ms), 3),
            "p50": round(statistics.median(stage2_ms), 3),
            "p95": _percentile(stage2_ms, 95),
        },
        "total_end_to_end_ms": {
            "avg": round(statistics.mean(total_ms), 3),
            "p50": round(statistics.median(total_ms), 3),
            "p95": _percentile(total_ms, 95),
        },
    }


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--runs", type=int, default=50)
    args = parser.parse_args()

    native = bench_native(args.runs)
    lg = bench_langgraph(args.runs)
    report = {
        "runs": args.runs,
        "native": native,
        "langgraph": lg,
        "overhead_ratio_total_p50": round(
            lg["total_end_to_end_ms"]["p50"] / max(native["total_end_to_end_ms"]["p50"], 0.001), 2
        ),
    }
    print(json.dumps(report, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()

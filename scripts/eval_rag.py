#!/usr/bin/env python3
"""Compare RAG retrieval modes (BM25, Vector, Hybrid RRF, Hybrid RRF + Rerank) on Recall@K and MRR.

Supports overall metrics plus grouped breakdown by `query_type` (backward-compatible with unlabeled cases),
and optional PostgreSQL + pgvector `EXPLAIN (ANALYZE, BUFFERS)` capture.
"""
from __future__ import annotations

import argparse
from collections import OrderedDict
import json
import os
from pathlib import Path
import statistics
import sys
import tempfile
import time

REPO_ROOT = Path(__file__).resolve().parents[1]
SERVER_DIR = REPO_ROOT / "server"
sys.path.insert(0, str(SERVER_DIR))

QUERY_TYPE_LABELS = {
    "exact_term": "精确术语规范查询 (`exact_term`)",
    "colloquial_semantic": "口语化语义痛点查询 (`colloquial_semantic`)",
    "unlabeled": "未分类查询 (`unlabeled`)",
}


def match_hit(hit: dict, case: dict) -> bool:
    doc_ok = case["expected_doc"] in (hit.get("document_title") or "")
    content = hit.get("content") or ""
    kw_ok = any(kw in content for kw in case["expected_keywords"])
    return doc_ok and kw_ok


def _p95(values: list[float]) -> float:
    if not values:
        return 0.0
    ordered = sorted(values)
    idx = max(0, min(len(ordered) - 1, int(len(ordered) * 0.95) - 1))
    return round(ordered[idx], 2)


def summarize_records(records: list[dict]) -> dict:
    n = len(records)
    if n == 0:
        return {
            "count": 0,
            "recall@1": 0.0,
            "recall@3": 0.0,
            "recall@5": 0.0,
            "mrr@5": 0.0,
            "avg_ms": 0.0,
            "p95_ms": 0.0,
        }
    r1 = sum(1 for r in records if r["rank"] is not None and r["rank"] <= 1)
    r3 = sum(1 for r in records if r["rank"] is not None and r["rank"] <= 3)
    r5 = sum(1 for r in records if r["rank"] is not None and r["rank"] <= 5)
    rr_sum = sum((1.0 / r["rank"]) if r["rank"] is not None else 0.0 for r in records)
    latencies = [r["latency_ms"] for r in records]
    return {
        "count": n,
        "recall@1": round(r1 / n, 4),
        "recall@3": round(r3 / n, 4),
        "recall@5": round(r5 / n, 4),
        "mrr@5": round(rr_sum / n, 4),
        "avg_ms": round(statistics.mean(latencies), 2),
        "p95_ms": _p95(latencies),
    }


def render_table(rows: list[tuple[str, dict]]) -> list[str]:
    lines = [
        "| 策略 | Recall@1 | Recall@3 | Recall@5 | MRR@5 | 平均耗时 (ms) | P95 耗时 (ms) |",
        "| --- | ---: | ---: | ---: | ---: | ---: | ---: |",
    ]
    for label, stats in rows:
        lines.append(
            f"| `{label}` | {stats['recall@1']:.1%} | {stats['recall@3']:.1%} | {stats['recall@5']:.1%} | "
            f"{stats['mrr@5']:.3f} | {stats['avg_ms']:.2f} | {stats['p95_ms']:.2f} |"
        )
    return lines


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cases", default=str(REPO_ROOT / "examples/eval/rag_cases.jsonl"))
    parser.add_argument("--database-url", default="", help="Optional PostgreSQL/SQLite URL; defaults to temp SQLite")
    parser.add_argument("--embedding-provider", choices=["hash", "openai"], default="hash")
    parser.add_argument("--embedding-base-url", default="")
    parser.add_argument("--embedding-model", default="text-embedding-bge-m3")
    parser.add_argument("--embedding-dim", type=int, default=1024)
    parser.add_argument("--rerank-url", default=os.environ.get("AI_RERANK_URL", ""))
    parser.add_argument("--rerank-model", default=os.environ.get("AI_RERANK_MODEL", ""))
    parser.add_argument("--rerank-api-key", default=os.environ.get("AI_RERANK_API_KEY", ""))
    parser.add_argument("--output-md", default="")
    parser.add_argument("--explain", action="store_true", help="Run EXPLAIN (ANALYZE, BUFFERS) on pgvector query")
    parser.add_argument("--verbose-misses", action="store_true", help="Print non-Rank-1 cases for diagnostics")
    args = parser.parse_args()

    tmp_dir = None
    db_url = args.database_url
    if not db_url:
        tmp_dir = tempfile.TemporaryDirectory(prefix="renoflow-rag-eval-")
        db_url = f"sqlite:///{tmp_dir.name}/rag_eval.db"

    os.environ["DATABASE_URL"] = db_url
    os.environ["AI_EMBEDDING_PROVIDER"] = args.embedding_provider
    if args.embedding_base_url:
        os.environ["AI_EMBEDDING_BASE_URL"] = args.embedding_base_url
    os.environ["AI_EMBEDDING_MODEL"] = args.embedding_model
    os.environ["AI_EMBEDDING_DIM"] = str(args.embedding_dim)
    os.environ["AI_PROVIDER"] = "openai"
    os.environ["APP_ENV"] = "development"

    from sqlalchemy import delete, func, select, text as sql_text

    from app import models as m
    from app.config import settings
    from app.db import Base, SessionLocal, engine, ensure_compat_schema, has_pgvector
    from app.security import CurrentUser
    from app.services.rag import _vec_literal, embed_texts, retrieve_chunks, seed_builtin_kb

    rerank_url = (args.rerank_url or "").strip()
    rerank_model = (args.rerank_model or "").strip()
    rerank_api_key = (args.rerank_api_key or "").strip()

    Base.metadata.create_all(engine)
    ensure_compat_schema()

    cases = [json.loads(line) for line in Path(args.cases).read_text(encoding="utf-8").splitlines() if line.strip()]
    has_query_types = any(bool(c.get("query_type")) for c in cases)
    ordered_types: list[str] = []
    if has_query_types:
        seen_types: OrderedDict[str, int] = OrderedDict()
        for c in cases:
            qt = str(c.get("query_type") or "unlabeled")
            seen_types[qt] = seen_types.get(qt, 0) + 1
        ordered_types = list(seen_types.keys())

    org_id = "eval-rag-org"
    explain_lines: list[str] = []
    explain_hnsw_lines: list[str] = []
    with SessionLocal() as db:
        # Reset only the dedicated eval org so repeated runs always re-embed cleanly with the chosen model/dim.
        db.execute(delete(m.KnowledgeChunk).where(m.KnowledgeChunk.organization_id == org_id))
        db.execute(delete(m.KnowledgeDocument).where(m.KnowledgeDocument.organization_id == org_id))
        db.execute(delete(m.User).where(m.User.organization_id == org_id))
        db.flush()

        if not db.get(m.Organization, org_id):
            db.add(m.Organization(id=org_id, name="RAG Eval Org"))
            db.flush()
        user_row = m.User(organization_id=org_id, name="评测员", role="company_admin")
        db.add(user_row)
        db.flush()
        docs = seed_builtin_kb(db, org_id)
        db.commit()
        chunk_count = int(
            db.scalar(
                select(func.count(m.KnowledgeChunk.id)).where(m.KnowledgeChunk.organization_id == org_id)
            ) or 0
        )
        user = CurrentUser(user_row.id, org_id, user_row.name, user_row.role)

        configs: list[tuple[str, str, bool, bool]] = [
            ("bm25_only", "bm25", False, False),
            ("vector_only", "vector", False, False),
            ("hybrid_rrf", "hybrid", False, False),
            ("hybrid_rrf_rerank", "hybrid", True, False),
        ]
        if rerank_url:
            configs.append(("hybrid_rrf_rerank_external", "hybrid", True, True))

        per_config_records: dict[str, list[dict]] = {}
        observed_rerank_backends: dict[str, str] = {}
        for label, mode, use_rerank, use_external_rerank in configs:
            if use_external_rerank:
                settings.ai_rerank_url = rerank_url
                settings.ai_rerank_model = rerank_model or "BAAI/bge-reranker-v2-m3"
                settings.ai_rerank_api_key = rerank_api_key
            else:
                settings.ai_rerank_url = ""
            records: list[dict] = []
            for case in cases:
                t0 = time.perf_counter()
                res = retrieve_chunks(db, user, case["query"], top_k=5, mode=mode, use_rerank=use_rerank)
                latency_ms = round((time.perf_counter() - t0) * 1000, 2)
                if res.get("rerank_backend"):
                    observed_rerank_backends[label] = str(res["rerank_backend"])
                hits = res["hits"]
                first_rank = None
                for rank, hit in enumerate(hits, 1):
                    if match_hit(hit, case):
                        first_rank = rank
                        break
                records.append({
                    "id": case.get("id", ""),
                    "query": case["query"],
                    "query_type": str(case.get("query_type") or "unlabeled"),
                    "expected_doc": case["expected_doc"],
                    "rank": first_rank,
                    "latency_ms": latency_ms,
                    "top3": [
                        f"{h['document_title']}#{h.get('section') or ''}(b={h['bm25_score']:.2f},v={h['vector_score']:.3f},r={h['rerank_score']:.3f})"
                        for h in hits[:3]
                    ],
                })
            per_config_records[label] = records

        if args.explain and has_pgvector():
            import re
            db.execute(sql_text("ANALYZE knowledge_chunks"))
            sample_q = cases[0]["query"] if cases else "卫生间防水闭水试验"
            q_vecs, _ = embed_texts([sample_q])
            allowed_ids = [d.id for d in docs]
            params = {"qvec": _vec_literal(q_vecs[0]), "org_id": org_id, "doc_ids": allowed_ids, "lim": 20}
            plan_sql = sql_text(
                "EXPLAIN (ANALYZE, BUFFERS) "
                "SELECT id, 1 - (embedding <=> CAST(:qvec AS vector)) AS sim "
                "FROM knowledge_chunks "
                "WHERE organization_id = :org_id AND document_id = ANY(:doc_ids) AND embedding IS NOT NULL "
                "ORDER BY embedding <=> CAST(:qvec AS vector) "
                "LIMIT :lim"
            )
            _compact = lambda s: re.sub(r"\[[-0-9.,e]+\]", f"[<{args.embedding_dim}-dim-vector>]", str(s))
            explain_lines = [_compact(r[0]) for r in db.execute(plan_sql, params).all()]
            # Also verify HNSW index usability when planner seqscan/bitmapscan/sort are disabled
            db.execute(sql_text("SET LOCAL enable_seqscan = off"))
            db.execute(sql_text("SET LOCAL enable_bitmapscan = off"))
            db.execute(sql_text("SET LOCAL enable_sort = off"))
            explain_hnsw_lines = [_compact(r[0]) for r in db.execute(plan_sql, params).all()]
            db.commit()

    backend = "postgresql+pgvector" if has_pgvector() else ("postgresql" if db_url.startswith("postgresql") else "sqlite")
    type_summary = ""
    if has_query_types:
        counts = {qt: sum(1 for c in cases if str(c.get("query_type") or "unlabeled") == qt) for qt in ordered_types}
        type_summary = "（" + " / ".join(f"`{qt}` {cnt} 条" for qt, cnt in counts.items()) + "）"

    embed_label = args.embedding_model if args.embedding_provider == "openai" else f"hash-{args.embedding_dim}"
    rerank_note = (
        f"  External Rerank：`{observed_rerank_backends.get('hybrid_rrf_rerank_external', rerank_model or 'rerank')}`"
        if rerank_url
        else ""
    )
    lines = [
        f"# RAG 检索对比评测（{time.strftime('%Y-%m-%d %H:%M:%S')}）",
        "",
        f"- 后端：`{backend}`  Embedding：`{args.embedding_provider}` (`{embed_label}`, dim={args.embedding_dim}){rerank_note}",
        f"- 语料：内置家装知识库 **{len(docs)}** 篇 / **{chunk_count}** 切片（`examples/kb/`）  查询用例：**{len(cases)}** 条{type_summary}（`examples/eval/rag_cases.jsonl`）",
        "",
        "## 总体指标",
        "",
    ]
    overall_rows = [(label, summarize_records(per_config_records[label])) for label, _, _, _ in configs]
    lines.extend(render_table(overall_rows))

    if has_query_types:
        lines.extend(["", "## 分 Query 类型对比", ""])
        for qt in ordered_types:
            qt_count = sum(1 for c in cases if str(c.get("query_type") or "unlabeled") == qt)
            heading = QUERY_TYPE_LABELS.get(qt, f"`{qt}`")
            lines.append(f"### {heading}（{qt_count} 条）")
            lines.append("")
            sub_rows = [
                (label, summarize_records([r for r in per_config_records[label] if r["query_type"] == qt]))
                for label, _, _, _ in configs
            ]
            lines.extend(render_table(sub_rows))
            lines.append("")

    if explain_lines:
        lines.extend([
            "## PostgreSQL + pgvector EXPLAIN (ANALYZE, BUFFERS)",
            "",
            "### 默认优化器计划",
            "```text",
            *explain_lines,
            "```",
            "",
            "### HNSW 索引可用性验证（`enable_seqscan = off`）",
            "```text",
            *explain_hnsw_lines,
            "```",
        ])

    report = "\n".join(lines).rstrip() + "\n"
    print(report)

    if args.verbose_misses:
        print("=== NON-RANK-1 DIAGNOSTICS ===", file=sys.stderr)
        for label, _, _, _ in configs:
            misses = [r for r in per_config_records[label] if r["rank"] != 1]
            print(f"\n[{label}] non-R@1 count={len(misses)}/{len(cases)}", file=sys.stderr)
            for r in misses:
                print(
                    f"  - {r['id']} ({r['query_type']}) rank={r['rank']} expected={r['expected_doc']} | top3={r['top3']}",
                    file=sys.stderr,
                )

    if args.output_md:
        Path(args.output_md).parent.mkdir(parents=True, exist_ok=True)
        Path(args.output_md).write_text(report, encoding="utf-8")
    if tmp_dir is not None:
        tmp_dir.cleanup()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

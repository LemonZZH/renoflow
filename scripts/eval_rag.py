#!/usr/bin/env python3
"""Compare RAG retrieval modes (BM25, Vector, Hybrid RRF, Hybrid RRF + Rerank) on Recall@K and MRR."""
from __future__ import annotations

import argparse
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


def match_hit(hit: dict, case: dict) -> bool:
    doc_ok = case["expected_doc"] in (hit.get("document_title") or "")
    content = hit.get("content") or ""
    kw_ok = any(kw in content for kw in case["expected_keywords"])
    return doc_ok and kw_ok


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cases", default=str(REPO_ROOT / "examples/eval/rag_cases.jsonl"))
    parser.add_argument("--database-url", default="", help="Optional PostgreSQL/SQLite URL; defaults to temp SQLite")
    parser.add_argument("--embedding-provider", choices=["hash", "openai"], default="hash")
    parser.add_argument("--embedding-base-url", default="")
    parser.add_argument("--embedding-model", default="text-embedding-nomic-embed-text-v1.5")
    parser.add_argument("--embedding-dim", type=int, default=768)
    parser.add_argument("--output-md", default="")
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

    from app import models as m
    from app.db import Base, SessionLocal, engine, ensure_compat_schema, has_pgvector
    from app.security import CurrentUser
    from app.services.rag import retrieve_chunks, seed_builtin_kb

    Base.metadata.create_all(engine)
    ensure_compat_schema()

    cases = [json.loads(line) for line in Path(args.cases).read_text(encoding="utf-8").splitlines() if line.strip()]
    org_id = "eval-rag-org"
    with SessionLocal() as db:
        if not db.get(m.Organization, org_id):
            db.add(m.Organization(id=org_id, name="RAG Eval Org"))
            db.flush()
        user_row = m.User(organization_id=org_id, name="评测员", role="company_admin")
        db.add(user_row)
        db.flush()
        docs = seed_builtin_kb(db, org_id)
        db.commit()
        user = CurrentUser(user_row.id, org_id, user_row.name, user_row.role)

        configs = [
            ("bm25_only", "bm25", False),
            ("vector_only", "vector", False),
            ("hybrid_rrf", "hybrid", False),
            ("hybrid_rrf_rerank", "hybrid", True),
        ]

        summary_rows = []
        for label, mode, use_rerank in configs:
            r1 = r3 = r5 = 0
            rr_list = []
            latencies = []
            for case in cases:
                t0 = time.perf_counter()
                res = retrieve_chunks(db, user, case["query"], top_k=5, mode=mode, use_rerank=use_rerank)
                latencies.append(round((time.perf_counter() - t0) * 1000, 2))
                hits = res["hits"]
                first_rank = None
                for rank, hit in enumerate(hits, 1):
                    if match_hit(hit, case):
                        first_rank = rank
                        break
                if first_rank is not None:
                    if first_rank <= 1:
                        r1 += 1
                    if first_rank <= 3:
                        r3 += 1
                    if first_rank <= 5:
                        r5 += 1
                    rr_list.append(1.0 / first_rank)
                else:
                    rr_list.append(0.0)
            n = len(cases)
            summary_rows.append({
                "config": label,
                "recall@1": round(r1 / n, 4),
                "recall@3": round(r3 / n, 4),
                "recall@5": round(r5 / n, 4),
                "mrr@5": round(sum(rr_list) / n, 4),
                "avg_ms": round(statistics.mean(latencies), 2),
                "p95_ms": round(sorted(latencies)[max(0, int(len(latencies) * 0.95) - 1)], 2),
            })

    backend = "postgresql+pgvector" if has_pgvector() else ("postgresql" if db_url.startswith("postgresql") else "sqlite")
    lines = [
        f"# RAG 检索对比评测（{time.strftime('%Y-%m-%d %H:%M:%S')}）",
        "",
        f"- 后端：`{backend}`  Embedding：`{args.embedding_provider}` (`{args.embedding_model}`, dim={args.embedding_dim})",
        f"- 语料：内置家装知识库 {len(docs)} 篇（`examples/kb/`）  查询用例：**{len(cases)}** 条（`examples/eval/rag_cases.jsonl`）",
        "",
        "| 策略 | Recall@1 | Recall@3 | Recall@5 | MRR@5 | 平均耗时 (ms) | P95 耗时 (ms) |",
        "| --- | ---: | ---: | ---: | ---: | ---: | ---: |",
    ]
    for row in summary_rows:
        lines.append(
            f"| `{row['config']}` | {row['recall@1']:.1%} | {row['recall@3']:.1%} | {row['recall@5']:.1%} | "
            f"{row['mrr@5']:.3f} | {row['avg_ms']:.2f} | {row['p95_ms']:.2f} |"
        )
    report = "\n".join(lines) + "\n"
    print(report)
    if args.output_md:
        Path(args.output_md).parent.mkdir(parents=True, exist_ok=True)
        Path(args.output_md).write_text(report, encoding="utf-8")
    if tmp_dir is not None:
        tmp_dir.cleanup()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

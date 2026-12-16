#!/usr/bin/env python3
"""Real async HTTP concurrency load benchmark against an isolated RenoFlow FastAPI/uvicorn instance.

Starts a temporary single-worker uvicorn server (DEMO_MODE=true, isolated SQLite DB,
builtin 18-doc KB seeded, sample project created) and runs sustained concurrent load
tests via httpx.AsyncClient across 4 production-critical endpoints at c=10, c=30, c=50.

Usage:
    cd server && PYTHONPATH=. .venv/bin/python ../scripts/bench_concurrency.py
"""
from __future__ import annotations

import argparse
import asyncio
from collections import Counter
from dataclasses import asdict, dataclass
from datetime import datetime
import json
import math
import os
from pathlib import Path
import platform
import socket
import subprocess
import sys
import tempfile
import time
from typing import Any

import httpx

REPO_ROOT = Path(__file__).resolve().parent.parent
SERVER_DIR = REPO_ROOT / "server"

SAMPLE_QUERIES: tuple[str, ...] = (
    "主卫防水闭水试验需要做多少小时，墙面刷多高？",
    "厨房强弱电交叉间距要求和 4 平方专线怎么配？",
    "定制衣柜和岩板台面复尺在哪个工序之后安排？",
    "瓷砖铺贴空鼓率验收标准是多少？",
    "全屋油漆腻子施工和环保竣工验收注意什么？",
    "水电质保期和隐蔽工程售后怎么约定？",
)

DEFAULT_PLAN: dict[int, int] = {10: 100, 30: 150, 50: 250}


@dataclass
class BenchMetrics:
    endpoint: str
    method: str
    concurrency: int
    total_requests: int
    success_count: int
    error_count: int
    success_rate_pct: float
    elapsed_s: float
    qps: float
    avg_ms: float
    p50_ms: float
    p95_ms: float
    p99_ms: float
    min_ms: float
    max_ms: float
    error_breakdown: dict[str, int]


def _pick_free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.bind(("127.0.0.1", 0))
        return int(sock.getsockname()[1])


def _percentile(sorted_vals: list[float], pct: float) -> float:
    if not sorted_vals:
        return 0.0
    if len(sorted_vals) == 1:
        return sorted_vals[0]
    rank = (pct / 100.0) * (len(sorted_vals) - 1)
    lo = int(math.floor(rank))
    hi = int(math.ceil(rank))
    if lo == hi:
        return sorted_vals[lo]
    frac = rank - lo
    return sorted_vals[lo] + (sorted_vals[hi] - sorted_vals[lo]) * frac


async def _wait_for_health(
    base_url: str,
    proc: subprocess.Popen[bytes],
    log_path: Path,
    timeout_s: float = 20.0,
) -> dict[str, Any]:
    deadline = time.monotonic() + timeout_s
    async with httpx.AsyncClient(base_url=base_url, timeout=5.0, trust_env=False) as client:
        while time.monotonic() < deadline:
            if proc.poll() is not None:
                log_tail = log_path.read_text(encoding="utf-8", errors="replace")[-2000:]
                raise RuntimeError(f"uvicorn exited early (code={proc.returncode}):\n{log_tail}")
            try:
                resp = await client.get("/healthz")
                if resp.status_code == 200:
                    return resp.json()
            except httpx.HTTPError:
                pass
            await asyncio.sleep(0.2)
    log_tail = log_path.read_text(encoding="utf-8", errors="replace")[-2000:]
    raise RuntimeError(f"uvicorn backend at {base_url} did not become healthy within {timeout_s}s:\n{log_tail}")


async def _bootstrap_fixture(base_url: str) -> dict[str, Any]:
    async with httpx.AsyncClient(base_url=base_url, timeout=30.0, trust_env=False) as client:
        login_res = await client.post(
            "/api/v1/auth/demo-login",
            json={"name": "压测项目经理", "role": "company_admin"},
        )
        login_res.raise_for_status()
        login_data = login_res.json()
        token = login_data["access_token"]
        headers = {"Authorization": f"Bearer {token}"}

        seed_res = await client.post("/api/v1/knowledge/seed", headers=headers)
        seed_res.raise_for_status()
        seeded_docs = seed_res.json()
        total_chunks = sum(int(d.get("chunk_count") or 0) for d in seeded_docs)

        intake_res = await client.post(
            "/api/v1/intakes",
            headers=headers,
            json={
                "customer_name": "业主陈女士",
                "text": "108平米原木奶油风全屋装修，预算28万，关注主卫48小时闭水防水和厨房岩板台面。",
                "processing_consent": True,
            },
        )
        intake_res.raise_for_status()
        lead_id = intake_res.json()["lead_id"]

        proj_res = await client.post(
            f"/api/v1/leads/{lead_id}/convert-project",
            headers=headers,
            json={"name": "云栖府 108㎡ 全屋精装", "address": "云栖府 3 栋 1202"},
        )
        proj_res.raise_for_status()
        project_id = proj_res.json()["id"]

        chg_res = await client.post(
            f"/api/v1/projects/{project_id}/change-requests",
            headers=headers,
            json={
                "title": "厨房台面升级为进口岩板",
                "description": "石英石升级为 12mm 岩板台面并加装止水沿",
                "impact": "预计增加 4800 元，工期顺延 3 天",
            },
        )
        chg_res.raise_for_status()

        # Warmup & functional sanity check across all 4 benchmark endpoints
        h_resp = await client.get("/healthz")
        assert h_resp.status_code == 200 and h_resp.json().get("status") == "ok"

        sp_resp = await client.get(f"/api/v1/projects/{project_id}/spatial-plan", headers=headers)
        assert sp_resp.status_code == 200, sp_resp.text
        sp_json = sp_resp.json()
        assert len(sp_json["rooms"]) == 6 and sp_json["summary"]["estimated_budget_yuan"] > 0

        kb_resp = await client.post(
            "/api/v1/knowledge/query",
            headers=headers,
            json={
                "query": SAMPLE_QUERIES[0],
                "top_k": 5,
                "mode": "hybrid",
                "use_rerank": True,
                "generate_answer": False,
                "save_history": False,
            },
        )
        assert kb_resp.status_code == 200, kb_resp.text
        assert len(kb_resp.json().get("hits") or []) > 0

        mcp_resp = await client.post(
            "/api/v1/mcp",
            headers=headers,
            json={
                "jsonrpc": "2.0",
                "id": 1,
                "method": "tools/call",
                "params": {
                    "name": "search_knowledge_base",
                    "arguments": {"query": SAMPLE_QUERIES[0], "top_k": 4, "mode": "hybrid"},
                },
            },
        )
        assert mcp_resp.status_code == 200, mcp_resp.text
        mcp_body = mcp_resp.json()
        assert mcp_body.get("result", {}).get("structuredContent", {}).get("ok") is True

        return {
            "sandbox_id": login_data["sandbox_id"],
            "headers": headers,
            "project_id": project_id,
            "seeded_doc_count": len(seeded_docs),
            "seeded_chunk_count": total_chunks,
        }


async def _run_endpoint_bench(
    base_url: str,
    *,
    label: str,
    method: str,
    path: str,
    headers: dict[str, str] | None,
    payload_factory,
    response_validator,
    concurrency: int,
    total_requests: int,
) -> BenchMetrics:
    latencies_ms: list[float] = []
    errors: Counter[str] = Counter()
    success_count = 0

    limits = httpx.Limits(
        max_connections=max(100, concurrency + 16),
        max_keepalive_connections=max(64, concurrency),
    )
    queue: asyncio.Queue[int] = asyncio.Queue()
    for idx in range(total_requests):
        queue.put_nowait(idx)

    async with httpx.AsyncClient(base_url=base_url, limits=limits, timeout=30.0, trust_env=False) as client:
        async def worker() -> None:
            nonlocal success_count
            while True:
                try:
                    req_idx = queue.get_nowait()
                except asyncio.QueueEmpty:
                    return
                t0 = time.perf_counter()
                try:
                    if method == "GET":
                        resp = await client.get(path, headers=headers)
                    else:
                        resp = await client.post(path, headers=headers, json=payload_factory(req_idx))
                    dt_ms = (time.perf_counter() - t0) * 1000.0
                    latencies_ms.append(dt_ms)
                    if resp.status_code == 200 and response_validator(resp):
                        success_count += 1
                    else:
                        errors[f"http_{resp.status_code}"] += 1
                except Exception as exc:
                    dt_ms = (time.perf_counter() - t0) * 1000.0
                    latencies_ms.append(dt_ms)
                    errors[type(exc).__name__] += 1
                finally:
                    queue.task_done()

        wall_start = time.perf_counter()
        tasks = [asyncio.create_task(worker()) for _ in range(concurrency)]
        await asyncio.gather(*tasks)
        elapsed_s = max(1e-6, time.perf_counter() - wall_start)

    sorted_lat = sorted(latencies_ms)
    err_count = total_requests - success_count
    avg_ms = sum(sorted_lat) / len(sorted_lat) if sorted_lat else 0.0
    return BenchMetrics(
        endpoint=label,
        method=method,
        concurrency=concurrency,
        total_requests=total_requests,
        success_count=success_count,
        error_count=err_count,
        success_rate_pct=round((success_count / total_requests) * 100.0, 2) if total_requests else 0.0,
        elapsed_s=round(elapsed_s, 3),
        qps=round(total_requests / elapsed_s, 2),
        avg_ms=round(avg_ms, 2),
        p50_ms=round(_percentile(sorted_lat, 50.0), 2),
        p95_ms=round(_percentile(sorted_lat, 95.0), 2),
        p99_ms=round(_percentile(sorted_lat, 99.0), 2),
        min_ms=round(sorted_lat[0], 2) if sorted_lat else 0.0,
        max_ms=round(sorted_lat[-1], 2) if sorted_lat else 0.0,
        error_breakdown=dict(errors),
    )


async def run_benchmark(plan: dict[int, int]) -> dict[str, Any]:
    port = _pick_free_port()
    base_url = f"http://127.0.0.1:{port}"
    with tempfile.TemporaryDirectory(prefix="renoflow-bench-") as tmp_dir:
        tmp_path = Path(tmp_dir)
        db_path = tmp_path / "bench.db"
        upload_dir = tmp_path / "uploads"
        log_path = tmp_path / "uvicorn.log"

        env = {
            **os.environ,
            "PYTHONPATH": str(SERVER_DIR),
            "APP_ENV": "development",
            "DEMO_MODE": "true",
            "DATABASE_URL": f"sqlite:///{db_path}",
            "UPLOAD_DIR": str(upload_dir),
            "AI_PROVIDER": "openai",
            "AI_EMBEDDING_PROVIDER": "hash",
            "AI_EMBEDDING_DIM": "1024",
            "DEMO_RATE_LIMIT_PER_MINUTE": "0",
        }

        with log_path.open("wb") as log_fh:
            proc = subprocess.Popen(
                [
                    sys.executable,
                    "-m",
                    "uvicorn",
                    "app.main:app",
                    "--host",
                    "127.0.0.1",
                    "--port",
                    str(port),
                    "--workers",
                    "1",
                    "--log-level",
                    "warning",
                    "--no-access-log",
                ],
                cwd=str(SERVER_DIR),
                env=env,
                stdout=log_fh,
                stderr=subprocess.STDOUT,
            )
            try:
                health = await _wait_for_health(base_url, proc, log_path)
                fixture = await _bootstrap_fixture(base_url)
                headers = fixture["headers"]
                project_id = fixture["project_id"]

                scenarios = [
                    {
                        "label": "GET /healthz",
                        "method": "GET",
                        "path": "/healthz",
                        "headers": None,
                        "payload_factory": lambda _i: None,
                        "response_validator": lambda r: r.json().get("status") == "ok",
                    },
                    {
                        "label": "GET /api/v1/projects/{id}/spatial-plan",
                        "method": "GET",
                        "path": f"/api/v1/projects/{project_id}/spatial-plan",
                        "headers": headers,
                        "payload_factory": lambda _i: None,
                        "response_validator": lambda r: len(r.json().get("rooms") or []) == 6,
                    },
                    {
                        "label": "POST /api/v1/knowledge/query",
                        "method": "POST",
                        "path": "/api/v1/knowledge/query",
                        "headers": headers,
                        "payload_factory": lambda i: {
                            "query": SAMPLE_QUERIES[i % len(SAMPLE_QUERIES)],
                            "top_k": 5,
                            "mode": "hybrid",
                            "use_rerank": True,
                            "generate_answer": False,
                            "save_history": False,
                        },
                        "response_validator": lambda r: len(r.json().get("hits") or []) > 0,
                    },
                    {
                        "label": "POST /api/v1/mcp (search_knowledge_base)",
                        "method": "POST",
                        "path": "/api/v1/mcp",
                        "headers": headers,
                        "payload_factory": lambda i: {
                            "jsonrpc": "2.0",
                            "id": i + 1,
                            "method": "tools/call",
                            "params": {
                                "name": "search_knowledge_base",
                                "arguments": {
                                    "query": SAMPLE_QUERIES[i % len(SAMPLE_QUERIES)],
                                    "top_k": 4,
                                    "mode": "hybrid",
                                },
                            },
                        },
                        "response_validator": lambda r: (
                            r.json().get("result", {}).get("structuredContent", {}).get("ok") is True
                        ),
                    },
                ]

                results: list[BenchMetrics] = []
                for sc in scenarios:
                    for conc, n_req in plan.items():
                        m_res = await _run_endpoint_bench(
                            base_url,
                            label=sc["label"],
                            method=sc["method"],
                            path=sc["path"],
                            headers=sc["headers"],
                            payload_factory=sc["payload_factory"],
                            response_validator=sc["response_validator"],
                            concurrency=conc,
                            total_requests=n_req,
                        )
                        results.append(m_res)

                return {
                    "timestamp": datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
                    "environment": {
                        "os": f"{platform.system()} {platform.release()} ({platform.machine()})",
                        "python": platform.python_version(),
                        "cpu_count": os.cpu_count(),
                        "uvicorn_workers": 1,
                        "db_backend": health.get("db_backend", "sqlite"),
                        "embedding_provider": health.get("embedding_provider", "hash"),
                        "seeded_docs": fixture["seeded_doc_count"],
                        "seeded_chunks": fixture["seeded_chunk_count"],
                    },
                    "results": [asdict(r) for r in results],
                }
            finally:
                proc.terminate()
                try:
                    proc.wait(timeout=5)
                except subprocess.TimeoutExpired:
                    proc.kill()
                    proc.wait(timeout=5)


def _print_table(report: dict[str, Any]) -> None:
    env = report["environment"]
    print(
        f"\nRenoFlow Concurrency Benchmark ({report['timestamp']})\n"
        f"Env: {env['os']} | Python {env['python']} | CPUs={env['cpu_count']} | "
        f"uvicorn workers={env['uvicorn_workers']} | DB={env['db_backend']} | "
        f"KB={env['seeded_docs']} docs / {env['seeded_chunks']} chunks\n"
    )
    header = (
        f"{'Endpoint':<42} {'c':>3} {'Reqs':>5} {'OK%':>7} {'QPS':>8} "
        f"{'Avg':>7} {'P50':>7} {'P95':>7} {'P99':>7} {'Err':>4}"
    )
    print(header)
    print("-" * len(header))
    for r in report["results"]:
        print(
            f"{r['endpoint']:<42} {r['concurrency']:>3} {r['total_requests']:>5} "
            f"{r['success_rate_pct']:>6.2f}% {r['qps']:>8.2f} "
            f"{r['avg_ms']:>7.2f} {r['p50_ms']:>7.2f} {r['p95_ms']:>7.2f} {r['p99_ms']:>7.2f} "
            f"{r['error_count']:>4}"
        )
        if r["error_breakdown"]:
            print(f"    errors: {r['error_breakdown']}")


def main() -> int:
    parser = argparse.ArgumentParser(description="RenoFlow async concurrency load benchmark")
    parser.add_argument("--json-out", type=Path, default=None, help="Optional JSON output file path")
    args = parser.parse_args()

    report = asyncio.run(run_benchmark(DEFAULT_PLAN))
    _print_table(report)
    if args.json_out is not None:
        args.json_out.parent.mkdir(parents=True, exist_ok=True)
        args.json_out.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
        print(f"\nSaved raw JSON metrics to {args.json_out}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

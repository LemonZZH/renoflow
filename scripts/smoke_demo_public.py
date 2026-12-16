#!/usr/bin/env python3
"""Public DEMO_MODE 4-point smoke test over HTTP/HTTPS.

Checks:
1. GET /healthz liveness and DEMO_MODE status.
2. POST /api/v1/auth/demo-login sandbox creation, customer<->staff switching in the
   same sandbox, rejection of joining formal ``default`` org (403), and cross-sandbox
   isolation (404 from another fresh sandbox).
3. SSE streaming response headers (``Content-Type: text/event-stream`` and echoed
   ``X-Trace-Id``) plus valid SSE event framing.
4. Knowledge base query with citations + ``/api/v1/observability/summary`` and
   ``/api/v1/observability/traces/{id}`` verification.

Use ``--skip-ai`` when running locally without a live LLM API key.
"""

from __future__ import annotations

import argparse
import json
import ssl
import sys
from typing import Any
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen
from uuid import uuid4

USER_AGENT = "RenoFlow-Public-Smoke/1.0"


def _ssl_context(insecure: bool) -> ssl.SSLContext | None:
    if not insecure:
        return None
    ctx = ssl.create_default_context()
    ctx.check_hostname = False
    ctx.verify_mode = ssl.CERT_NONE
    return ctx


def _http_json(
    url: str,
    *,
    method: str | None = None,
    token: str = "",
    body: Any = None,
    headers: dict[str, str] | None = None,
    expected: int = 200,
    timeout: float = 30.0,
    ssl_ctx: ssl.SSLContext | None = None,
) -> tuple[Any, dict[str, str]]:
    req_headers: dict[str, str] = {"User-Agent": USER_AGENT}
    if body is not None:
        req_headers["Content-Type"] = "application/json"
    if token:
        req_headers["Authorization"] = f"Bearer {token}"
    if headers:
        req_headers.update(headers)

    data = json.dumps(body, ensure_ascii=False).encode("utf-8") if body is not None else None
    req = Request(url, data=data, method=method or ("POST" if body is not None else "GET"), headers=req_headers)
    try:
        with urlopen(req, timeout=timeout, context=ssl_ctx) as resp:
            resp_headers = {k.lower(): v for k, v in resp.headers.items()}
            raw = resp.read()
            if resp.status != expected:
                raise AssertionError(f"{url}: expected HTTP {expected}, got {resp.status}: {raw.decode('utf-8', 'replace')}")
            payload = json.loads(raw.decode("utf-8")) if raw else None
            return payload, resp_headers
    except HTTPError as err:
        resp_headers = {k.lower(): v for k, v in err.headers.items()} if err.headers else {}
        err_body = err.read().decode("utf-8", "replace")
        if err.code == expected:
            try:
                return (json.loads(err_body) if err_body else None), resp_headers
            except json.JSONDecodeError:
                return err_body, resp_headers
        raise AssertionError(f"{url}: expected HTTP {expected}, got {err.code}: {err_body}") from err


def _http_sse(
    url: str,
    *,
    token: str,
    body: Any,
    trace_id: str,
    timeout: float = 90.0,
    ssl_ctx: ssl.SSLContext | None = None,
) -> tuple[dict[str, str], list[tuple[str, Any]]]:
    req_headers = {
        "User-Agent": USER_AGENT,
        "Content-Type": "application/json",
        "Accept": "text/event-stream",
        "Authorization": f"Bearer {token}",
        "X-Trace-Id": trace_id,
    }
    data = json.dumps(body, ensure_ascii=False).encode("utf-8")
    req = Request(url, data=data, method="POST", headers=req_headers)
    events: list[tuple[str, Any]] = []
    try:
        with urlopen(req, timeout=timeout, context=ssl_ctx) as resp:
            if resp.status != 200:
                raise AssertionError(f"{url}: expected HTTP 200 for SSE, got {resp.status}")
            resp_headers = {k.lower(): v for k, v in resp.headers.items()}
            event_name = "message"
            data_lines: list[str] = []
            for raw_line in resp:
                line = raw_line.decode("utf-8", "replace").rstrip("\r\n")
                if line == "":
                    if data_lines:
                        raw_data = "\n".join(data_lines)
                        try:
                            parsed: Any = json.loads(raw_data)
                        except json.JSONDecodeError:
                            parsed = raw_data
                        events.append((event_name, parsed))
                        if event_name == "done":
                            break
                        event_name = "message"
                        data_lines = []
                    continue
                if line.startswith(":"):
                    continue
                if line.startswith("event:"):
                    event_name = line[len("event:") :].strip() or "message"
                elif line.startswith("data:"):
                    data_lines.append(line[len("data:") :].removeprefix(" "))
            if data_lines:
                raw_data = "\n".join(data_lines)
                try:
                    parsed = json.loads(raw_data)
                except json.JSONDecodeError:
                    parsed = raw_data
                events.append((event_name, parsed))
            return resp_headers, events
    except HTTPError as err:
        err_body = err.read().decode("utf-8", "replace")
        raise AssertionError(f"{url}: SSE HTTP {err.code}: {err_body}") from err


def run_smoke(base_url: str, *, skip_ai: bool = False, timeout: float = 90.0, insecure: bool = False) -> dict[str, Any]:
    base = base_url.rstrip("/")
    api = base + "/api/v1"
    ssl_ctx = _ssl_context(insecure)

    # ------------------------------------------------------------------
    # 1. GET /healthz liveness & DEMO_MODE check
    # ------------------------------------------------------------------
    health_trace = f"smoke-health-{uuid4().hex[:8]}"
    health, health_headers = _http_json(
        base + "/healthz",
        headers={"X-Trace-Id": health_trace},
        timeout=min(timeout, 15.0),
        ssl_ctx=ssl_ctx,
    )
    assert isinstance(health, dict) and health.get("status") == "ok", f"/healthz unhealthy: {health}"
    assert health.get("demo_mode") is True, f"Expected demo_mode=True, got: {health}"
    assert health.get("staff_auth") == "demo", f"Expected staff_auth='demo', got: {health}"
    assert health_headers.get("x-trace-id") == health_trace, (
        f"/healthz X-Trace-Id mismatch: expected {health_trace!r}, got {health_headers.get('x-trace-id')!r}"
    )
    print(
        f"[1/4] PASS /healthz (db={health.get('db_backend')}, provider={health.get('provider')}, "
        f"model={health.get('model')}, demo_mode=True)",
        file=sys.stderr,
    )

    # ------------------------------------------------------------------
    # 2. Sandbox creation, customer<->staff switch & cross-sandbox isolation
    # ------------------------------------------------------------------
    cust_login, _ = _http_json(
        api + "/auth/demo-login",
        body={"name": "冒烟客户", "role": "customer"},
        timeout=min(timeout, 20.0),
        ssl_ctx=ssl_ctx,
    )
    sandbox_id = cust_login["sandbox_id"]
    customer_token = cust_login["access_token"]
    assert sandbox_id.startswith("demo-"), f"Unexpected sandbox_id: {sandbox_id!r}"
    assert cust_login["user"]["organization_id"] == sandbox_id

    # Switch to company_admin inside the same sandbox
    staff_login, _ = _http_json(
        api + "/auth/demo-login",
        body={"name": "冒烟主管", "role": "company_admin", "sandbox_id": sandbox_id},
        timeout=min(timeout, 20.0),
        ssl_ctx=ssl_ctx,
    )
    staff_token = staff_login["access_token"]
    assert staff_login["sandbox_id"] == sandbox_id
    assert staff_login["user"]["organization_id"] == sandbox_id
    assert staff_login["user"]["role"] == "company_admin"

    # Reject attempting to join the formal default organization
    _http_json(
        api + "/auth/demo-login",
        body={"name": "越权探测", "role": "company_admin", "sandbox_id": "default"},
        expected=403,
        timeout=min(timeout, 20.0),
        ssl_ctx=ssl_ctx,
    )

    # Customer creates an intake -> lead in sandbox A
    intake, _ = _http_json(
        api + "/intakes",
        token=customer_token,
        body={
            "request_id": f"public-smoke-{uuid4().hex[:10]}",
            "customer_name": "公网冒烟业主",
            "text": "89平米两居室旧房翻新，重点改造卫生间防水和厨房收纳动线，预算16万。",
            "processing_consent": True,
            "marketing_consent": False,
        },
        expected=201,
        timeout=min(timeout, 20.0),
        ssl_ctx=ssl_ctx,
    )
    intake_id = intake["id"]
    lead_id = intake["lead_id"]
    assert intake_id and lead_id, f"Intake missing id/lead_id: {intake}"

    # Same-sandbox staff can read the lead
    lead_detail, _ = _http_json(
        f"{api}/leads/{lead_id}",
        token=staff_token,
        timeout=min(timeout, 20.0),
        ssl_ctx=ssl_ctx,
    )
    assert lead_detail["lead"]["id"] == lead_id

    # Another fresh sandbox B CANNOT access sandbox A's lead (must return 404)
    other_login, _ = _http_json(
        api + "/auth/demo-login",
        body={"name": "隔离验证访客", "role": "company_admin"},
        timeout=min(timeout, 20.0),
        ssl_ctx=ssl_ctx,
    )
    other_sandbox_id = other_login["sandbox_id"]
    assert other_sandbox_id != sandbox_id
    _http_json(
        f"{api}/leads/{lead_id}",
        token=other_login["access_token"],
        expected=404,
        timeout=min(timeout, 20.0),
        ssl_ctx=ssl_ctx,
    )
    print(
        f"[2/4] PASS sandbox isolation (sandbox={sandbox_id}, other={other_sandbox_id}, cross-access=404)",
        file=sys.stderr,
    )

    # Seed built-in KB in sandbox A so KB retrieval & citations have real documents
    seeded_docs, _ = _http_json(
        api + "/knowledge/seed",
        token=staff_token,
        body={},
        timeout=max(timeout, 30.0),
        ssl_ctx=ssl_ctx,
    )
    assert isinstance(seeded_docs, list) and len(seeded_docs) > 0, f"KB seed returned empty: {seeded_docs}"

    # ------------------------------------------------------------------
    # 3. SSE streaming headers (Content-Type: text/event-stream, X-Trace-Id)
    # ------------------------------------------------------------------
    sse_trace_id = f"smoke-sse-{uuid4().hex[:8]}"
    if skip_ai:
        sse_endpoint = "/api/v1/knowledge/query/stream"
        sse_headers, sse_events = _http_sse(
            api + "/knowledge/query/stream",
            token=staff_token,
            body={
                "query": "卫生间防水需要刷多高，闭水试验多久？",
                "top_k": 3,
                "mode": "bm25",
                "use_rerank": True,
                "generate_answer": False,
                "use_tools": False,
                "save_history": True,
            },
            trace_id=sse_trace_id,
            timeout=timeout,
            ssl_ctx=ssl_ctx,
        )
    else:
        sse_endpoint = f"/api/v1/intakes/{intake_id}/analyze/stream"
        sse_headers, sse_events = _http_sse(
            f"{api}/intakes/{intake_id}/analyze/stream",
            token=customer_token,
            body={},
            trace_id=sse_trace_id,
            timeout=timeout,
            ssl_ctx=ssl_ctx,
        )

    content_type = sse_headers.get("content-type", "")
    assert "text/event-stream" in content_type.lower(), f"Expected text/event-stream, got Content-Type={content_type!r}"
    assert sse_headers.get("x-trace-id") == sse_trace_id, (
        f"SSE X-Trace-Id mismatch: expected {sse_trace_id!r}, got {sse_headers.get('x-trace-id')!r}"
    )
    event_names = [name for name, _ in sse_events]
    assert "result" in event_names and "done" in event_names, f"Incomplete SSE stream events: {event_names}"
    result_events = [payload for name, payload in sse_events if name == "result"]
    sse_result = result_events[-1]
    if not skip_ai:
        assert isinstance(sse_result, dict) and sse_result.get("status") == "completed", (
            f"AI stream analysis did not complete: {sse_result}"
        )
    else:
        assert isinstance(sse_result, dict) and sse_result.get("citations"), (
            f"KB stream result missing citations: {sse_result}"
        )
    print(
        f"[3/4] PASS SSE stream ({sse_endpoint}, Content-Type={content_type}, X-Trace-Id={sse_trace_id}, "
        f"events={len(sse_events)})",
        file=sys.stderr,
    )

    # ------------------------------------------------------------------
    # 4. Knowledge query (with citations) + observability summary & trace lookup
    # ------------------------------------------------------------------
    rag_trace_id = f"smoke-rag-{uuid4().hex[:8]}"
    rag_res, rag_headers = _http_json(
        api + "/knowledge/query",
        token=staff_token,
        headers={"X-Trace-Id": rag_trace_id},
        body={
            "query": "卫生间淋浴区防水刷多高，闭水试验需要做多久？",
            "top_k": 5,
            "mode": "bm25" if skip_ai else "hybrid",
            "use_rerank": True,
            "generate_answer": not skip_ai,
            "use_tools": False,
            "save_history": True,
        },
        timeout=timeout,
        ssl_ctx=ssl_ctx,
    )
    assert rag_headers.get("x-trace-id") == rag_trace_id, (
        f"RAG X-Trace-Id mismatch: expected {rag_trace_id!r}, got {rag_headers.get('x-trace-id')!r}"
    )
    hits = rag_res.get("hits") or []
    citations = rag_res.get("citations") or []
    answer = str(rag_res.get("answer") or "").strip()
    assert hits, f"Expected KB hits, got: {rag_res}"
    assert citations, f"Expected KB citations, got: {rag_res}"
    assert answer, f"Expected non-empty KB answer, got: {rag_res}"
    assert any(c.get("citation") and c["citation"] in answer for c in citations), (
        f"Answer does not contain any citation marker from {citations}: {answer!r}"
    )

    summary, _ = _http_json(
        api + "/observability/summary?days=7",
        token=staff_token,
        timeout=min(timeout, 20.0),
        ssl_ctx=ssl_ctx,
    )
    assert summary.get("total_runs", 0) >= 1, f"Observability summary has no runs: {summary}"
    assert summary.get("rag_chat_runs_count", 0) >= 1, f"Observability summary missing rag_chat runs: {summary}"
    if not skip_ai:
        assert summary.get("analysis_runs_count", 0) >= 1, f"Observability summary missing analysis runs: {summary}"

    rag_trace_detail, _ = _http_json(
        f"{api}/observability/traces/{rag_trace_id}",
        token=staff_token,
        timeout=min(timeout, 20.0),
        ssl_ctx=ssl_ctx,
    )
    assert rag_trace_detail.get("trace_id") == rag_trace_id
    assert rag_trace_detail.get("rag_messages"), f"Trace {rag_trace_id} missing rag_messages: {rag_trace_detail}"

    if not skip_ai:
        sse_trace_detail, _ = _http_json(
            f"{api}/observability/traces/{sse_trace_id}",
            token=staff_token,
            timeout=min(timeout, 20.0),
            ssl_ctx=ssl_ctx,
        )
        assert sse_trace_detail.get("trace_id") == sse_trace_id
        assert sse_trace_detail.get("analyses"), f"Trace {sse_trace_id} missing analyses: {sse_trace_detail}"

    print(
        f"[4/4] PASS KB citations & observability (citations={len(citations)}, "
        f"total_runs={summary['total_runs']}, rag_trace={rag_trace_id})",
        file=sys.stderr,
    )

    return {
        "result": "PASS",
        "base_url": base,
        "skip_ai": skip_ai,
        "db_backend": health.get("db_backend"),
        "sandbox_id": sandbox_id,
        "other_sandbox_id": other_sandbox_id,
        "seeded_kb_docs": len(seeded_docs),
        "sse_endpoint": sse_endpoint,
        "sse_trace_id": sse_trace_id,
        "rag_trace_id": rag_trace_id,
        "citations_count": len(citations),
        "observability_total_runs": summary["total_runs"],
    }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Run 4-point public DEMO_MODE smoke test.")
    parser.add_argument(
        "--base-url",
        default="http://127.0.0.1:4188",
        help="Public or local base URL (e.g. https://renoflow.example.com).",
    )
    parser.add_argument(
        "--skip-ai",
        action="store_true",
        help="Skip live LLM calls (verifies SSE + KB citations + traces without an AI API key).",
    )
    parser.add_argument("--timeout", type=float, default=90.0, help="HTTP request timeout in seconds (default: 90).")
    parser.add_argument("--insecure", action="store_true", help="Disable TLS certificate verification for local testing.")
    args = parser.parse_args(argv)

    try:
        report = run_smoke(args.base_url, skip_ai=args.skip_ai, timeout=args.timeout, insecure=args.insecure)
    except (AssertionError, URLError, KeyError, ValueError, OSError) as exc:
        print(json.dumps({"result": "FAIL", "base_url": args.base_url, "error": str(exc)}, ensure_ascii=False), file=sys.stderr)
        return 1

    print(json.dumps(report, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

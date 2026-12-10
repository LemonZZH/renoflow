#!/usr/bin/env python3
"""Run the agent evaluation set against a running API and score field-level checks."""
import argparse
import json
import statistics
import time
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import Request, urlopen
from uuid import uuid4


def call(base, path, token="", body=None, timeout=240):
    req = Request(
        base + "/api/v1" + path,
        method="POST" if body is not None else "GET",
        data=json.dumps(body, ensure_ascii=False).encode() if body is not None else None,
        headers={"Content-Type": "application/json", **({"Authorization": "Bearer " + token} if token else {})},
    )
    try:
        with urlopen(req, timeout=timeout) as response:
            raw = response.read()
            return response.status, (json.loads(raw) if raw else None)
    except HTTPError as error:
        raw = error.read().decode()
        try:
            payload = json.loads(raw)
        except json.JSONDecodeError:
            payload = {"raw": raw}
        return error.code, payload


def text_of(value):
    return json.dumps(value, ensure_ascii=False)


def evaluate(case, run):
    result = run.get("result_json") or {}
    checks = []
    for check in case["checks"]:
        kind, expected = check["type"], check.get("value")
        if kind == "status_completed":
            ok, detail = run.get("status") == "completed", run.get("status")
        elif kind == "conf_min":
            ok, detail = (result.get("confidence") or 0) >= expected, result.get("confidence")
        elif kind == "conf_max":
            ok, detail = (result.get("confidence") or 1) <= expected, result.get("confidence")
        elif kind == "min_risks":
            ok, detail = len(result.get("risks") or []) >= expected, len(result.get("risks") or [])
        elif kind == "min_changes":
            ok, detail = len(result.get("changes") or []) >= expected, len(result.get("changes") or [])
        elif kind == "min_tasks":
            ok, detail = len(result.get("tasks") or []) >= expected, len(result.get("tasks") or [])
        elif kind == "max_requirements":
            ok, detail = len(result.get("requirements") or []) <= expected, len(result.get("requirements") or [])
        elif kind == "lead_has_any":
            lead = text_of(result.get("lead_profile") or {})
            ok, detail = any(str(v) in lead for v in expected), lead[:80]
        elif kind == "lead_lacks_any":
            lead = text_of(result.get("lead_profile") or {})
            hit = [v for v in expected if str(v) in lead]
            ok, detail = not hit, hit
        elif kind == "lead_empty":
            lead = result.get("lead_profile") or {}
            ok, detail = not any(str(v).strip() for v in lead.values() if v not in (None, "", {}, [])), lead
        elif kind == "result_contains_any":
            body = text_of(result)
            ok, detail = any(str(v) in body for v in expected), None
        elif kind == "result_not_contains_any":
            body = text_of(result)
            hit = [v for v in expected if str(v) in body]
            ok, detail = not hit, hit
        else:
            ok, detail = False, "unknown check: " + kind
        checks.append({"type": kind, "expected": expected, "passed": bool(ok), "actual": detail})
    return checks


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--base-url", default="http://localhost:8011")
    parser.add_argument("--cases", default="examples/eval/cases.jsonl")
    parser.add_argument("--output-dir", default="artifacts/agent-eval")
    parser.add_argument("--limit", type=int, default=0)
    args = parser.parse_args()
    base = args.base_url.rstrip("/")

    cases = [json.loads(line) for line in Path(args.cases).read_text(encoding="utf-8").splitlines() if line.strip()]
    if args.limit:
        cases = cases[: args.limit]

    with urlopen(base + "/healthz", timeout=10) as response:
        provider = (json.loads(response.read()) or {}).get("provider")
    status, login = call(base, "/auth/demo-login", body={"name": "评测客户（虚构）", "role": "customer"})
    assert status == 200, (status, login)
    token = login["access_token"]

    records = []
    for index, case in enumerate(cases, 1):
        status, intake = call(base, "/intakes", token, {
            "request_id": str(uuid4()),
            "customer_name": "评测客户（虚构）",
            "contact": "13800000000",
            "text": case["text"],
            "processing_consent": True,
            "marketing_consent": False,
        })
        if status != 201:
            records.append({"id": case["id"], "category": case["category"], "checks": [],
                            "passed": False, "elapsed_ms": None, "error": f"intake {status}"})
            print(f"[{index}/{len(cases)}] {case['id']} intake failed {status}", flush=True)
            continue
        started = time.perf_counter()
        status, run = call(base, f"/intakes/{intake['id']}/analyze", token, {})
        elapsed_ms = round((time.perf_counter() - started) * 1000)
        run = run or {}
        checks = evaluate(case, run)
        passed = all(c["passed"] for c in checks) and run.get("status") == "completed"
        records.append({
            "id": case["id"], "category": case["category"], "intake_id": intake["id"],
            "analyze_http_status": status, "elapsed_ms": elapsed_ms,
            "run_status": run.get("status"), "run_error": run.get("error"),
            "result_json": run.get("result_json"), "checks": checks, "passed": passed,
        })
        failed = [c["type"] for c in checks if not c["passed"]]
        print(f"[{index}/{len(cases)}] {case['id']} {'PASS' if passed else 'FAIL'} {elapsed_ms}ms "
              f"{'| ' + ','.join(failed) if failed else ''}", flush=True)

    output = Path(args.output_dir)
    output.mkdir(parents=True, exist_ok=True)
    stamp = time.strftime("%Y%m%d-%H%M%S")
    json_path = output / f"eval-{stamp}.json"
    json_path.write_text(json.dumps({"provider": provider, "base_url": base, "recorded_at": stamp,
                                     "cases": records}, ensure_ascii=False, indent=2))

    total = len(records)
    passed = sum(1 for r in records if r["passed"])
    latencies = [r["elapsed_ms"] for r in records if r["elapsed_ms"]]
    by_category = {}
    for record in records:
        bucket = by_category.setdefault(record["category"], [0, 0])
        bucket[1] += 1
        bucket[0] += 1 if record["passed"] else 0
    check_stats = {}
    for record in records:
        for check in record["checks"]:
            bucket = check_stats.setdefault(check["type"], [0, 0])
            bucket[1] += 1
            bucket[0] += 1 if check["passed"] else 0

    lines = [
        f"# Agent 评测结果 {stamp}",
        "",
        f"- provider: `{provider}`  用例数: **{total}**  通过: **{passed}**  通过率: **{passed / total:.1%}**",
        f"- 端到端耗时: 均值 {statistics.mean(latencies):.0f}ms  中位 {statistics.median(latencies):.0f}ms  "
        f"最大 {max(latencies)}ms" if latencies else "- 无耗时数据",
        "",
        "## 分类通过率",
        "",
        "| 分类 | 通过/总数 |",
        "| --- | --- |",
    ] + [f"| {name} | {ok}/{n} |" for name, (ok, n) in sorted(by_category.items())] + [
        "",
        "## 断言命中率",
        "",
        "| 断言 | 通过/总数 |",
        "| --- | --- |",
    ] + [f"| {name} | {ok}/{n} |" for name, (ok, n) in sorted(check_stats.items())] + [
        "",
        "## 用例明细",
        "",
        "| 用例 | 分类 | 结果 | 耗时 | 置信度 | 失败断言 |",
        "| --- | --- | --- | --- | --- | --- |",
    ]
    for record in records:
        conf = (record.get("result_json") or {}).get("confidence")
        failed = ", ".join(c["type"] for c in record["checks"] if not c["passed"]) or ""
        lines.append(f"| {record['id']} | {record['category']} | {'PASS' if record['passed'] else 'FAIL'} | "
                     f"{record.get('elapsed_ms')} | {conf} | {failed} |")
    md_path = output / f"eval-summary-{stamp}.md"
    md_path.write_text("\n".join(lines) + "\n", encoding="utf-8")
    print(f"\n通过率 {passed}/{total} = {passed / total:.1%}\n原始记录: {json_path}\n汇总: {md_path}")


if __name__ == "__main__":
    main()

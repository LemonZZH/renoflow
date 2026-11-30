#!/usr/bin/env python3
"""Run a small set of real customer intakes against a running API and record evidence."""
import argparse
import json
import time
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import Request, urlopen
from uuid import uuid4

CASES = [
    {
        "id": "case-01-normal",
        "label": "正常需求：面积、预算、风格齐全",
        "text": "92平米三居室，现代简约风格，预算18万元。厨房增加收纳柜，客厅保留原有布局。已确认水电点位不改动，未确认的是定制柜的品牌。",
    },
    {
        "id": "case-02-missing",
        "label": "信息缺失：无面积、无预算",
        "text": "想把客厅和阳台打通，风格偏原木，其他还没想好，你看着给点建议。",
    },
    {
        "id": "case-03-changes",
        "label": "多条变更混在一段话里",
        "text": "原定厨房台面换成岩板，卫生间瓷砖改成浅灰，阳台柜换成立邦板，卧室门颜色调成奶白。",
    },
    {
        "id": "case-04-risk-long",
        "label": "长文本：含延期与超预算风险",
        "text": "项目已经开工两周。" + "现场测量发现原墙体有空鼓，需要铲除重做。" * 3
        + "定制柜厂家还没确认下单时间，可能影响工期。原预算35万元，目前主材报价已经超预算约4万元。"
        + "业主已确认拆改方案，未确认的是新增吊顶的费用分摊方式。",
    },
    {
        "id": "case-05-vague",
        "label": "极含糊输入",
        "text": "老房子翻新，看着弄吧。",
    },
]


def call(base, path, token="", body=None, timeout=180):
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


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--base-url", default="http://localhost:8011")
    parser.add_argument("--output-dir", default="artifacts/agent-evidence")
    args = parser.parse_args()
    base = args.base_url.rstrip("/")

    with urlopen(base + "/healthz", timeout=10) as response:
        health = json.loads(response.read())
    provider = (health or {}).get("provider")

    status, login = call(base, "/auth/mock-login", body={"name": "证据采集客户（虚构）", "role": "customer"})
    assert status == 200, (status, login)
    token = login["access_token"]

    records = []
    for case in CASES:
        status, intake = call(
            base,
            "/intakes",
            token,
            {
                "request_id": str(uuid4()),
                "customer_name": "证据采集客户（虚构）",
                "contact": "13800000000",
                "text": case["text"],
                "processing_consent": True,
                "marketing_consent": False,
            },
        )
        if status != 201:
            records.append({**case, "intake_status": status, "analyze_status": None, "error": intake})
            continue
        started = time.perf_counter()
        status, run = call(base, f"/intakes/{intake['id']}/analyze", token, {})
        elapsed_ms = round((time.perf_counter() - started) * 1000)
        records.append({
            **case,
            "intake_id": intake["id"],
            "analyze_http_status": status,
            "elapsed_ms": elapsed_ms,
            "run_status": (run or {}).get("status"),
            "run_error": (run or {}).get("error"),
            "result_json": (run or {}).get("result_json"),
        })

    output = Path(args.output_dir)
    output.mkdir(parents=True, exist_ok=True)
    stamp = time.strftime("%Y%m%d-%H%M%S")
    payload = {"provider": provider, "base_url": base, "recorded_at": stamp, "cases": records}
    json_path = output / f"run-{stamp}.json"
    json_path.write_text(json.dumps(payload, ensure_ascii=False, indent=2))

    rows = ["| 用例 | 状态 | 耗时(ms) | 置信度 | 风险数 | 变更数 | 备注 |", "| --- | --- | --- | --- | --- | --- | --- |"]
    for record in records:
        result = record.get("result_json") or {}
        rows.append(
            "| {id} {label} | {status} | {ms} | {conf} | {risks} | {changes} | {note} |".format(
                id=record["id"], label=record["label"], status=record.get("run_status"),
                ms=record.get("elapsed_ms"), conf=result.get("confidence"),
                risks=len(result.get("risks") or []), changes=len(result.get("changes") or []),
                note=(record.get("run_error") or "")[:40].replace("|", "/"),
            )
        )
    summary = "\n".join(rows) + f"\n\nprovider: {provider}\n原始记录: {json_path}\n"
    (output / f"summary-{stamp}.md").write_text(summary)
    print(summary)


if __name__ == "__main__":
    main()

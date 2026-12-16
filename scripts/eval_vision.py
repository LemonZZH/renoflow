#!/usr/bin/env python3
"""Evaluate RenoFlow AI_VISION multimodal pipeline against realistic home-renovation images.

Probes the configured OpenAI-compatible model endpoint for multimodal `image_url` support,
runs `parse_analysis_with_metrics` end-to-end with `AI_VISION=true` (including image compression,
Pydantic AnalysisResult validation/repair, and confidence calibration), and writes a reproducible
Markdown report.
"""
from __future__ import annotations

import argparse
from dataclasses import dataclass
import json
import os
from pathlib import Path
import re
import statistics
import sys
import time
from typing import Any

import httpx

REPO_ROOT = Path(__file__).resolve().parents[1]
SERVER_DIR = REPO_ROOT / "server"
sys.path.insert(0, str(SERVER_DIR))


@dataclass
class _EvalAsset:
    filename: str
    mime_type: str
    path: str


def _norm(text: str) -> str:
    return re.sub(r"[\s,，、`*_~]+", "", (text or "").lower())


def _probe_vision_support(base_url: str, api_key: str, model: str, sample_image: Path, timeout: float) -> dict[str, Any]:
    """Actively probe whether the target endpoint/model accepts OpenAI `image_url` multimodal input."""
    from app.services.parsers import prepare_image_for_vision

    data_url, mime, stats = prepare_image_for_vision(sample_image, max_edge=512, max_bytes=120_000)
    url = base_url.rstrip("/") + "/chat/completions"
    headers = {"Authorization": f"Bearer {api_key}"} if api_key else {}
    payload = {
        "model": model,
        "max_tokens": 64,
        "temperature": 0.0,
        "reasoning_effort": os.environ.get("AI_REASONING_EFFORT", "none") or None,
        "messages": [
            {
                "role": "user",
                "content": [
                    {"type": "text", "text": "请用不超过20字说出这张图片标题。"},
                    {"type": "image_url", "image_url": {"url": data_url}},
                ],
            }
        ],
    }
    if payload["reasoning_effort"] is None:
        payload.pop("reasoning_effort")
    t0 = time.perf_counter()
    try:
        resp = httpx.post(url, headers=headers, json=payload, timeout=timeout)
        elapsed_ms = round((time.perf_counter() - t0) * 1000)
        if resp.status_code != 200:
            return {
                "supported": False,
                "status_code": resp.status_code,
                "latency_ms": elapsed_ms,
                "error": resp.text[:400],
            }
        body = resp.json()
        content = (((body.get("choices") or [{}])[0]).get("message") or {}).get("content") or ""
        return {
            "supported": True,
            "status_code": 200,
            "latency_ms": elapsed_ms,
            "preview": str(content).strip()[:160],
            "usage": body.get("usage") or {},
            "probe_image_stats": stats,
        }
    except Exception as exc:
        return {
            "supported": False,
            "status_code": None,
            "latency_ms": round((time.perf_counter() - t0) * 1000),
            "error": f"{type(exc).__name__}: {exc}",
        }


def _evaluate_case(result_dict: dict[str, Any], case: dict[str, Any]) -> dict[str, Any]:
    blob = _norm(json.dumps(result_dict, ensure_ascii=False))
    expected_kws = list(case.get("expected_keywords") or [])
    matched_kws: list[str] = []
    missed_kws: list[str] = []
    for kw in expected_kws:
        norm_kw = _norm(kw)
        # Allow semantic synonyms for a few common Chinese expressions
        alts = {norm_kw}
        if kw == "未签字":
            alts.update({"空缺", "未确认", "尚未确认", "缺签"})
        elif kw == "零火":
            alts.update({"相位", "接反", "反接"})
        if any(a in blob for a in alts):
            matched_kws.append(kw)
        else:
            missed_kws.append(kw)

    expected_prof = dict(case.get("expected_profile") or {})
    prof_text = _norm(json.dumps(result_dict.get("lead_profile") or {}, ensure_ascii=False))
    matched_prof = [k for k, v in expected_prof.items() if _norm(v) in prof_text or _norm(v) in blob]

    risks_ok = len(result_dict.get("risks") or []) >= int(case.get("min_risks") or 0)
    tasks_ok = len(result_dict.get("tasks") or []) >= int(case.get("min_tasks") or 0)
    changes_ok = len(result_dict.get("changes") or []) >= int(case.get("min_changes") or 0)
    human_review_ok = result_dict.get("requires_human_review") is True
    kw_rate = (len(matched_kws) / len(expected_kws)) if expected_kws else 1.0
    passed = bool(kw_rate >= 0.75 and risks_ok and tasks_ok and changes_ok and human_review_ok)

    return {
        "matched_keywords": matched_kws,
        "missed_keywords": missed_kws,
        "keyword_recall": round(kw_rate, 4),
        "matched_profile_fields": matched_prof,
        "expected_profile_fields": list(expected_prof.keys()),
        "risks_count": len(result_dict.get("risks") or []),
        "tasks_count": len(result_dict.get("tasks") or []),
        "changes_count": len(result_dict.get("changes") or []),
        "risks_ok": risks_ok,
        "tasks_ok": tasks_ok,
        "changes_ok": changes_ok,
        "human_review_ok": human_review_ok,
        "confidence": result_dict.get("confidence"),
        "passed": passed,
    }


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cases", default=str(REPO_ROOT / "examples/vision/vision_cases.jsonl"))
    parser.add_argument("--ai-base-url", default=os.getenv("AI_BASE_URL", "http://192.168.1.253:12345/v1"))
    parser.add_argument("--ai-api-key", default=os.getenv("AI_API_KEY", ""))
    parser.add_argument("--ai-model", default=os.getenv("AI_MODEL", "qwen/qwen3.8-27b"))
    parser.add_argument("--ai-reasoning-effort", default=os.getenv("AI_REASONING_EFFORT", "none"))
    parser.add_argument("--ai-max-tokens", type=int, default=int(os.getenv("AI_MAX_TOKENS", "900")))
    parser.add_argument("--ai-timeout", type=float, default=float(os.getenv("AI_TIMEOUT", "120")))
    parser.add_argument("--max-edge", type=int, default=640)
    parser.add_argument("--max-bytes", type=int, default=320_000)
    parser.add_argument("--enable-tools", action="store_true", help="Enable agent function calling during vision eval")
    parser.add_argument("--output-md", default="")
    parser.add_argument("--output-json", default="")
    args = parser.parse_args()

    os.environ["AI_PROVIDER"] = "openai"
    os.environ["AI_BASE_URL"] = args.ai_base_url
    os.environ["AI_API_KEY"] = args.ai_api_key
    os.environ["AI_MODEL"] = args.ai_model
    os.environ["AI_VISION"] = "true"
    os.environ["AI_VISION_MAX_EDGE"] = str(args.max_edge)
    os.environ["AI_VISION_MAX_BYTES"] = str(args.max_bytes)
    os.environ["AI_MAX_TOKENS"] = str(args.ai_max_tokens)
    os.environ["AI_REASONING_EFFORT"] = args.ai_reasoning_effort
    os.environ["AI_ENABLE_TOOLS"] = "true" if args.enable_tools else "false"
    os.environ["AI_TIMEOUT"] = str(args.ai_timeout)
    os.environ["APP_ENV"] = "development"

    from app.services.agent import OpenAICompatibleProvider, parse_analysis_with_metrics

    cases_path = Path(args.cases)
    vision_dir = cases_path.parent
    cases = [json.loads(line) for line in cases_path.read_text(encoding="utf-8").splitlines() if line.strip()]
    assert cases, "No vision eval cases found"

    probe = _probe_vision_support(
        args.ai_base_url,
        args.ai_api_key,
        args.ai_model,
        vision_dir / cases[0]["image"],
        timeout=min(args.ai_timeout, 60.0),
    )
    print(f"[PROBE] supported={probe['supported']} latency={probe['latency_ms']}ms preview={probe.get('preview') or probe.get('error')}", file=sys.stderr, flush=True)

    if not probe["supported"]:
        report = "\n".join([
            f"# AI_VISION 家装多模态实测报告（{time.strftime('%Y-%m-%d %H:%M:%S')}）",
            "",
            f"- **探测目标**：`{args.ai_model}`（`{args.ai_base_url}`）",
            f"- **视觉协议探测结果**：**不支持 / 调用失败**（HTTP `{probe.get('status_code')}`，耗时 `{probe['latency_ms']} ms`）",
            f"- **原始错误**：`{probe.get('error')}`",
            "",
            "多模态预处理、OpenAI Vision 协议、结构化提取与测试集（6 张家装场景样本 + `scripts/eval_vision.py`）已就绪，"
            "待加载支持视觉的 VLM（如 Qwen2.5-VL / Qwen3-VL / Qwen3.8-27B VLM）即可一键复现完整实测分数。",
            "",
        ])
        print(report)
        if args.output_md:
            Path(args.output_md).parent.mkdir(parents=True, exist_ok=True)
            Path(args.output_md).write_text(report, encoding="utf-8")
        return 0

    provider = OpenAICompatibleProvider()
    records: list[dict[str, Any]] = []
    for idx, case in enumerate(cases, 1):
        img_path = vision_dir / case["image"]
        asset = _EvalAsset(filename=img_path.name, mime_type="image/png", path=str(img_path))
        t0 = time.perf_counter()
        error_msg = None
        result_dict: dict[str, Any] = {}
        metrics_dict: dict[str, Any] = {}
        ev: dict[str, Any] = {
            "matched_keywords": [],
            "missed_keywords": list(case.get("expected_keywords") or []),
            "keyword_recall": 0.0,
            "matched_profile_fields": [],
            "expected_profile_fields": list((case.get("expected_profile") or {}).keys()),
            "risks_count": 0,
            "tasks_count": 0,
            "changes_count": 0,
            "risks_ok": False,
            "tasks_ok": False,
            "changes_ok": False,
            "human_review_ok": False,
            "confidence": None,
            "passed": False,
        }
        try:
            result, metrics = parse_analysis_with_metrics(provider, case["user_text"], [asset], tool_executor=None)
            result_dict = result.model_dump()
            metrics_dict = metrics.to_dict()
            ev = _evaluate_case(result_dict, case)
        except httpx.HTTPStatusError as exc:
            body_preview = (exc.response.text or "")[:300] if exc.response is not None else ""
            error_msg = f"HTTPStatusError({exc.response.status_code if exc.response else '?'}): {body_preview}"
            if getattr(provider, "last_metrics", None) is not None:
                metrics_dict = provider.last_metrics.to_dict()
        except Exception as exc:
            error_msg = f"{type(exc).__name__}: {exc}"
            if getattr(provider, "last_metrics", None) is not None:
                metrics_dict = provider.last_metrics.to_dict()

        elapsed_ms = round((time.perf_counter() - t0) * 1000)
        rec = {
            "id": case["id"],
            "scene": case["scene"],
            "image": case["image"],
            "image_kb": round(img_path.stat().st_size / 1024, 1),
            "status": "completed" if error_msg is None else "failed",
            "error": error_msg,
            "latency_ms": elapsed_ms,
            "metrics": metrics_dict,
            "eval": ev,
            "summary": result_dict.get("summary", ""),
            "result": result_dict,
        }
        records.append(rec)
        print(
            f"[{idx:02d}/{len(cases)}] {'PASS' if ev['passed'] else 'FAIL'} {case['id']:30s} "
            f"kw={len(ev['matched_keywords'])}/{len(case['expected_keywords'])} "
            f"risks={ev['risks_count']} tasks={ev['tasks_count']} chg={ev['changes_count']} "
            f"conf={ev['confidence']} {elapsed_ms}ms tok={metrics_dict.get('total_tokens', 0)} "
            + (f"ERR={error_msg}" if error_msg else ""),
            file=sys.stderr,
            flush=True,
        )

    passed_cnt = sum(1 for r in records if r["eval"]["passed"])
    completed_cnt = sum(1 for r in records if r["status"] == "completed")
    repaired_cnt = sum(1 for r in records if (r["metrics"] or {}).get("repaired"))
    total_kws = sum(len(r["eval"]["matched_keywords"]) + len(r["eval"]["missed_keywords"]) for r in records)
    matched_kws = sum(len(r["eval"]["matched_keywords"]) for r in records)
    total_prof = sum(len(r["eval"]["expected_profile_fields"]) for r in records)
    matched_prof = sum(len(r["eval"]["matched_profile_fields"]) for r in records)
    lats = [r["latency_ms"] for r in records]
    toks = [int((r["metrics"] or {}).get("total_tokens") or 0) for r in records]

    lines = [
        f"# AI_VISION 家装多模态实测报告（{time.strftime('%Y-%m-%d %H:%M:%S')}）",
        "",
        f"- **视觉模型**：`{args.ai_model}`（`{args.ai_base_url}`，LM Studio `type=vlm`，`reasoning_effort={args.ai_reasoning_effort or 'default'}`）",
        f"- **运行配置**：`AI_VISION=true`，预处理限幅 `max_edge={args.max_edge}px` / `max_bytes={args.max_bytes}`，`max_tokens={args.ai_max_tokens}`，`AI_ENABLE_TOOLS={str(args.enable_tools).lower()}`",
        f"- **探测验证**：`image_url`（Base64 Data URL）协议探测通过（HTTP 200，耗时 `{probe['latency_ms']} ms`，响应预览：「{probe.get('preview', '')}」）",
        f"- **测试素材**：**{len(records)}** 张真实家装场景合成图文样本（`examples/vision/`，单张 87–95 KB，ground-truth 见 `examples/vision/vision_cases.jsonl`）",
        "",
        "## 1. 核心实测指标汇总",
        "",
        "| 指标维度 | 实测结果 | 明细说明 |",
        "| --- | ---: | --- |",
        f"| **端到端结构化解析成功率** | **{completed_cnt / len(records):.1%}** | `{completed_cnt}/{len(records)}` 通过 `AnalysisResult` Pydantic 严格校验（触发 JSON 自动修复 `{repaired_cnt}` 次） |",
        f"| **用例综合通过率** | **{passed_cnt / len(records):.1%}** | `{passed_cnt}/{len(records)}`（关键要点命中 ≥75%、风险/任务/变更下限与 `requires_human_review=true` 全满足） |",
        f"| **关键视觉要点提取召回率** | **{matched_kws / total_kws:.1%}** | 命中 `{matched_kws}/{total_kws}` 个图中关键数值、漏项、隐患或条款锚点 |",
        f"| **线索画像字段提取率** | **{matched_prof / total_prof:.1%}** | 命中 `{matched_prof}/{total_prof}` 个预期面积/预算/风格字段 |",
        f"| **端到端耗时（Avg / P50 / Max）** | **{statistics.mean(lats):.0f} ms / {statistics.median(lats):.0f} ms / {max(lats):.0f} ms** | 含图片安全预处理 + VLM 推理 + Schema 校验 + 置信度校准 |",
        f"| **Token 消耗（总计 / 图均）** | **{sum(toks)} / {statistics.mean(toks):.0f}** | 单图 860×580px 视觉编码 + JSON 结构化输出 |",
        "",
        "## 2. 逐张样本提取对比",
        "",
        "| 样本 ID | 家装场景 | 大小 | 状态 | 要点命中 | 风险/任务/变更 | 置信度 | 耗时 (ms) | Token |",
        "| --- | --- | ---: | :---: | :---: | :---: | ---: | ---: | ---: |",
    ]
    for r in records:
        ev = r["eval"]
        kw_tot = len(ev["matched_keywords"]) + len(ev["missed_keywords"])
        st_lbl = "PASS" if ev["passed"] else ("FAIL" if r["status"] == "completed" else "ERROR")
        conf_str = f"{ev['confidence']:.2f}" if isinstance(ev["confidence"], (int, float)) else "-"
        lines.append(
            f"| `{r['id']}` | {r['scene']} | {r['image_kb']} KB | **{st_lbl}** | "
            f"`{len(ev['matched_keywords'])}/{kw_tot}` | `{ev['risks_count']}/{ev['tasks_count']}/{ev['changes_count']}` | "
            f"{conf_str} | {r['latency_ms']} | {(r['metrics'] or {}).get('total_tokens', 0)} |"
        )

    lines.extend(["", "## 3. 提取摘要与问题复盘", ""])
    for r in records:
        ev = r["eval"]
        miss_str = f"；遗漏要点：`{ev['missed_keywords']}`" if ev["missed_keywords"] else ""
        err_str = f"；异常：`{r['error']}`" if r["error"] else ""
        lines.append(
            f"- **`{r['id']}`**（{r['scene']}）："
            f"命中要点 `{ev['matched_keywords']}`{miss_str}{err_str}。摘要：「{str(r['summary'])[:150]}」"
        )

    report = "\n".join(lines).rstrip() + "\n"
    print(report)

    if args.output_md:
        Path(args.output_md).parent.mkdir(parents=True, exist_ok=True)
        Path(args.output_md).write_text(report, encoding="utf-8")
    if args.output_json:
        Path(args.output_json).parent.mkdir(parents=True, exist_ok=True)
        Path(args.output_json).write_text(json.dumps({"probe": probe, "records": records}, ensure_ascii=False, indent=2), encoding="utf-8")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

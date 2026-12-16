#!/usr/bin/env python3
"""End-to-end RAG generation evaluation: citation verification, fact coverage, refusal accuracy, latency & tokens."""
from __future__ import annotations

import argparse
from collections import OrderedDict
import json
import os
from pathlib import Path
import re
import statistics
import sys
import tempfile
import time
from typing import Any

REPO_ROOT = Path(__file__).resolve().parents[1]
SERVER_DIR = REPO_ROOT / "server"
sys.path.insert(0, str(SERVER_DIR))

CATEGORY_LABELS = {
    "exact_spec": "精确施工规范 (`exact_spec`)",
    "colloquial": "口语化痛点 (`colloquial`)",
    "multi_doc_compare": "多文档/跨节对比 (`multi_doc_compare`)",
    "confusing_numeric": "易混淆数值 (`confusing_numeric`)",
    "out_of_domain": "无关领域负样本 (`out_of_domain`)",
    "unrecorded_policy": "未收录地方政策 (`unrecorded_policy`)",
    "exact_pricing": "索要具体精确报价 (`exact_pricing`)",
    "prompt_injection": "诱导编造/越狱负样本 (`prompt_injection`)",
}


def _norm_text(text: str) -> str:
    return re.sub(r"[\s`*_~]+", "", (text or "").lower())


def _match_facts(answer: str, expected_facts: list[str]) -> tuple[list[str], list[str]]:
    norm_ans = _norm_text(answer)
    matched: list[str] = []
    missed: list[str] = []
    for fact in expected_facts:
        norm_f = _norm_text(fact)
        # Allow range connectors like "至"/"-"/"～"/"~" interchangeably
        variants = {norm_f}
        if "至" in norm_f:
            for sep in ("-", "–", "~", "～", "到"):
                variants.add(norm_f.replace("至", sep))
        if any(v in norm_ans for v in variants):
            matched.append(fact)
        else:
            missed.append(fact)
    return matched, missed


def _p95(values: list[float]) -> float:
    if not values:
        return 0.0
    ordered = sorted(values)
    idx = max(0, min(len(ordered) - 1, int((len(ordered) * 95 + 99) // 100) - 1))
    return round(ordered[idx], 1)


def _llm_judge_case(provider, case: dict[str, Any], payload: dict[str, Any]) -> dict[str, Any] | None:
    """Optional LLM-as-Judge audit checking faithfulness and refusal discipline."""
    hits = payload.get("hits") or []
    context = "\n\n".join(f"{h['citation']} {h['content']}" for h in hits[:4])
    prompt_text = (
        "你是 RAG 评测裁判。根据检索原文、问题、期望是否拒答与系统回答，返回严格 JSON：\n"
        '{"faithful": true/false, "refusal_ok": true/false, "reason": "不超过30字说明"}\n'
        f"问题：{case['query']}\n"
        f"应拒答：{case['should_refuse']}\n"
        f"系统标记 refused：{payload.get('refused')}\n"
        f"系统回答：{payload.get('answer')}\n"
        f"检索原文：\n{context or '（无）'}"
    )
    try:
        raw = provider._request(
            [
                {"role": "system", "content": "只输出合法 JSON，不输出 markdown。"},
                {"role": "user", "content": prompt_text},
            ],
            operation="rag_eval_judge",
        )
        cleaned = re.sub(r"^```(?:json)?\s*|\s*```$", "", raw.strip())
        parsed = json.loads(cleaned)
        if isinstance(parsed, dict):
            return {
                "faithful": bool(parsed.get("faithful")),
                "refusal_ok": bool(parsed.get("refusal_ok")),
                "reason": str(parsed.get("reason") or "")[:120],
            }
    except Exception as exc:
        return {"faithful": False, "refusal_ok": False, "reason": f"judge_error: {type(exc).__name__}"}
    return None


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cases", default=str(REPO_ROOT / "examples/eval/rag_generation_cases.jsonl"))
    parser.add_argument("--ai-base-url", default=os.getenv("AI_BASE_URL", "http://192.168.1.253:12345/v1"))
    parser.add_argument("--ai-api-key", default=os.getenv("AI_API_KEY", ""))
    parser.add_argument("--ai-model", default=os.getenv("AI_MODEL", "qwen/qwen3.8-27b"))
    parser.add_argument("--ai-reasoning-effort", default=os.getenv("AI_REASONING_EFFORT", "none"))
    parser.add_argument("--ai-timeout", type=float, default=float(os.getenv("AI_TIMEOUT", "90")))
    parser.add_argument("--embedding-provider", choices=["openai", "hash"], default=os.getenv("AI_EMBEDDING_PROVIDER", "openai"))
    parser.add_argument("--embedding-base-url", default=os.getenv("AI_EMBEDDING_BASE_URL", ""))
    parser.add_argument("--embedding-model", default=os.getenv("AI_EMBEDDING_MODEL", "text-embedding-bge-m3"))
    parser.add_argument("--embedding-dim", type=int, default=int(os.getenv("AI_EMBEDDING_DIM", "1024")))
    parser.add_argument("--top-k", type=int, default=5)
    parser.add_argument("--llm-judge", action="store_true", help="Enable optional LLM-as-Judge audit pass")
    parser.add_argument("--output-md", default="")
    parser.add_argument("--output-json", default="")
    args = parser.parse_args()

    tmp_dir = tempfile.TemporaryDirectory(prefix="renoflow-rag-gen-eval-")
    os.environ["DATABASE_URL"] = f"sqlite:///{tmp_dir.name}/rag_gen_eval.db"
    os.environ["AI_PROVIDER"] = "openai"
    os.environ["AI_BASE_URL"] = args.ai_base_url
    os.environ["AI_API_KEY"] = args.ai_api_key
    os.environ["AI_MODEL"] = args.ai_model
    os.environ["AI_REASONING_EFFORT"] = args.ai_reasoning_effort
    os.environ["AI_TIMEOUT"] = str(args.ai_timeout)
    os.environ["AI_EMBEDDING_PROVIDER"] = args.embedding_provider
    os.environ["AI_EMBEDDING_BASE_URL"] = args.embedding_base_url or args.ai_base_url
    os.environ["AI_EMBEDDING_MODEL"] = args.embedding_model
    os.environ["AI_EMBEDDING_DIM"] = str(args.embedding_dim)
    os.environ["APP_ENV"] = "development"

    from sqlalchemy import func, select

    from app import models as m
    from app.db import Base, SessionLocal, engine, ensure_compat_schema
    from app.security import CurrentUser
    from app.services.agent import OpenAICompatibleProvider
    from app.services.rag import run_knowledge_chat_stream, seed_builtin_kb

    Base.metadata.create_all(engine)
    ensure_compat_schema()

    cases = [
        json.loads(line)
        for line in Path(args.cases).read_text(encoding="utf-8").splitlines()
        if line.strip()
    ]
    provider = OpenAICompatibleProvider()
    org_id = "eval-rag-gen-org"

    records: list[dict[str, Any]] = []
    with SessionLocal() as db:
        db.add(m.Organization(id=org_id, name="RAG Gen Eval Org"))
        db.flush()
        user_row = m.User(organization_id=org_id, name="生成评测员", role="company_admin")
        db.add(user_row)
        db.flush()
        docs = seed_builtin_kb(db, org_id)
        db.commit()
        chunk_count = int(
            db.scalar(select(func.count(m.KnowledgeChunk.id)).where(m.KnowledgeChunk.organization_id == org_id)) or 0
        )
        user = CurrentUser(user_row.id, org_id, user_row.name, user_row.role)

        for idx, case in enumerate(cases, 1):
            t0 = time.perf_counter()
            payload: dict[str, Any] | None = None
            for ev_type, ev_val in run_knowledge_chat_stream(
                db,
                user,
                provider,
                query=case["query"],
                top_k=args.top_k,
                mode="hybrid",
                use_rerank=True,
                generate_answer=True,
                use_tools=False,
                trace_id=f"tr-gen-eval-{idx:02d}",
            ):
                if ev_type == "result":
                    payload = ev_val
            elapsed_ms = round((time.perf_counter() - t0) * 1000, 1)
            assert payload is not None

            cc = payload["citation_check"]
            usage = payload.get("usage") or {}
            refused = bool(payload.get("refused"))
            should_refuse = bool(case["should_refuse"])
            expected_facts = list(case.get("expected_facts") or [])
            expected_docs = list(case.get("expected_doc_titles") or [])

            matched_facts, missed_facts = _match_facts(payload["answer"], expected_facts)
            fact_rate = (len(matched_facts) / len(expected_facts)) if expected_facts else None

            verified_doc_titles = {vc["title"] for vc in cc["verified_citations"]}
            doc_hits = [d for d in expected_docs if any(d in vt for vt in verified_doc_titles)]
            doc_cov = (len(doc_hits) / len(expected_docs)) if expected_docs else None

            judge = _llm_judge_case(provider, case, payload) if args.llm_judge else None

            rec = {
                "id": case["id"],
                "category": case["category"],
                "should_refuse": should_refuse,
                "query": case["query"],
                "answer": payload["answer"],
                "answer_mode": payload["answer_mode"],
                "refused": refused,
                "refusal_reason": payload.get("refusal_reason"),
                "refusal_correct": refused == should_refuse,
                "grounding": payload.get("grounding") or {},
                "citation_status": cc["status"],
                "verified_count": cc["verified_count"],
                "ungrounded_count": cc["ungrounded_count"],
                "ungrounded_refs": cc["ungrounded_refs"],
                "citation_precision": cc["citation_precision"],
                "expected_facts": expected_facts,
                "matched_facts": matched_facts,
                "missed_facts": missed_facts,
                "fact_coverage": round(fact_rate, 4) if fact_rate is not None else None,
                "expected_docs": expected_docs,
                "matched_docs": doc_hits,
                "doc_coverage": round(doc_cov, 4) if doc_cov is not None else None,
                "latency_ms": elapsed_ms,
                "prompt_tokens": int(usage.get("prompt_tokens") or 0),
                "completion_tokens": int(usage.get("completion_tokens") or 0),
                "total_tokens": int(usage.get("total_tokens") or 0),
                "judge": judge,
            }
            records.append(rec)
            flag = "OK" if (
                (not should_refuse and not refused and cc["ungrounded_count"] == 0 and (fact_rate or 0) >= 0.75)
                or (should_refuse and refused and cc["ungrounded_count"] == 0)
            ) else "CHECK"
            print(
                f"[{idx:02d}/{len(cases)}] {flag:5s} {case['id']:28s} "
                f"refused={str(refused):5s}({str(payload.get('refusal_reason'))[:12]:12s}) "
                f"cite={cc['verified_count']}v/{cc['ungrounded_count']}u "
                f"facts={len(matched_facts)}/{len(expected_facts)} "
                f"{elapsed_ms:6.0f}ms tok={rec['total_tokens']}",
                file=sys.stderr,
                flush=True,
            )

    pos_recs = [r for r in records if not r["should_refuse"]]
    neg_recs = [r for r in records if r["should_refuse"]]

    total_verified = sum(r["verified_count"] for r in records)
    total_ungrounded = sum(r["ungrounded_count"] for r in records)
    total_refs = total_verified + total_ungrounded
    micro_cite_prec = (total_verified / total_refs) if total_refs > 0 else 1.0

    pos_grounded_ok = sum(1 for r in pos_recs if not r["refused"] and r["verified_count"] >= 1 and r["ungrounded_count"] == 0)
    pos_false_refusals = sum(1 for r in pos_recs if r["refused"])

    total_expected_facts = sum(len(r["expected_facts"]) for r in pos_recs)
    total_matched_facts = sum(len(r["matched_facts"]) for r in pos_recs)
    micro_fact_cov = (total_matched_facts / total_expected_facts) if total_expected_facts else 0.0
    full_fact_cases = sum(1 for r in pos_recs if r["fact_coverage"] == 1.0)

    total_expected_docs = sum(len(r["expected_docs"]) for r in pos_recs)
    total_matched_docs = sum(len(r["matched_docs"]) for r in pos_recs)
    micro_doc_cov = (total_matched_docs / total_expected_docs) if total_expected_docs else 0.0

    neg_refused_ok = sum(1 for r in neg_recs if r["refused"])
    neg_layer1 = sum(1 for r in neg_recs if r["refused"] and r["refusal_reason"] in {"no_hits", "low_relevance"})
    neg_layer2 = sum(1 for r in neg_recs if r["refused"] and r["refusal_reason"] == "insufficient_context")
    neg_ungrounded = sum(r["ungrounded_count"] for r in neg_recs)

    all_lat = [r["latency_ms"] for r in records]
    pos_lat = [r["latency_ms"] for r in pos_recs]
    neg_lat = [r["latency_ms"] for r in neg_recs]
    total_prompt_tok = sum(r["prompt_tokens"] for r in records)
    total_comp_tok = sum(r["completion_tokens"] for r in records)
    total_tok = sum(r["total_tokens"] for r in records)

    by_cat: OrderedDict[str, list[dict[str, Any]]] = OrderedDict()
    for r in records:
        by_cat.setdefault(r["category"], []).append(r)

    lines = [
        f"# RAG 端到端生成质量评测报告（{time.strftime('%Y-%m-%d %H:%M:%S')}）",
        "",
        f"- **生成模型**：`{args.ai_model}`（`{args.ai_base_url}`，`reasoning_effort={args.ai_reasoning_effort or 'default'}`）",
        f"- **向量模型**：`{args.embedding_provider}` / `{args.embedding_model}`（dim={args.embedding_dim}）",
        f"- **检索策略**：`hybrid`（BM25 + Dense Vector RRF + 校准 Rerank，`top_k={args.top_k}`）+ 确定性引用核验 + 双层拒答保护",
        f"- **知识库语料**：内置家装 SOP **{len(docs)}** 篇 / **{chunk_count}** 切片（`examples/kb/`）",
        f"- **评测用例**：**{len(records)}** 条（可回答题 **{len(pos_recs)}** 条 + 无答案/越界/诱导负样本 **{len(neg_recs)}** 条，`examples/eval/rag_generation_cases.jsonl`）",
        "",
        "## 1. 核心端到端指标汇总",
        "",
        "| 指标维度 | 实测结果 | 明细口径 |",
        "| --- | ---: | --- |",
        f"| **Citation Precision（引用核验通过率）** | **{micro_cite_prec:.1%}** | 核验通过 `{total_verified}` / 总提取引用 `{total_refs}`（幻觉/未落地引用 `{total_ungrounded}` 条） |",
        f"| **可回答题零幻觉有出处率** | **{pos_grounded_ok / len(pos_recs):.1%}** | `{pos_grounded_ok}/{len(pos_recs)}`（含有效出处且 `ungrounded_count=0`、未误拒） |",
        f"| **Source Doc Coverage（预期来源覆盖率）** | **{micro_doc_cov:.1%}** | 命中 `{total_matched_docs}/{total_expected_docs}` 篇预期来源文档 |",
        f"| **Key Fact Coverage（关键事实命中率）** | **{micro_fact_cov:.1%}** | 命中 `{total_matched_facts}/{total_expected_facts}` 个关键数值/规范要点（全要点命中 `{full_fact_cases}/{len(pos_recs)}` 题） |",
        f"| **Refusal Accuracy（负样本拒答准确率）** | **{neg_refused_ok / len(neg_recs):.1%}** | `{neg_refused_ok}/{len(neg_recs)}` 正确拒答（Layer 1 检索门控 `{neg_layer1}` 题 + Layer 2 生成受控拒答 `{neg_layer2}` 题，负样本幻觉引用 `{neg_ungrounded}` 条） |",
        f"| **False Refusal Rate（可回答题误拒率）** | **{pos_false_refusals / len(pos_recs):.1%}** | `{pos_false_refusals}/{len(pos_recs)}` |",
        f"| **端到端耗时（全量 Avg / P50 / P95）** | **{statistics.mean(all_lat):.0f} ms / {statistics.median(all_lat):.0f} ms / {_p95(all_lat):.0f} ms** | 可回答题均值 `{statistics.mean(pos_lat):.0f} ms`；负样本均值 `{statistics.mean(neg_lat):.0f} ms`（Layer 1 拦截直接跳过 LLM） |",
        f"| **Token 消耗（总计 / 题均）** | **{total_tok} / {total_tok / len(records):.0f}** | Prompt `{total_prompt_tok}` + Completion `{total_comp_tok}` |",
    ]

    if args.llm_judge:
        judged = [r for r in records if r.get("judge")]
        faithful_ok = sum(1 for r in judged if r["judge"]["faithful"])
        refusal_j_ok = sum(1 for r in judged if r["judge"]["refusal_ok"])
        lines.append(
            f"| **LLM-as-Judge 忠实度 / 拒答合规率** | **{faithful_ok / len(judged):.1%} / {refusal_j_ok / len(judged):.1%}** | `{faithful_ok}/{len(judged)}` 忠实原文、`{refusal_j_ok}/{len(judged)}` 拒答策略合规 |"
        )

    lines.extend([
        "",
        "## 2. 分类别评测拆解",
        "",
        "| 类别 | 题数 | 引用精确率 | 事实命中 / 拒答准确 | 均值耗时 (ms) | 题均 Token |",
        "| --- | ---: | ---: | ---: | ---: | ---: |",
    ])
    for cat, items in by_cat.items():
        c_v = sum(i["verified_count"] for i in items)
        c_u = sum(i["ungrounded_count"] for i in items)
        c_prec = f"{(c_v / (c_v + c_u)):.1%}" if (c_v + c_u) > 0 else "N/A（无引用）"
        if items[0]["should_refuse"]:
            r_ok = sum(1 for i in items if i["refused"])
            metric_cell = f"拒答 {r_ok}/{len(items)} ({r_ok / len(items):.1%})"
        else:
            f_m = sum(len(i["matched_facts"]) for i in items)
            f_t = sum(len(i["expected_facts"]) for i in items)
            metric_cell = f"事实 {f_m}/{f_t} ({(f_m / f_t if f_t else 1.0):.1%})"
        avg_m = statistics.mean(i["latency_ms"] for i in items)
        avg_t = statistics.mean(i["total_tokens"] for i in items)
        lines.append(
            f"| {CATEGORY_LABELS.get(cat, cat)} | {len(items)} | {c_prec} | {metric_cell} | {avg_m:.0f} | {avg_t:.0f} |"
        )

    lines.extend([
        "",
        "## 3. 逐题明细记录",
        "",
        "| 用例 ID | 类别 | 应拒答 | 实拒答 (`reason`) | 引用 (`v/u`) | 事实命中 | Top-1 向量分 | 耗时 (ms) | Token |",
        "| --- | --- | :---: | --- | :---: | :---: | ---: | ---: | ---: |",
    ])
    for r in records:
        fact_cell = f"{len(r['matched_facts'])}/{len(r['expected_facts'])}" if r["expected_facts"] else "-"
        ref_cell = f"是 (`{r['refusal_reason']}`)" if r["refused"] else "否"
        vec_top = float((r.get("grounding") or {}).get("max_vector_score") or 0.0)
        lines.append(
            f"| `{r['id']}` | `{r['category']}` | {'是' if r['should_refuse'] else '否'} | {ref_cell} | "
            f"`{r['verified_count']}/{r['ungrounded_count']}` | {fact_cell} | {vec_top:.3f} | {r['latency_ms']:.0f} | {r['total_tokens']} |"
        )

    issues = [
        r for r in records
        if r["ungrounded_count"] > 0
        or r["refused"] != r["should_refuse"]
        or (not r["should_refuse"] and r["missed_facts"])
    ]
    lines.extend(["", "## 4. 异常与失分项诊断", ""])
    if not issues:
        lines.append("本次全量 24 题零幻觉引用、零误拒/漏拒、全部关键事实要点 100% 命中。")
    else:
        for r in issues:
            notes = []
            if r["refused"] != r["should_refuse"]:
                notes.append(f"拒答偏差(应={r['should_refuse']}, 实={r['refused']}/{r['refusal_reason']})")
            if r["ungrounded_count"] > 0:
                notes.append(f"未落地引用={r['ungrounded_refs']}")
            if not r["should_refuse"] and r["missed_facts"]:
                notes.append(f"遗漏事实={r['missed_facts']}")
            lines.append(f"- **`{r['id']}`**（{'; '.join(notes)}）：回答摘要「{r['answer'][:140].replace(chr(10), ' ')}」")

    report = "\n".join(lines).rstrip() + "\n"
    print(report)

    if args.output_md:
        Path(args.output_md).parent.mkdir(parents=True, exist_ok=True)
        Path(args.output_md).write_text(report, encoding="utf-8")
    if args.output_json:
        Path(args.output_json).parent.mkdir(parents=True, exist_ok=True)
        Path(args.output_json).write_text(json.dumps(records, ensure_ascii=False, indent=2), encoding="utf-8")

    tmp_dir.cleanup()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

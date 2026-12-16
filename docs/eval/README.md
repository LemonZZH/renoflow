# Agent 评测基线

`cases.jsonl` 定义在 `examples/eval/`，Runner 是 `scripts/eval_agent.py`。

## 复现

```bash
python3 scripts/eval_agent.py --base-url http://localhost:8011
```

结果写入 `artifacts/agent-eval/`（已 gitignore），本目录只保留基线汇总。

## 基线：2026-12-01

- provider: `openai`（本地 OpenAI 兼容服务，非 Mock）
- 18/18 通过，端到端均值 24.2s、中位 22.7s、最大 56.7s
- 断言覆盖：状态、置信度上下限、线索字段命中/不命中、变更条数、风险条数、任务条数、结果关键词

见 `agent-eval-20261201.md`。

## 基线后校准更新

- 修复“无事实/缺字段输入置信度偏高”问题：`ai-prompts/analysis.md` 补充校准标准，且 `server/app/services/agent.py` 增加确定性后处理上限（无有效装修事实时 `<= 0.3`、仅单维度画像无具体范围时 `<= 0.55`、缺少面积/预算/风格时 `<= 0.7`、存在冲突时 `<= 0.5`）。
- `examples/eval/cases.jsonl` 中 `eval-03-no-facts` 的 `conf_max` 从 `0.5` 收紧至 `0.3`，`eval-04-area-only` 从 `0.85` 收紧至 `0.7`；历史基线文件 `agent-eval-20261201.md` 保持原样不改。

## RAG 检索对比评测（2026-12-16 升级版，当前主基线）

- 语料规模：`examples/kb/` 已由 3 篇（12 切片）扩充至 **18 篇 / 70 切片**真实家装 SOP 文档；
- 用例定义：`examples/eval/rag_cases.jsonl`（**36 条**，覆盖全部 18 篇文档，含 `exact_term` 精确术语 18 条与 `colloquial_semantic` 业主口语痛点 18 条）；脚本：`scripts/eval_rag.py`（支持总体与分 `query_type` 输出及 `--explain`）。
- 已在真实 `pgvector/pgvector:pg16` + 中文向量模型 `text-embedding-bge-m3`（1024 维，Windows 4070 Ti Super LM Studio）上完成四路策略对比、与 `text-embedding-nomic-embed-text-v1.5`（768 维）的同语料受控 A/B 对照，以及 `EXPLAIN (ANALYZE, BUFFERS)`（含 HNSW 索引扫描验证）：
  - 总体（36 条）：`bm25_only` Recall@1 **88.9%** / MRR@5 **0.926** → `hybrid_rrf_rerank` Recall@1 **97.2%** / Recall@3 **100.0%** / MRR@5 **0.986**（均耗 53.34 ms，P95 58.15 ms）。
  - 口语子集（18 条）：`bm25_only` Recall@1 **77.8%** / MRR@5 **0.852** → `hybrid_rrf_rerank` Recall@1 **94.4%** / MRR@5 **0.972**（+16.6pp）；同语料 `nomic-embed-text-v1.5` 纯向量仅 **5.6%**。
- 完整报告与消融分析见 [rag-eval-20261216.md](rag-eval-20261216.md)。

### 历史基线（2026-12-10，保留归档）

- 3 篇语料（12 切片）、16 条偏关键词查询、`text-embedding-nomic-embed-text-v1.5`（768 维）基线结果保留于 [rag-eval-20261210.md](rag-eval-20261210.md) 作为升级对照。

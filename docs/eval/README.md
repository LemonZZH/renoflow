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

## RAG 检索对比评测（2026-12-10）

- 用例定义：`examples/eval/rag_cases.jsonl`（16 条，含 4 条中文口语改写问句）；脚本：`scripts/eval_rag.py`。
- 已在真实 `pgvector/pgvector:pg16` + `text-embedding-nomic-embed-text-v1.5` 上完成 `bm25_only` / `vector_only` / `hybrid_rrf` / `hybrid_rrf_rerank` 四路对比与 `EXPLAIN (ANALYZE, BUFFERS)` 验证，结果见 [rag-eval-20261210.md](rag-eval-20261210.md)。

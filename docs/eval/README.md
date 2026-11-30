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

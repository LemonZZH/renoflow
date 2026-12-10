# RenoFlow 工程故障复盘与可观测性说明

本文记录 RenoFlow 从单机 MVP 演进为可观测 AI 全栈工程过程中，在真实联调与自动化测试中暴露并闭环修复的典型故障，以及当前已验证的工程指标口径与明确边界。所有数据均对应仓库内可复现的代码、测试或评测报告，不包含推测值。

---

## 1. 全链路可观测性设计（Trace / 耗时 / 成本 / 错误分类）

- **全链路 Trace 传播（`server/app/tracing.py`、`server/app/main.py`）**：
  - 所有 HTTP 请求经过 `trace_middleware`：校验上游透传的合法 `X-Trace-Id`（拒绝非法字符/路径注入，否则生成 `tr-<12hex>`），通过 `ContextVar` 注入当次请求并在响应头回传 `X-Trace-Id`。
  - 同步分析（`/intakes/{id}/analyze`）、SSE 流式分析（`/intakes/{id}/analyze/stream`）、`AnalysisRun.meta_json`、审计日志（`AuditEvent.detail_json`）与结构化 JSON 日志（`renoflow.http` / `renoflow.agent`）共享同一 `trace_id`。
- **分阶段耗时拆解（`stage_timings_ms`）**：
  - 记录 `prepare_ms`（上下文准备）、`tool_ms`（Function Calling 工具执行）、`llm_ms`（模型推理/流式等待）、`validate_ms`（Pydantic 校验与置信度校准）、`repair_ms`（触发格式自动修复时记录）和 `total_ms`。
- **错误分类（`error_category`）**：
  - 将运行时与模型异常收敛为稳定枚举：`timeout`、`rate_limit`、`upstream_auth`、`upstream_5xx`、`upstream_http`、`upstream_network`、`output_truncated`、`schema_validation`、`internal_error`。
- **观测聚合与回溯界面**：
  - 后端提供 `GET /api/v1/observability/summary?days=7`（完成率、P50/P95 延迟、Token 与估算成本、错误分类分布、最近 Trace）与 `GET /api/v1/observability/traces/{trace_id}`（按组织隔离的事件时间线 + AI 执行详情）。
  - 管理后台 `/audit`（操作记录页）集成「Agent 观测概览」与「链路追踪 Drawer」，点击任意 `Trace ID` 即可查看阶段耗时、工具轨迹与事件时间线。

---

## 2. 真实故障复盘（6 起典型工程问题）

### 故障 1：推理模型思考 Token 挤占输出配额，导致 JSON 静默截断
- **现象**：接入本地 Qwen 27B 推理模型联调时，部分长需求返回空结果或半截 JSON，最终触发解析失败并降级为 `needs_review`。
- **根因**：
  1. 推理模型默认开启内部思维链（reasoning tokens），消耗了大量 `max_tokens` 预算，最终正文触发 `finish_reason="length"` 截断。
  2. 旧版客户端未检查 `finish_reason == "length"`，把截断文本直接送入 JSON 解析，导致排障信号模糊。
- **修复与防回归**：
  - 新增 `AI_REASONING_EFFORT` 配置透传（如设为 `none` 关闭无必要思维链消耗）与 `AI_MAX_TOKENS`（默认 `5000`）。
  - 在同步 `_request_message` 与流式 `_stream_round` 中显式拦截 `finish_reason == "length"`，归类为 `output_truncated` 并直接失败/降级。
  - 对应代码与测试：`server/app/services/agent.py`、`server/tests/test_workflow.py`（`test_openai_provider_reasoning_effort_and_truncation_guard`）。

### 故障 2：无事实 / 缺字段输入置信度虚高（校准漂移）
- **现象**：18 条 Agent 评测基线中，当输入为空话、纯闲聊或仅给单一面积数字（缺少预算/风格/户型）时，模型仍输出 `confidence >= 0.7`，误导人工审核优先级。
- **根因**：仅靠 Prompt 软约束无法保证不同模型对 `confidence` 数值口径一致；正则画像提取也遗漏了“现代简约风格”这类带后缀的表达。
- **修复与防回归**：
  - 在 `ai-prompts/analysis.md` 写明置信度标尺的同时，在 `server/app/services/agent.py` 增加确定性后置校准 `calibrate_confidence()` / `max_confidence_limit()`：
    - 无有效装修事实：`<= 0.3`
    - 仅面积/无其他画像：`<= 0.55`
    - 缺失核心画像（面积/预算/风格）：`<= 0.7`
    - 存在冲突信息：`<= 0.5`
  - 收紧 `examples/eval/cases.jsonl` 阈值并增加自动化单测，保障换模型后置信度不漂移。

### 故障 3：Function Calling 在 2048 上下文窗口触发静默截断，工具 JSON Schema 占用过高
- **现象**：在本地 LM Studio（加载窗口 `2048` tokens）实测 Function Calling 时，首轮请求在 271ms 内返回 `needs_review`。抓包发现 `prompt_tokens=2042, completion_tokens=6, total_tokens=2048`，直接触发 `finish_reason=length`。
- **根因**：Pydantic 默认生成的 `model_json_schema()` 包含大量 `title`、`default`、冗长 `anyOf: [{"type": ...}, {"type": "null"}]` 样板字段，叠加 4 个工具定义和 `AnalysisResult` Schema，把 2048 窗口几乎占满。
- **修复与防回归**：
  - 在 `server/app/services/tools.py` 实现 `_compact_schema()`，剥离 `title`/`default` 并将可空 `anyOf` 折叠为紧凑结构，同时作用于工具参数 Schema 与 `AnalysisResult` 输出 Schema。
  - 实测 Prompt Token 由 **2042 降至 1604（-21.5%）**，在 2048 窗口下可完成工具调用；生产/多轮场景在文档中明确建议模型上下文配置 `>= 4096`。

### 故障 4：工具显式传参越权缺陷（自动化安全测试提前拦截）
- **现象**：编写阶段 2“缺字段 / 错类型 / 重复执行 / 越权”四类工具失败测试时，跨客户传入他人 `lead_id` 调用 `query_project_history` 未按预期返回 `unauthorized`，反而返回了当前用户自己的项目数据。
- **根因**：`_handle_query_history` 在处理显式参数 `args.lead_id` 前，回退使用了 `ctx.intake.project_id`，导致越权参数被静默覆盖而非拒绝。
- **修复与防回归**：
  - 修改 `server/app/services/tools.py`：只要调用方显式传入 `args.lead_id` 或 `args.project_id`，必须经过 `owned()` 做租户 + 角色归属校验并交叉核对 `project.lead_id == lead.id`，失败立即返回 `error_code="unauthorized"` 并写入工具轨迹。
  - 写操作工具（`propose_approval_action`）与只读工具严格分层：写提案仅写入带 `idempotency_key` 去重的待审批队列，绝不直接改业务表，仅在人工 `/approve` 后物化。

### 故障 5：中文家装专词在纯向量检索下召回不足（通过混合检索 + Rerank 闭环）
- **现象**：在 16 条真实家装问答集上使用 `postgresql+pgvector` + `text-embedding-nomic-embed-text-v1.5` 评测时，`vector_only` 策略 Recall@1 仅 `62.5%`、MRR@5 仅 `0.740`（对“闭水试验”“岩板”“厨卫防水”等中文专词区分度弱）。
- **根因**：通用多语 Embedding 对中文垂直领域精确术语权重不足；同时小数据量下 PostgreSQL 代价优化器在 `EXPLAIN (ANALYZE, BUFFERS)` 中会按成本优先走租户索引过滤 + 精确排序（`0.069ms`），而非强走 HNSW 近似索引。
- **修复与防回归**：
  - 落地 **BM25 + 向量/pgvector RRF 混合检索 + Rerank** 全链路，并在回答中强制附带 `[文档标题 p.页码]` 引用。
  - 同一 16 题评测集下：`hybrid_rrf` 将 Recall@3 提升至 **100.0%**（MRR@5 `0.833`），叠加 `rerank` 后 Recall@1 提升至 **87.5%**、MRR@5 提升至 **0.927**（完整对比数据见 [`docs/eval/rag-eval-20261210.md`](eval/rag-eval-20261210.md)）。

### 故障 6：Starlette 流式生成器中 `ContextVar.reset()` 跨 Context 报错
- **现象**：为 SSE 流式接口 `/api/v1/intakes/{id}/analyze/stream` 接入 `trace_id` 上下文时，单测在流式结束阶段抛出 `ValueError: Token was created in a different Context`。
- **根因**：Starlette 对同步生成器使用 `iterate_in_threadpool`（`anyio.to_thread.run_sync`），每次 `next(iterator)` 都在独立的 `contextvars.Context` 副本中执行，导致在首次迭代创建的 `Token` 无法在 `finally` 所在的另一次迭代中 `reset()`。
- **修复与防回归**：
  - 在 `event_stream()` 内部避免跨 `yield` 调用 `ContextVar.reset(token)`，改为在每次恢复执行处显式 `set_trace_id(stream_trace_id)` 并在 `finally` 置空，同时在 `done` 帧与 `AnalysisRun.meta_json` / `AuditEvent` 显式持久化 `stream_trace_id`。
  - 补充 `test_trace_id_propagation_stage_timings_and_sse` 回归测试覆盖同步 + SSE 两条链路。

---

## 3. 已验证工程指标与边界（可用于简历 / 面试复述）

| 能力维度 | 已验证事实与数据 | 对应证据文件 | 明确未完成边界 |
| --- | --- | --- | --- |
| **工程基线 & 质量门禁** | 后端 `pytest` **44/44** 通过；Admin Biome + TypeScript 0 报错并通过生产构建；微信小程序 7 页 TS/构建/纯逻辑单测通过 | `scripts/verify-local.sh`、`server/tests/test_workflow.py` | 微信小程序未完成真机登录/隐私弹窗/审核验收；CI 尚未在远端确认执行 |
| **模型工程化 & 评测** | OpenAI 兼容协议 + 指数退避重试 + SSE 流式输出 + Token/成本记录 + `finish_reason=length` 截断拦截 + Pydantic 校验/自动修复 1 次 + 置信度上限校准；18/18 Agent 评测基线通过 | `docs/eval/agent-eval-20261201.md`、`server/app/services/agent.py` | 未做 `AI_VISION=true` 真实视觉模型实测；未做高并发压测 |
| **Function Calling & 审批流** | 4 个业务工具（3 只读 + 1 带 `idempotency_key` 写提案），写动作经人工 `/approve` 后物化；Prompt Schema 压缩减少 **21.5%** Token（2042→1604）；实测 2 轮 5 次工具调用落库；覆盖 4 类失败单测 | `server/app/services/tools.py`、`server/tests/test_workflow.py` | 未接入 LangGraph 编排或外部 MCP Server |
| **RAG + PostgreSQL/pgvector** | SQLite / PostgreSQL 16 + `pgvector`（HNSW + GIN 索引 + Alembic 迁移）双引擎切换；16 题实测 `vector_only` Recall@1 `62.5%` / MRR@5 `0.740` → `hybrid_rrf_rerank` Recall@1 **`87.5%`** / MRR@5 **`0.927`**；严格租户/角色隔离与 `/me/data` 级联清理；后台 `/knowledge` 演示页可上传与调参 | `docs/eval/rag-eval-20261210.md`、`server/app/services/rag.py`、`admin/src/pages/Knowledge.tsx` | 尚未对接外部独立 Cross-Encoder Rerank API（当前支持外部接口配置 + 内置启发式 Rerank） |
| **公开演示隔离 & 可观测性** | `DEMO_MODE=true` 独立 `demo-*` 沙箱、IP 频控与每日 AI 额度；全链路 `X-Trace-Id`、分阶段耗时 `stage_timings_ms`、错误分类统计与 `/audit` 链路追踪 Drawer | `server/app/tracing.py`、`admin/src/pages/Audit.tsx`、`deploy/README.md` | 尚未部署到公网域名 HTTPS + 云端商业密钥做线上真实流量验收 |

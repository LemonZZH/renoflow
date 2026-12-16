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

## 2. 真实故障复盘（8 起典型工程问题）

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

### 故障 5：偏英文 Embedding 在中文语料扩容后崩溃 & 内置重排量纲失衡（已通过中文 Embedding + 校准重排闭环）
- **现象**：
  1. 早期 3 篇（12 切片）/ 16 题基线上，使用偏英文的 `text-embedding-nomic-embed-text-v1.5`（768 维）时 `vector_only` Recall@1 仅 `62.5%`、且 `bm25_only`（`93.8%`）反超 `hybrid_rrf_rerank`（`87.5%`）；语料扩充至 18 篇（70 切片）/ 36 题（18 精确术语 + 18 口语痛点）后，`nomic-embed-text-v1.5` 在口语子集纯向量 Recall@1 直接跌至 **`5.6%`**（总体 `36.1%`）。
  2. 切换至中文向量模型 `text-embedding-bge-m3`（1024 维）后，未校准的旧版内置 `_rerank_candidates` 反而把 `hybrid_rrf`（`97.2%`）拖降至 `88.9%`（口语子集由 `94.4%` 跌至 `77.8%`），甚至将同时位列 BM25 第 1 与向量第 1 的正确切片挤到第 2 名。
- **根因**：
  1. 偏英文多语模型无法跨越中文家装口语与 SOP 术语之间的词汇鸿沟（如“跑雪种不凉快”→“冷媒管氮气保压”）；同时切片向量化时未注入文档标题与章节上下文。
  2. 旧版启发式重排将 `rrf_score * 12.0`（第 1/2 名分差仅 `0.006`）与未停用词过滤的 2-gram `coverage * 0.45` 及固定 `+0.12` 的 `section_bonus` 直接相加，量纲严重失衡；此外 RRF 同分并列未设确定性次级排序键，受 `set` 迭代顺序影响。
- **修复与防回归**：
  - 接入 Windows 4070 Ti Super LM Studio 部署的中文向量模型 `text-embedding-bge-m3`（1024 维），新增 Alembic 迁移 `20261216_0002_embedding_dim_compat` 与 `ensure_compat_schema()` 维度自适应重建逻辑，平滑兼容 `768→1024` 维 pgvector 升级。
  - 在 `server/app/services/rag.py` 实现三项通用优化：切片向量化注入「标题｜章节」上下文、`tokenize()` 过滤中文结构虚词、`bm25` 纳入章节标题，并重构 `_rerank_candidates()` 为候选池内 min-max 校准（`0.42*rrf + 0.34*vec + 0.14*bm25`）+ 池内 IDF 加权词项覆盖与有界章节加权，补齐 RRF 确定性次级排序键。
  - 36 题（18 篇 / 70 切片）`postgresql+pgvector` 实测：`hybrid_rrf_rerank` 总体 Recall@1 达 **`97.2%`**、Recall@3 **`100.0%`**、MRR@5 **`0.986`**（均耗 `53.34 ms`），在口语子集上以 **`94.4%`** 显著领先 `bm25_only`（**`77.8%`**，+16.6pp），同时保留 `EXPLAIN (ANALYZE, BUFFERS)` 默认排序（`1.313 ms`）与 HNSW 索引扫描（`0.714 ms`）双证据（详见 [`docs/eval/rag-eval-20261216.md`](eval/rag-eval-20261216.md)，历史基线保留于 [`docs/eval/rag-eval-20261210.md`](eval/rag-eval-20261210.md)）。

### 故障 6：Starlette 流式生成器中 `ContextVar.reset()` 跨 Context 报错
- **现象**：为 SSE 流式接口 `/api/v1/intakes/{id}/analyze/stream` 接入 `trace_id` 上下文时，单测在流式结束阶段抛出 `ValueError: Token was created in a different Context`。
- **根因**：Starlette 对同步生成器使用 `iterate_in_threadpool`（`anyio.to_thread.run_sync`），每次 `next(iterator)` 都在独立的 `contextvars.Context` 副本中执行，导致在首次迭代创建的 `Token` 无法在 `finally` 所在的另一次迭代中 `reset()`。
- **修复与防回归**：
  - 在 `event_stream()` 内部避免跨 `yield` 调用 `ContextVar.reset(token)`，改为在每次恢复执行处显式 `set_trace_id(stream_trace_id)` 并在 `finally` 置空，同时在 `done` 帧与 `AnalysisRun.meta_json` / `AuditEvent` 显式持久化 `stream_trace_id`。
  - 补充 `test_trace_id_propagation_stage_timings_and_sse` 回归测试覆盖同步 + SSE 两条链路。

### 故障 7：RAG 生成层缺少确定性引用核验与双层拒答守卫（已通过引用核验 + 原始分门控 + 24 题实测闭环）
- **现象**：早期 RAG 链路仅在回答中简单判断 `any(hit["citation"] in answer)`，无法识别模型编造不存在的页码或文档标题（甚至跨租户/内部文档名），且检索 `_rerank_candidates()` 在候选池内做 min-max 归一化后，跨领域无关问题（如医疗用药、Python 编程）的 Top-1 `rerank_score` 仍高达 `~0.9`，直接送入 LLM 易诱发脱离知识库的幻觉回答或被诱导编造违约金/报价。
- **根因**：
  1. 缺少对模型输出中全部 `[文档标题 p.页码]` 标记的逐条解析与本轮权限内召回切片交叉比对；
  2. 不能用候选池内相对归一化分数（`rerank_score`）做拒答门控，必须基于未归一化的原始 `vector_score` / `bm25_score`（实测 `text-embedding-bge-m3` 上 36 道正样本最低 `vector_score = 0.601`，无关领域负样本为 `0.31–0.45`）；
  3. 域内无答案题（如索要具体 110㎡ 精确总报价、未收录地方政策或提示词注入编造违约金）天然命中家装关键词（`vector_score = 0.50–0.75`），仅靠检索门控无法拦截，需要 Prompt 约束 + 后置确定性拒答识别协同兜底。
- **修复与防回归**：
  - 在 `server/app/services/rag.py` 新增 `verify_citations()`（逐条核验文档名与页码是否命中本轮权限过滤后的召回切片，区分 `verified_citations` 与 `ungrounded_citations`，检出幻觉引用时输出结构化告警日志 `rag_ungrounded_citation` 与步骤警告，并持久化至 `KnowledgeMessage.meta_json`、`AuditEvent` 与 `/observability/traces/{trace_id}`）。
  - 实现双层拒答守卫：Layer 1 `assess_retrieval_grounding()` 基于原始 `vector_score`（默认 `>=0.48`）/ `bm25_score` 在调 LLM 前拦截无关查询；Layer 2 通过严格防注入 System Prompt + `detect_refusal()` 拦截域内无答案与诱导编造请求，标记 `refused=True` 且不再强制拼接无关出处。
  - 新增 7 个专项单测（`server/tests/test_rag_generation_guard.py`）并完成 24 题真实端到端实测（`text-embedding-bge-m3` + `qwen/qwen3.8-27b`）：Citation Precision **`100.0%` (`35/35`)**、Key Fact Coverage **`100.0%` (`43/43`)**、Refusal Accuracy **`100.0%` (`10/10`，Layer 1 5 题均耗 `56 ms`/0 Token + Layer 2 5 题)**、误拒率 **`0.0%`**（见 [`docs/eval/rag-gen-eval-20261216.md`](eval/rag-gen-eval-20261216.md)）。

### 故障 8：`AI_VISION` 原始大图直传风险与本地 2048 窗口 VLM `repair()` 溢出 / Speculative Decoding 异常
- **现象**：在开启 `AI_VISION=true` 接入 Windows LM Studio 的 `qwen/qwen3.8-27b`（`type=vlm`，`loaded_context_length=2048`）做 6 张家装图文实测时：
  1. 旧版 `_collect_images()` 直接将磁盘原图无限制 Base64 拼接，既存在超大/多图 413 风险，关闭 `AI_VISION` 时也会静默忽略图片附件；
  2. 初始实测（`max_edge=960` / `max_tokens=5000`）相继暴露三类真实故障：`finish_reason=length`（`tok=2048`）、模型按提示词输出 `lead_profile: {"budget": null}` 触发 `repair()` 时因传入未压缩全量 Schema 溢出 2048 报 `HTTP 400 Context size has been exceeded`，以及 `max_tokens > 剩余窗口` 触发 LM Studio `llama.cpp` 引擎报错 `speculative batch index 4 is not inside the current sub-batch [0, 4)`。
- **修复与防回归**：
  - 在 `server/app/services/parsers.py` 新增 `prepare_image_for_vision()`（EXIF 校正、RGBA 白底转 RGB、按 `AI_VISION_MAX_EDGE`/`AI_VISION_MAX_BYTES` 缩放压缩），在 `server/app/services/agent.py` 限制单次图片数量（`AI_VISION_MAX_IMAGES=4`）、容错跳过损坏图片、关闭 `AI_VISION` 时对纯图请求明确报错 `vision_disabled`、对图文请求写入诚实降级提示并记录 `CallMetrics.vision` 遥测。
  - 在 `server/app/schemas.py` 为 `AnalysisResult.lead_profile` 增加前置清洗校验器自动忽略 `null`/空值；在 `server/app/services/agent.py` 新增 `_prompt_schema_json()` 同步压缩 `analyze` 与 `repair` 阶段 Schema 并截断 Pydantic 文档 URL（实测 Prompt Token 由 `1160 → 864`，减少 **25.5%**）；在 `server/app/tracing.py` 细化 `vision_disabled` / `invalid_image` / `payload_too_large` / `vision_unsupported` 错误分类。
  - 新增 5 个多模态专项单测（`server/tests/test_vision_pipeline.py`）并完成 6 张家装图文真实 VLM 实测：稳态全量（`640px`, `max_tokens=900`）**`6/6 (100.0%)`** 通过严格 Schema 校验（含 1 次紧凑 `repair` 成功）、**`11/11`** 线索画像全命中；高清对照（`768px`, `max_tokens=850`）前 5 图连续 **`5/5`（`21/21` 要点 `100.0%` 命中、0 修复）**（第 6 图因远端 LM Studio 卸载返回 `HTTP 400 terminated`，如实记录于 [`docs/eval/vision-eval-20261216.md`](eval/vision-eval-20261216.md)）。

---

## 3. 已验证工程指标与边界（可用于简历 / 面试复述）

| 能力维度 | 已验证事实与数据 | 对应证据文件 | 明确未完成边界 |
| --- | --- | --- | --- |
| **工程基线 & 质量门禁** | 后端 `pytest` **63/63** 通过（含 7 个领域路由模块注册完整性与零冲突校验、RAG 引用核验/拒答 7 项单测、AI_VISION 多模态预处理/降级 5 项单测）；Admin TypeScript 0 报错并通过生产构建；微信小程序 7 页 TS/构建/纯逻辑单测通过 | `scripts/verify-local.sh`、`server/tests/test_workflow.py`、`server/tests/test_router_registry.py`、`server/tests/test_rag_generation_guard.py`、`server/tests/test_vision_pipeline.py` | 微信小程序未完成真机登录/隐私弹窗/审核验收 |
| **模型工程化 & 多模态闭环** | OpenAI 兼容协议 + 指数退避重试 + SSE 流式输出 + Token/成本记录 + `finish_reason=length` 截断拦截 + 紧凑 Schema 校验/自动修复 + 置信度上限校准；18/18 Agent 文本评测通过；`AI_VISION=true` 真实 VLM（`qwen/qwen3.8-27b`）6 张家装图文实测 `6/6`（`640px`）Schema 全通过 / `768px` 前 5 图 `21/21` 关键视觉要点全命中 | `docs/eval/agent-eval-20261201.md`、`docs/eval/vision-eval-20261216.md`、`server/app/services/agent.py`、`server/app/services/parsers.py` | 本地 LM Studio 2048 上下文下连续多图 VLM 稳定性受显存与 speculative decoding 限制（生产建议 ≥4096 上下文）；未做高并发压测 |
| **Function Calling & 审批流** | 4 个业务工具（3 只读 + 1 带 `idempotency_key` 写提案），写动作经人工 `/approve` 后物化；Prompt Schema 压缩减少 **21.5%–25.5%** Token；实测 2 轮 5 次工具调用落库；覆盖 4 类失败单测 | `server/app/services/tools.py`、`server/tests/test_workflow.py` | 未接入 LangGraph 编排或外部 MCP Server |
| **RAG 检索 + 生成忠实度闭环** | SQLite / PostgreSQL 16 + `pgvector`（HNSW + GIN + `768→1024` 迁移）；检索层 36 题实测 `text-embedding-bge-m3`：`hybrid_rrf_rerank` Recall@1 **`97.2%`** / Recall@3 **`100.0%`** / MRR@5 **`0.986`**（口语 **`94.4%`**，+16.6pp）；生成层确定性引用核验 + 双层拒答守卫 24 题实测（`bge-m3` + `qwen/qwen3.8-27b`）：Citation Precision **`100.0%` (`35/35`)**、Key Fact Coverage **`100.0%` (`43/43`)**、Refusal Accuracy **`100.0%` (`10/10`)**、误拒率 **`0.0%`** | `docs/eval/rag-eval-20261216.md`、`docs/eval/rag-gen-eval-20261216.md`、`server/app/services/rag.py`、`scripts/eval_rag_generation.py` | 尚未对接外部独立 Cross-Encoder Rerank API（当前支持外部接口配置 + 已校准的内置多特征 Rerank） |
| **公开演示隔离 & 可观测性** | `DEMO_MODE=true` 独立 `demo-*` 沙箱、IP 频控与每日 AI 额度；全链路 `X-Trace-Id`、分阶段耗时 `stage_timings_ms`、细粒度错误分类（含多模态错误类）、RAG 引用核验/拒答 Trace 落库与 `/audit` 链路追踪 Drawer | `server/app/tracing.py`、`server/app/routers/observability.py`、`admin/src/pages/Audit.tsx`、`deploy/README.md` | 尚未部署到公网域名 HTTPS + 云端商业密钥做线上真实流量验收 |

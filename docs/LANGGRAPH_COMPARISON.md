# RenoFlow 审批编排对比实验：原生有界状态机 vs LangGraph 1.x HITL

> 对应实现：
> - 生产主链路（原生有界 Function Calling + 数据库状态机）：[`server/app/services/agent.py`](../server/app/services/agent.py)、[`server/app/workflow.py`](../server/app/workflow.py)、[`server/app/routers/intakes.py`](../server/app/routers/intakes.py)
> - LangGraph 对照实现（`StateGraph` + `MemorySaver` + `interrupt()` + `Command(resume=...)`）：[`server/app/services/langgraph_approval.py`](../server/app/services/langgraph_approval.py)
> - 单元测试与对比基准脚本：[`server/tests/test_langgraph_approval.py`](../server/tests/test_langgraph_approval.py)、[`scripts/compare_langgraph_vs_native.py`](../scripts/compare_langgraph_vs_native.py)

## 1. 为什么做这次对照实验

在家装交付场景中，AI 生成的需求拆解、任务清单和变更单**绝不能跳过人工审核直接落库生效**（高客单价、强纠纷风险）。实现 Human-in-the-Loop（HITL）审批流通常有两条主流技术路线：

1. **路线 A · 原生有界状态机（RenoFlow 当前生产方案）**：直接用 OpenAI 兼容 `tools` 循环（上限 `AI_MAX_TOOL_ROUNDS=3`）+ Pydantic 强 Schema 校验 + 业务关系表状态机（`AnalysisRun.status: completed -> approved / needs_review`、`ChangeRequest.status: awaiting_customer -> approved`）。
2. **路线 B · LangGraph `StateGraph` + Checkpointer + `interrupt()`**：用图编排框架声明节点与条件边，在人工审批节点调用 `interrupt()` 挂起线程并写入 checkpoint，前端提交审批结果后用 `Command(resume=...)` 恢复图执行。

本实验在同一套家装业务用例（`sanitize -> extract_facts -> calibrate_confidence -> lookup_standard -> human_approval_gate -> materialize / reject`）下实现了完整可运行的 LangGraph 1.3.3 对照版，并实测延迟、依赖体积与工程维护成本。

## 2. 两条路线的执行拓扑对比

### 路线 A：原生有界状态机 + 业务关系表（生产主链路）

```mermaid
flowchart LR
    U[客户/员工提交 Intake] --> S[Guardrail 清洗 + LLM 有界 Tool Calling]
    S --> V[Pydantic 校验 + 置信度校准]
    V -->|持久化到 SQLite/PostgreSQL| R[(AnalysisRun: completed)]
    R -. 跨进程/跨天异步等待 .-> H{管理员人工核对 POST /approve}
    H -->|通过| M[materialize 幂等落库 Task + awaiting_customer 变更单]
    H -->|驳回/校验失败| N[needs_review 人工处理]
```

### 路线 B：LangGraph `StateGraph` + Checkpointer + `interrupt()`

```mermaid
flowchart LR
    START((START)) --> E[extract_facts]
    E --> T[tool_lookup]
    T --> G[human_approval_gate: interrupt]
    G -. Checkpointer 挂起 thread_id .-> R["Command(resume={decision, reviewer})"]
    R -->|approve| M[materialize_work]
    R -->|reject| X[reject_and_archive]
    M --> END((END))
    X --> END
```

## 3. 实测对比结果（100 轮对照基准）

运行环境：Python 3.13 + `langgraph==1.3.3` + SQLite 本地事务（剥离外部 LLM 网络耗时，聚焦纯编排与状态持久化开销）。

复现命令：

```bash
cd server
uv pip install --python .venv/bin/python -r requirements-langgraph.txt
PYTHONPATH=. .venv/bin/python ../scripts/compare_langgraph_vs_native.py --runs 100
PYTHONPATH=. .venv/bin/pytest -q tests/test_langgraph_approval.py
```

### 3.1 延迟与状态开销（100 runs 实测）

| 指标 | 路线 A：原生 DB 状态机（SQLite 落盘） | 路线 B：LangGraph 1.3.3（`MemorySaver` 内存） | 说明 |
| --- | --- | --- | --- |
| Stage 1（抽取 + 工具查询 + 挂起/落库）avg / p50 / p95 | **1.124 / 1.056 / 1.427 ms** | 1.270 / 1.213 / 1.607 ms | 即使原生路线包含真实 SQLite 磁盘事务，Stage 1 仍比 LangGraph 内存图调度快约 13% |
| Stage 2（人工审批恢复 + 落库/结束）avg / p50 / p95 | 0.952 / 1.073 / 1.551 ms | **0.844 / 0.811 / 0.994 ms** | LangGraph `MemorySaver` 仅操作内存字典，未落业务关系表 |
| 端到端编排总耗时 avg / p50 / p95 | **2.076 / 2.083 / 2.709 ms** | 2.114 / 2.054 / 2.601 ms | 两者编排开销都在 ~2ms 量级（远低于 LLM 500–3000ms 调用延迟） |
| 跨进程重启持久化 | **开箱即用**（SQLite / PostgreSQL 业务表） | 需额外引入 `langgraph-checkpoint-postgres` 独立建表 | `MemorySaver` 重启即丢失挂起审批 |
| 单线程 Checkpoint 状态体积 | 复用业务表 `AnalysisRun.result_json` | 平均 **2,966 bytes / thread** | LangGraph 需双写：Checkpoint 状态 + 业务查询表 |
| 额外 Python 传递依赖 | **0 个** | **+24 个包**（`langchain-core`、`langsmith`、`ormsgpack` 等） | 保持 `requirements-langgraph.txt` 可选安装，避免污染生产 Docker 镜像 |

### 3.2 单元测试验证

- `server/tests/test_langgraph_approval.py`（2/2 通过）：
  - `test_langgraph_hitl_interrupt_and_approve_materializes_changes`：验证图在 `human_approval_gate` 正确中断（`next == ('human_approval_gate',)`），管理员通过 `Command(resume=...)` 修改摘要并放行后，幂等生成任务与 `awaiting_customer` 变更单。
  - `test_langgraph_hitl_reject_branch_materializes_nothing_and_isolates_threads`：验证间接 Prompt Injection 清洗、驳回分支零任务/零变更落库，以及多 `thread_id` 并发挂起互不串扰。

## 4. 工程选型结论（架构取舍）

| 场景特征 | 推荐方案 | 原因 |
| --- | --- | --- |
| **当前 RenoFlow 形态**：确定性 2 步审批（AI 分析草稿 → 人工审批 → 客户确认变更）、强 RBAC SQL 查询、要求极简依赖与单机/容器快速部署 | **原生有界状态机 + PostgreSQL/SQLite 业务表** | 状态即业务实体（`AnalysisRun` / `ChangeRequest` / `AuditEvent`），无需维护 Checkpoint 与业务表的双写一致性；减少 24 个上游快速演进依赖的升级风险；排查只需查业务表与 `trace_id`。 |
| **未来演进场景**：多 Agent 协作（报价 Agent ⇄ 设计师 Agent ⇄ 采购 Agent 辩论）、多轮嵌套审批、需要 Time-Travel 回放任意中间节点并重跑分支 | **迁移至 LangGraph + `PostgresSaver`** | 原生手写循环在分支图、子图并行（fan-out/fan-in）和任意节点时间旅行重放上维护成本陡增；此时 `StateGraph` 的声明式拓扑和 `interrupt/Command` 恢复机制收益远大于依赖成本。 |

> **一句话架构总结**：选型不是“谁更时髦用谁”，而是看**状态本质**——当工作流是一条有界、强审计、直接映射业务主表的单步审批链路时，直接以数据库业务表作为真实状态源更简单可靠；当业务演进为多角色动态循环图与多阶段时间旅行恢复时，再引入 LangGraph + `PostgresSaver`。

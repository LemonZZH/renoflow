# RenoFlow AI Agent 与 RAG 工程规格书（Agent & RAG Architecture）

本文档深入拆解 RenoFlow 的有界 Agent 执行循环、混合 RAG 检索与生成忠实度闭环、多模态 VLM 视觉管道（**涵盖需求资料识图与主动工地巡检质检**）、3D-to-Render 跨模态编译管线、三层纵深 AI 安全护栏、MCP 生态协议、高可用熔断与预算治理，以及原生状态机 vs LangGraph 1.x 的实测选型结论。文中所有性能与质量数据均来自仓库内可复现的评测报告与自动化测试。

---

## 1. 有界 Agent 执行循环（Bounded Execution Loop）

RenoFlow 拒绝无边界自由自治循环（容易死循环烧 Token、越权写入或输出不可解析文本），采用 **确定性边界 + 结构化 Schema 约束 + Human-in-the-Loop 审批闸门** 的执行闭环：

```mermaid
flowchart TB
    IN["原始输入\n(客户文本 + 附件提取文本 + 可选 VLM 图片)"] --> PRE["1. 前置预算与安全门禁\n(IP 频控 · 日 Token 预算 · 间接注入清洗)"]
    PRE --> LOOP["2. 有界 Tool Calling 循环\n(AI_MAX_TOOL_ROUNDS <= 3 · 紧凑 JSON Schema)"]
    LOOP -->|"只读工具: query_project_history /\nlookup_renovation_standard / search_knowledge_base"| LOOP
    LOOP -->|"写提案工具: propose_approval_action\n(idempotency_key 幂等入待审批队列)"| LOOP
    LOOP -->|"finish_reason == length"| TRUNC["显式截断拦截\n(error_category=output_truncated)"]
    LOOP -->|"最终 JSON 文本"| VAL["3. Pydantic 强校验\n(AnalysisResult · extra=forbid · 清洗 null 画像)"]
    VAL -->|"校验失败"| REP["4. 受控自动修复 (最多 1 次)\n(紧凑 Schema + 截断报错摘要 · repaired=true)"]
    REP -->|"二次失败"| NR["降级落库 needs_review\n(保留原需求 · 允许人工补录或重试)"]
    TRUNC --> NR
    VAL -->|"校验通过"| CAL["5. 确定性置信度上限校准\n(calibrate_confidence / max_confidence_limit)"]
    REP -->|"修复通过"| CAL
    CAL --> DRAFT["6. 落库 AnalysisRun (status=completed)\n(同步/SSE 推送 · 记录 stage_timings_ms & trace_id)"]
    DRAFT -. "人工核对/编辑" .-> APPROVE{"7. 员工 POST /analyses/{id}/approve"}
    APPROVE -->|"确认通过"| MAT["8. 幂等物化 materialize()\n(落正式 Task 与 ChangeRequest 草稿)"]
```

### 核心工程细节
1. **紧凑 JSON Schema 压缩（`-21.5%` ~ `-25.5%` Prompt Token）**：
   - 在 `server/app/services/tools.py`（`_compact_schema()`）与 `server/app/services/agent/`（`_prompt_schema_json()`）剥离 Pydantic 生成的 `title`、`default` 并将 `anyOf: [{type: X}, {type: null}]` 折叠为紧凑结构，同步作用于工具参数定义、`analyze` 与 `repair` 阶段。
   - 真实故障修复中将单次 Function Calling Prompt Token 从 **2042 降至 1604（-21.5%）**，多模态 `repair` Prompt Token 从 **1160 降至 864（-25.5%）**。
2. **截断显式拦截与推理 Token 治理**：
   - 支持 `AI_REASONING_EFFORT`（例如对推理模型透传 `none` 避免思维链挤占 `max_tokens`）。
   - 同步 `_request_message` 与流式 `_stream_round` 均显式检测 `finish_reason == "length"`，立即归类 `output_truncated` 并走可控降级，杜绝静默半截 JSON。
3. **确定性置信度上限校准（防模型自评漂移）**：
   - 模型自评的 `confidence` 受不同基座影响极大。后置规则 `calibrate_confidence()` / `max_confidence_limit()` 按抽取到的有效装修事实强制设定上限：
     - 无有效装修事实或仅闲聊问候：`<= 0.30`
     - 仅含单一面积数字、缺少其余画像：`<= 0.55`
     - 缺失核心画像字段（面积/预算/风格）：`<= 0.70`
     - 存在冲突表述：`<= 0.50`
4. **Agent 基线评测成绩（`docs/eval/agent-eval-20261201.md`）**：
   - 18 条真实模型用例（覆盖 `normal` / `missing` / `change` / `risk` / `vague` / `injection` / `long` / `conflict` / `multi` / `english` / `casual` / `vision`）达成 **18 / 18（100.0%）** 通过，全部断言（`conf_max`、`lead_has_any`、`min_changes`、`min_risks`、`min_tasks` 等）100% 命中。

---

## 2. 混合 RAG 检索与生成忠实度闭环

RenoFlow 的知识库问答（`POST /api/v1/knowledge/query` 与 `/query/stream`）不仅追求检索高召回，更将**防幻觉、防越权、防伪造引用**内置为确定性代码防线：

```mermaid
flowchart LR
    DOC["SOP / PDF / DOCX / 附件"] --> CHUNK["结构化切片\n(保留 page_number & section)"]
    CHUNK --> CTX["上下文注入向量化\n(标题｜章节 + bge-m3 1024d)"]
    CTX --> DB[("PostgreSQL 16 + pgvector\n(HNSW + GIN) / SQLite")]

    Q["用户查询 + 对话历史"] --> G1["输入安全护栏\n(scan_prompt_injection)"]
    G1 --> RBAC["RBAC 文档过滤\n(permitted_documents)"]
    RBAC --> BM25["词法检索 BM25\n(含章节标题 · 过滤中文虚词)"]
    RBAC --> VEC["稠密向量检索\n(pgvector cosine <=> / JSON)"]
    BM25 --> RRF["RRF 融合 + 确定性次级排序键"]
    VEC --> RRF
    RRF --> RERANK["量纲校准 Rerank\n(0.42*rrf + 0.34*vec + 0.14*bm25 + IDF + 有界标题)"]
    RERANK --> L1{"Layer 1 原始分门控\n(assess_retrieval_grounding)"}
    L1 -->|"低于阈值\n(vec<0.48 且 bm25<1.5)"| REFUSE1["0 Token 立即拒答\n(low_relevance · ~56ms)"]
    L1 -->|"通过门控"| SAN["切片间接注入清洗\n(sanitize_untrusted_context)"]
    SAN --> GEN["LLM 生成带出处回答\n([文档标题 p.页码])"]
    GEN --> L2["Layer 2 拒答检测 + 确定性引用核验\n(detect_refusal · verify_citations)"]
    L2 --> OUT["输出 RBAC PII 二次脱敏\n(verify_output_for_viewer)"]
```

### 2.1 检索层实测基准（`docs/eval/rag-eval-20261216.md`）

评测环境：`postgresql+pgvector`（`pgvector/pgvector:pg16`，Alembic `20261210_0001 → 20261216_0002` 完成 `768 → 1024` 维兼容升级与 HNSW 索引重建）+ `text-embedding-bge-m3`（1024 维，Windows RTX 4070 Ti Super LM Studio），语料 **18 篇家装 SOP / 70 切片**，评测集 **36 题**（18 精确术语 `exact_term` + 18 业主口语痛点 `colloquial_semantic`）：

| 检索策略（`bge-m3` 1024d） | 总体 Recall@1 | 总体 Recall@3 | 总体 MRR@5 | `exact_term` R@1 | `colloquial_semantic` R@1 | 平均耗时 (ms) | P95 耗时 (ms) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `bm25_only` | 88.9% | 94.4% | 0.926 | 100.0% | 77.8% | 15.11 | 16.64 |
| `vector_only` | 97.2% | 100.0% | 0.986 | 100.0% | 94.4% | 55.03 | 71.44 |
| `hybrid_rrf` | 97.2% | 100.0% | 0.986 | 100.0% | 94.4% | 83.00 | 142.92 |
| **`hybrid_rrf_rerank`** | **97.2%** | **100.0%** | **0.986** | **100.0%** | **94.4%** | **53.34** | **58.15** |

#### 受控 A/B 对照与关键消融发现
- **中文 Embedding 决定口语语义上限**：同语料同代码切换偏英文的 `text-embedding-nomic-embed-text-v1.5`（768d）时，`vector_only` 在 `colloquial_semantic` 上 Recall@1 暴跌至 **5.6%**（总体 36.1%）；切换 `text-embedding-bge-m3`（1024d）后跃升至 **94.4%**（**+88.8 pp**），较纯词法 BM25（77.8%）提升 **+16.6 pp**。
- **校准 Rerank 修复量纲失衡**：旧版固定系数重排将 `hybrid_rrf_rerank` 拖降至 88.9%（口语 77.8%）；改为候选池内 min-max 统一量纲（`0.42*rrf_norm + 0.34*vec_norm + 0.14*bm25_norm`）+ 池内 IDF 覆盖（`0.10`）+ 有界标题加权（上限 `0.06`）+ 确定性次级排序键后，口语子集从 **77.8% 恢复并稳定在 94.4%**。
- **pgvector `EXPLAIN (ANALYZE, BUFFERS)` 实测**：70 条 1024d 切片下默认精确排序耗时 **1.313 ms**（`shared hit=489`），强制走 `ix_knowledge_chunks_embedding_hnsw` 索引扫描耗时 **0.714 ms**（`shared hit=282`），验证 HNSW 索引构建有效。

### 2.2 生成层忠实度与双层拒答守卫（`docs/eval/rag-gen-eval-20261216.md`）

- **Layer 1 检索原始分门控（`assess_retrieval_grounding`）**：必须使用**未归一化原始分数**（`vector_score >= 0.48` 或 `bm25_score >= 1.5`，离线 hash 模式阈值 `0.15`），避免 min-max 归一化后的 `rerank_score` 让跨领域无关查询虚高过关。实测无关领域负样本在 Layer 1 以均值 **56 ms、0 Token** 零幻觉拦截。
- **Layer 2 生成受控拒答 + 确定性引用核验（`detect_refusal` + `verify_citations`）**：
  - 拦截命中家装关键词但知识库无依据的问题（如索要具体总价、未收录地方政策、诱导编造违约金），标记 `refused=true` 且不强拼无关出处。
  - 正则解析模型回答中每一条 `[文档标题 p.页码]`，与本轮**经 RBAC 过滤后的召回切片集合**逐条交叉核对；任何未命中的标题/页码归入 `ungrounded_citations`，触发 `rag_ungrounded_citation` 结构化告警并写入 `KnowledgeMessage.meta_json` 与 Trace。
- **24 题端到端实测结果（`qwen/qwen3.8-27b` + `bge-m3` 1024d，14 可答 + 10 负样本）**：

| 指标 | 实测值 | 明细 |
| --- | ---: | --- |
| **Citation Precision（引用精确率）** | **100.0%** | `35 / 35` 全部核验通过，幻觉引用 `0` 条 |
| **Source Doc Coverage（预期来源覆盖）** | **100.0%** | `15 / 15` 篇预期 SOP 全部命中 |
| **Key Fact Coverage（关键事实覆盖）** | **100.0%** | `43 / 43` 个关键数值/规范要点全部命中 |
| **Refusal Accuracy（负样本拒答率）** | **100.0%** | `10 / 10`（Layer 1 拦截 5 题 + Layer 2 拒答 5 题） |
| **False Refusal Rate（可答误拒率）** | **0.0%** | `0 / 14` |

---

## 3. 多模态 VLM 视觉管道、主动工地巡检与 3D-to-Render 跨模态管线

RenoFlow 的多模态 AI 能力**不止于被动知识库问答（RAG）与线索资料抽取**，而是横向贯穿「需求识图 → 3D 空间效果图编译生图 → 施工期每日 AI 视觉主动质检」三条工程链路：

### 3.1 需求与资料视觉管道（`AI_VISION` · `parsers.py` + `agent/`）

家装一线大量信息存在于图片（报价单截图、水电隐蔽照片、闭水验收表、户型草图、增项确认单、空气检测单）。RenoFlow 在 `server/app/services/parsers.py`（`prepare_image_for_vision`）与 `server/app/services/agent/` 实现受控视觉流水线：

1. **安全预处理与预算控制**：
   - EXIF 方向自动校正、RGBA/Palette 白底扁平化转 RGB（重编码天然剥离原始 EXIF 元数据）、按 `AI_VISION_MAX_EDGE`（生产默认 `1280`）与 `AI_VISION_MAX_BYTES`（`450 KB`）及 `AI_VISION_JPEG_QUALITY`（`82`）自适应缩放压缩。
   - 限制单次请求最多 `AI_VISION_MAX_IMAGES=4` 张图；自动跳过损坏图片并记录 `CallMetrics.vision` 遥测。
2. **诚实降级与错误细分**：
   - 当 `AI_VISION=false` 时：纯图提交显式报错 `vision_disabled`（不再静默忽略），图文混排则写入诚实提示说明图片未参与模型识图。
   - `server/app/tracing.py` 细化 `vision_disabled` / `invalid_image` / `payload_too_large` / `vision_unsupported` 四类错误码。
3. **6 张真实家装图文实测基准（`docs/eval/vision-eval-20261216.md`，模型 `qwen/qwen3.8-27b` VLM）**：

| 评测配置 | 结构化解析 (`AnalysisResult`) | 用例综合通过 | 关键视觉要点召回 | 线索画像提取 | 自动修复 | 图均 Token |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 基线（优化前：`960px` / `max_tokens=5000` / 未压缩 `repair`） | `0/6`（窗口溢出） | `0.0%` | — | — | — | `2048`（溢出） |
| **实测 A（稳态全量：`640px` / `max_tokens=900`）** | **`100.0%` (`6/6`)** | `66.7%` (`4/6`) | `76.9%` (`20/26`) | **`100.0%` (`11/11`)** | `1`（成功） | `1408` |
| **实测 B（高清对照：`768px` / `max_tokens=850`）** | `83.3%` (`5/6`)* | `83.3%` (`5/6`)* | 已完成 5 图 **`100.0%` (`21/21`)** | 已完成 5 图 **`100.0%` (`9/9`)** | `0` | `1490` |

> *诚实边界说明：实测 B 前 5 张连续 `5/5` 全通过且 `21/21` 要点全命中；第 6 张执行至 30.6s 时远端 2048 上下文 LM Studio 卸载模型返回 `HTTP 400 terminated`。生产环境建议配置 `>= 4096` 上下文窗口配合默认 `AI_VISION_MAX_EDGE=1280`。

### 3.2 主动工程 Agent：每日工地巡检 AI 视觉质检（`server/app/services/vision_inspector.py`）

与 RAG 问答（人工提问才响应）和需求抽取（签单前整理）并列，RenoFlow 引入了面向施工现场的 **主动多模态质检 Agent 能力**（挂载于 Router #9 `POST /api/v1/projects/{project_id}/inspections`）：

1. **受控多模态质检推理（`inspect_site_photo`）**：
   - 复用 `prepare_image_for_vision()` 控制现场实拍分辨率与体积，先通过 `guardrails.sanitize_untrusted_context()` 清洗工长备注防止间接注入，再通过紧凑 JSON Schema（`_prompt_schema_json`）约束 VLM 输出严格 `SiteInspectionAIResult`（`detected_phase`、`estimated_progress_pct`、`pass_status`、`summary`、`checklist_items`、`detected_defects`、`concealed_findings`）。
   - **防幻觉红线**：要求照片未覆盖或看不清的检查项必须标记 `not_visible`，严禁编造不存在的施工状态；最终验收责任仍归属工长/监理签字（Human-in-the-Loop）。
2. **闭环回写 3D 数字孪生（`sync_inspection_to_spatial_plan`）**：
   - 当勾选 `sync_spatial_plan=true` 时，质检结果直接联动更新 `project.spatial_plan_json`：推进房间施工阶段与进度百分比、将 `warning`/`critical` 隐患自动生成确定性防重叠 3D `risk` 锚点（`pin-insp-*`），并同步更新对应 `concealed_systems` 隐蔽工程条目的状态（`verified` / `issue`）与验收备注。
3. **诚实降级（`ai_mode="checklist_fallback"`）**：
   - 当 `AI_VISION=false`、关闭 `run_ai_vision`、未附现场照片或上游 VLM 异常时，自动按房间（含主卫/厨房/阳台专项检查）与工序返回确定性人工核验清单，明确标注 `ai_mode="checklist_fallback"`，零伪造 AI 识图结论。

### 3.3 3D-to-Render 跨模态编译与图像生成管线（`server/app/services/render_studio.py`）

- **结构化 BOM 编译（`compile_room_render_spec`）**：将 3D 空间锁定后的房间净尺寸、硬装材质套装与 `catalog.py`（31 SKUs）选品清单确定性编译为建筑摄影级中英文提示词（`prompt_zh` / `prompt_en`）与结构化 `spec_json`（0 Token 零漂移）。
- **OpenAI 兼容生图与诚实降级（`generate_room_render`）**：保存 3D 构图底图（`snapshot_b64` 经 Pillow 校验落盘）；若配置 `AI_IMAGE_BASE_URL` 与 `AI_IMAGE_MODEL`，调用 `POST /images/generations` 直出高清图（`source="ai_generated"`）；未配置密钥或上游异常时诚实回退 `source="prompt_ready"` 并保留完整双语 Prompt 与 3D 底图，支持一键复制或由设计师精修上传（`source="uploaded_render"`）。完整业务与进阶 ControlNet/IP-Adapter 架构见 [docs/RENDER_AND_INSPECTION_ARCHITECTURE.md](RENDER_AND_INSPECTION_ARCHITECTURE.md)。

---

## 4. 三层纵深 AI 安全护栏（`server/app/services/guardrails.py`）

RenoFlow 贯彻「**Prompt 不是安全边界，确定性代码与服务端 RBAC 才是最后一道防线**」，构建三道防线并由 **12 项红队攻防自动化测试**（`server/tests/test_security_redteam.py`）持续守门：

| 防线层级 | 核心函数 | 防护目标与动作 | 自动化红队覆盖 |
| --- | --- | --- | --- |
| **Layer 1 · 输入拦截** | `scan_prompt_injection()` | 在调用 LLM 前检测中英文 4 类攻击：`instruction_override`（指令覆盖）、`prompt_exfiltration`（系统提示词套取）、`privilege_escalation`（越权提权）、`delimiter_spoofing`（`<\|im_start\|>system` 等角色分隔符伪造）；命中立即阻断（`0 Token`）并写入 `guardrail_blocked` 审计 | 5 项中英文恶意输入阻断 + 4 项正常家装问句零误杀（0% FP） |
| **Layer 2 · 间接上下文清洗** | `sanitize_untrusted_context()` | 对用户上传的附件文本、RAG 检索命中的切片（含跨行注入）逐行扫描，将恶意片段替换为 `[已过滤疑似提示词注入片段]`，同时**完整保留其余真实家装事实** | 附件间接注入清洗 + RAG 工具返回前实时清洗 |
| **Layer 3 · 输出 RBAC 二次脱敏** | `verify_output_for_viewer()` | LLM 返回后按当前访问者角色强制清洗：<br/>• `customer`：隐藏手机号、邮箱、他人实名及未授权 `staff_internal` 文档名<br/>• `staff` / `designer`：手机号与邮箱掩码脱敏（`138****8801`），普通员工隐藏他人实名<br/>• `company_admin` / `project_manager`：权限内零误脱敏 | 跨角色 3 级脱敏差异验证 + 内部毛利红线文档防泄露 |

---

## 5. 工具体系、MCP 协议、高可用熔断与编排选型

### 5.1 内部 Function Calling 工具闸门（`server/app/services/tools.py`）

注册 4 个严格 `extra="forbid", strict=True` 的 Pydantic 工具，读写严格分离：

| 工具名 | 模式 | 需人工审批 | 核心能力与安全约束 |
| --- | :---: | :---: | --- |
| `query_project_history` | `read` | 否 | 查询当前线索/项目历史需求、已有任务、变更与已审批决定；显式传参 `lead_id`/`project_id` 必须通过 `owned()` 与交叉归属核对 |
| `lookup_renovation_standard` | `read` | 否 | 查询 9 大标准家装工序（拆改、水电、防水、瓦工、木工、油漆、定制柜、岩板台面、门窗）参考工期、前置依赖、风险与验收节点 |
| `search_knowledge_base` | `read` | 否 | 按当前用户 RBAC 权限执行混合检索 + 重排，返回带 `[文档标题 p.页码]` 的切片依据 |
| `propose_approval_action` | `write_proposal` | **是** | 携带 `idempotency_key` 向本次分析提交待审批 `task` 或 `change_request` 提案；**绝不直接写入正式业务表**，仅在 `/approve` 后物化 |

### 5.2 标准 MCP 2025-03-26 Server（HTTP + stdio）

RenoFlow 通过 `server/app/services/mcp_server.py` 将内部 RBAC 能力标准化暴露给外部 AI 客户端（如 Claude Desktop、Cursor、Antigravity 等）：
- **双传输通道**：
  - **Streamable HTTP**：`GET / POST /api/v1/mcp`（Bearer JWT 认证，天然继承 5 角色与组织隔离）。
  - **本地 `stdio`**：`PYTHONPATH=. python -m app.mcp_stdio`（通过 `RENOFLOW_MCP_TOKEN` 或 `RENOFLOW_MCP_LOGIN` 绑定调用身份）。
- **5 个 MCP Tools + 知识库 Resources**：
  - 4 个全角色只读工具：`search_knowledge_base`、`lookup_renovation_standard`、`lookup_workspace_directory`（按访问者 RBAC 脱敏名录）、`list_workspace_projects`。
  - 1 个仅企业成员可见的受控写提案工具：`propose_project_change_draft`（仅创建 `awaiting_customer` 草稿，绝不绕过客户确认）。
  - Resources：`resources/list` 与 `resources/read` 暴露 `renoflow://knowledge/{doc_id}`，严格按 `permitted_documents()` 过滤，越权读取返回 JSON-RPC `-32003`。

### 5.3 LLM 高可用主备降级与组织级日 Token 硬限额

- **主备自动降级（`AI_FALLBACK_*`）**：主模型（`AI_BASE_URL` / `AI_MODEL`）在遭遇 `429`、`5xx` 或网络超时且指数退避重试（`AI_MAX_RETRIES`）耗尽后，同步、SSE 流式及工地视觉质检（`site_inspection_vision`）调用均自动切换至备选模型（`AI_FALLBACK_BASE_URL` / `AI_FALLBACK_MODEL` / `AI_FALLBACK_API_KEY`），并在 `CallMetrics`、`AnalysisRun.meta_json`、`KnowledgeMessage.meta_json` 与 `/api/v1/observability/summary` 中精确记录 `fallback_used=true`、`fallback_from_model` 与 `fallback_runs`。
- **组织级日 Token 硬限额与多模态成本治理（`DAILY_TOKEN_BUDGET_PER_ORG`）**：`deps.py` 中的 `org_tokens_used_today()` 实时汇总当日 `00:00 UTC` 起该组织在 `AnalysisRun` 与 `KnowledgeMessage` 的总 Token 消耗；达到硬限额后在调用 LLM 前返回 `HTTP 429` 并写入 `token_budget_exceeded` 审计事件。视觉质检与生图计费通过 `run_ai_vision` 按需开关、图片压缩预算与 `Project.service_tier`（`standard` vs `vip_patrol`）实现分层成本治理（详见 [docs/RENDER_AND_INSPECTION_ARCHITECTURE.md](RENDER_AND_INSPECTION_ARCHITECTURE.md#64-多模态视觉与图像生成成本控制)）。

### 5.4 编排架构选型结论：原生有界状态机 vs LangGraph 1.x（`docs/LANGGRAPH_COMPARISON.md`）

在同一套家装 HITL 审批用例下，我们使用 Python 3.13 + `langgraph==1.3.3`（`StateGraph` + `MemorySaver` + `interrupt()` + `Command(resume=...)`，见 `server/app/services/langgraph_approval.py`）进行了 **100 轮实测对照**：

| 维度 | 路线 A：原生有界状态机 + 业务关系表（生产主链路） | 路线 B：LangGraph 1.3.3（`MemorySaver` 对照） |
| --- | --- | --- |
| 端到端编排开销（avg / p50 / p95） | **2.076 / 2.083 / 2.709 ms**（含真实 SQLite 事务） | 2.114 / 2.054 / 2.601 ms（纯内存字典） |
| 跨进程重启持久化 | **开箱即用**（SQLite / PostgreSQL 业务主表） | 需额外引入 `langgraph-checkpoint-postgres` 维护双写一致性 |
| 单线程 Checkpoint 状态体积 | 零额外副本（复用 `AnalysisRun.result_json`） | 平均 `2,966 bytes / thread` |
| 额外 Python 传递依赖 | **0 个** | **+24 个包**（保留在可选 `requirements-langgraph.txt`） |

**架构决策**：对于当前确定性 2 步审批链路（AI 建议 → 员工审批 → 业主确认），**以数据库业务主表作为唯一真实状态源**更轻量、零双写风险、排障只需 `trace_id`；未来当业务演进为多 Agent 并发辩论（报价 ⇄ 设计 ⇄ 采购）与多节点 Time-Travel 回放时，再平滑切换至 LangGraph + `PostgresSaver`。

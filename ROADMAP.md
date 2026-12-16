# RenoFlow 路线图（Public Roadmap）

本文档维护 RenoFlow 的已交付里程碑与后续公开规划，供贡献者、二次开发团队与垂直行业 Fork 使用者了解演进方向。所有「已交付」条目均对应仓库内可复现的代码、自动化测试或实测评测报告。

---

## 已交付里程碑（Shipped）

### v0.1 — 双端闭环与人机协同基线
- **全栈核心闭环**：原生微信小程序（7 页）+ Ant Design Pro v6 / Umi Max 公司后台 + FastAPI 8 领域路由 + SQLite 零配置启动。
- **Human-in-the-Loop 审批流**：需求提交与幂等重试（`IntakeReceipt`）→ AI 结构化抽取 + Pydantic 强校验 + 自动修复（≤1 次）+ 确定性置信度校准 → 人工 `/approve` 物化任务与变更草稿 → 客户本人确认变更 → 确定性客户汇报 → 客户授权驱动的营销草稿与撤权即删。
- **工程质量门禁**：`./scripts/verify-local.sh`、Docker Compose 编排、GitHub Actions CI（`backend` / `frontends` / `compose` Playwright E2E）、18 条真实模型 Agent 评测基线（18/18 通过）。

### v0.2 — 生产级 RAG、多模态视觉、AI 安全护栏与生态协议
- **混合 RAG 检索与生成忠实度闭环**：
  - 支持 PostgreSQL 16 + `pgvector`（HNSW + GIN 索引、Alembic 维度兼容迁移 `768 → 1024`）与 `text-embedding-bge-m3` 中文向量。
  - 36 题（18 篇 SOP / 70 切片）检索评测达成 Recall@1 **97.2%** / Recall@3 **100.0%** / MRR@5 **0.986**（口语子集 **94.4%**，较纯 BM25 提升 +16.6pp）。
  - 确定性引用核验（`verify_citations`）+ 双层拒答守卫（`assess_retrieval_grounding` + `detect_refusal`），24 题端到端生成评测达成 Citation Precision **100.0%**、Key Fact Coverage **100.0%**、Refusal Accuracy **100.0%**、误拒率 **0.0%**。
- **多模态视觉管道（`AI_VISION`）**：图片 EXIF/RGB/尺寸压缩预处理（`prepare_image_for_vision`）与紧凑 Schema 序列化，6 张真实家装图文样本实测 `640px` 100%（6/6）结构化解析、`768px` 已完成 5 图 100%（21/21）关键要点命中。
- **AI 安全纵深防御与生态协议**：
  - 3 层安全护栏（`guardrails.py`）：输入 Prompt Injection 拦截、附件/切片间接注入清洗、输出 RBAC PII 二次脱敏（12 项红队攻防单测）。
  - 标准 **MCP 2025-03-26** Server（Streamable HTTP `GET/POST /api/v1/mcp` + 独立 `stdio` `python -m app.mcp_stdio`），提供 5 个工具与 RBAC 知识库 Resource。
  - LLM 主备自动降级（`AI_FALLBACK_*`）、组织级日 Token 硬限额（`DAILY_TOKEN_BUDGET_PER_ORG`）、全链路 `X-Trace-Id` 可观测性与 100 轮原生状态机 vs LangGraph 1.3.3 HITL 对照实验。
- **模块化分层、双门户视觉体系与 3D 空间数字孪生**：
  - 后端分层解耦：`services/rag/` 与 `services/agent/` 按职责拆分为高内聚子模块，新增 `core/` 基础设施导出层与 `services/spatial.py` 空间拓扑服务。
  - 双门户视觉辨识体系：员工端 **Precision Architectural Slate** 工程控制台 vs 业主 PC 门户 & 微信小程序 **Warm Residential Linen/Terracotta** 温暖交付体验。
  - 交互式 **3D 装修空间数字孪生**（Three.js 程序化 3D 户型沙盘 + 施工阶段图层 + 风险/变更悬浮标记 + 无 WebGL 自动降级 2D SVG 平面图，支持 `GET/PUT /api/v1/projects/{id}/spatial-plan`）。

---

## 公开演进规划（Planned）

### v0.3 — 生产可观测增强、外部 Rerank 与真机闭环
- [ ] **外部独立 Cross-Encoder Rerank 服务实测**：对接 `bge-reranker-v2-m3` 或云端 Rerank API，补充 `docs/eval/` 消融基准对比（当前内置校准 Rerank 已支持 `AI_RERANK_URL` 配置透传）。
- [ ] **空间沙盘进阶交互**：支持员工在 3D/2D 画布上直接拖拽新增/编辑自定义 `SpatialPin`、上传真实户型图作为底图参考层，以及按房间关联工地照片附件。
- [ ] **对象存储适配层（S3 / OSS / MinIO）**：抽象 `server/app/services/files.py` 存储后端接口，支持本地卷与云对象存储无缝切换。
- [ ] **微信小程序真机验收清单闭环**：完善真实 AppID 接入指南、微信隐私授权弹窗真机回归及工地拍照直传体验。

### v0.4 — 异步任务队列与多角色协作扩展
- [ ] **异步解析与索引队列**：针对大型 PDF（>20 页）批量入库与多图 VLM 分析引入可选异步任务队列，避免长 HTTP 连接阻塞。
- [ ] **报价明细与阶段验收单结构化**：扩展 `AnalysisResult` 与项目域模型，支持分项工程量清单核对与工序验收签字留痕（保持“AI 辅助核对、人工确认”原则）。
- [ ] **多 Agent 编排条件切换（LangGraph + `PostgresSaver`）**：当业务演进至多角色辩论（设计 ⇄ 预算 ⇄ 施工）与多阶段 Time-Travel 回放时，提供基于 `services/langgraph_approval.py` 的可选持久化图引擎模式。
- [ ] **高并发压测与 PostgreSQL 连接池调优**：输出 k6 / Locust 并发基准报告，涵盖 pgvector HNSW 索引在 10k / 100k 切片规模下的 P95 召回延迟。

### v1.0 — 垂直行业可复刻底座（Fork-Ready Core）
- [ ] **领域插件化模板（Vertical Pack）**：将 `ai-prompts/`、Pydantic 领域 Schema、行业标准工具与 3D 空间模板抽象为可配置领域包，降低 Fork 到医疗诊所、律所案源、全屋定制、工程监理等高信任服务行业的改造成本。
- [ ] **合规与多租户企业治理**：细粒度审计导出、数据保留策略定时清理器、SSO/OIDC 集成及公网 HTTPS + 商业模型长期试运行验收报告。

---

## 适合首次贡献的方向（Good First Issues）

欢迎新贡献者从以下低风险、边界清晰的任务切入（提交前请先阅读 [CONTRIBUTING.md](CONTRIBUTING.md)）：

1. **评测用例扩充（`examples/eval/`）**：
   - 在 `examples/eval/cases.jsonl`、`rag_cases.jsonl` 或 `rag_generation_cases.jsonl` 中补充新的家装边界案例（如地暖分集水器、智能家居零火线、老房结构鉴定）或负样本越界用例。
2. **安全红队样本补充（`server/tests/test_security_redteam.py`）**：
   - 补充新的中英文 Indirect Prompt Injection 变体或隐蔽 PII 泄露用例，并验证正常业务问句零误杀。
3. **家装知识库 SOP 文档补充（`examples/kb/`）**：
   - 新增标准化 Markdown SOP（含清晰 `#`/`##` 标题层级与可量化验收数值），并运行 `scripts/eval_rag.py` 确认未拉低既有 36 题 Recall@1。
4. **空间沙盘户型模板扩展（`server/app/services/spatial.py`）**：
   - 为一居室公寓、三居双卫或复式户型增加预设房间拓扑布局生成器与对应单元测试。
5. **垂直行业 Fork 示例配置**：
   - 参考 [docs/FORK_AND_CUSTOMIZE.md](docs/FORK_AND_CUSTOMIZE.md) 贡献一个非家装垂直场景的 Prompt + Schema 适配示例。

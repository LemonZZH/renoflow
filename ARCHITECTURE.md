# RenoFlow 系统架构说明书（Full-Stack & AI Agent Architecture）

RenoFlow 是一套面向家装交付与高信任服务行业的开源全栈 AI 协作系统，由 **原生微信小程序（7 页）+ Ant Design Pro v6 / Umi Max 双门户 PC Web + FastAPI 分层后端 + PostgreSQL 16 / pgvector 混合 RAG 与多模态 Agent 引擎** 组成。

---

## 1. 系统定位与核心设计原则

1. **人机协同（Human-in-the-Loop by Design）**：
   - AI 负责结构化抽取、跨文档检索、风险识别与草稿建议，**绝不越过人工审批直接改写正式业务状态**。
   - 所有分析结果强制 `requires_human_review=true`，经企业成员 `/approve` 后才幂等物化任务与变更草稿；变更最终必须由业主本人确认（`awaiting_customer → confirmed/rejected`）。
2. **服务端 RBAC 优先（RBAC-First & Tenant Isolation）**：
   - 前端路由守卫与菜单隐藏仅作体验优化，所有数据读写、附件下载、RAG 切片检索、Function Calling 工具调用、MCP Resource 与输出 PII 脱敏均在服务端以 `organization_id` + 5 角色策略强校验。
3. **零 Mock 生产约束（Zero-Mock Production）**：
   - 业务代码不包含 Mock AI 回答或免密登录绕过；公开体验能力严格隔离在 `DEMO_MODE=true` 临时沙箱（`demo-*` 组织 + 单 IP 频控 + 日额度上限），正式环境仅允许密码哈希登录与微信 `jscode2session`。
4. **可复刻模块化（Fork-Friendly Modularity）**：
   - 提示词外置至 `ai-prompts/`，领域工具、空间拓扑、RAG 检索、安全护栏与双门户主题解耦为高内聚模块，可按 [docs/FORK_AND_CUSTOMIZE.md](docs/FORK_AND_CUSTOMIZE.md) 快速改造为诊所、律所、全屋定制或工程监理底座。

---

## 2. 全栈多端系统总览图

```mermaid
flowchart TB
    subgraph Clients["多端入口与外部生态"]
        MP["原生微信小程序 (7 页 · Warm Residential)\nwx.login · 户型空间进度图 · 效果图确认 · 每日巡检"]
        STAFF["PC 企业控制台 (RenoFlow Pro Studio)\nAntD Pro v6 · Precision Slate · 3D X-Ray · Render Studio · AI 巡检"]
        CUST["PC 业主门户 (RenoFlow · 我的家)\nWarm Linen · 4 阶段旅程 · 3D X-Ray · 效果图 · 隐蔽档案"]
        MCPCLI["外部 AI 客户端 (Claude / Cursor)\nMCP 2025-03-26 (Streamable HTTP / stdio)"]
    end

    EDGE["边缘反代与 HTTPS 终止\nCaddy (flush_interval -1) / Cloudflare Tunnel"]
    NGINX["同源静态与反向代理 (admin/nginx.conf)\n前端 SPA 托管 · /api 转发 · proxy_buffering off (SSE)"]

    subgraph Backend["FastAPI 分层后端 (server/app/)"]
        MW["中间件层: CORS · X-Trace-Id 注入与响应回传 · 结构化日志"]
        ROUTERS["9 领域路由 (routers/)\nsystem · auth · intakes · projects · marketing · knowledge · observability · mcp · studio"]
        DEPS["共享依赖与策略闸门 (deps.py / workflow.py)\nRBAC · owned() · 幂等回执 · 频控 · 组织日 Token 预算"]
        subgraph Services["高内聚领域服务层 (services/)"]
            AGENT["agent/ (有界抽取 · 流式 · 校准 · 主备降级)"]
            RAG["rag/ (切片 · bge-m3 · 混合 RRF · 校准 Rerank · 工具 · 双层拒答 · 引用核验)"]
            GUARD["guardrails.py (输入拦截 · 间接清洗 · 输出 RBAC 脱敏)"]
            TOOLS["tools.py (Function Calling 4 工具 · 读写分离)"]
            MCPSRV["mcp_server.py (MCP 5 工具 + RBAC Resources)"]
            SPATIAL["spatial.py + catalog.py (3D 拓扑 · 31 SKU BOM · 6 大隐蔽 X-Ray)"]
            STUDIO["render_studio.py + vision_inspector.py (3D->效果图 · VLM 主动质检)"]
            LG["langgraph_approval.py (可选 HITL 对比图引擎)"]
        end
        CORE["基础设施核心层 (core/ · models.py · schemas.py)\nconfig · db · security · tracing · SQLAlchemy ORM (19 表)"]
    end

    subgraph Data["存储与索引层"]
        SQLITE[("SQLite 零配置\n(本地开发 / 轻量容器)")]
        PG[("PostgreSQL 16 + pgvector\n(HNSW 1024d + GIN tsvector + Alembic)")]
        FS[("本地持久卷 Uploads\n(20MB 限额 · 真实 MIME 校验 · renders/)")]
    end

    subgraph AIUpstream["外部 / 本地 AI 推理上游"]
        LLM["Primary LLM / VLM\n(OpenAI 兼容 / LM Studio / Ollama)"]
        FALLBACK["Fallback LLM\n(AI_FALLBACK_* 自动熔断切换)"]
        EMB["中文 Embedding 服务\n(text-embedding-bge-m3 1024d / hash)"]
        IMG["图像生成上游\n(AI_IMAGE_* OpenAI 兼容 / prompt_ready 诚实降级)"]
    end

    MP --> EDGE
    STAFF --> EDGE
    CUST --> EDGE
    MCPCLI --> EDGE
    EDGE --> NGINX
    NGINX --> MW
    MW --> ROUTERS
    ROUTERS --> DEPS
    DEPS --> Services
    Services --> CORE
    CORE --> SQLITE
    CORE --> PG
    CORE --> FS
    AGENT --> LLM
    AGENT -. "429/5xx/超时重试耗尽" .-> FALLBACK
    RAG --> EMB
    RAG --> LLM
    STUDIO --> LLM
    STUDIO -. "已配置 AI_IMAGE_*" .-> IMG
```

---

## 3. 后端分层目录蓝图（`server/app/`）

后端采用清晰的四层架构：**路由接入层 → 依赖与工作流策略层 → 领域服务包 → 基础设施核心层**，并通过 `server/tests/test_router_registry.py` 强制保证 **9 领域路由 / 68 条注册路由** 零冲突、无遗漏（全套后端自动化测试 **100 / 100** 通过，含 `server/tests/test_spatial_plan.py` 空间沙盘测试与 `server/tests/test_studio_pipeline.py` 选品/效果图/AI 视觉巡检端到端测试）：

```text
server/app/
├── main.py                       # FastAPI 应用装配、生命周期启动、X-Trace-Id 与 CORS 中间件
├── mcp_stdio.py                  # 独立 stdio MCP Server 入口 (python -m app.mcp_stdio)
├── routers/                      # 【接入层】9 个高内聚领域路由模块 (共 68 条注册路由)
│   ├── system.py                 #   /healthz · /agent/tools · DELETE /me/data (含级联清理 Studio 记录)
│   ├── auth.py                   #   demo/password/wechat 登录 · /auth/me · /directory · /staff 治理
│   ├── intakes.py                #   附件上传下载 · 需求提交 · 同步/SSE 分析 · 线索 · /analyses/{id}/approve
│   ├── projects.py               #   线索转项目 · 项目详情 · spatial-plan GET/PUT · 任务 · 变更 · 进度汇报
│   ├── marketing.py              #   客户营销授权/撤权 · 营销草稿生成与编辑
│   ├── knowledge.py              #   文档上传/索引/Seed · 会话历史 · 同步/SSE RAG 问答
│   ├── observability.py          #   /audit-events · /observability/summary · /observability/traces/{trace_id}
│   ├── mcp.py                    #   Streamable HTTP MCP 2025-03-26 端点 (GET/POST /api/v1/mcp)
│   └── studio.py                 #   Router #9: 产品库 / 服务套餐 / 效果图 Studio / 每日 AI 视觉工地巡检 (12 路由)
├── deps.py                       # 【策略层】共享依赖、DEMO 频控/额度、日 Token 预算、SSE 帧与分析执行器
├── workflow.py                   # 【工作流层】owned() 租户/归属校验 (含已发布巡检图片放行)、audit()、materialize()
├── services/                     # 【领域服务层】核心 AI 与业务逻辑包
│   ├── agent/                    #   结构化抽取 Agent 包
│   │   ├── __init__.py           #     统一兼容导出全部公开/内部符号
│   │   ├── metrics.py            #     CallMetrics、分阶段耗时、Token/成本估算与重试退避
│   │   ├── calibration.py        #     画像抽取、风险/变更检测与确定性置信度上限校准
│   │   ├── client.py             #     OpenAICompatibleProvider (同步/SSE · 主备降级 · VLM)
│   │   └── extractor.py          #     parse_analysis_with_metrics · stream_analysis · 营销/汇报生成
│   ├── rag/                      #   混合 RAG 引擎包
│   │   ├── __init__.py           #     统一兼容导出全部公开/内部符号
│   │   ├── constants.py          #     家装标准主题、拒答模式、Prompt 与停用词配置
│   │   ├── chunking.py           #     文档切片与页码/章节上下文保留
│   │   ├── embeddings.py         #     hash / OpenAI bge-m3 向量化与陈旧切片刷新
│   │   ├── retrieval.py          #     RBAC permitted_documents · BM25 · pgvector · RRF · 校准 Rerank
│   │   ├── citations.py          #     verify_citations 引用核验 · assess_retrieval_grounding · detect_refusal
│   │   ├── tools.py              #     知识库会话工具定义、标准工序检索、名录 @ 提及与 RBAC 禁词收集
│   │   ├── chat.py               #     多轮 Agentic RAG 对话流 (run_knowledge_chat_stream / answer_with_citations)
│   │   └── seed.py               #     内置家装 SOP 知识库幂等导入 (seed_builtin_kb / index_document)
│   ├── catalog.py                #   标准化家装产品库 (31 SKUs: 家电/家具/定制柜/硬装套装)
│   ├── spatial.py                #   3D 装修空间数字孪生合成、BOM 预算核算与 6 大隐蔽工程管理
│   ├── render_studio.py          #   3D->效果图双语提示词编译、AI_IMAGE_* 生图与 prompt_ready 诚实降级
│   ├── vision_inspector.py       #   多模态 VLM 每日工地实拍质检与 3D 空间进度/风险锚点自动回写
│   ├── guardrails.py             #   三层 AI 安全护栏 (输入注入拦截 · 间接清洗 · 输出 RBAC PII 脱敏)
│   ├── tools.py                  #   Function Calling 4 工具注册表、紧凑 Schema 压缩与幂等提案队列
│   ├── mcp_server.py             #   MCP 2025-03-26 JSON-RPC 2.0 分发器 (5 工具 + 知识库 Resources)
│   ├── langgraph_approval.py     #   LangGraph 1.x HITL 审批流对照实现 (可选依赖)
│   ├── parsers.py                #   TXT/MD/PDF/DOCX 解析与 AI_VISION 图片压缩预处理
│   ├── files.py                  #   20MB 上传大小校验、真实 MIME 校验与安全存储
│   ├── passwords.py              #   scrypt 密码哈希与恒定时间校验
│   └── wechat.py                 #   微信 jscode2session 服务端换取 openid
├── core/                         # 【基础设施核心层】统一导出 config / db / security / tracing
│   └── __init__.py
├── config.py                     # Pydantic Settings 全局配置 (含 AI_IMAGE_* 图像生成配置)
├── db.py                         # SQLAlchemy 引擎、SQLite 兼容升级与 PostgreSQL+pgvector 索引治理
├── security.py                   # JWT 签发校验、5 角色 RBAC 矩阵与名录脱敏序列化
├── tracing.py                    # ContextVar X-Trace-Id 传播与细粒度错误分类
├── models.py                     # 19 张 SQLAlchemy 2.0 实体表 (含 Project.spatial_plan_json / service_tier, RoomRender, SiteInspection)
└── schemas.py                    # 严格 extra="forbid" Pydantic 输入输出、SpatialPlan 与 Studio 合约
```

---

## 4. 双门户前端与三端协同架构

RenoFlow 在端侧采用 **「一个后端契约、两套身份视觉、三端透明协同」** 策略（完整 Token 与组件规范见 [docs/UI_DESIGN_SYSTEM.md](docs/UI_DESIGN_SYSTEM.md)，3D-to-Render 与每日 AI 视觉巡检端到端设计见 [docs/RENDER_AND_INSPECTION_ARCHITECTURE.md](docs/RENDER_AND_INSPECTION_ARCHITECTURE.md)）：

| 端侧 / 门户 | 技术栈与模块化目录 | 视觉语言 | 核心能力 |
| --- | --- | --- | --- |
| **PC 企业控制台** (`admin/src/pages/{Overview,Leads,LeadDetail,Projects,ProjectWorkspace,Knowledge,Marketing,Audit,Staff}.tsx`) | React + Ant Design Pro v6.0.3 + Umi Max + Three.js（`React.lazy` 按需拆包）<br/>模块包：`components/spatial/`（7 文件）、`components/knowledge/`（3 文件）、`components/studio/`（3 文件） | **Precision Architectural Slate**（`#0F172A` 深色导航轨 + `#2563EB` 蓝图高亮 + `#F4F6FA` 画布） | Executive KPI 概览、线索与 AI 人工核对审批、项目 **8 分区**（含可编辑 **3D X-Ray 空间沙盘** + 产品库选配抽屉 + **效果图方案 Studio** + **每日 AI 视觉工地巡检** + 套餐切换）、多轮 RAG 知识库与工具轨迹、`/audit` 观测指标（P50/P95/Token 预算/降级次数/Trace Drawer）、员工账号治理 |
| **PC 业主门户** (`admin/src/pages/Customer.tsx`) | 独立 `/customer` 布局 + AntD `ConfigProvider` + `.rf-customer-portal` + 复用 `components/spatial/` 与 `components/studio/` | **Warm Residential Linen**（`#FAF7F2` 暖麻底 + `#FFFDF9` 纸卡 + `#C26D3D` 陶土主色 + `#2E6F5E` 鼠尾草进度） | 业主问候与 **4 阶段装修旅程条**、VIP 云监理权益条、待您确认变更醒目横幅、**只读 3D + X-Ray 施工沙盘**（含 2D SVG 自动降级）、**空间效果图与线上确认**、**每日工地巡检直播 & 隐蔽工程数字档案**、需求提交与营销撤权 |
| **原生微信小程序** (`miniprogram/pages/{index,intake,result,projects,project,change,privacy}/`) | 微信原生 TypeScript + WXML/WXSS（`__usePrivacyCheck__: true`；`wx.downloadFile` Bearer 鉴权拉图） | **Warm Residential Linen**（与 PC 业主门户色板 100% 对齐） | 我的家首页 4 阶段旅程、**VIP 云监理标识条**、交互式户型进度图与 **3 子标签房间检查器**（施工与锚点 / 硬软装清单 / 隐蔽工程）、**空间效果图画廊**（一键确认/反馈）、**每日工地巡检直播卡片**、变更确认与隐私自管理 |

- **PC 端高内聚前端模块拆解（`admin/src/components/`）**：
  - `components/spatial/`：`types.ts`、`textures.ts`、`glbLoader.ts`（23 套离线 `.glb` 动态加载 SKU）、`sceneBuilder.ts`（6 大隐蔽工程 X-Ray 透视几何）、`Floorplan2D.tsx`、`RoomInspector.tsx`（3 子标签 + 锚点编辑 + 隐蔽状态切换）、`CatalogPickerDrawer.tsx`（31 SKU 家具/家电/硬装选配抽屉），由 `SpatialTwin3D.tsx` 统一装配并经 `React.lazy` 独立拆包。
  - `components/knowledge/`：`markdownRender.tsx`、`TraceStepsPanel.tsx`、`DocManagerDrawer.tsx`。
  - `components/studio/`：`RenderStudioPanel.tsx`（3D 截图锁定 → 编译/生图/上传/业主确认）、`SiteInspectionPanel.tsx`（VIP 套餐档位 + 每日实拍打卡 + AI 视觉质检卡片 + 隐蔽档案）、`AuthImage.tsx`（Bearer 鉴权安全图片渲染器）。
- **认证与会话隔离**：PC 端 `RequireSession` 在首次进入及刷新时强制请求 `GET /api/v1/auth/me` 验证真实服务端身份，本地 `localStorage` 中的角色标签**不授予任何权限**；企业与业主令牌独立存储，切换体验互不污染。

---

## 5. 存储与索引策略（SQLite vs PostgreSQL 16 + pgvector）

RenoFlow 通过 `DATABASE_URL` 在“零配置本地体验”与“生产级向量混合检索”之间无缝切换：

| 维度 | SQLite 零配置模式（默认） | PostgreSQL 16 + `pgvector` 模式（生产推荐） |
| --- | --- | --- |
| **适用场景** | 本地开发、单元测试、单机快速体验 | 生产部署、公开 Demo、大规模中文 SOP 混合检索 |
| **启动与迁移** | `Base.metadata.create_all()` + `ensure_compat_schema()` 幂等补列（含 `PRAGMA foreign_keys=ON`、`busy_timeout=5000`） | Alembic 迁移链：`20261210_0001_initial_pgvector` → `20261216_0002_embedding_dim_compat` → `20261217_0003_project_spatial_plan` → `20261217_0004_studio_renders_inspections` + `ensure_compat_schema()` 维度自适应兼容 |
| **向量存储与检索** | `knowledge_chunks.embedding_json`（JSON 数组应用层余弦计算） | 原生 `embedding vector(1024)` 列 + **`ix_knowledge_chunks_embedding_hnsw`**（`USING hnsw (embedding vector_cosine_ops)`） |
| **全文与词法索引** | 应用层中文分词 + 虚词过滤 + BM25 | **`ix_knowledge_chunks_content_tsv`**（`USING gin (to_tsvector('simple', content))`）+ 章节标题加权 BM25 |
| **维度升级容错** | 自动记录 `embedding_model` / `embedding_dim`，不匹配时触发刷新 | 当 `AI_EMBEDDING_DIM` 从 768 切至 1024 时自动重建 `vector(1024)` 与 HNSW 索引并标记旧切片重算 |
| **实测计划证据** | — | 70 切片 `EXPLAIN (ANALYZE, BUFFERS)`：精确排序 `1.313 ms`，HNSW Index Scan `0.714 ms`（见 `docs/eval/rag-eval-20261216.md`） |

---

## 6. 安全隔离、全链路可观测性与部署拓扑

### 6.1 多租户与安全纵深体系
- **租户强隔离**：19 张核心业务表（含 `room_renders`、`site_inspections`）全部携带 `organization_id` 索引，`owned()` 对跨组织或跨客户越权统一返回 `HTTP 404`（防止资源 ID 枚举）；效果图图片与已发布工地巡检实拍图均通过 Bearer 鉴权接口隔离分发，草稿对业主不可见。
- **认证与凭证安全**：员工密码采用 `scrypt` 哈希；JWT（`HS256`, 7 天有效期）使用生产强制 ≥32 字符的 `SECRET_KEY`；微信小程序仅存储 `openid` 业务映射，**绝不持久化 `session_key`**。
- **AI 三层护栏**：输入 Prompt Injection 拦截 + 附件/RAG 切片间接注入清洗 + 输出 RBAC PII 二次脱敏，详见 [docs/AGENT_ARCHITECTURE.md](docs/AGENT_ARCHITECTURE.md#4-三层纵深-ai-安全护栏serverappservicesguardrailspy)。

### 6.2 全链路可观测性（Observability）
- **`X-Trace-Id` 贯通全栈**：`trace_middleware` 校验或生成 `tr-<12hex>`，通过 `ContextVar`（并规避 Starlette 同步流式生成器跨 Context 重置陷阱）贯穿 HTTP 响应头、结构化 JSON 日志、`AnalysisRun.meta_json`、`KnowledgeMessage.trace_id` 与 `AuditEvent.detail_json`。
- **分阶段耗时与错误分类**：记录 `prepare_ms / tool_ms / llm_ms / validate_ms / repair_ms / total_ms`，将所有异常收敛为稳定枚举（含 `output_truncated`、`vision_disabled`、`vision_unsupported` 等）。
- **可观测聚合面板**：`GET /api/v1/observability/summary` 聚合完成率、P50/P95 延迟、Token 与估算成本、错误分布、**`fallback_runs` 主备降级次数**以及 **`today_tokens_used / daily_token_budget_limit` 当日组织预算水位**；`/audit` 页面点击任意 `Trace ID` 可在右侧 Drawer 完整回溯事件时间线与工具轨迹。

### 6.3 四种标准部署拓扑（`deploy/`）

| 拓扑模式 | 编排文件 | 网络与安全特征 | 典型用途 |
| --- | --- | --- | --- |
| **1. 本地源码开发** | `uvicorn` (:8011) + Umi `npm run dev` (:5174) | 本机回环、热重载、SQLite 零配置 | 日常功能开发、快速跑 `pytest` 与单页调试 |
| **2. 本机 Docker 快速启动** | `docker-compose.yml`（可选叠加 `deploy/docker-compose.pg.yml`） | 端口仅绑定 `127.0.0.1`，Nginx 同源 `/api` 代理 | 一键本地演示、Playwright E2E 与 pgvector 评测 |
| **3. 公网面试沙箱（Cloudflare Tunnel）** | `docker-compose.yml` + `deploy/docker-compose.pg.yml` + `deploy/docker-compose.demo.yml` + `deploy/docker-compose.demo-tunnel.yml` | 零公网端口暴露，`cloudflared` 同网直连 `admin:80` 自动 HTTPS；开启 `DEMO_MODE=true` 独立 `demo-*` 沙箱、IP 频控、每日额度与定时清理 | 零服务器成本公网在线体验 |
| **4. 生产 HTTPS 自托管** | `docker-compose.yml` + `deploy/docker-compose.pg.yml` + `deploy/docker-compose.prod.yml` + `deploy/Caddyfile.example` | `APP_ENV=production`、`DEMO_MODE=false`；Caddy 自动签发续期 TLS 并配置 `flush_interval -1` 保障 SSE；配合 `scripts/backup.py` / `restore.py` 做一致性快照备份 | 企业正式试运行与私有化部署 |

# RenoFlow Mini

[![Checks](https://github.com/LemonZZH/renoflow/actions/workflows/ci.yml/badge.svg)](https://github.com/LemonZZH/renoflow/actions/workflows/ci.yml)

面向家装公司与客户的开源 AI 协作工程应用：原生微信小程序 + Ant Design Pro v6 / Umi Max 公司后台 + FastAPI。全面对接真实 OpenAI 兼容 / 本地大模型与中文 Embedding 服务，支持账号密码 / 微信登录 / 独立隔离 `DEMO_MODE` 沙箱，业务代码不包含 Mock AI 或免密 Mock 登录。

客户主动提交需求和附件 → AI 结构化整理与工具调用 → 工作人员核对审批 → 线索转项目 → 任务与变更 → 发布客户进度 → 客户授权后生成可编辑营销草稿。AI 建议不直接执行，变更最终由客户确认，营销内容只供人工复制发布。

## 工程数据速览

| 维度 | 已验证指标 | 证据与复现入口 |
| --- | --- | --- |
| **自动化测试与 CI** | **142 / 142** 后端 `pytest`（**11 领域 / 85 条路由**零冲突，含预算资金台账、整改闭环 RBAC、空间 Copilot 双轨、户型图建 3D、A/B 方案、MCP 7 工具）+ **微信小程序 11 页编译与 6 组业务/语音单测** + 前端 Biome / TypeScript / `unslop-anything` 0 findings | [`scripts/verify-local.sh`](scripts/verify-local.sh) · [`.github/workflows/ci.yml`](.github/workflows/ci.yml) |
| **微信小程序全周期闭环（11 页 · 4 Tab）** | 基于 Gemini 深度竞品调研与 **Google Stitch 11 屏 + Apple Liquid Glass v3 双端统一设计**（iOS 26 / Apple Home 液态毛玻璃 × 苹果蓝全圆角胶囊 × 零硬框卡片），覆盖：**AI 装修避坑与工艺顾问**（混合 RAG + `[文档 p.页码]` 引用核验）、**预算与资金台账**（合同基价 + 变更自动滚入 + 分期里程碑）、**验收与整改闭环 Snag List**（复验销项 / 退回重改 / 自拍上报）、**新家数字护照**（10 年隐蔽维保 + 6 规则校核 + 一键复制摘要） | [`miniprogram/app.json`](miniprogram/app.json) · [`docs/research/miniprogram-deep-research-20270102.md`](docs/research/miniprogram-deep-research-20270102.md) |
| **3D/2D 空间孪生与 6 规则校核** | **23 款程序化 PBR 家具** + 第一人称漫游 & 06:00–18:00 日照/夜景灯光 + **6 种实时 PBR 地材（含 5% 损耗算量）** + **2D/3D 拆改隔墙（承重外墙保护）** + 2D 毫米拖拽调尺寸/测距 + 标准 **`.GLB` 3D 导出** & **BOQ CSV 报价表导出** + **6 规则确定性安全校核** + 多方案 **A/B 快照对比** | [`admin/src/components/SpatialTwin3D.tsx`](admin/src/components/SpatialTwin3D.tsx) · [`server/app/services/spatial_validator.py`](server/app/services/spatial_validator.py) |
| **Spatial Copilot & 户型图建 3D** | **自然语言 3D 空间 Copilot**（`POST /spatial-plan/ai-command`，4 复合指令快路径 **`2.37 ms`** + 复杂口语 LLM 1-shot 修复兜底 + 6 规则安全闸门）；**户型图上传建 3D**（`POST /spatial-plan/import-floorplan`，VLM + 图幅比例模板双轨，防碰撞 SKU 装配评测 **5/5 均达 100 分**、面积误差 `0.0%–0.2%`） | [`server/app/services/spatial_copilot.py`](server/app/services/spatial_copilot.py) · [`docs/eval/floorplan-import-eval-20261229.md`](docs/eval/floorplan-import-eval-20261229.md) |
| **效果图、甘特图与交付手册** | 效果图工作室支持 **3D 底图 ↔ 实景卷帘对比滑块** + **360° 全景环视**；任务页内置 **52 天标准施工工序甘特图与关键路径**；**《新家竣工交付与 10 年隐蔽工程维保手册》**（`GET /handover-dossier`）员工/业主双端可用 | [`admin/src/components/studio/BeforeAfterCompare.tsx`](admin/src/components/studio/BeforeAfterCompare.tsx) · [`admin/src/components/studio/ConstructionGantt.tsx`](admin/src/components/studio/ConstructionGantt.tsx) |
| **多模态模型迭代闭环** | **Whisper ASR**（`large-v3-turbo` 5 场景热加载 `~0.5s`；内置家装热词+纠偏后术语命中 **`81.2% → 100%`**、字准 **`99.2%`**）；**工地 VLM 质检**（`qwen2.5-vl-7b` 1-shot 修复 + 分阶段上限 + 单调隐蔽状态机，复测 **`15/15` 零降级、0 状态倒退**）；**二阶段语义护栏**（20 题召回 **`41.7% → 91.7% → 100%`**、良性误杀 **`0%`**、F1 **`100%`**） | [`asr-eval`](docs/eval/asr-eval-20261217.md) · [`site-vision-eval`](docs/eval/site-vision-eval-20261217.md) · [`semantic-guardrail-eval`](docs/eval/semantic-guardrail-eval-20261217.md) |
| **统一设计系统（SSoT）** | 根目录 [`DESIGN.md`](DESIGN.md) 确立 **Apple Liquid Glass v3 苹果液态毛玻璃（`#F5F5F7` 日光浅灰底 × 磨砂液态玻璃浮层 × `#1D1D1F` 钛墨黑 × `#0071E3` 苹果蓝胶囊）** 规范，PC 与微信小程序共享单一 Token 源（0 off-spec hex / `unslop-anything` 0 findings） | [`DESIGN.md`](DESIGN.md) · [`admin/src/theme/tokens.ts`](admin/src/theme/tokens.ts) · [`miniprogram/utils/theme.ts`](miniprogram/utils/theme.ts) |
| **RAG 混合检索评测** | **36 题**（18 篇 SOP / 70 切片，`pgvector` + `bge-m3` 1024d）总体 Recall@1 **97.2%** / Recall@3 **100.0%** / MRR@5 **0.986**；口语痛点 **94.4%**（vs BM25 `77.8%`，+16.6pp），均耗 **53.34 ms** | [`docs/eval/rag-eval-20261216.md`](docs/eval/rag-eval-20261216.md) · [`scripts/eval_rag.py`](scripts/eval_rag.py) |
| **RAG 端到端生成评测** | **24 题**（14 可答 + 10 负样本，`qwen3.8-27b`）Citation Precision **100.0%**（`35/35` 零幻觉引用）、Key Fact Coverage **100.0%**（`43/43`）、Refusal Accuracy **100.0%**（`10/10`）、误拒率 **0.0%** | [`docs/eval/rag-gen-eval-20261216.md`](docs/eval/rag-gen-eval-20261216.md) |
| **多模态视觉实测** | **6 张**真实家装图文样本（报价单/水电隐患/闭水表/户型图/变更单/验收单，`AI_VISION=true`）：`640px` 结构化解析 **100% (6/6)**，`768px` 已完成 5 图关键要点 **100% (21/21)** | [`docs/eval/vision-eval-20261216.md`](docs/eval/vision-eval-20261216.md) · [`scripts/eval_vision.py`](scripts/eval_vision.py) |
| **Agent 基线与编排对比** | **18 / 18** 真实模型基线通过（Schema 压缩降 **21.5%** Prompt Token）；**100 轮**原生状态机 vs LangGraph 1.3.3 HITL 实测对照（`2.08 ms` vs `2.05 ms` p50，0 vs +24 依赖） | [`docs/AGENT_ARCHITECTURE.md`](docs/AGENT_ARCHITECTURE.md) · [`docs/LANGGRAPH_COMPARISON.md`](docs/LANGGRAPH_COMPARISON.md) |
| **安全护栏与 MCP 生态** | 输入 Prompt Injection 拦截 + 附件/RAG 间接注入清洗 + 输出 RBAC PII 二次脱敏；标准 **MCP 2025-03-26**（Streamable HTTP `POST /api/v1/mcp` + `stdio`）**7 工具**（含 `inspect_spatial_plan_and_bom` 与 `validate_spatial_compliance`）+ 知识库 Resource | [`server/app/services/guardrails.py`](server/app/services/guardrails.py) · [`server/app/services/mcp_server.py`](server/app/services/mcp_server.py) |
| **并发压测与开源 DX** | 单 Worker 异步并发实测（**2,000 次请求 / 0 失败**，`c=50`：`spatial-plan` **495 QPS** / `MCP` **62 QPS** / `RAG 检索` **58 QPS**）；配备根目录 `Makefile`、`scripts/demo_mcp.py` 与 `deploy/mcp-clients.example.json` | [`docs/eval/concurrency-bench-20261217.md`](docs/eval/concurrency-bench-20261217.md) · [`Makefile`](Makefile) |
| **开源与二开文档体系** | 完整全栈架构、AI Agent 工程规范、家装业务域模型、6 步行业 Fork 指南、统一设计系统与开源治理（`ROADMAP` / `SECURITY` / `CODE_OF_CONDUCT` / Issue & PR 模板） | [`docs/FORK_AND_CUSTOMIZE.md`](docs/FORK_AND_CUSTOMIZE.md) · [`docs/BUSINESS_DOMAIN.md`](docs/BUSINESS_DOMAIN.md) |

## 系统架构

```mermaid
flowchart TB
  subgraph Clients["端侧与生态入口"]
    MP["原生微信小程序 (11 页 4-Tab · AI顾问/预算/整改/维保护照 · wx.login)"]
    ADMIN["Ant Design Pro v6 / Umi Max (公司后台 · 客户体验工作台)"]
    MCPCLIENT["外部 AI 客户端 (Claude / Cursor · MCP 2025-03-26 HTTP/stdio)"]
  end

  NGINX["Nginx 同源反向代理 (/api 转发 · 静态托管 · SSE 禁缓冲)"]

  subgraph API["FastAPI 应用层 (11 领域 85 路由 + 全链路 Trace + 预算/护栏)"]
    TRACE["X-Trace-Id 中间件 (ContextVar 传播 · 结构化 JSON 日志)"]
    ROUTERS["11 领域路由 (system / auth / intakes / projects / budget / snags / marketing / knowledge / observability / mcp / studio)"]
    GUARD["安全护栏 & 组织预算 (Prompt Injection 拦截 · RBAC 输出脱敏 · 日 Token 硬限额)"]
  end

  subgraph Core["AI 编排、工具闸门与检索层"]
    TOOLS["Function Calling & MCP 工具闸门 (只读查询 + 写提案 -> 人工审批 / 客户确认)"]
    RAG["PostgreSQL 16 + pgvector 混合 RAG (BM25 + bge-m3 RRF · 校准 Rerank · 双层拒答 + 引用核验)"]
    LLM["OpenAI 兼容推理 & 视觉模型 (同步/SSE · 主备自动降级 AI_FALLBACK_* · 自动修复 · VLM)"]
  end

  subgraph Obs["观测与审计层"]
    AUDIT["/api/v1/observability 聚合接口与 /audit 面板 (P50/P95 · Token/预算 · 降级计数 · Trace Drawer)"]
  end

  MP --> NGINX
  ADMIN --> NGINX
  MCPCLIENT --> NGINX
  NGINX --> TRACE
  TRACE --> ROUTERS
  ROUTERS --> GUARD
  GUARD --> TOOLS
  GUARD --> RAG
  TOOLS --> LLM
  TOOLS --> RAG
  RAG --> LLM
  ROUTERS --> AUDIT
  TRACE -. "trace_id / stage_timings_ms" .-> AUDIT
```

## 核心界面与评测实测

### 1. 员工端建筑工作室 & Three.js PBR 3D/2D 空间装修孪生（`/projects/:id/spatial`）

PC 员工端（**RenoFlow Pro Studio**）遵循 [`DESIGN.md`](DESIGN.md) **Apple Liquid Glass v3 苹果液态毛玻璃（macOS Sequoia 磨砂玻璃 × `#F5F5F7` 日光底 × `#0071E3` 苹果蓝胶囊）** 设计语言，内置程序化 **Three.js PBR 3D/2D 空间孪生引擎**（23 款程序化 PBR 家具、第一人称漫游、日照/夜景灯光、6 种实时地材 + 5% 损耗算量、2D 拆改隔墙与四边毫米拖拽、自然语言 AI Copilot、多方案 A/B 对比、标准 `.GLB` 与 BOQ CSV 一键导出）：

| Swiss Graphite 3D PBR 空间沙盘 | 2D 拆改隔墙与承重外墙保护 |
| :---: | :---: |
| ![员工端 3D 空间装修孪生沙盘](docs/assets/staff-3d-spatial-twin.png) | ![2D 平面拆改隔墙与开放打通](docs/assets/staff-2d-demolition-openplan.png) |
| **3D 实时开放打通（客餐厅 ↔ 厨房）** | **自然语言 Copilot 换爵士白大理石 + 开放式布局** |
| ![3D 开放式客餐厨打通效果](docs/assets/staff-3d-openplan-kitchen.png) | ![3D Spatial Copilot 实时改图与换材](docs/assets/staff-3d-copilot-marble.png) |

一键切换「隐蔽工程 X-Ray 透视」视图，实时呈现给排水管路、强弱电套管、1800mm 防水涂刷区、明装天然气红线与固定定制柜预留占位，并与「效果图方案工作室」「每日工地 AI 视觉巡检」形成完整交付闭环：

![隐蔽工程 X-Ray 3D 透视视图](docs/assets/staff-3d-xray-concealed.png)

3D 布局与 31-SKU 产品库硬软装拍板后，经 Render Studio 编译建筑摄影级提示词与跨房间风格锁（`reference_render_id`）生成可落地的写实空间效果图（下为同套「现代原木奶油风」客餐厅 / 双开门零嵌冰箱厨房 / 主卧 / 洗烘塔阳台 4 空间样板效果图）：

| 客餐厅（三人沙发 + 单椅 + 琴叶榕） | 厨房（L 型橱柜 + 双开门零嵌冰箱） |
| :---: | :---: |
| ![客餐厅效果图样板](docs/assets/renders/living-room-render.jpg) | ![厨房效果图样板](docs/assets/renders/kitchen-render.jpg) |
| **主卧（1.8m 原木床 + 通顶衣柜）** | **生活阳台（洗烘一体塔 + 实木摇椅）** |
| ![主卧效果图样板](docs/assets/renders/bedroom-render.jpg) | ![生活阳台效果图样板](docs/assets/renders/balcony-render.jpg) |

### 2. 业主端交付门户 & 原生微信小程序（11 页 · 4 Tab · Apple Liquid Glass v3）

PC 业主门户（`/customer/projects/:id`）与原生微信小程序（**RenoFlow · 我的家**）与员工端共享 [`DESIGN.md`](DESIGN.md) **Apple Liquid Glass v3 苹果液态毛玻璃（iOS 26 / Apple Home 液态磨砂浮层 × `#F5F5F7` 日光浅灰 × `#1D1D1F` 钛墨黑 × `#0071E3` 苹果蓝全圆角胶囊）** 单一设计源，覆盖 **4 阶段装修旅程、6 房间 HomeKit 风格平面制图台、A/B 预算对比、效果图 360° 全景、AI 避坑顾问（iMessage 风格 + RAG 引用溯源）、Apple Wallet 级资金台账、验收整改闭环（Snag List）与新家 10 年隐蔽维保护照**：

![业主端门户与 3D 施工沙盘](docs/assets/customer-home-3d-portal.png)

| 小程序核心交付（我的家液态玻璃英雄卡 / HomeKit 空间制图台 & 全出血渲染） | 小程序 v2 四大核心模块（AI 顾问 / 资金台账 / 验收整改 / 数字护照） |
| :---: | :---: |
| ![微信小程序核心交付屏](docs/assets/miniprogram-core-screens.jpg) | ![微信小程序 v2 四大核心模块](docs/assets/miniprogram-v2-screens.jpg) |

### 3. 知识库 RAG 多轮对话、工具轨迹与原文引用溯源（`/knowledge`）

支持多轮追问上下文补全、RBAC 文档可见性隔离、Agent 只读工具调用轨迹实时展示与 `[文档标题 p.页码]` 精准出处定位：

![知识库 RAG 多轮对话与引用溯源界面](docs/assets/knowledge-rag-workbench.png)

### 4. Agent 可观测性概览与全链路 Trace 追踪（`/audit`）

聚合 AI 执行完成率、P50/P95 延迟、Token 与估算成本及错误分类分布，点击任意 `Trace ID` 在右侧 Drawer 回溯分阶段耗时（`准备 / 工具调用 / 模型生成 / 校验校准 / 总耗时`）、工具调用轨迹与事件时间线：

![Agent 观测概览与 Trace 链路追踪 Drawer](docs/assets/audit-observability-trace.png)

### 5. RAG 36 题分类型 4 策略对比 & 中文 Embedding 受控 A/B 实测

基于 [`docs/eval/rag-eval-20261216.md`](docs/eval/rag-eval-20261216.md)（18 篇家装 SOP / 70 切片 / 36 题，`postgresql+pgvector`）真实评测数据绘制。在业主口语痛点子集上，`text-embedding-bge-m3`（1024d）+ 混合检索与校准重排达成 **94.4%** Recall@1，较纯词法 BM25（`77.8%`）提升 **+16.6 pp**，较偏英文 `nomic-embed-text-v1.5` 纯向量（`5.6%`）提升 **+88.8 pp**：

![RAG 36 题分类型 4 策略与 nomic vs bge-m3 对比图](docs/assets/rag-eval-comparison.png)

## 快速启动

安装 Docker Desktop / Docker Engine 与 Compose v2+，在项目根目录运行：

```bash
docker compose up --build -d --wait
```

无需创建 `.env`。默认后台 [http://localhost:4188](http://localhost:4188)，API 文档 [http://localhost:8011/docs](http://localhost:8011/docs)。浏览器通过 Nginx 同源 `/api` 访问后端；默认端口只绑定本机，外部访问请使用 `deploy/` 中的 HTTPS 反向代理配置。

如果端口被占用：

```bash
API_PORT=8021 ADMIN_PORT=4190 docker compose up --build -d --wait
python3 scripts/demo.py --base-url http://localhost:4190
```

本次本地交付已在忽略的 `.env` 中配置 `API_PORT=8011`、`ADMIN_PORT=4188`，因此直接启动后访问 [后台 :4188](http://localhost:4188) 与 [API 文档 :8011](http://localhost:8011/docs)。其他项目的服务未停止。

```bash
docker compose logs -f
docker compose stop           # 停止，数据保留
docker compose up -d --wait   # 继续运行
docker compose down          # 删除容器，命名卷中的数据库和附件保留
# 只有明确要清空演示数据时才使用 docker compose down -v
```

## 双方演示步骤

1. 在登录页选择「客户体验」并点击「进入客户沙箱」（需开启 `DEMO_MODE=true`），提交虚构装修需求；可添加最多 6 个附件。勾选服务资料处理同意；营销授权为独立可选项。
2. 在「我提交的需求」点击「AI 整理 / 重试」，查看结果与待确认问题；可在此授权或撤回营销使用。提交结果持久保存，刷新后仍可访问。
3. 切换「公司工作台」，选择「使用公开隔离沙箱免密体验」并进入企业沙箱，在「客户线索」打开该需求。查看原文、下载附件，修改 AI 摘要、需求、画像、待办、风险和变更后「确认并保存」，再转为项目。先转项目后审批也可，未审批不会创建正式待办。
4. 编辑任务负责人、日期及状态。导入后续项目沟通，再经人工核对生成任务与变更草稿。公司核对变更影响并提交客户确认。
5. 切换客户身份进入自己的项目，确认或拒绝待确认变更。客户看不到公司内部变更草稿和未发布报告。
6. 公司生成、编辑、发布进度汇报，客户刷新后查看。汇报是基于已确认事实和任务状态的确定性模板，不冒充真实模型生成。
7. 客户本人授权营销后，公司生成朋友圈短文、装修案例、客户跟进草稿，编辑、保存和复制。客户撤权后已有草稿会删除，继续生成被拒绝。
8. 客户可删除本人提交的需求、附件和关联项目；不包含正文的审计事件保留。
9. production 的企业管理员可在「员工账号」中创建、改密码、启停用员工；员工只能进入业务工作区，账号变更会出现在「操作记录」。

公司「导入示例线索」使用虚构客户并保存其独立客户演示会话，方便切换体验。它会替换本浏览器的客户演示会话。公司直接登记的需求标为「公司代录」，不会成为任意演示客户的项目。演示登录每次创建新身份；退出或清除浏览器/小程序存储后不能冒用旧客户编号找回资料。

## 原生微信小程序

```bash
cd miniprogram
npm ci
npm run build
npm run typecheck
npm test  # 任务进度与今日待办的纯逻辑检查
# 可选：已安装 macOS 微信开发者工具时检查 WXML/WXSS
npm run check:wechat
```

在微信开发者工具中导入 `miniprogram/`（其中 `project.config.json` 指向 `dist/`）。**11 个页面（底部 4 Tab：`我的家 / 装修项目 / AI 顾问 / 我的`）** 均已实现并按 Google Stitch + [`DESIGN.md`](DESIGN.md) 完成统一重设计：我的家、需求表单（含 Whisper 语音转写）、提交结果、我的项目、项目详情（6 房间平面细线网格 / A/B 方案对比 / 3 分段空间检查器 / 效果图与 360° 全景 / 52 天甘特图 / 工地巡检）、工程变更、**AI 装修避坑顾问（RAG 引用溯源）**、**预算与资金台账**、**验收与整改闭环（Snag List）**、**新家数字护照（10 年隐蔽维保）**、我的与隐私边界。构建会检查每页 TS/WXML/JSON、TabBar 图标与 JS 输出是否存在。

- 编辑 `utils/config.ts` 的 `API_BASE`：本次后端为 `http://localhost:8011`，也可通过后台同源地址 `http://localhost:4188` 访问。修改后重新构建。该值是源码配置，不读取根目录 `.env`。
- 模拟器的 localhost 指电脑；真机的 localhost 指手机。局域网调试须使用电脑 LAN IP、同一网络、开放端口，并仅在开发工具调试设置中关闭合法域名校验。发布必须使用配置过的 HTTPS request / uploadFile / downloadFile 域名。
- 将 `project.config.json` 的游客占位 AppID 替换为自己的 AppID；配置隐私保护指引及涉及图片/聊天文件选择的声明。选择资料前调用隐私授权，有同意和拒绝入口；不会在加载时读取剪贴板。
- `AUTH_MODE=mock` 是开发身份。`AUTH_MODE=wechat` 会调用服务端微信 `jscode2session` 并映射客户身份；必须配置真实 AppID/AppSecret、HTTPS 合法域名并完成真机验收后才能上线。
- 当前开发者工具 CLI 对 `touristappid` 返回 `APPID_ERROR`。已通过 TypeScript、页面打包以及本机官方 WXML/WXSS 编译器检查，**未完成开发者工具模拟器、真机登录、隐私弹窗、聊天选择器及微信审核验收**。

## 本地开发

需要 Python 3.13、Node.js 22。避免使用 macOS 自带的旧 Python。

```bash
cd server
python3.13 -m venv .venv
.venv/bin/pip install -r requirements.txt
.venv/bin/python -m pytest -q
.venv/bin/uvicorn app.main:app --reload --host 127.0.0.1 --port 8011
```

另开终端：

```bash
cd admin
npm ci
npm run dev  # Umi Max，默认 http://localhost:5174
# 后端使用其他端口时：
# API_PROXY_TARGET=http://127.0.0.1:8011 npm run dev
```

本地 Python 在 `server/` 下启动，读取 `server/.env`（可从根目录 `.env.example` 复制），默认数据写入 `server/data/`。Compose 在根目录读取 `.env`，并将数据路径固定到容器持久卷 `/app/data`。模型提示词在根目录 `ai-prompts/`，本地和镜像都能读取；可用 `AI_PROMPTS_DIR` 覆盖。

## 配置模型

按需复制 `.env.example` 为 `.env` 并修改（不要提交密钥）：

| 配置 | 含义 |
| --- | --- |
| `AI_PROVIDER=openai` | 默认，使用 OpenAI 兼容 Chat Completions 协议（支持云端 API 或本地网关 / LM Studio） |
| `AI_PROVIDER=ollama` | 使用 Ollama 的兼容 `/v1/chat/completions` 接口 |
| `AI_BASE_URL` | 截止 `/v1` 的地址，服务端追加 `/chat/completions` |
| `AI_MODEL` / `AI_API_KEY` | 模型名 / 服务端密钥；Ollama 可留空密钥 |
| `AI_FALLBACK_BASE_URL` / `AI_FALLBACK_MODEL` / `AI_FALLBACK_API_KEY` | 可选备选降级模型；主模型在 429/5xx/超时重试耗尽后自动无缝切换并记录 `fallback_used` |
| `AI_VISION=true` | 仅在模型支持图片时开启；内置 Pillow 等比缩放/JPEG 压缩预算控制（`AI_VISION_MAX_EDGE` 等） |
| `AI_TIMEOUT` / `AI_MAX_TOKENS` | 模型请求超时秒数（默认 `60`）与最大输出 token（默认 `5000`） |
| `AI_REASONING_EFFORT` | 可选透传推理模型的 `reasoning_effort`（如设 `none` 关闭思考消耗；留空不发送） |
| `AI_MAX_RETRIES` / `AI_RETRY_BACKOFF_SECONDS` | 429/5xx/网络超时指数退避重试次数（默认 `2`）与初始退避秒数（默认 `0.5`） |
| `AI_ENABLE_TOOLS` / `AI_MAX_TOOL_ROUNDS` | 是否启用 Function Calling 工具调用（默认 `true`）及最大轮数上限（默认 `3`） |
| `AI_EMBEDDING_PROVIDER` / `AI_EMBEDDING_MODEL` / `AI_EMBEDDING_DIM` | RAG 向量来源：`hash`（零依赖离线默认）或 `openai`（调用 `/v1/embeddings`，默认中文向量配置 `text-embedding-bge-m3` / `1024` 维） |
| `AI_INPUT_COST_PER_1M` / `AI_OUTPUT_COST_PER_1M` | 可选每百万 Token 估算单价，用于 `meta_json` 与日志成本统计 |
| `DAILY_TOKEN_BUDGET_PER_ORG` | 可选组织级每日 Token 硬限额（`0` 表示不限制；`>0` 达限返回 HTTP `429` 并写入审计） |
| `DEMO_MODE` / `DEMO_MAX_ANALYSES_PER_DAY` | 公开面试演示模式：开启独立 `demo-*` 沙箱隔离、IP 频控与每日 AI 分析额度上限 |
| `DATABASE_URL` | 默认零配置 SQLite；可切换 `postgresql+psycopg://...`（配合 `deploy/docker-compose.pg.yml` 启用 pgvector） |
| `APP_ENV` | 仅 `development` 允许演示登录；非开发环境（未启用 `DEMO_MODE` 时）拒绝 Mock AI |
| `SECRET_KEY` | 非开发环境必须提供至少 32 个字符的独立随机值 |
| `WECHAT_APP_ID` / `WECHAT_APP_SECRET` | 小程序微信登录的服务端凭据；非开发环境必须提供 |
| `WECHAT_API_BASE_URL` / `WECHAT_TIMEOUT_SECONDS` | 微信 API 地址和 code2Session 超时时间 |
| `BOOTSTRAP_ADMIN_LOGIN` / `BOOTSTRAP_ADMIN_PASSWORD` | 首次没有企业员工时创建 company_admin；密码只在首次启动时哈希保存 |
| `API_PORT` / `ADMIN_PORT` | 宿主机端口，默认 8011 / 4188 |

Docker 访问本机 Ollama 通常使用 `http://host.docker.internal:11434/v1`，本地 Python 使用 `http://localhost:11434/v1`。配置后 `docker compose up -d --force-recreate api admin`。默认请求超时 60 秒（可通过 `AI_TIMEOUT` 调整），开启截断检测（`finish_reason=length` 直接报错而非静默丢弃），格式无效最多自动修复一次，仍失败保留 `needs_review` 并支持人工补录；并对分析结果补充了基于有效装修事实完整度的确定性置信度上限校准（无有效事实时 `<= 0.3`，缺少核心画像字段时 `<= 0.7`）。

### 模型联调、工具调用与 RAG 评测现状（保持边界）

- **已完成**：
  - **双本地模型服务实测**：接入局域网 LM Studio（`qwen/qwen3.8-27b` + 中文向量模型 `text-embedding-bge-m3` 1024 维，历史基线含 `text-embedding-nomic-embed-text-v1.5` 768 维对照）与本地 OpenAI 兼容网关完成同步分析、**SSE 流式输出**（`/api/v1/intakes/{id}/analyze/stream`）、指数退避重试、Token/估算成本记录及失败自动修复（`repaired=true`）实测；保留 18 条 Agent 评测基线（`18/18` 通过，见 [Agent 评测基线](docs/eval/README.md) 与 [2026-12-01 基线报告](docs/eval/agent-eval-20261201.md)）。
  - **Function Calling 与审批流衔接**：注册 4 个 JSON Schema 业务工具（只读：`query_project_history`、`lookup_renovation_standard`、`search_knowledge_base`；写提案：`propose_approval_action`），写提案仅写入带幂等去重的审批队列、经人工 `/approve` 后物化，已覆盖缺字段、错类型、重复执行、越权四类自动化失败测试，并在真实模型上完成 2 轮 5 次工具调用到审批落库验证。
  - **PostgreSQL + pgvector 与 RAG 全链路**：支持 `DATABASE_URL` 切换 PostgreSQL 16 + `pgvector`（含 Alembic 迁移 `20261210_0001` → `20261216_0002` 支持 `768→1024` 维兼容升级、`deploy/docker-compose.pg.yml`、HNSW 与 GIN 索引及 `EXPLAIN (ANALYZE, BUFFERS)` 实测），实现文档解析切片（保留来源与页码）→ 上下文注入中文 Embedding（`text-embedding-bge-m3`, dim=1024）→ BM25 + 向量 RRF 混合检索 → 量纲校准 Rerank → 带 `[文档标题 p.页码]` 引用的回答与严格租户/角色权限过滤；18 篇 / 70 切片 / 36 条分类型（18 精确术语 + 18 口语痛点）对比评测中，`hybrid_rrf_rerank` 总体 Recall@1 达 **97.2%**（MRR@5 **0.986**，口语子集 **94.4%** vs `bm25_only` **77.8%**），见 [2026-12-16 RAG 评测报告](docs/eval/rag-eval-20261216.md)（历史基线见 [2026-12-10 报告](docs/eval/rag-eval-20261210.md)）。
  - **RAG 端到端生成质量与多模态视觉实测**：落地确定性引用核验（`verify_citations`）与双层拒答护栏（`assess_retrieval_grounding` + 受控拒答），24 题端到端生成评测达成 Citation Precision `100.0%`、Key Fact Coverage `100.0%`、Refusal Accuracy `100.0%`（见 [RAG 生成评测报告](docs/eval/rag-gen-eval-20261216.md)）；打通 `AI_VISION` 图片压缩预处理与 VLM 多模态需求分析，完成 6 张家装图文样本实测（见 [AI_VISION 实测报告](docs/eval/vision-eval-20261216.md)）。
  - **AI 安全护栏、MCP Server、高可用降级与 LangGraph 对比**：新增输入 Prompt Injection 阻断 + 附件/切片间接注入清洗 + 输出 RBAC PII 脱敏及 12 项红队测试；暴露遵循 `MCP 2025-03-26` 的 Streamable HTTP（`GET/POST /api/v1/mcp`）与独立 `stdio`（`python -m app.mcp_stdio`）RBAC MCP Server；实现同步/流式 `AI_FALLBACK_*` 主备自动降级与 `DAILY_TOKEN_BUDGET_PER_ORG` 组织级日 Token 硬限额；并完成 100 轮原生状态机 vs LangGraph 1.3.3 HITL 实测对照（见 [LangGraph 对比实验报告](docs/LANGGRAPH_COMPARISON.md)）。
  - **公开演示模式与全链路可观测性**：支持 `DEMO_MODE=true` 独立沙箱隔离、单 IP 频控与每日 AI 额度上限（见 `deploy/docker-compose.demo.yml` 与 [部署说明](deploy/README.md)）；实现全链路 `X-Trace-Id` 传播、分阶段耗时（`prepare/tool/llm/validate/repair/total`）、错误分类统计、`/api/v1/observability/{summary,traces/{id}}` 接口（含 `fallback_runs` 与当日组织 Token 预算水位）、后台 `/audit` 链路追踪面板，以及真实问题闭环记录（见 [工程故障复盘与可观测性说明](docs/POSTMORTEM.md)）。
- **尚未完成（边界）**：**尚未完成公网自有域名 HTTPS 与真实云端商业密钥长期生产部署验收、多节点 PostgreSQL 分布式高并发压测（已完成单 Worker SQLite 50 并发实测）、外部独立 Rerank 服务实测以及微信小程序真机/审核验收**。

## 验证与贡献

从仓库根目录运行完整的 4 阶段本地校验（后端 `pytest`、Admin `typecheck/lint/build`、小程序 `build/typecheck/test` 与 3D `.glb` 资产/脚本完整性检查），也可直接通过 `Makefile` 一键调用：

```bash
make verify          # 等价于 ./scripts/verify-local.sh
make demo-mcp        # 隔离端到端验证 MCP 2025-03-26 (stdio + 7 项协议与防注入检查)
make bench           # 运行 10/30/50 并发压测 (scripts/bench_concurrency.py)
make help            # 查看全部快捷命令
```

外部 MCP 客户端（Claude Desktop / Cursor / Antigravity）接入模板见 [`deploy/mcp-clients.example.json`](deploy/mcp-clients.example.json)。

该命令依次执行后端测试、公司后台类型检查/生产构建，以及微信小程序构建、类型检查和纯逻辑测试。它不会启动 Docker，也不会连接真实模型或微信账号。

要验证 production 认证和核心 HTTP 流程，可运行 `./scripts/run-local-production.sh`；它使用隔离的临时容器和本地假上游，不使用真实微信或模型凭据。

- **[全栈系统架构蓝图](ARCHITECTURE.md)**（多端拓扑、后端四层目录、存储索引、安全与部署）
- **[AI Agent 与 RAG 工程规范](docs/AGENT_ARCHITECTURE.md)**（有界 Tool Loop、混合 RAG、多模态 VLM、安全护栏、MCP、主备降级与 LangGraph 对比）
- **[家装业务规划与领域模型](docs/BUSINESS_DOMAIN.md)**（16 实体 ERD、审批与变更状态机、5 角色 RBAC 矩阵、3D 空间沙盘业务设计）
- **[3D 拍板→效果图、隐蔽工程 X-Ray 与 AI 工地巡检架构](docs/RENDER_AND_INSPECTION_ARCHITECTURE.md)**（31 SKU 产品库 BOM、多房间风格一致性、6 大隐蔽系统 5–10 年维保档案、VIP 云监理分层与隐私脱敏）
- **[开源 Fork 与垂直行业二开指南](docs/FORK_AND_CUSTOMIZE.md)**（6 步改造成齿科/律所/定制家具/工程监理等高信任 AI 协作系统）
- **[统一设计系统规范（SSoT）](DESIGN.md)**（Apple Liquid Glass v3 苹果液态毛玻璃：`#F5F5F7` 日光浅灰 × 液态磨砂浮层 × `#1D1D1F` 钛墨黑 × `#0071E3` 苹果蓝胶囊，PC 与微信小程序共享单一 Token 源）
- **[微信小程序竞品深度调研与功能演进方案](docs/research/miniprogram-deep-research-20270102.md)**（国内头部家装小程序 × 海外业主门户对标、4 大 P0 闭环架构、API 契约与 Stitch 设计简报）
- **[双端 UI 设计系统与 3D 空间交互规范](docs/UI_DESIGN_SYSTEM.md)**（双端信息架构 + Three.js 3D 沙盘交互与 WebGL 降级）
- [工程故障复盘与可观测性说明](docs/POSTMORTEM.md)（6 起真实故障闭环 + 已验证指标口径）
- [LangGraph 1.x HITL 审批流对比实验](docs/LANGGRAPH_COMPARISON.md)（原生状态机 vs LangGraph 100 轮基准与选型矩阵）
- [Agent、RAG 与多模态评测基线](docs/eval/README.md)（[Agent 基线](docs/eval/agent-eval-20261201.md) / [RAG 检索](docs/eval/rag-eval-20261216.md) / [RAG 生成](docs/eval/rag-gen-eval-20261216.md) / [图文 VLM](docs/eval/vision-eval-20261216.md) / [工地视觉巡检](docs/eval/site-vision-eval-20261217.md) / [Whisper ASR](docs/eval/asr-eval-20261217.md) / [二阶段语义护栏](docs/eval/semantic-guardrail-eval-20261217.md) / [50 并发压测](docs/eval/concurrency-bench-20261217.md)）
- [接口与状态约定](docs/API.md)；运行后的 `/docs`、`/openapi.json` 为完整接口文档
- [开源路线图](ROADMAP.md) · [安全披露策略](SECURITY.md) · [行为准则](CODE_OF_CONDUCT.md) · [贡献说明](CONTRIBUTING.md)
- [后台框架迁移计划](docs/ADMIN_FRAMEWORK_PLAN.md) · [实际验收记录](docs/VERIFICATION.md) · [隐私与部署限制](docs/PRIVACY.md) · [真实试运行部署准备](deploy/README.md)

```bash
# 连接正在运行的 Mock 服务，创建独立虚构数据，可重复运行
python3 scripts/demo.py --base-url http://localhost:4188
# 运行 18 条 Agent 用例评测（需先启动服务并配置模型）
python3 scripts/eval_agent.py --base-url http://localhost:8011
# 运行 36 条 RAG 检索策略分类型对比评测（BM25 / Vector / Hybrid RRF / Rerank）
server/.venv/bin/python scripts/eval_rag.py
# 浏览器端到端验证（创建虚构数据，不修改真实资料）
cd admin
npx playwright install chromium
E2E_BASE_URL=http://localhost:4188 npm run test:e2e
E2E_BASE_URL=http://localhost:4188 npm run test:routes
E2E_BASE_URL=http://localhost:4188 node scripts/intake-recovery-e2e.mjs
E2E_BASE_URL=http://localhost:4188 npm run test:visual
```

后台基于官方 Ant Design Pro **v6.0.3** 模板，使用 Umi 路由/布局/访问控制/请求/模型，以及 ProTable、ProForm、ModalForm、DrawerForm。模板出处与裁剪范围见 `admin/UPSTREAM.md`，MIT 版权声明保留在 `admin/LICENSE.ant-design-pro`。没有启用模板的演示 API、模拟用户或分析追踪。

后台 URL 可以直接访问及刷新：`/overview`、`/leads`、`/leads/:id`、`/projects`、`/projects/:id/overview`、`/projects/:id/materials`、`/projects/:id/tasks`、`/projects/:id/reports`、`/projects/:id/marketing`、`/marketing`、`/knowledge`、`/audit`。浏览器客户使用独立的 `/customer` 与 `/customer/projects/:id` 布局。每次初次访问根据真实 `/auth/me` 校验身份，本地存储中的角色不会授予权限。

浏览器回放保留上传、丢失响应后重试、人工审批、任务、客户变更确认、报告、三类草稿、复制、撤权和窄屏检查。路由专项覆盖未登录深链接、刷新、客户访问企业 URL、角色/令牌失效和未知路由。视觉脚本自动准备虚构资料，检查 1440 / 1024 / 390px 的五类页面、表单弹层与焦点；截图在被忽略的 `artifacts/migration/after/`，迁移前截图在 `before/`。运行 `cd admin && node scripts/compare-screenshots.mjs` 可生成本地对比页。

CI（`.github/workflows/ci.yml`）包含 `backend`（pytest 与关键脚本语法检查）、`frontends`（公司后台与小程序类型检查/构建/纯逻辑单测）与 `compose`（隔离本地 OpenAI/微信桩 + `DEMO_MODE=true` Compose 编排 + Playwright 端到端回放/路由权限/断网恢复 + `scripts/demo.py` 全流程校验）。

## 范围与许可

这是开源协作工程原型；development 使用演示身份，公开体验可使用 `DEMO_MODE` 独立沙箱，production 使用员工账号密码和小程序微信客户身份。尚未实现最终报价、自动调整工期、自动群发/发布、个人微信聊天同步、复杂 CRM、多租户运营及公网生产部署验收。正式部署前仍需完成 HTTPS、访问控制、隐私声明、备份与保留政策。

[MIT License](LICENSE)。仓库地址：[github.com/LemonZZH/renoflow](https://github.com/LemonZZH/renoflow)。

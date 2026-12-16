# RenoFlow 业务规划与领域模型（Business Domain Spec）

本文档阐述 RenoFlow 的家装业务价值主张、核心实体关系（ER 模型）、关键状态机、5 角色 RBAC 权限矩阵以及 3D 装修空间数字孪生、效果图 Studio 与每日 AI 视觉巡检的业务协同设计（3D-to-Render 与工地巡检工程细节详见 [docs/RENDER_AND_INSPECTION_ARCHITECTURE.md](RENDER_AND_INSPECTION_ARCHITECTURE.md)）。

---

## 1. 业务痛点与价值主张

家装是典型的高客单价（10 万–100 万+）、长周期（2–6 个月）、多角色并行（企业管理员、项目经理、主案设计师、工程/客服顾问、业主）且强纠纷风险的服务行业。传统微信群沟通与黑盒 AI 聊天机器人在该场景下存在三类结构性失效：

1. **信息碎片与口头承诺失真**：业主需求散落在微信语音、报价单截图、户型草图与工地照片中，极易在「签单 → 深化设计 → 进场施工」交接时遗漏关键约束（如承重墙红线、定制柜复尺周期）。
2. **黑盒 AI 不可直接决策**：若让 AI 直接给业主报价、改工期或擅自修改施工清单，一旦产生幻觉（如错估岩板加工费、遗漏防水闭水前置依赖），会引发高额返工与合同纠纷。
3. **业主信息黑箱导致信任损耗**：业主在漫长施工期看不到透明的工序进度与风险提示，往往直到增项发生或验收返工时才爆发矛盾。

### RenoFlow 的核心解法：透明的人机协同闭环（Human-in-the-Loop）

```mermaid
flowchart LR
    C1["1. 业主提交需求与附件\n(小程序 / 业主门户)"] --> AI["2. AI 有界整理与工具核查\n(抽取事实 · 查工序规范 · 检风险)"]
    AI --> H1["3. 企业人工核对与审批\n(修改 / 补录 / POST approve)"]
    H1 --> P["4. 线索转项目 & 3D 空间选配\n(任务 · 变更 · 31 SKU BOM · X-Ray 隐蔽层)"]
    P --> RND["5. Render Studio 效果图锁定\n(3D 底图编译 · AI 生图/精修 · 业主确认)"]
    RND --> INSP["6. 每日工地巡检 & AI 视觉质检\n(实拍 VLM 质检 · 隐患回写 3D · VIP 云监理)"]
    INSP --> R["7. 透明交付 & 竣工档案 / 授权营销\n(10 年隐蔽维保档案 · 撤权即删)"]
```

- **AI 只提建议、不直接生效**：所有分析输出强制携带 `requires_human_review=true`，未经过企业成员 `/approve` 不会生成任何正式任务或变更草稿。
- **变更最终由业主本人确认**：企业只能将变更推进至 `awaiting_customer`，只有业主本人才有权将其置为 `confirmed` 或 `rejected`。
- **隐私与营销边界可审计**：服务资料处理同意与营销授权分离；营销文案仅基于已审批事实生成且自动脱敏，业主随时撤权即刻删除既有草稿并阻断后续生成。

---

## 2. 核心实体关系模型（ER Diagram）

以下模型完整映射 `server/app/models.py` 中的 **19 张核心业务表**（含 `Project.spatial_plan_json` / `Project.service_tier`、效果图实体 `RoomRender`、每日巡检实体 `SiteInspection` 与知识库/可观测会话表）：

```mermaid
erDiagram
    ORGANIZATION ||--o{ USER : "contains"
    ORGANIZATION ||--o{ LEAD : "owns"
    ORGANIZATION ||--o{ PROJECT : "owns"
    ORGANIZATION ||--o{ KNOWLEDGE_DOCUMENT : "owns"
    ORGANIZATION ||--o{ AUDIT_EVENT : "records"

    USER ||--o{ LEAD : "customer_user_id"
    USER ||--o{ ASSET : "uploaded_by"
    USER ||--o{ INTAKE_RECEIPT : "idempotency_key"
    USER ||--o{ KNOWLEDGE_SESSION : "chats_in"
    USER ||--o{ AUDIT_EVENT : "actor_user_id"
    USER ||--o{ ROOM_RENDER : "created_by"
    USER ||--o{ SITE_INSPECTION : "inspector_user_id"

    LEAD ||--o| PROJECT : "converts_to (unique lead_id)"
    LEAD ||--o{ INTAKE : "has"
    LEAD ||--o{ ASSET : "attaches"

    PROJECT ||--o{ INTAKE : "follow_up_intakes"
    PROJECT ||--o{ ASSET : "project_assets"
    PROJECT ||--o{ ANALYSIS_RUN : "linked_runs"
    PROJECT ||--o{ TASK : "tracks"
    PROJECT ||--o{ CHANGE_REQUEST : "manages"
    PROJECT ||--o{ CLIENT_UPDATE : "publishes_progress_report"
    PROJECT ||--o{ MARKETING_DRAFT : "generates_if_consented"
    PROJECT ||--o{ ROOM_RENDER : "visualizes_rooms"
    PROJECT ||--o{ SITE_INSPECTION : "logs_daily_patrol"

    INTAKE ||--o{ ANALYSIS_RUN : "analyzed_by"
    INTAKE ||--o{ INTAKE_RECEIPT : "deduped_by"
    ANALYSIS_RUN ||--o{ TASK : "source_analysis_id"
    ANALYSIS_RUN ||--o{ CHANGE_REQUEST : "source_analysis_id"

    ASSET ||--o{ KNOWLEDGE_DOCUMENT : "indexed_as"
    ASSET ||--o{ SITE_INSPECTION : "site_photo"
    KNOWLEDGE_DOCUMENT ||--o{ KNOWLEDGE_CHUNK : "splits_into"
    KNOWLEDGE_SESSION ||--o{ KNOWLEDGE_MESSAGE : "contains"

    ORGANIZATION {
        string id PK
        string name
        datetime created_at
    }
    USER {
        string id PK
        string organization_id FK
        string name
        string real_name
        string job_title
        string phone
        string email
        string role
        string login_name
        boolean is_active
    }
    LEAD {
        string id PK
        string organization_id FK
        string customer_user_id FK
        string customer_name
        string source
        string status
        json profile_json
        boolean marketing_consent
        datetime consent_at
    }
    PROJECT {
        string id PK
        string organization_id FK
        string lead_id FK
        string name
        string address
        string status
        string service_tier
        json spatial_plan_json
    }
    INTAKE {
        string id PK
        string lead_id FK
        string project_id FK
        text text
        json asset_ids
        string status
    }
    INTAKE_RECEIPT {
        string id PK
        string user_id FK
        string request_id
        string intake_id FK
    }
    ASSET {
        string id PK
        string uploaded_by FK
        string filename
        string mime_type
        text extracted_text
        int size_bytes
    }
    ANALYSIS_RUN {
        string id PK
        string intake_id FK
        string project_id FK
        string status
        json result_json
        json meta_json
        datetime approved_at
        string provider
    }
    TASK {
        string id PK
        string project_id FK
        string title
        string owner_role
        string status
        string due_date
        string source_analysis_id FK
    }
    CHANGE_REQUEST {
        string id PK
        string project_id FK
        string title
        text description
        text impact
        string status
        string source_analysis_id FK
    }
    CLIENT_UPDATE {
        string id PK
        string project_id FK
        text body
        string status
    }
    MARKETING_DRAFT {
        string id PK
        string project_id FK
        string draft_type
        string title
        text body
        string status
        boolean consent_required
    }
    ROOM_RENDER {
        string id PK
        string organization_id FK
        string project_id FK
        string room_id
        string style
        string source
        string status
        string image_path
        string snapshot_path
        text customer_feedback
    }
    SITE_INSPECTION {
        string id PK
        string organization_id FK
        string project_id FK
        string room_id
        string phase
        string asset_id FK
        json ai_vision_json
        string pass_status
        boolean published_to_customer
        string service_tier
    }
    KNOWLEDGE_DOCUMENT {
        string id PK
        string organization_id FK
        string visibility
        string source_type
        string title
        int chunk_count
    }
    KNOWLEDGE_CHUNK {
        string id PK
        string document_id FK
        int chunk_index
        int page_number
        string section
        text content
        int embedding_dim
    }
    KNOWLEDGE_SESSION {
        string id PK
        string user_id FK
        string title
        int total_tokens
        float total_estimated_cost
    }
    KNOWLEDGE_MESSAGE {
        string id PK
        string session_id FK
        string role
        string trace_id
        string answer_mode
        json meta_json
    }
    AUDIT_EVENT {
        string id PK
        string organization_id FK
        string actor_user_id FK
        string action
        string entity_type
        string entity_id
        json detail_json
    }
```

> 注：代码中「客户进度汇报（ProgressReport）」对应的物理表与模型为 `ClientUpdate`（`client_updates`），状态枚举为 `draft` / `published`；`IntakeReceipt`（`intake_receipts`）用于保证客户提交需求在弱网重试下的请求级幂等（`UniqueConstraint("user_id", "request_id")`）。

---

## 3. 核心业务状态机（State Machines）

### 3.1 需求提交、AI 分析与人工审批状态机

`Intake` 与 `AnalysisRun` 解耦持久化，确保模型超时、截断或校验失败时**绝不丢失业主原始需求和附件**，且支持重复点击 `/approve` 幂等物化（`UniqueConstraint("source_analysis_id", "title")`）：

```mermaid
stateDiagram-v2
    [*] --> IntakeSubmitted : "POST /intakes (request_id 幂等)"

    state "AI 抽取与结构校验阶段" as AIStage {
        IntakeSubmitted --> AnalysisCompleted : "LLM + 工具调用 + Pydantic 校验成功"
        IntakeSubmitted --> NeedsReview : "超时 / 截断 / Schema 修复失败 / 视觉降级"
        NeedsReview --> AnalysisCompleted : "POST /intakes/{id}/analyze 重试成功"
    }

    AnalysisCompleted --> Approved : "员工核对/编辑并 POST /analyses/{id}/approve"
    NeedsReview --> Approved : "员工人工补录完整 AnalysisResult 并审批"

    state Approved {
        [*] --> ProfileUpdated : "合并 lead_profile · Lead -> qualified"
        ProfileUpdated --> Materialized : "若已转项目：幂等落库 Task 与 ChangeRequest"
    }

    Approved --> [*]
```

- **先转项目后审批 vs 先审批后转项目**：两种顺序均被支持。在 `POST /leads/{lead_id}/convert-project` 时会自动扫描名下所有已审批的 `AnalysisRun` 并调用 `materialize(db, run)` 补全任务与变更草稿；未审批的分析绝不会提前创建正式任务。

### 3.2 客户变更确认状态机（`ChangeRequest`）

针对家装行业最易引发纠纷的「中期增项/设计变更」，系统在后端接口（`PATCH/POST /api/v1/change-requests/{id}`）强约束双向确认边界：

```mermaid
stateDiagram-v2
    [*] --> Draft : "企业草拟 / AI 审批物化 (客户不可见)"
    [*] --> Requested : "客户主动发起变更申请"

    Draft --> AwaitingCustomer : "企业补齐费用/工期影响并提交客户确认"
    Requested --> AwaitingCustomer : "企业核对影响并提交客户确认"
    Draft --> Rejected : "企业内部否决草稿"
    Requested --> Rejected : "企业驳回不可行申请"

    AwaitingCustomer --> Confirmed : "仅客户本人确认 (终态锁定)"
    AwaitingCustomer --> Rejected : "仅客户本人拒绝"

    Confirmed --> [*] : "已确认不可二次改写，如需调整须新发起变更"
    Rejected --> [*]
```

- **权限硬约束**：企业调用接口时若尝试直接将状态置为 `confirmed` 或篡改已 `confirmed` 的记录，后端直接返回 `HTTP 409`；客户尝试操作非 `awaiting_customer` 的变更或试图修改 `description`/`impact`，后端直接返回 `HTTP 403`。

### 3.3 效果图方案确认（`RoomRender`）与增值服务分层（`Project.service_tier`）

- **`RoomRender` 确认闭环**：支持三种来源（`ai_generated` / `prompt_ready` / `uploaded_render`），状态流转严格遵循 `draft（仅员工可见）→ published（发布给业主）→ approved（业主满意锁定）/ revision_requested（携带 customer_feedback 退回调整）`。业主调用 `PATCH/POST /api/v1/renders/{id}` 时若试图访问 `draft` 返回 `404`，试图篡改 `prompt`/`style` 返回 `403`。
- **增值服务档位（`Project.service_tier`）**：区分 `standard`（标准节点交付：约每周 1–2 次关键节点播报）与 `vip_patrol`（VIP 每日云监理：每日实拍打卡 + AI 视觉主动质检 + 10 年隐蔽工程 X-Ray 维保档案 + 多版本效果图精修），详见 [docs/RENDER_AND_INSPECTION_ARCHITECTURE.md](RENDER_AND_INSPECTION_ARCHITECTURE.md#61-增值服务商业分层standard-vs-vip_patrol)。

---

## 4. 五角色 RBAC 权限矩阵

RenoFlow 在 `server/app/security.py`、`server/app/workflow.py`（`owned()`）、`server/app/services/guardrails.py` 与 `server/app/services/mcp_server.py` 中贯彻统一的 5 角色权限模型（`STAFF_ROLES = {"company_admin", "project_manager", "designer", "staff"}` + `"customer"`）：

| 能力 / 资源域 | `company_admin`<br/>企业管理员 | `project_manager`<br/>项目经理 | `designer`<br/>主案设计师 | `staff`<br/>工程/客服顾问 | `customer`<br/>业主客户 |
| --- | :---: | :---: | :---: | :---: | :---: |
| **账号与团队治理**（`/staff` 增删改密码/启停用） | ✅ 全部 | ❌ 403 | ❌ 403 | ❌ 403 | ❌ 403 |
| **名录查看范围**（`/directory`、`/users/{id}/profile`） | 全组织成员 | 全组织成员 | 全组织成员 | 全组织成员 | 仅查看员工名片（不可看其他业主） |
| **查看他人真实姓名**（`real_name`） | ✅ 完整 | ✅ 完整 | ✅ 完整 | ❌ 隐藏（仅本人） | ❌ 隐藏（仅本人） |
| **查看他人联系方式**（`phone`/`email`） | ✅ 完整 | ✅ 完整 | ⚠️ 掩码脱敏 | ⚠️ 掩码脱敏 | ❌ 完全隐藏 |
| **输出层 AI PII 二次脱敏**（`guardrails.py`） | 原样放行 | 原样放行 | 手机号/邮箱掩码 | 手机/邮箱掩码 + 实名隐藏 | 手机/邮箱/实名/内部文档名全隐藏 |
| **查看审计与可观测面板**（`/audit-events`、`/observability/*`） | ✅ 全员 | ✅ 团队业务（不含管理员隐私） | ❌ 仅限自己（工作台接口限员工） | ❌ 仅限自己（工作台接口限员工） | ❌ 403 |
| **线索查看、AI 审批与线索转项目** | ✅ 全组织 | ✅ 全组织 | ✅ 全组织 | ✅ 全组织 | ❌ 仅看本人需求与分析 |
| **项目任务、内部变更草稿、未发布汇报** | ✅ 读写 | ✅ 读写 | ✅ 读写 | ✅ 读写 | ❌ 隐藏内部草稿与未发布汇报 |
| **客户变更最终确认/拒绝**（`awaiting_customer → confirmed/rejected`） | ❌ 不可代确认（409） | ❌ 不可代确认（409） | ❌ 不可代确认（409） | ❌ 不可代确认（409） | ✅ **仅客户本人** |
| **超 15,000 元变更/特批权限标识**（`ROLE_PERMISSION_ITEMS`） | ✅ 允许 | ❌ 否 | ❌ 否 | ❌ 否 | ✅ 本人项目确认 |
| **3D 空间沙盘**（`GET/PUT /projects/{id}/spatial-plan`） | ✅ 读 + 写 | ✅ 读 + 写 | ✅ 读 + 写 | ✅ 读 + 写 | ✅ 本人项目只读（PUT 403） |
| **标准产品库检索**（`GET /api/v1/catalog/items`） | ✅ 读 | ✅ 读 | ✅ 读 | ✅ 读 | ✅ 读（只读目录） |
| **增值服务套餐管理**（`GET/PATCH /projects/{id}/service-package`） | ✅ 读 + 切换 | ✅ 读 + 切换 | ✅ 读 + 切换 | ✅ 读 + 切换 | ✅ 本人项目只读（PATCH 403） |
| **空间效果图 Studio**（`/projects/{id}/renders*`、`/renders/{id}*`） | ✅ 生成/上传/发布 | ✅ 生成/上传/发布 | ✅ 生成/上传/发布 | ✅ 生成/上传/发布 | ✅ 仅看非草稿 + `approved` / `revision_requested` |
| **每日工地巡检与 AI 视觉质检**（`/projects/{id}/inspections*`） | ✅ 打卡/AI 质检/发布 | ✅ 打卡/AI 质检/发布 | ✅ 打卡/AI 质检/发布 | ✅ 打卡/AI 质检/发布 | ✅ 仅看已发布巡检与关联实拍图 |
| **营销授权与撤权**（`/leads/{id}/consent`） | ❌ 不可代授权 | ❌ 不可代授权 | ❌ 不可代授权 | ❌ 不可代授权 | ✅ **仅客户本人** |
| **营销草稿生成与编辑**（需客户已授权 + 已审批事实） | ✅ 读写 | ✅ 读写 | ✅ 读写 | ✅ 读写 | ❌ 不可见（403） |
| **知识库检索可见范围**（`permitted_documents`） | `org_shared` + `project_scoped` + `staff_internal` + 客户附件 | 同左 | 同左 | 同左 | 仅 `org_shared` + 本人项目 `project_scoped` + 本人 `customer_private` |
| **MCP 工具暴露**（`POST /api/v1/mcp`） | 4 只读 + 1 写提案 | 4 只读 + 1 写提案 | 4 只读 + 1 写提案 | 4 只读 + 1 写提案 | 仅 4 个只读工具（隔离本人数据） |
| **自助数据删除**（`DELETE /api/v1/me/data`） | — | — | — | — | ✅ 删除本人需求/附件/项目/效果图/巡检与派生草稿 |

---

## 5. 3D 装修空间数字孪生业务设计（Spatial Renovation Twin）

家装交付天然依附于「物理房间空间」，纯列表化的任务表和变更单很难让设计师、工长与业主在第一时间对齐“**哪个房间正在做什么、哪里有隐蔽风险、哪一项变更卡在谁手里**”。

RenoFlow 在 `Project` 上引入结构化空间拓扑模型 `spatial_plan_json`（由 `server/app/services/spatial.py` 驱动，暴露 `GET/PUT /api/v1/projects/{project_id}/spatial-plan`），将四个原本割裂的业务环节锚定到同一套空间坐标系中：

1. **房间、六阶段施工与产品库 BOM 映射（`SpatialRoom`）**：
   - 每个房间携带空间几何（`x, z, width, depth, height, area_sqm`）、空间类型（`living / kitchen / bathroom / bedroom / balcony / study`）、硬装材质组合（`hard_finish`）、已选家具/家电/定制柜清单（`catalog_items`，关联 `server/app/services/catalog.py` 内 31 个标准 SKU）、当前施工阶段（`demolition 拆改 → mep 水电 → waterproof 防水 → carpentry 泥木 → finishing 油漆安装 → done 完工`）、真实进度百分比（`progress_pct`）与房间参考预算（`budget_estimate_yuan`，存在 `catalog_items` 时自动按硬装单价×面积 + SKU 总价重算）。
   - 未人工定制时，后端依据项目关联 `Lead`（面积/风格）、已审批 `AnalysisRun` 风险、真实 `Task` 完成率与 `ChangeRequest` 列表**确定性合成**非重叠 6 空间住宅拓扑（`living-dining` 客厅/餐厅、`kitchen` 厨房、`bathroom-master` 主卫、`bedroom-master` 主卧、`study-guest` 次卧/书房、`balcony` 生活阳台，`source="auto_generated"`；客户视角自动过滤企业内部 `draft` 变更）；员工在 3D 沙盘编辑阶段、选配产品库 SKU、维护 3D 锚点或切换隐蔽状态后持久化为 `source="custom"`、自动递增 `version` 并写入 `update_spatial_plan` 审计。
   - 顶层 `summary` 汇总 `overall_progress_pct`、`active_phase`、`room_count`、`completed_rooms`、`pin_count`、`pending_changes`、`active_risks`、`estimated_budget_yuan`、`catalog_item_count`、`concealed_total_count`、`concealed_verified_count`、`concealed_issue_count` 与 `phase_counts`，供三端直接驱动进度、预算与隐蔽验收总览。
2. **明面展示 × 隐蔽工程 X-Ray 图层（`concealed_systems`）**：
   - 每个房间结构化承载 6 类隐蔽工程（`water_supply` 给水、`drainage` 排水、`electrical` 强弱电、`waterproofing` 防水、`gas` 燃气明装红线、`fixed_cabinetry` 固定定制柜复尺）及其规范与验收状态（`planned | in_progress | verified | issue`）。PC 3D 沙盘支持「明面实景 / 隐蔽工程透视 / 全图层」一键切换，既服务施工期验收，也沉淀为业主 5–10 年维保的数字竣工档案。
3. **四类空间锚点标记（`SpatialPin`）**：
   - `checkpoint`（验收节点）：如主卫「48 小时闭水试验与楼下联合验收」、厨房「水管 0.8MPa 打压留底」。
   - `risk`（施工风险）：既承接 AI 审批抽取的高/中风险，也自动承接每日工地巡检 `vision_inspector.py` 识图发现的 `warning`/`critical` 现场隐患（`pin-insp-*`）。
   - `change`（设计变更）：把 `awaiting_customer` 或进行中的 `ChangeRequest` 悬浮标记到对应空间（如厨房石英石改岩板台面、客厅无主灯吊顶），一眼识别待确认堵点。
   - `material`（主材选型）：关联该空间的批次色号、主材交期与进场核对要点。
4. **三端联动与 3D → 效果图 → 巡检闭环**：
   - **设计选品与出图（Staff PC 3D 蓝图模式 + Render Studio）**：员工在 `ProjectWorkspace` 可选配家具/家电（如双开门 ⇄ 单开门冰箱、三人沙发、摇椅、绿植）、编辑 3D 锚点、切换 X-Ray 透视，并一键截取 3D 画布底图进入 `RenderStudioPanel` 编译/生成/上传高清效果图。
   - **每日 AI 巡检与业主透明交付（PC 业主门户 + 微信小程序）**：工长在 `SiteInspectionPanel` 上传当日照片触发 VLM 主动质检并自动联动 3D 空间进度与风险锚点；业主在 PC 与小程序实时查看 VIP 云监理状态、房间 3 子标签（施工锚点 / 硬软装清单 / 隐蔽工程）、效果图画廊（一键确认/反馈）与每日巡检直播时间线。

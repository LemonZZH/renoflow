# RenoFlow 业务规划与领域模型（Business Domain Spec）

本文档阐述 RenoFlow 的家装业务价值主张、核心实体关系（ER 模型）、关键状态机、5 角色 RBAC 权限矩阵以及 3D 装修空间数字孪生的业务协同设计。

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
    H1 --> P["4. 线索转项目 & 物化落库\n(任务清单 · 变更草稿 · 3D 空间沙盘)"]
    P --> C2["5. 业主透明协作\n(查进度 · 3D 看房 · 确认或拒绝变更)"]
    C2 --> R["6. 确定性进度汇报 & 授权营销\n(基于已审批事实 · 撤权即删)"]
```

- **AI 只提建议、不直接生效**：所有分析输出强制携带 `requires_human_review=true`，未经过企业成员 `/approve` 不会生成任何正式任务或变更草稿。
- **变更最终由业主本人确认**：企业只能将变更推进至 `awaiting_customer`，只有业主本人才有权将其置为 `confirmed` 或 `rejected`。
- **隐私与营销边界可审计**：服务资料处理同意与营销授权分离；营销文案仅基于已审批事实生成且自动脱敏，业主随时撤权即刻删除既有草稿并阻断后续生成。

---

## 2. 核心实体关系模型（ER Diagram）

以下模型完整映射 `server/app/models.py` 中的 16 张核心业务表（含 `Project.spatial_plan_json` 空间拓扑字段与知识库/可观测会话表）：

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

    INTAKE ||--o{ ANALYSIS_RUN : "analyzed_by"
    INTAKE ||--o{ INTAKE_RECEIPT : "deduped_by"
    ANALYSIS_RUN ||--o{ TASK : "source_analysis_id"
    ANALYSIS_RUN ||--o{ CHANGE_REQUEST : "source_analysis_id"

    ASSET ||--o{ KNOWLEDGE_DOCUMENT : "indexed_as"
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
| **营销授权与撤权**（`/leads/{id}/consent`） | ❌ 不可代授权 | ❌ 不可代授权 | ❌ 不可代授权 | ❌ 不可代授权 | ✅ **仅客户本人** |
| **营销草稿生成与编辑**（需客户已授权 + 已审批事实） | ✅ 读写 | ✅ 读写 | ✅ 读写 | ✅ 读写 | ❌ 不可见（403） |
| **知识库检索可见范围**（`permitted_documents`） | `org_shared` + `project_scoped` + `staff_internal` + 客户附件 | 同左 | 同左 | 同左 | 仅 `org_shared` + 本人项目 `project_scoped` + 本人 `customer_private` |
| **MCP 工具暴露**（`POST /api/v1/mcp`） | 4 只读 + 1 写提案 | 4 只读 + 1 写提案 | 4 只读 + 1 写提案 | 4 只读 + 1 写提案 | 仅 4 个只读工具（隔离本人数据） |
| **自助数据删除**（`DELETE /api/v1/me/data`） | — | — | — | — | ✅ 删除本人需求/附件/项目/派生草稿 |

---

## 5. 3D 装修空间数字孪生业务设计（Spatial Renovation Twin）

家装交付天然依附于「物理房间空间」，纯列表化的任务表和变更单很难让设计师、工长与业主在第一时间对齐“**哪个房间正在做什么、哪里有隐蔽风险、哪一项变更卡在谁手里**”。

RenoFlow 在 `Project` 上引入结构化空间拓扑模型 `spatial_plan_json`（由 `server/app/services/spatial.py` 驱动，暴露 `GET/PUT /api/v1/projects/{project_id}/spatial-plan`），将四个原本割裂的业务环节锚定到同一套空间坐标系中：

1. **房间与六阶段施工映射（`SpatialRoom`）**：
   - 每个房间携带空间几何（`x, z, width, depth, height, area_sqm`）、空间类型（`living / kitchen / bathroom / bedroom / balcony / study`）、材料说明（`material_note`）、当前施工阶段（`demolition 拆改 → mep 水电 → waterproof 防水 → carpentry 泥木 → finishing 油漆安装 → done 完工`）与真实进度百分比（`progress_pct`）。
   - 未人工定制时，后端依据项目关联 `Lead`（面积/风格）、已审批 `AnalysisRun` 风险、真实 `Task` 完成率与 `ChangeRequest` 列表**确定性合成**非重叠 6 空间住宅拓扑（`living-dining` 客厅/餐厅、`kitchen` 厨房、`bathroom-master` 主卫、`bedroom-master` 主卧、`study-guest` 次卧/书房、`balcony` 生活阳台，`source="auto_generated"`；客户视角自动过滤企业内部 `draft` 变更）；员工在 3D 沙盘更新阶段或空间备注后持久化为 `source="custom"`、自动递增 `version` 并写入 `update_spatial_plan` 审计。
   - 顶层 `summary` 汇总 `overall_progress_pct`、`active_phase`、`room_count`、`completed_rooms`、`pin_count`、`pending_changes`、`active_risks` 与各阶段计数 `phase_counts`，供 PC 与小程序直接驱动进度总览。
2. **四类空间锚点标记（`SpatialPin`）**：
   - `checkpoint`（验收节点）：如主卫「48 小时闭水试验与楼下联合验收」、厨房「水管 0.8MPa 打压留底」。
   - `risk`（施工风险）：将 AI 抽取并经人工审批的高/中风险直接投射到对应房间（如老房拆改承重墙红线、长柜门防变形拉直器）。
   - `change`（设计变更）：把 `awaiting_customer` 或进行中的 `ChangeRequest` 悬浮标记到对应空间（如厨房石英石改岩板台面、客厅无主灯吊顶），一眼识别待确认堵点。
   - `material`（主材选型）：关联该空间的批次色号、主材交期与进场核对要点。
3. **三端联动价值**：
   - **销售与设计交底（Staff PC 3D 蓝图模式）**：员工可在 `ProjectWorkspace` 的「3D 空间沙盘」按施工阶段过滤图层、快速更新房间阶段与进度并保存，统一项目经理与设计师的现场视图。
   - **业主透明交付（PC 业主门户 3D 沙盘 + 微信小程序交互式户型进度图）**：业主以只读视角随时旋转查看家里每个空间的当前工序、主材备注、隐蔽验收检查点与待确认变更，把抽象工单变成直观的「我的家」实时孪生视图。

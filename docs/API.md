# API 与状态约定

所有业务路径位于 `/api/v1`，使用 `Authorization: Bearer <token>`。所有请求均支持透传合法 `X-Trace-Id`（缺省或非法时服务端自动生成 `tr-<12hex>`），并在响应头回传 `X-Trace-Id` 贯穿同步/SSE 分析、`AnalysisRun.meta_json` 与审计日志。完整请求、响应与校验字段见运行服务的 `/docs`、`/openapi.json`。`/healthz` 返回服务、AI Provider、数据库后端与演示登录开关。

| 方法与路径 | 用途与权限 |
| --- | --- |
| POST `/auth/mock-login` | 仅 development；新建 company_admin / staff / customer 演示身份 |
| POST `/auth/demo-login` | 仅 `DEMO_MODE=true`；为访客创建或加入独立隔离沙箱 `demo-*`（支持 company_admin / customer 切换），受频控保护 |
| POST `/auth/password-login` | 员工正式登录；只允许 company_admin / staff，服务端验证密码哈希并返回 RenoFlow JWT |
| POST `/auth/wechat-login` | 接收小程序 `wx.login` 的临时 `code`，服务端调用微信 `jscode2session`，映射/创建客户并返回 RenoFlow JWT；未配置 AppID/AppSecret 时返回 503 |
| GET `/auth/me` | 当前身份 |
| GET `/staff` | 仅 company_admin；列出本企业员工账号（不返回密码） |
| POST `/staff` | 仅 company_admin；创建 staff 或 company_admin 账号，密码至少 12 个字符 |
| PATCH `/staff/{id}/password` | 仅 company_admin；修改员工密码并记录审计 |
| PATCH `/staff/{id}/status` | 仅 company_admin；使用 `{\"active\": true/false}` 启用或停用账号，不能停用当前登录账号 |
| POST `/assets` | multipart file、processing_consent=true、可选 original_filename；20MB/件，验证真实内容 |
| GET `/assets/{id}/download` | 企业同工作区；客户仅自己的上传 |
| POST `/intakes` | 文字/最多 6 个 asset_ids、processing_consent=true；可附 lead_id 或 project_id 二选一 |
| GET `/me/intakes` | 根据当前身份及企业返回本人创建的需求，无 customer_id 参数 |
| GET `/intakes/{id}` | 原始需求、附件解析说明、整理结果；客户不得读取企业内部提交 |
| POST `/intakes/{id}/analyze` | 有效结果复用；失败可重试，不执行正式任务；响应含 `meta_json`（模型、耗时、重试、token 与估算成本） |
| POST `/intakes/{id}/analyze/stream` | SSE 流式分析（`text/event-stream`，依次推送 `stage` / `tool_call` / `delta` / `result` / `done`）；与 `/analyze` 共享权限、幂等复用与 `needs_review` 降级 |
| GET `/agent/tools` | 查看已注册的 Function Calling 工具目录（区分 `read` 只读与 `write_proposal` 待审批提案及 JSON Schema） |
| POST `/knowledge/documents` | 企业写入并切片索引家装知识库文档（保留章节与页码，支持 `org_shared` / `project_scoped` / `staff_internal` 权限） |
| POST `/knowledge/documents/upload` | 企业上传 `.txt/.md/.pdf/.docx` 文件入库并自动按页码/章节切片索引 |
| DELETE `/knowledge/documents/{id}` | 企业删除本组织知识库文档及其切片（客户附件索引不在此删除） |
| GET `/knowledge/documents` | 按租户与角色权限列出当前可见的知识库与附件索引 |
| POST `/knowledge/seed` | 企业幂等导入内置家装工艺/报价/工期知识库（`examples/kb/`） |
| POST `/knowledge/query` | RAG 混合检索与带出处回答（支持 `bm25` / `vector` / `hybrid` RRF + `use_rerank`，返回 `[文档标题 p.页码]` 原文引用） |
| GET `/leads`、`/leads/{id}` | 企业线索及原始资料 |
| PATCH 或 POST `/leads/{id}/consent` | 仅该客户本人；撤权删除相关营销草稿 |
| POST `/leads/{id}/convert-project` | 企业；重复返回同一项目 |
| POST `/analyses/{id}/approve` | 企业；可传完整 `result` 人工补录；重复审批不重复生成任务 |
| GET `/projects`、`/projects/{id}` | 企业工作区内；客户仅自己的项目，隐藏内部分析、营销草稿、变更草稿、未发布报告 |
| PATCH `/projects/{id}` | 企业修改项目名称、地址 |
| POST `/projects/{id}/analyze` | 提交并分析沟通；重试宜使用同一 request_id，或拆为 intakes + analyze |
| PATCH `/tasks/{id}` | 企业编辑状态、负责人、日期 |
| POST `/projects/{id}/change-requests` | 客户申请或企业草拟 |
| PATCH 或 POST `/change-requests/{id}` | 企业提交客户确认，客户本人最终确认或拒绝 |
| POST `/projects/{id}/client-updates` | 企业，基于已审批事实及任务状态生成报告草稿 |
| PATCH `/client-updates/{id}` | 企业编辑并发布报告 |
| POST `/projects/{id}/marketing-drafts` | 企业；客户本人授权 + 已审批事实；moments / case_study / follow_up |
| GET `/marketing-drafts`、PATCH `/marketing-drafts/{id}` | 企业获取与编辑授权内草稿 |
| GET `/audit-events` | 企业，最近 200 条不含正文的审计，返回操作人、对象信息与 `trace_id` |
| GET `/observability/summary` | 企业，按天窗口聚合本组织 AI 分析完成率、P50/P95 延迟、Token 与估算成本、错误分类分布及最近 Trace |
| GET `/observability/traces/{trace_id}` | 企业，按 `trace_id` 检索本组织完整事件时间线与关联 AI 执行详情（分阶段耗时、工具轨迹、错误分类） |
| DELETE `/me/data` | 客户删除本人需求、附件、关联项目及派生内容 |

小程序的 wx.request 不支持 PATCH；仅为其使用的两类更新提供等价 POST 路由，两种方法调用同一处理器、使用相同权限检查。

## 提交与恢复

`POST /intakes` 可传最长 80 字符的 `request_id`（客户端一次提交一个 UUID）。同一用户、相同 key 和内容重试返回原需求；相同 key 配不同内容返回 409。key 持久存储并随资料删除；不跨身份复用。附件一旦绑定，不能再绑定其他需求/项目。

浏览器与小程序先保存需求，再独立执行 AI 分析，因此模型失败不会丢失原始需求。上传中断保留已完成附件，提交响应丢失可使用相同 key 重试。演示文件存储与 SQLite 是本地单实例实现，未提供分布式并发/队列承诺。

## 状态

- 分析：`completed` 待核对；`approved` 已人工确认；`needs_review` 调用或结构校验失败，允许人工补录。
- 任务：`todo / doing / done / cancelled`。仅人工审批后的分析会生成任务。
- 变更：`requested` 客户申请 → 企业核对 → `awaiting_customer` → 客户 `confirmed / rejected`；企业内部为 `draft`。
- 报告：`draft / published`，客户仅见 published。
- 线索：`new / qualified / converted`，项目目前使用 `planning`。

常见错误：401 登录缺失/过期；403 角色/授权不符；404 不存在或无权访问；409 状态冲突/未确认事实/附件复用；413 文件过大；415 不支持类型；422 内容或格式无效；502 模型或微信上游失败；503 微信登录尚未配置。

微信登录只保存 `openid` 的业务映射，不保存微信 `session_key`。微信返回的 `openid` 不作为客户端令牌使用，客户端仍使用接口返回的 RenoFlow JWT 访问业务 API。

# 安全政策（Security Policy）

RenoFlow 面向高客单价、强隐私敏感的家装协作场景，采用 **RBAC-First** 与 **纵深防御（Defense-in-Depth）** 设计。我们非常重视安全研究人员与社区贡献者负责任地披露潜在安全问题。

---

## 支持的版本

| 版本 / 分支 | 安全维护状态 |
| --- | --- |
| `main` 分支（最新开发与稳定交付） | ✅ 持续提供安全修复 |
| 历史未打标签的早期提交 | ❌ 不再单独回移补丁，请升级至最新 `main` |

---

## 如何报告安全漏洞（Responsible Disclosure）

**请勿在公开 GitHub Issue、Pull Request 或社区讨论区直接公开尚未修复的高危漏洞细节。**

请通过以下方式私密提交报告：
1. **首选**：在 GitHub 仓库的 **Security → Advisories → Report a vulnerability** 页面开启私有安全通告（Private Vulnerability Reporting）。
2. **备选**：如私有通告未开启，请先提交一个不包含利用载荷的普通 Issue，标题注明 `[Security] Request private contact`，维护者将与您建立私密通道。

### 报告建议包含的内容
- 漏洞类型与影响面（如跨租户越权、Prompt Injection 绕过、PII 泄露、文件上传解析漏洞、JWT/认证绕过等）。
- 复现步骤、最小化 PoC（请使用虚构测试数据，勿附带真实客户隐私或生产密钥）。
- 运行环境信息（`APP_ENV`、`DATABASE_URL` 类型、模型 Provider 与版本）。
- 您对修复方案或缓解措施的建议（如有）。

### 响应时间承诺
- **初步确认**：收到报告后 **3 个工作日内** 确认受理。
- **评估与修复计划**：**7 个工作日内** 给出严重度评估与修复时间表。
- **公开披露**：在补丁合并并发布缓解指引后，与报告者协商公开致谢。

---

## 安全范围说明（Scope）

### 1. 传统应用与多租户安全
- **认证与会话**：JWT (`HS256`, 7 天有效期) 签发与校验、`scrypt` 员工密码哈希、微信小程序 `jscode2session`（仅存 `openid` 映射，不存 `session_key`）。
- **租户隔离与 RBAC**：跨 `organization_id` 访问、客户越权访问他人线索/项目/附件/分析结果、客户或普通员工越权调用管理员接口或读写内部草稿（详见 `server/app/security.py`、`server/app/workflow.py`）。
- **文件上传安全**：大小上限（20MB）、MIME 与真实文件头校验、PDF 加密/页数限制（≤50 页）、DOCX 解压炸弹限制（≤50MB）、图像像素上限（≤2500 万像素）。
- **演示沙箱隔离（`DEMO_MODE`）**：`demo-*` 临时沙箱隔离、单 IP 频控、`demo-*` 禁止加入 `default` 正式组织。

### 2. AI 与 Agent 专项安全（AI Security Scope）
我们特别欢迎针对以下 AI 攻击面的高质量漏洞报告：
- **直接提示词注入（Direct Prompt Injection）**：绕过 `server/app/services/guardrails.py` 诱导系统覆盖指令、泄露系统提示词或伪造角色分隔符。
- **间接提示词注入（Indirect Prompt Injection）**：在客户上传的附件、PDF/DOCX 或知识库切片中隐藏恶意指令，试图劫持工具调用或输出格式。
- **工具调用越权（Tool Authorization Bypass）**：通过构造 `query_project_history`、`search_knowledge_base`、`propose_approval_action` 或 MCP 工具参数访问未授权租户/项目，或绕过人工审批直接修改业务主表。
- **RAG 跨权限信息泄露与引用伪造**：利用检索/生成链路套取 `staff_internal` 文档、他人实名或完整手机号/邮箱，或绕过 `verify_citations()` 注入伪造出处。
- **资源耗尽与预算绕过**：绕过 `DAILY_TOKEN_BUDGET_PER_ORG` 日 Token 硬限额、`AI_MAX_TOOL_ROUNDS` 工具轮数上限或 `AI_VISION_MAX_IMAGES` 图片预算。

> 可参考现有 12 项红队攻防自动化测试：[server/tests/test_security_redteam.py](server/tests/test_security_redteam.py)。

### 不在漏洞范围内的情况
- 在 `APP_ENV=development` 或刻意开启 `DEMO_MODE=true` 时，使用文档已声明的演示免密登录体验沙箱（生产环境严禁以 `development` 模式对外暴露）。
- 模型在正常业务文本总结中出现的普通语义偏差（非安全越权、非注入绕过），请直接通过普通 Bug Issue 或补充评测用例提交。

---

## 密钥管理与部署安全红线

1. **严禁提交密钥**：`.env`、`deploy/.env.production`、`deploy/.env.demo`、`SECRET_KEY`、`AI_API_KEY`、`WECHAT_APP_SECRET`、`CLOUDFLARE_TUNNEL_TOKEN` 均已加入 `.gitignore`，严禁写入源码、提交记录、截图或 Issue 日志。
2. **生产密钥强度**：非开发环境必须配置长度 **≥ 32 字符** 的高熵随机 `SECRET_KEY`（例如 `openssl rand -hex 32`）以及 ≥ 12 字符的管理员初始密码。
3. **最小暴露面**：生产部署应将 `api` 与 `admin` 仅绑定回环地址 `127.0.0.1`，经由 Caddy HTTPS 或 Cloudflare Tunnel 统一对外暴露。
4. **客户数据最小化与可删除**：服务端业务代码不包含任何 Mock AI 或免密后门；客户可随时调用 `DELETE /api/v1/me/data` 清除个人需求、附件、项目及派生内容（保留不含正文的结构化审计）。

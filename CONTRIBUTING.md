# 贡献指南（Contributing to RenoFlow）

感谢你关注并参与 RenoFlow！无论你是修复 Bug、补充家装 SOP/评测集、完善 3D 空间沙盘与 UI，还是将 RenoFlow 适配到其他垂直行业，本指南都能帮助你快速上手并顺利合入 PR。

---

## 1. 开发环境准备

本地开发需要以下基础环境（避免使用 macOS 系统自带的旧版 Python）：
- **Python 3.13**（推荐配合 `uv` 管理虚拟环境与依赖锁文件）
- **Node.js 22+** 与 **npm**
- **Docker Engine / Docker Desktop + Compose v2+**（运行 PostgreSQL + pgvector、生产模拟或 E2E 验证时使用）

### 后端启动（`server/`）

```bash
cd server
python3.13 -m venv .venv
.venv/bin/pip install -r requirements.txt
PYTHONPATH=. .venv/bin/pytest -q
.venv/bin/uvicorn app.main:app --reload --host 127.0.0.1 --port 8011
```

- 后端本地运行默认使用零配置 SQLite（写入 `server/data/renoflow.db`），提示词读取根目录 `ai-prompts/`。
- 如需运行 LangGraph 可选对照测试：
  ```bash
  uv pip install --python .venv/bin/python -r requirements-langgraph.txt
  PYTHONPATH=. .venv/bin/pytest -q tests/test_langgraph_approval.py
  ```

### PC 后台与客户门户启动（`admin/`）

```bash
cd admin
npm ci
npm run dev  # Umi Max，默认 http://localhost:5174
# 如后端监听非默认端口：
# API_PROXY_TARGET=http://127.0.0.1:8011 npm run dev
```

### 原生微信小程序构建与检查（`miniprogram/`）

```bash
cd miniprogram
npm ci
npm run build
npm run typecheck
npm test
# 可选：已安装 macOS 微信开发者工具时检查 WXML/WXSS
npm run check:wechat
```

---

## 2. 架构红线与开发约定

提交代码前，请务必遵守以下不可妥协的工程边界：

1. **禁止 Mock AI 与免密后门进入业务代码**：生产模式必须对接真实 OpenAI 兼容模型、密码哈希登录或微信 `jscode2session`；隔离演示能力仅限 `DEMO_MODE=true` 沙箱。
2. **RBAC 必须在服务端强制执行**：严禁仅靠前端隐藏按钮代替后端权限校验；任何实体查询/修改必须经过 `owned()`、`require_staff` 或 `require_company_admin`。
3. **AI 建议必须经人工/客户确认后物化**：写操作工具与分析结果只能写入待审批队列（`AnalysisRun` / `ChangeRequest` 草稿），绝不绕过人工 `/approve` 或客户确认直接改写正式业务状态。
4. **后端分层与向后兼容**：
   - 路由层（`server/app/routers/`）仅负责 HTTP 解析、依赖注入与响应组装，业务逻辑下沉至 `server/app/services/`（`agent/`、`rag/`、`spatial.py`、`tools.py`、`guardrails.py`、`mcp_server.py`）。
   - 新增 API 路由必须同步更新 `server/tests/test_router_registry.py` 路由注册合约测试，保证零路径冲突。
   - 新增或变更接口时，同步更新后端 `schemas.py`、PC 前端 `admin/src/services/api.ts` 与小程序 `miniprogram/utils/api.ts`。
5. **前端规范（`admin/`）**：
   - 遵循 Umi Max 目录约定（`config/routes.ts`、`app.tsx`、`access.ts`、`models/`、`pages/`、`components/`、`services/`）。
   - 严格保持双门户视觉分离：员工控制台遵循 **Precision Slate** Token，业主门户与小程序遵循 **Warm Residential** Token（详见 [docs/UI_DESIGN_SYSTEM.md](docs/UI_DESIGN_SYSTEM.md)）。
   - 修改 Ant Design / Pro Components 组件前可用 `npx antd info <Component>` 核对 API，并使用 Biome 格式化与检查（`npm run lint`）。
6. **数据与隐私安全**：
   - 测试与示例数据**必须完全虚构**；严禁提交 `.env`、密钥、数据库文件、上传附件、令牌或开发者工具私有配置。
   - 依赖变更：Python 依赖请编辑 `server/requirements.in` 并执行 `uv pip compile --universal --python-version 3.13 requirements.in -o requirements.txt`；前端变更须同步提交 `package-lock.json`。

---

## 3. 分支、提交与 Pull Request 流程

1. Fork 仓库并从 `main` 拉出语义化分支：`feat/<topic>`、`fix/<topic>`、`docs/<topic>` 或 `refactor/<topic>`。
2. 保持单次 PR 聚焦单一目标，避免将大范围无关格式化与业务逻辑混在同一个提交中。
3. 推送前在仓库根目录运行完整本地门禁：

```bash
./scripts/verify-local.sh
```

该脚本依次验证：
- 后端 `pytest` 自动化测试（含路由注册、工作流、安全红队、MCP、熔断预算、RAG 守卫、多模态视觉与空间沙盘）
- PC 后台 TypeScript 类型检查与生产构建
- 微信小程序编译、类型检查与纯逻辑测试

4. 针对特定改动补充专项验证：
   - **代码规范**：`cd admin && npm run lint`
   - **主流程 / 路由 / 视觉改动**：启动 Compose 后运行 `python3 scripts/demo.py --base-url http://localhost:4188`，以及 `admin` 下的 `npm run test:e2e`、`npm run test:routes`、`npm run test:visual`。
   - **生产认证与安全配置改动**：运行 `./scripts/run-local-production.sh`（全隔离临时容器，不污染本地数据）。
   - **数据库 Schema 变更**：同步补充 SQLite `ensure_compat_schema()` 兼容逻辑与 PostgreSQL Alembic 迁移脚本（`server/alembic/versions/`）。

---

## 4. 如何补充评测用例（Eval Contributions）

RenoFlow 坚持“指标可复现、改动可回归”。修改 Prompt、检索策略、重排公式或视觉管道时，请同步补充并运行对应评测：

| 评测维度 | 用例文件 | 运行命令 |
| --- | --- | --- |
| **Agent 结构化抽取** | `examples/eval/cases.jsonl` | `python3 scripts/eval_agent.py --base-url http://localhost:8011` |
| **RAG 混合检索** | `examples/eval/rag_cases.jsonl` | `server/.venv/bin/python scripts/eval_rag.py` |
| **RAG 端到端生成与拒答** | `examples/eval/rag_generation_cases.jsonl` | `server/.venv/bin/python scripts/eval_rag_generation.py` |
| **多模态视觉分析** | `examples/vision/vision_cases.jsonl` | `server/.venv/bin/python scripts/eval_vision.py --max-edge 640 --ai-max-tokens 900` |
| **安全红队攻防** | `server/tests/test_security_redteam.py` | `cd server && PYTHONPATH=. .venv/bin/pytest -q tests/test_security_redteam.py` |

提交涉及 AI 行为变更的 PR 时，请在 PR 描述中明确区分 **单元测试结果**、**协议模拟结果** 与 **真实模型实测指标**，不要夸大或模糊验证边界。

---

## 5. 相关文档索引

- 全栈与系统架构：[ARCHITECTURE.md](ARCHITECTURE.md)
- AI Agent & RAG 工程规格：[docs/AGENT_ARCHITECTURE.md](docs/AGENT_ARCHITECTURE.md)
- 家装业务领域模型与 RBAC：[docs/BUSINESS_DOMAIN.md](docs/BUSINESS_DOMAIN.md)
- 双门户 UI 设计规范与 3D 沙盘：[docs/UI_DESIGN_SYSTEM.md](docs/UI_DESIGN_SYSTEM.md)
- 开源 Fork 与垂直行业改造指南：[docs/FORK_AND_CUSTOMIZE.md](docs/FORK_AND_CUSTOMIZE.md)
- 安全策略与漏洞披露：[SECURITY.md](SECURITY.md)

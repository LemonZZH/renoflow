## 变更摘要
请用 2-4 句话说明本 PR 解决的问题、改动范围及核心设计取舍。

关联 Issue：Closes #

## 改动类型
- [ ] Bug 修复（`fix`）
- [ ] 新功能 / 领域扩展（`feat`）
- [ ] 架构重构 / 模块化（`refactor`）
- [ ] AI Prompt / RAG / Eval 评测改进（`ai/eval`）
- [ ] UI / 3D 空间沙盘 / 小程序优化（`ui`）
- [ ] 文档与开源治理（`docs`）

## 关键变更清单
- 后端（`server/`）：
- 前端（`admin/` / `miniprogram/`）：
- 文档与评测（`docs/` / `examples/`）：

## 安全、隐私与架构自检
- [ ] 未在业务代码中引入 Mock AI 或免密登录绕过
- [ ] 新增/修改接口均在服务端校验 RBAC 与租户归属（`owned()` / `require_staff` / `require_company_admin`）
- [ ] AI 写提案仍经过人工 `/approve` 或客户确认，未直接修改正式业务表
- [ ] 未提交 `.env`、密钥、数据库文件、上传附件或真实客户隐私数据
- [ ] 新增后端路由已同步更新 `server/tests/test_router_registry.py`（如适用）

## 验证记录
请如实勾选已执行的验证命令，并注明关键结果（区分单测、协议模拟与真实模型实测）：
- [ ] `./scripts/verify-local.sh`
- [ ] `cd server && PYTHONPATH=. .venv/bin/pytest -q`（通过数：`__ / __`）
- [ ] `cd admin && npm run typecheck && npm run build && npm run lint`
- [ ] `cd miniprogram && npm run build && npm run typecheck && npm test`
- [ ] Playwright E2E / 路由 / 视觉回归（如涉及前端主流程或样式改动）
- [ ] Agent / RAG / Vision 实测评测（如涉及 Prompt / 检索 / 视觉改动，请附对比数据）

## 截图或评测对比（如适用）
<!-- 涉及 UI、3D 沙盘或评测指标变化时，请贴上脱敏截图或前后指标对比表 -->

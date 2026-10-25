# 贡献说明

以 `DEVELOPMENT_PLAN.md` 的已确认业务边界为基础，优先复用现有代码。新增接口同步后端 schema、React 与小程序调用；修改客户数据访问、营销授权或审批流程时提供隔离和错误恢复测试。不得用客户端隐藏按钮替代后端权限检查。

提交前在 `server/` 执行 `.venv/bin/python -m pytest -q`；在 `admin/` 执行 `npm ci && npm run typecheck && npm run build`，在 `miniprogram/` 执行 `npm ci && npm run build && npm run typecheck`。后台遵循 Umi Max 的 config/routes、app.tsx、access.ts、models、pages、services 结构；使用 Ant Design / Pro Components 原生组件与主题 token。修改组件前用 `npx antd info <Component>` 核对当前 API，用 Biome 格式化并检查，提交前运行 `npm run lint` 与 `npx antd lint ./src`。修改主流程后用 `scripts/demo.py` 与 `admin` 的 `npm run test:e2e`、`npm run test:routes` 回放；视觉改动追加 `npm run test:visual`；部署改动用全新测试项目名/端口/卷验证，避免清理他人的数据。

Python 依赖通过 `uv pip compile --universal --python-version 3.13 requirements.in -o requirements.txt` 更新；npm 提交 package-lock.json。测试数据必须虚构；不要提交 `.env`、密钥、数据库、附件、令牌、构建产物、虚拟环境或开发者工具私有配置。

当前没有自动推送/发布流程。CI 配置覆盖 pytest、两端构建、Compose Mock 与浏览器回放；真实微信与模型验证需要维护者自己的账号配置。报告问题时请说明版本、启动方式、脱敏后的错误和可复现步骤，区分 Mock 结果、协议模拟与真实服务验证。

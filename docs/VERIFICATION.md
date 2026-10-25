# 本地验收记录

日期：2026-10-25（Asia/Shanghai）。本记录仅说明实际执行结果，未宣称上线或外部账号验证完成。

## 已通过

| 项目 | 实际结果 |
| --- | --- |
| 后端最终测试 | `cd server && .venv/bin/python -m pytest -q`，23 passed；覆盖审批前后转项目、重复请求、客户/企业隔离、附件、营销授权与撤权、变更客户确认、模型修复一次/人工兜底、超时、异常响应及删除 |
| 后台构建 | `cd admin && npm run build`，TypeScript 与 Vite 构建成功 |
| 浏览器回放 | 使用 Chromium、真实 HTTP 后端与最终 Nginx 容器地址 `http://127.0.0.1:4188`，`E2E_BASE_URL=http://127.0.0.1:4188 npm run test:e2e` 通过，无未捕获页面错误 |
| 浏览器具体流程 | 客户上传 TXT → 故意丢弃已提交响应后重试（仍只有一条需求）→ AI 整理 → 客户营销授权 → 企业修改并审批 → 项目任务负责人/日期/状态 → 补充项目沟通、整理及人工确认 → 公司提交变更 → 客户确认 → 报告编辑发布与客户查看 → 三类营销草稿 → 编辑/保存/复制 → 撤权清除草稿并禁用生成 |
| 导航与窄屏 | 工作概览、线索、项目、营销、审计导航操作有效；390×844 页面无横向溢出，身份切换有效 |
| 小程序构建 | `npm run build && npm run typecheck` 成功，检查全部七个页面 TS/WXML/JSON 与输出 JS 存在 |
| 小程序模板 | `npm run check:wechat` 调用本机开发者工具官方 wcc/wcsc 编译器，WXML/WXSS 检查成功；仅为模板编译证据 |
| Docker | 从新建 `renoflow_renoflow_data` 命名卷启动，API 与后台均 healthy；默认 Mock，无模型密钥；后端 8011、后台 4188 |
| 同源 API 与提示词 | 演示脚本经 Nginx `/api/v1` 完整运行；容器内成功读取 analysis 与 marketing 提示词 |
| 重启持久化 | 执行 `docker compose restart` 后，使用保存的客户身份读取同一项目；任务、已发布报告、客户变更确认仍在 |
| 模型协议 | OpenAI 兼容/Ollama 的请求格式、无密钥请求、视觉开关及模型失败恢复使用注入响应测试通过；无真实模型调用 |

示例与回放均使用明确标注的虚构资料。第一次 Docker Hub 拉取超时后重试成功。本机其他项目占用 8000、4173、4180，故最终选用 8011/4188，未停止其他项目服务。早期脚本定位/异步等待错误已修正；表中为最终回放结果。

后端测试有一条 Starlette 关于 TestClient/httpx 的弃用提示，当前全部测试通过；未来升级 TestClient 依赖时处理，不影响运行。

## 仍待外部账号配置

- 已尝试微信开发者工具 CLI 自动化启动，游客占位 `touristappid` 返回 `APPID_ERROR`，未进入模拟器。需要真实 AppID 后完成开发者工具页面回放、隐私声明/弹窗、聊天文件选择、相册/拍照、真机网络、微信登录与审核。
- `/auth/wechat-login` 保留 501，尚未实现 code2Session 与生产身份映射；非 development 禁止 Mock 登录。
- 未提供任何真实模型密钥，也未运行本机真实 Ollama；没有真实模型、图片识别或 OCR 验证结论。
- GitHub Actions 工作流已写入但尚未远端执行；没有创建 GitHub 仓库或推送。

## 重现

```bash
docker compose up --build -d --wait
python3 scripts/demo.py --base-url http://localhost:4188 --output artifacts/demo-session.local.json
docker compose restart
docker compose up -d --wait
python3 scripts/demo.py --verify artifacts/demo-session.local.json
cd admin
npm ci
npx playwright install chromium
E2E_BASE_URL=http://localhost:4188 npm run test:e2e
```

保存的 session 文件含本地演示令牌，仅写入忽略的 `artifacts/`，不要分享或提交。回放截图在 `artifacts/browser/`，其中 company-project.png、customer-project.png、customer-intake.png、mobile-customer.png 可用于本地检查。构建日志、脚本结果亦在该忽略目录，仓库只保存本说明与可重现脚本。

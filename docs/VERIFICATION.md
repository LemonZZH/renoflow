# 本地验收记录

日期：2026-11-03（Asia/Shanghai）。本记录仅说明实际执行结果，未宣称上线或外部账号验证完成。

## 真实试运行准备复验（2026-10-31）

- 后端回归测试：`cd server && .venv/bin/python -m pytest -q`，**26 passed**；覆盖员工账号创建、改密码、停用/启用、普通员工越权和审计动作。
- 员工认证：新增 scrypt 密码哈希、首次管理员引导、`/auth/password-login` 和停用账号校验；本地测试覆盖错误密码、成功登录和停用账号拒绝。
- 员工账号 CLI：已验证 `manage-staff.py create/password/deactivate` 三个操作，密码不出现在命令输出中。
- 本地 production smoke：`./scripts/run-local-production.sh` 通过；隔离 Compose 使用临时假微信/假模型上游，验证员工密码登录、员工账号创建、普通员工 403 权限校验、改密码后旧密码拒绝、停用/启用后的登录结果、四类员工审计动作、微信客户登录、AI 整理、项目审批、报告发布、客户查看，以及后台 `/login` 的浏览器跳转。
- UI/UX Pro Max 复验：员工账号页在 1440、1024、390 宽度下无横向溢出；移动端收敛次要列；创建账号与改密码表单具备确认密码校验、错误提示和焦点保留；项目概览、营销草稿和项目空间的索引操作统一使用 Ant Design Button；客户入口的 shell/header/content/footer 统一使用 Ant Design Layout；员工账号页截图保存在 `artifacts/ui-review/`。
- 微信登录：已验证未配置凭据时返回 503；通过受控假交换验证同一 `openid` 会复用同一 customer 用户并返回 RenoFlow JWT。没有调用真实微信上游，不代表 AppID、AppSecret 或真机登录已验收。
- 生产启动护栏：非 development 必须配置至少 32 个字符的 `SECRET_KEY`、真实 AI provider 和 `WECHAT_APP_ID` / `WECHAT_APP_SECRET`；生产配置不会接受 Mock AI。
- 部署配置：`docker compose --env-file deploy/.env.production.example -f docker-compose.yml -f deploy/docker-compose.prod.yml config --quiet` 通过；应用端口默认只绑定 `127.0.0.1`，HTTPS 由 `deploy/Caddyfile.example` 反向代理承担。
- 备份恢复：使用临时 SQLite 和上传目录完成一次 `.tar.gz` 备份、SHA-256 校验和恢复演练；恢复会先保留 `.pre-restore-*` 副本。

## 已通过

| 项目 | 实际结果 |
| --- | --- |
| 后端最终测试 | `cd server && .venv/bin/python -m pytest -q`，26 passed；覆盖员工账号管理、审批前后转项目、重复请求、客户/企业隔离、附件、营销授权与撤权、变更客户确认、模型修复一次/人工兜底、超时、异常响应及删除 |
| 后台构建 | `cd admin && npm run build`，TypeScript 与 Umi Max / Utoopack 构建成功 |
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

## 界面优化复验（2026-10-25）

依据用户选定的三组参考完成现有界面优化，参考与数据口径见 [DESIGN.md](DESIGN.md)。

- 后台完成中性浅色/鼠尾草绿视觉、真实统计、项目快捷切换、名称/地址搜索、项目内五个分区；概览显示任务完成比例、待核对资料、待客户确认、最近沟通和已核对风险。
- 小程序首页、项目列表、详情更新为项目摘要与待办布局；原有提交、上传、需求结果、汇报、变更申请/确认、授权与删除入口保留。任务筛选保留 API 原始状态，显示文字单独计算。
- 后端回归仍为 **26 passed**；后台 TypeScript 与 Umi Max / Utoopack 构建通过；小程序构建、类型检查、官方 WXML/WXSS 编译及 `npm test` 通过。
- 小程序进度逻辑检查覆盖空任务、已取消任务不计入比例、今日待办/接下来待办、客户待确认数、只计已发布报告、保留原始任务状态。
- 最终 Docker 地址 `http://127.0.0.1:4188` 的浏览器完整流程通过，增加覆盖项目分区导航、项目搜索、侧栏快捷切换、未保存汇报在分区切换后保留、390px 下各公司项目分区无横向溢出。
- 原有 API Mock 演示脚本在该地址再次通过。两个容器均 healthy，持久卷未清空。
- 新截图：`artifacts/browser/company-overview.png`、`company-project.png`、`company-marketing.png`、`mobile-company.png`，以及客户视图截图。日志：`artifacts/redesign-browser-result.log`、`redesign-api-result.json`。
- 微信模拟器与真机限制未变化；以上小程序证据不表示已经完成真实平台运行验收。

## 配色调整复验（2026-10-25）

后台与小程序配色统一为暖灰白 / 炭黑 / 陶土橙；本次仅修改样式与颜色对应的类名，保留业务逻辑。

- 后台构建、小程序构建与官方 WXML/WXSS 编译通过。
- 更新 Docker 后完整浏览器回放通过，包含 390px 布局、项目导航、上传重试、人工审批、客户变更确认、报告、营销草稿与撤权。
- 主要按钮白字与陶土橙对比度约 5.07:1，正文与页面背景约 13.95:1。
- 实际页面截图已检查；日志保存于忽略的 `artifacts/palette-browser-result.log`。
- 小程序模拟器与真机仍待有效 AppID；未将模板编译当作平台运行结果。

## Ant Design Pro / Umi Max 迁移最终验收（2026-10-25）

以官方 Ant Design Pro v6.0.3（commit `adfd44085738ca953573a13322c1ba84aca8b9e3`）为模板基线，在隔离目录精简并保存 MIT 版权。公司后台已采用标准 Umi 配置、路由、initialState、access、model、request、ProLayout / PageContainer、ProTable、ProForm / ModalForm / DrawerForm。旧 Vite 入口和样式已移除；原生微信小程序保留。

| 验收项 | 实际执行结果 |
| --- | --- |
| 安装与类型检查 | `npm ci`（含 max setup）、`npm run typecheck` 通过 |
| 静态检查 | `npm run lint` 通过；Ant Design CLI 检查没有 deprecated / a11y / usage 问题；对固定 3–5 个选项关闭虚拟滚动有 4 条性能建议，实际不存在大列表 |
| 生产构建 | Umi Max / Utoopack 构建通过，Docker 使用 Node 22 bookworm-slim 构建后由 Nginx 提供静态资源 |
| 后端 | 最终 `23 passed`；数据归属、人工审批、营销授权、模型失败恢复与删除语义保持 |
| Docker | `/healthz`、同源 `/api/v1`、前端与深链接均可访问；两个容器 healthy；仍为后台 4188 / API 8011，未清空持久卷 |
| 现有数据 | 使用迁移前保存的客户身份读取同一项目，任务、已发布报告和客户确认记录仍在 |
| 正常业务回放 | 最终容器地址的 `test:e2e` 通过；保留上传、提交响应丢失后幂等重试、AI 人工修改审批、任务负责人/日期/状态、补充沟通审批、客户确认变更、汇报发布查看、三类营销草稿、编辑/保存/复制与撤权删除断言，并检查审计日期筛选与重置 |
| 编辑状态与字段关联 | 项目 URL 分区切换后未保存汇报仍在；多草稿/多报告使用独立表单命名空间，检查输入字段 ID 无重复 |
| 路由与权限 | `test:routes` 通过：未登录深链接、刷新保留项目 URL、服务端角色覆盖本地伪造角色、客户无企业菜单、客户本人项目 URL、角色失效拒绝访问、活动请求 401、无效 JWT、未知路由 |
| 错误恢复 | `intake-recovery-e2e.mjs` 通过：真实服务已接收但响应丢失后，可明确结束重试、重新编辑并以新附件发起新提交，原需求保留；检查不复用已绑定附件 |
| 视觉与响应式 | `test:visual` 通过：1440×1000、1024×1000、390×1000；工作概览、线索详情/AI 核对、项目概览、任务/变更、营销编辑均有实际截图；无页面横向溢出；需求弹层与任务抽屉焦点、Escape、关闭后恢复焦点、手机菜单键盘操作均检查 |
| 小程序回归 | 原生构建、类型检查、任务进度逻辑检查及官方 WXML/WXSS 编译通过，未迁移到后台框架 |

角色变更与活动 401 两项使用受控 HTTP 响应覆盖来测试前端恢复；无效 JWT、客户/企业隔离及所有正常业务使用真实 FastAPI。提交响应丢失用 `route.fetch()` 先交给真实后端，再中断返回；不是伪造业务成功。Mock 指 AI 的演示 Provider。

迁移前 15 张截图在 `artifacts/migration/before/`；迁移后的页面、弹层、抽屉截图在 `after/`。本地 `artifacts/migration/compare.html` 将同视口、同示例项目并排展示。验收创建了额外虚构记录，工作区总数可能变化；没有清理既有数据。

最终日志：`npm-ci.log`、`typecheck.log`、`lint.log`、`antd-lint.log`、`docker-confirm.log`、`workflow-production.log`、`routes-production.log`、`recovery-production.log`、`visual-production.log`、`api-production.json`，均位于忽略的 `artifacts/migration/`。依赖实际解析为 Umi Max 4.7.27、antd 6.6.7、ProComponents 3.1.14-7、React 19.3.1，完整版本以锁文件为准。

CI 已更新为安装、类型检查、构建、后端测试、Mock 流程、浏览器业务/路由/重试恢复检查；尚未推送远端，未宣称 GitHub Actions 已运行。

## 仍待外部账号配置

- 已尝试微信开发者工具 CLI 自动化启动，游客占位 `touristappid` 返回 `APPID_ERROR`，未进入模拟器。需要真实 AppID 后完成开发者工具页面回放、隐私声明/弹窗、聊天文件选择、相册/拍照、真机网络、微信登录与审核。
- `/auth/wechat-login` 已实现服务端 `jscode2session`、openid 到客户身份映射和 RenoFlow JWT；当前未配置真实 AppID/AppSecret，尚未进行微信上游或真机验收。非 development 会拒绝 Mock 登录、Mock AI 和缺失的微信凭据。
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

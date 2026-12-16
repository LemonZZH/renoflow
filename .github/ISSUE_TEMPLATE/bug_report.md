---
name: Bug 报告 / Bug Report
about: 反馈可复现的功能缺陷、API 异常、UI 问题或 AI/RAG 行为异常
title: "[Bug]: "
labels: ["bug"]
assignees: ""
---

## 问题描述
请简明描述你遇到了什么问题，以及预期行为是什么。

## 复现步骤
1. 启动方式（本地 Python/Node / Docker Compose / PostgreSQL+pgvector / `DEMO_MODE`）：
2. 操作角色（`company_admin` / `project_manager` / `designer` / `staff` / `customer`）：
3. 具体操作路径或接口请求：
4. 观察到的错误现象：

## 环境信息
- 仓库 Commit / 版本：
- 操作系统（macOS / Linux / Windows）：
- 数据库后端（SQLite / PostgreSQL 16 + pgvector）：
- 客户端（PC 浏览器版本 / 微信开发者工具版本 / MCP 客户端）：
- 模型配置（Provider / 模型名 / 是否开启 `AI_VISION` / `AI_EMBEDDING_PROVIDER`）：

## 日志与脱敏证据
> ⚠️ 请务必先移除所有 `SECRET_KEY`、`AI_API_KEY`、JWT Token 及真实个人隐私信息。

- 相关 `X-Trace-Id`（如有）：
- 脱敏后的错误堆栈、HTTP 状态码或截图：

## 验证性质说明
- [ ] 本地单测 / 协议模拟复现
- [ ] 真实大模型 / 本地 LM Studio / Ollama 复现
- [ ] 生产/演示容器环境复现

# RenoFlow 真实试运行部署准备

这套配置把外部 HTTPS 放在 Caddy，把应用容器只绑定到本机回环地址。Caddy 负责证书申请和续期；RenoFlow 的后台 Nginx 继续负责静态页面和 `/api` 同源代理。

## 1. 准备域名和配置

1. 准备一台能运行 Docker Compose 的服务器，将域名的 A/AAAA 记录指向服务器。
2. 复制配置并填写真实值：

   ```bash
   cp deploy/.env.production.example deploy/.env.production
   openssl rand -hex 32
   ```

3. 把生成的随机值写入 `SECRET_KEY`，填写模型服务、微信小程序的 AppID/AppSecret 以及首次管理员账号密码。不要把这个文件提交到 Git。

## 2. 启动应用

先把 `deploy/Caddyfile.example` 中的域名替换成真实域名，并将它交给 Caddy。然后在仓库根目录运行：

```bash
mkdir -p backups
docker compose --env-file deploy/.env.production \
  -f docker-compose.yml -f deploy/docker-compose.prod.yml \
  up --build -d --wait
```

此时后台只在 `127.0.0.1:4188` 提供给 Caddy，API 只绑定本机地址、不暴露到公网。检查：

```bash
curl -fsS https://renoflow.example.com/healthz
docker compose --env-file deploy/.env.production \
  -f docker-compose.yml -f deploy/docker-compose.prod.yml ps
```

`healthz` 只证明应用进程和配置能启动，不证明微信登录或真实模型已经联调成功。

如果只想在本机验证 production 配置，可运行：

```bash
./scripts/run-local-production.sh
```

该命令启动隔离的 production Compose、临时假微信/假模型上游，并验证员工密码登录、微信客户登录、需求整理、项目审批、报告发布和客户查看。假上游只用于本地 smoke，不代表真实微信或模型已经联调；脚本退出时会删除这组临时容器和数据卷。

## 3. 微信小程序配置

在微信公众平台完成以下配置后，才可以切换小程序源码中的 `AUTH_MODE` 和 `API_BASE`：

- AppID 与 AppSecret 写入服务器环境变量，不写进小程序代码。
- request 合法域名：`https://renoflow.example.com`。
- uploadFile 合法域名：`https://renoflow.example.com`。
- downloadFile 合法域名：`https://renoflow.example.com`。
- 配置隐私保护指引，说明用户主动提交的文字、图片和文件会发送到部署方配置的 AI 服务处理。
- 用真实 AppID 替换 `miniprogram/project.config.json` 的 `touristappid`。
- 在 `miniprogram/utils/config.ts` 中将 `API_BASE` 改为 `https://renoflow.example.com`，将 `AUTH_MODE` 改为 `wechat`，重新构建并在开发者工具中导入 `dist/`。

服务端只保存 `openid` 的业务映射和 RenoFlow 用户记录，不保存微信 `session_key`。首次启动且没有企业员工时，`BOOTSTRAP_ADMIN_LOGIN` / `BOOTSTRAP_ADMIN_PASSWORD` 会创建一个 `company_admin`，密码以 scrypt 哈希保存；之后删除环境变量也不会删除该账号。企业员工后台使用账号密码，不能使用客户微信身份获得企业权限。

公司后台的「员工账号」页面仅对 `company_admin` 显示，可创建员工、修改密码、启用或停用账号；每次变更都会写入「操作记录」，员工身份只能查看业务工作区，不能管理账号。员工账号也可以在服务器上通过 CLI 创建、改密码或停用，密码不会出现在命令输出中：

```bash
docker compose --env-file deploy/.env.production \
  -f docker-compose.yml -f deploy/docker-compose.prod.yml \
  run --rm --user 0 api python /app/scripts/manage-staff.py password --login admin
```

## 4. 备份和恢复

生产 Compose 将宿主机的 `./backups` 挂载到 API 容器的 `/app/backups`。备份包含 SQLite 一致性快照、上传文件和 SHA-256 清单：

```bash
docker compose --env-file deploy/.env.production \
  -f docker-compose.yml -f deploy/docker-compose.prod.yml \
  exec -u 0 api python /app/scripts/backup.py
```

恢复前先停止 API，确认备份文件来源，再执行带 `--force` 的恢复。脚本会保留当前数据库和上传目录的 `.pre-restore-*` 副本：

```bash
docker compose --env-file deploy/.env.production \
  -f docker-compose.yml -f deploy/docker-compose.prod.yml stop api
docker compose --env-file deploy/.env.production \
  -f docker-compose.yml -f deploy/docker-compose.prod.yml run --rm --user 0 api \
  python /app/scripts/restore.py /app/backups/renoflow-<UTC>.tar.gz --force
docker compose --env-file deploy/.env.production \
  -f docker-compose.yml -f deploy/docker-compose.prod.yml up -d --wait api
```

备份文件仍需要复制到异地或对象存储，并定期做一次恢复演练。Docker 命名卷本身不是备份策略。

## 5. 还没有被本地配置代替的外部验收

- 真实 AppID/AppSecret、微信开发者工具登录和真机网络回归。
- 真实 HTTPS 证书签发、DNS、合法域名和微信隐私弹窗验收。
- 真实模型请求、图片识别和费用/保留策略确认。
- 员工账号轮换、限流、监控、异地备份和删除请求的运营流程。

## 6. 公开面试演示模式（DEMO_MODE）

如果想在公网服务器部署一个供面试官直接体验真实 AI 链路的在线 Demo（无需准备微信小程序 AppID/AppSecret），可使用 `deploy/docker-compose.demo.yml`：

```bash
cp deploy/.env.demo.example deploy/.env.demo
# 填写 RENOFLOW_DOMAIN、32 位以上随机 SECRET_KEY 及云端 OpenAI 兼容模型密钥（如 DeepSeek / 阿里云百炼 / 智谱）
docker compose --env-file deploy/.env.demo \
  -f docker-compose.yml -f deploy/docker-compose.demo.yml \
  up --build -d --wait
```

### 安全边界与演示隔离

- **独立沙箱组织**：每次首次点击「进入客户演示」或「进入企业演示」通过 `POST /api/v1/auth/demo-login` 创建独立组织 `demo-<10位随机ID>`；不同访客之间数据完全隔离（跨组织访问返回 404），且禁止加入 `default` 正式组织（返回 403）。
- **双角色同沙箱联动**：同一浏览器保存 `sandbox_id`，在「客户体验」与「公司工作台」之间切换可复用同一沙箱，3 分钟跑通「客户提交需求 → SSE 流式 AI 整理 → 人工修改审批 → 转项目 → 客户确认变更 → 营销草稿与撤权」。页面支持「重置独立沙箱」。
- **预算与滥用保护**：默认开启单 IP 频控（`DEMO_RATE_LIMIT_PER_MINUTE=10`）与每日公开演示 AI 分析上限（`DEMO_MAX_ANALYSES_PER_DAY=30`，已缓存的结果复用不计入额度）；超限返回 429。
- **SSE 透传**：`admin/nginx.conf` 已关闭 `proxy_buffering`，`deploy/Caddyfile.example` 已配置 `flush_interval -1`，确保公网 HTTPS 下流式分析实时输出。

### 方案 A：Mac mini / 本机 Docker + Cloudflare Tunnel 零服务器成本上线步骤

无需购买公网云服务器、无需备案或开放家庭宽带端口，`cloudflared` 以 Docker 容器形式与 `admin`/`api` 同网运行，自动提供公网 HTTPS 与证书续期。

1. **外部域名接入 Cloudflare（如 Spaceship 等注册商）**
   - 在 Cloudflare 控制台添加自有根域名（Free 套餐即可），获取 Cloudflare 分配的两组 Nameserver。
   - 在域名注册商（如 Spaceship）将域名的自定义 DNS / Nameserver 切换为这两组 NS，等待 Cloudflare 域名状态变为 **Active**。

2. **创建 Cloudflare Tunnel 与 Public Hostname**
   - 进入 Cloudflare **Zero Trust → Networks → Tunnels → Create a tunnel**，选择 **Cloudflared** 并命名（如 `renoflow-demo`）。
   - 在安装步骤中复制 Docker 启动命令里的 `--token <TOKEN>`（不要提交到 Git）。
   - 在 **Public Hostname** 中新增路由：
     - **Domain / Subdomain**：例如 `renoflow.example.com`
     - **Service Type**：`HTTP`
     - **URL**：`admin:80`（同 Compose 网络直连后台 Nginx，无需将宿主机端口暴露到公网）

3. **配置 `deploy/.env.demo`**

   ```bash
   cp deploy/.env.demo.example deploy/.env.demo
   openssl rand -hex 32
   ```

   在 `deploy/.env.demo` 中填写：
   - `RENOFLOW_DOMAIN=renoflow.example.com`（`CORS_ORIGINS` 留空时默认自动推导为 `https://${RENOFLOW_DOMAIN}`，也可按需显式设置多个逗号分隔来源）
   - `SECRET_KEY`（上一步生成的 64 位随机十六进制串）
   - `CLOUDFLARE_TUNNEL_TOKEN`（第 2 步复制的 Tunnel Token）
   - 云端 OpenAI 兼容模型（推荐在服务商控制台设置月度消费上限，如 20 元/月）：
     - **阿里云百炼（Qwen + 1024d 中文向量）**：`AI_BASE_URL=https://dashscope.aliyuncs.com/compatible-mode/v1`、`AI_MODEL=qwen-plus`、`AI_EMBEDDING_PROVIDER=openai`、`AI_EMBEDDING_MODEL=text-embedding-v3`、`AI_EMBEDDING_DIM=1024`
     - **DeepSeek**：`AI_BASE_URL=https://api.deepseek.com/v1`、`AI_MODEL=deepseek-chat`（保留 `AI_EMBEDDING_PROVIDER=hash` 或单独配置百炼向量接口）

4. **一键启动（二选一：SQLite 轻量版 / PostgreSQL + pgvector 完整版）**

   ```bash
   mkdir -p backups

   # 选项 1：SQLite 零配置组合
   docker compose --env-file deploy/.env.demo \
     -f docker-compose.yml \
     -f deploy/docker-compose.demo.yml \
     -f deploy/docker-compose.demo-tunnel.yml \
     up --build -d --wait

   # 选项 2（推荐）：PostgreSQL 16 + pgvector 组合
   docker compose --env-file deploy/.env.demo \
     -f docker-compose.yml \
     -f deploy/docker-compose.pg.yml \
     -f deploy/docker-compose.demo.yml \
     -f deploy/docker-compose.demo-tunnel.yml \
     up --build -d --wait
   ```

5. **公网 4 项冒烟验收**

   ```bash
   # 完整公网验收（检查 /healthz、沙箱角色切换与隔离、SSE 响应头、知识库引用与可观测追踪）
   python3 scripts/smoke_demo_public.py --base-url https://renoflow.example.com

   # 无模型 Key 时的本地/预检模式（跳过实时 LLM 生成，仍验证隔离、SSE 与知识库引用链路）
   python3 scripts/smoke_demo_public.py --base-url http://127.0.0.1:4188 --skip-ai
   ```

   > 说明：完整模式（不带 `--skip-ai`）每次运行会新建 2 个 `demo-*` 临时沙箱并消耗 1 次 `DEMO_MAX_ANALYSES_PER_DAY` 额度；后续可通过第 6 步清理脚本自动回收。

6. **过期演示沙箱定时清理（`demo-*` 留存治理）**

   `scripts/cleanup_demo_sandboxes.py` 仅清理 `organization_id` 以 `demo-` 开头且超过指定天数无活动的演示沙箱及其上传文件，**绝不触碰 `default` 正式组织**。先用 `--dry-run` 预演，再正式清理：

   ```bash
   # 预演检查（仅输出待清理统计，不删除任何数据或文件）
   docker compose --env-file deploy/.env.demo \
     -f docker-compose.yml -f deploy/docker-compose.pg.yml \
     -f deploy/docker-compose.demo.yml -f deploy/docker-compose.demo-tunnel.yml \
     exec -T api python /app/scripts/cleanup_demo_sandboxes.py --days 7 --dry-run

   # 正式清理超过 7 天无活动的 demo-* 沙箱（SQLite 组合去掉 -f deploy/docker-compose.pg.yml 即可）
   docker compose --env-file deploy/.env.demo \
     -f docker-compose.yml -f deploy/docker-compose.pg.yml \
     -f deploy/docker-compose.demo.yml -f deploy/docker-compose.demo-tunnel.yml \
     exec -T api python /app/scripts/cleanup_demo_sandboxes.py --days 7 --json
   ```

   可在 Mac mini 上通过 `crontab -e` 每日凌晨 4 点自动清理（将路径替换为实际仓库目录）：

   ```cron
   0 4 * * * cd /path/to/renoflow && docker compose --env-file deploy/.env.demo -f docker-compose.yml -f deploy/docker-compose.pg.yml -f deploy/docker-compose.demo.yml -f deploy/docker-compose.demo-tunnel.yml exec -T api python /app/scripts/cleanup_demo_sandboxes.py --days 7 --json >> /tmp/renoflow-demo-cleanup.log 2>&1
   ```

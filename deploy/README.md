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

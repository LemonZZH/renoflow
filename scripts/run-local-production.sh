#!/usr/bin/env bash
set -euo pipefail

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
project_name="renoflow-local-production"
admin_port="18188"
api_port="18111"
upstream_port="18770"
env_file="$(mktemp "${TMPDIR:-/tmp}/renoflow-production.XXXXXX.env")"
stub_pid=""

cleanup() {
  set +e
  if [[ -n "$stub_pid" ]]; then
    kill "$stub_pid" 2>/dev/null || true
    wait "$stub_pid" 2>/dev/null || true
  fi
  docker compose -p "$project_name" --env-file "$env_file" \
    -f "$repo_root/docker-compose.yml" -f "$repo_root/deploy/docker-compose.prod.yml" \
    down -v --remove-orphans >/dev/null 2>&1 || true
  rm -f "$env_file"
}
trap cleanup EXIT

cat >"$env_file" <<EOF
APP_ENV=production
API_BIND=127.0.0.1
ADMIN_BIND=127.0.0.1
API_PORT=$api_port
ADMIN_PORT=$admin_port
SECRET_KEY=local-production-secret-key-32-characters-minimum
AI_PROVIDER=openai
AI_BASE_URL=http://host.docker.internal:$upstream_port/v1
AI_API_KEY=local-smoke
AI_MODEL=local-smoke
AI_VISION=false
WECHAT_APP_ID=local-smoke-app
WECHAT_APP_SECRET=local-smoke-secret
WECHAT_API_BASE_URL=http://host.docker.internal:$upstream_port
WECHAT_TIMEOUT_SECONDS=5
BOOTSTRAP_ADMIN_LOGIN=local-admin
BOOTSTRAP_ADMIN_PASSWORD=local-production-password-123
RENOFLOW_DOMAIN=localhost
CORS_ORIGINS=http://127.0.0.1:$admin_port
EOF

set -a
# Make the generated values win over any developer-shell variables while this
# isolated smoke stack is running.
source "$env_file"
set +a

cd "$repo_root"
python3 scripts/local-upstream-stub.py --host 0.0.0.0 --port "$upstream_port" &
stub_pid=$!
sleep 1
docker compose -p "$project_name" --env-file "$env_file" \
  -f docker-compose.yml -f deploy/docker-compose.prod.yml \
  up --build -d --wait
python3 scripts/production-smoke.py --base-url "http://127.0.0.1:$admin_port"
(cd "$repo_root/admin" && node scripts/production-login-smoke.mjs "http://127.0.0.1:$admin_port")
echo "Local production smoke passed. Containers will be removed on exit."

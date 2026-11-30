#!/usr/bin/env bash
set -euo pipefail

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

echo "[1/3] backend tests"
(cd "$repo_root/server" && .venv/bin/python -m pytest -q)

echo "[2/3] admin checks"
(cd "$repo_root/admin" && npm run typecheck && npm run build)

echo "[3/3] mini-program checks"
(cd "$repo_root/miniprogram" && npm run build && npm run typecheck && npm test)

echo "All local checks passed."

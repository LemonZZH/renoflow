#!/usr/bin/env bash
set -euo pipefail

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
python_bin="$repo_root/server/.venv/bin/python"
if [ ! -x "$python_bin" ]; then
  python_bin="python3"
fi

echo "[1/4] backend tests"
(cd "$repo_root/server" && "$python_bin" -m pytest -q)

echo "[2/4] admin checks"
(cd "$repo_root/admin" && npm run typecheck && npm run lint && npm run build)

echo "[3/4] mini-program checks"
(cd "$repo_root/miniprogram" && npm run build && npm run typecheck && npm test)

echo "[4/4] asset & script integrity"
"$python_bin" - "$repo_root" <<'PY'
import json
import sys
from pathlib import Path

repo_root = Path(sys.argv[1])
models_dir = repo_root / "admin" / "public" / "models"
manifest_path = models_dir / "manifest.json"
data = json.loads(manifest_path.read_text(encoding="utf-8"))
models = data.get("models")
if not isinstance(models, list) or not models:
    raise SystemExit("admin/public/models/manifest.json has no models")
if data.get("model_count") != len(models):
    raise SystemExit(f"manifest model_count mismatch: {data.get('model_count')} != {len(models)}")
missing = []
for entry in models:
    filename = entry.get("file")
    target = models_dir / str(filename)
    if not filename or not target.is_file() or target.stat().st_size == 0:
        missing.append(str(target))
if missing:
    raise SystemExit(f"Missing or empty GLB assets: {missing}")
dist_models_dir = repo_root / "admin" / "dist" / "models"
if dist_models_dir.is_dir():
    dist_missing = [
        str(dist_models_dir / entry["file"])
        for entry in models
        if not (dist_models_dir / entry["file"]).is_file()
    ]
    if dist_missing:
        raise SystemExit(f"Missing built GLB assets in admin/dist/models: {dist_missing}")
print(f"Verified {len(models)} GLB models in {models_dir}")
PY
(cd "$repo_root" && "$python_bin" -m py_compile \
  scripts/compare_langgraph_vs_native.py \
  scripts/demo_mcp.py \
  server/app/mcp_stdio.py)

echo "All local checks passed."

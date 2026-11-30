#!/usr/bin/env python3
"""Create a consistent SQLite + uploaded-files backup archive."""

from __future__ import annotations

import argparse
import hashlib
import json
import os
from pathlib import Path
import shutil
import sqlite3
import tarfile
import tempfile
from datetime import datetime, timezone

from sqlalchemy.engine import make_url


def utc_stamp() -> str:
    return datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")


def sqlite_path(database_url: str) -> Path:
    url = make_url(database_url)
    if url.drivername != "sqlite":
        raise SystemExit("备份脚本当前只支持 SQLite；请先为其他数据库制定对应的原生备份策略")
    if not url.database or url.database == ":memory:":
        raise SystemExit("不能备份内存数据库，请配置持久化 SQLite 路径")
    return Path(url.database).expanduser().resolve()


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as source:
        for block in iter(lambda: source.read(1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()


def file_manifest(root: Path) -> list[dict[str, object]]:
    if not root.exists():
        return []
    return [
        {"path": str(path.relative_to(root)), "size": path.stat().st_size, "sha256": sha256(path)}
        for path in sorted(root.rglob("*"))
        if path.is_file()
    ]


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--database-url", default=os.getenv("DATABASE_URL", "sqlite:///./data/renoflow.db"))
    parser.add_argument("--upload-dir", default=os.getenv("UPLOAD_DIR", "./data/uploads"))
    parser.add_argument("--output", help="输出 .tar.gz 路径，默认 backups/renoflow-<UTC>.tar.gz")
    args = parser.parse_args()

    database = sqlite_path(args.database_url)
    if not database.is_file():
        raise SystemExit(f"数据库文件不存在：{database}")
    uploads = Path(args.upload_dir).expanduser().resolve()
    output = Path(args.output or f"backups/renoflow-{utc_stamp()}.tar.gz").expanduser().resolve()
    output.parent.mkdir(parents=True, exist_ok=True)

    with tempfile.TemporaryDirectory(prefix="renoflow-backup-") as temp:
        staging = Path(temp)
        snapshot = staging / "database.sqlite3"
        with sqlite3.connect(database) as source, sqlite3.connect(snapshot) as target:
            source.backup(target)
        snapshot_sha256 = sha256(snapshot)

        upload_snapshot = staging / "uploads"
        if uploads.is_dir():
            shutil.copytree(uploads, upload_snapshot)
        else:
            upload_snapshot.mkdir()
        manifest = {
            "format": 1,
            "created_at": datetime.now(timezone.utc).isoformat(),
            "database": {"path": str(database), "sha256": snapshot_sha256},
            "uploads": file_manifest(upload_snapshot),
        }
        (staging / "manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n")
        with tarfile.open(output, "w:gz") as archive:
            archive.add(staging / "database.sqlite3", arcname="database.sqlite3")
            archive.add(staging / "uploads", arcname="uploads")
            archive.add(staging / "manifest.json", arcname="manifest.json")

    print(f"已创建备份：{output}")
    print(f"数据库快照：{snapshot_sha256}")
    print(f"上传文件：{len(manifest['uploads'])} 个")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

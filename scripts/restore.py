#!/usr/bin/env python3
"""Restore a RenoFlow SQLite + uploaded-files backup archive."""

from __future__ import annotations

import argparse
import hashlib
import json
import os
from pathlib import Path
import shutil
import tarfile
import tempfile
from datetime import datetime, timezone

from sqlalchemy.engine import make_url


def sqlite_path(database_url: str) -> Path:
    url = make_url(database_url)
    if url.drivername != "sqlite" or not url.database or url.database == ":memory:":
        raise SystemExit("恢复脚本当前只支持持久化 SQLite")
    return Path(url.database).expanduser().resolve()


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as source:
        for block in iter(lambda: source.read(1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()


def safe_extract(archive: tarfile.TarFile, destination: Path) -> None:
    for member in archive.getmembers():
        if member.issym() or member.islnk():
            raise SystemExit(f"备份不允许包含链接：{member.name}")
        target = (destination / member.name).resolve()
        if target != destination.resolve() and destination.resolve() not in target.parents:
            raise SystemExit(f"备份包含非法路径：{member.name}")
    archive.extractall(destination, filter="data")


def utc_stamp() -> str:
    return datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path)
    parser.add_argument("--database-url", default=os.getenv("DATABASE_URL", "sqlite:///./data/renoflow.db"))
    parser.add_argument("--upload-dir", default=os.getenv("UPLOAD_DIR", "./data/uploads"))
    parser.add_argument("--force", action="store_true", help="确认覆盖当前数据库和上传目录")
    args = parser.parse_args()
    if not args.force:
        raise SystemExit("恢复会覆盖当前数据；确认后请加 --force")

    database = sqlite_path(args.database_url)
    uploads = Path(args.upload_dir).expanduser().resolve()
    archive_path = args.archive.expanduser().resolve()
    if not archive_path.is_file():
        raise SystemExit(f"备份不存在：{archive_path}")

    with tempfile.TemporaryDirectory(prefix="renoflow-restore-") as temp:
        staging = Path(temp)
        with tarfile.open(archive_path, "r:gz") as archive:
            safe_extract(archive, staging)
        manifest_path = staging / "manifest.json"
        snapshot = staging / "database.sqlite3"
        upload_snapshot = staging / "uploads"
        if not manifest_path.is_file() or not snapshot.is_file() or not upload_snapshot.is_dir():
            raise SystemExit("备份缺少 manifest.json、database.sqlite3 或 uploads/")
        manifest = json.loads(manifest_path.read_text())
        if manifest.get("format") != 1:
            raise SystemExit("不支持的备份格式")
        expected_db = manifest.get("database", {}).get("sha256")
        if expected_db and sha256(snapshot) != expected_db:
            raise SystemExit("数据库快照校验失败")
        for item in manifest.get("uploads", []):
            path = upload_snapshot / item["path"]
            if not path.is_file() or path.stat().st_size != item["size"] or sha256(path) != item["sha256"]:
                raise SystemExit(f"上传文件校验失败：{item['path']}")

        stamp = utc_stamp()
        database.parent.mkdir(parents=True, exist_ok=True)
        if database.exists():
            previous_db = database.with_name(database.name + f".pre-restore-{stamp}")
            shutil.copy2(database, previous_db)
            print(f"当前数据库已保留：{previous_db}")
        os.replace(snapshot, database)

        uploads.parent.mkdir(parents=True, exist_ok=True)
        if uploads.exists():
            previous_uploads = uploads.with_name(uploads.name + f".pre-restore-{stamp}")
            os.replace(uploads, previous_uploads)
            print(f"当前上传目录已保留：{previous_uploads}")
        os.replace(upload_snapshot, uploads)

    print(f"已恢复备份：{archive_path}")
    print(f"数据库：{database}")
    print(f"上传目录：{uploads}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

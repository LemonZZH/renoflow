#!/usr/bin/env python3
"""Clean up inactive demo-* sandbox organizations, DB rows, and uploaded files.

Safety invariants:
- ONLY touches organizations whose ID starts with the exact lowercase prefix ``demo-``
  with a non-empty suffix.
- NEVER touches ``default`` or any non-demo organization.
- Only deletes uploaded files strictly inside ``upload_dir`` (no ``..`` traversal, no
  symlinks, and never deletes paths still referenced by any non-expired organization).
- Supports ``--dry-run`` to inspect matched organizations, rows, and files without deleting.
- Works with both SQLite and PostgreSQL using SQLAlchemy subqueries and lazy ``app.db`` loading.
"""

from __future__ import annotations

import argparse
from datetime import datetime, timedelta, timezone
import json
import os
from pathlib import Path
import sys
from typing import Any

from sqlalchemy import create_engine, delete, event, func, or_, select
from sqlalchemy.orm import Session, sessionmaker

_REPO_ROOT = Path(__file__).resolve().parents[1]
_SERVER_DIR = _REPO_ROOT / "server"
if (_SERVER_DIR / "app").is_dir():
    _IMPORT_ROOT = str(_SERVER_DIR)
else:
    _IMPORT_ROOT = str(_REPO_ROOT)
if _IMPORT_ROOT not in sys.path:
    sys.path.insert(0, _IMPORT_ROOT)

DEMO_ORG_PREFIX = "demo-"
_CHUNK_SIZE = 200


def _load_models():
    """Import ``app.models`` lazily so CLI ``--database-url`` can be applied first."""
    from app import models as m

    return m


def _default_upload_dir() -> str:
    from app.config import settings

    return settings.upload_dir


def _activity_columns(m: Any) -> tuple[tuple[Any, Any, Any], ...]:
    return (
        (m.User, m.User.organization_id, m.User.created_at),
        (m.Lead, m.Lead.organization_id, m.Lead.created_at),
        (m.Lead, m.Lead.organization_id, m.Lead.consent_at),
        (m.Project, m.Project.organization_id, m.Project.created_at),
        (m.Asset, m.Asset.organization_id, m.Asset.created_at),
        (m.Intake, m.Intake.organization_id, m.Intake.created_at),
        (m.AnalysisRun, m.AnalysisRun.organization_id, m.AnalysisRun.created_at),
        (m.AnalysisRun, m.AnalysisRun.organization_id, m.AnalysisRun.approved_at),
        (m.Task, m.Task.organization_id, m.Task.created_at),
        (m.ChangeRequest, m.ChangeRequest.organization_id, m.ChangeRequest.created_at),
        (m.MarketingDraft, m.MarketingDraft.organization_id, m.MarketingDraft.created_at),
        (m.ClientUpdate, m.ClientUpdate.organization_id, m.ClientUpdate.created_at),
        (m.AuditEvent, m.AuditEvent.organization_id, m.AuditEvent.created_at),
        (m.KnowledgeDocument, m.KnowledgeDocument.organization_id, m.KnowledgeDocument.created_at),
        (m.KnowledgeChunk, m.KnowledgeChunk.organization_id, m.KnowledgeChunk.created_at),
        (m.KnowledgeSession, m.KnowledgeSession.organization_id, m.KnowledgeSession.created_at),
        (m.KnowledgeSession, m.KnowledgeSession.organization_id, m.KnowledgeSession.updated_at),
        (m.KnowledgeMessage, m.KnowledgeMessage.organization_id, m.KnowledgeMessage.created_at),
    )


def _pre_receipt_models(m: Any) -> tuple[Any, ...]:
    """Tables deleted before IntakeReceipt (leaf-first FK order)."""
    return (
        m.KnowledgeMessage,
        m.KnowledgeSession,
        m.KnowledgeChunk,
        m.KnowledgeDocument,
        m.AuditEvent,
        m.Task,
        m.ChangeRequest,
        m.MarketingDraft,
        m.ClientUpdate,
    )


def _post_receipt_models(m: Any) -> tuple[Any, ...]:
    """Tables deleted after IntakeReceipt (leaf-first FK order, before Organization)."""
    return (
        m.AnalysisRun,
        m.Intake,
        m.Asset,
        m.Project,
        m.Lead,
        m.User,
    )


def _receipt_condition(m: Any, org_chunk: list[str]):
    """Build SQL subquery predicate matching IntakeReceipts for ``org_chunk`` without expanding ID lists."""
    intake_subq = select(m.Intake.id).where(m.Intake.organization_id.in_(org_chunk))
    user_subq = select(m.User.id).where(m.User.organization_id.in_(org_chunk))
    return or_(
        m.IntakeReceipt.intake_id.in_(intake_subq),
        m.IntakeReceipt.user_id.in_(user_subq),
    )


def is_demo_org_id(org_id: str | None) -> bool:
    """Return True strictly for lowercase ``demo-*`` sandbox IDs with a non-empty suffix."""
    return isinstance(org_id, str) and org_id.startswith(DEMO_ORG_PREFIX) and len(org_id) > len(DEMO_ORG_PREFIX)


def _naive_utc(dt: datetime | None) -> datetime | None:
    if dt is None:
        return None
    if dt.tzinfo is not None:
        return dt.astimezone(timezone.utc).replace(tzinfo=None)
    return dt


def _chunks(items: list[str], size: int = _CHUNK_SIZE):
    for idx in range(0, len(items), size):
        yield items[idx : idx + size]


def last_activity_for_org(db: Session, org: Any) -> datetime:
    """Return the latest activity timestamp across all tables for a given organization."""
    m = _load_models()
    latest = _naive_utc(org.created_at) or datetime.min
    for _model, org_col, ts_col in _activity_columns(m):
        ts = _naive_utc(db.scalar(select(func.max(ts_col)).where(org_col == org.id)))
        if ts is not None and ts > latest:
            latest = ts
    return latest


def _count_org_rows(db: Session, m: Any, org_ids: list[str]) -> tuple[dict[str, int], list[str]]:
    """Count rows to be removed per table and collect raw asset paths for ``org_ids``."""
    counts: dict[str, int] = {}
    asset_paths: list[str] = []
    pre_models = _pre_receipt_models(m)
    post_models = _post_receipt_models(m)

    for chunk in _chunks(org_ids):
        for model in pre_models:
            cnt = int(db.scalar(select(func.count(model.id)).where(model.organization_id.in_(chunk))) or 0)
            counts[model.__tablename__] = counts.get(model.__tablename__, 0) + cnt

        rcnt = int(db.scalar(select(func.count(m.IntakeReceipt.id)).where(_receipt_condition(m, chunk))) or 0)
        counts[m.IntakeReceipt.__tablename__] = counts.get(m.IntakeReceipt.__tablename__, 0) + rcnt

        for model in post_models:
            cnt = int(db.scalar(select(func.count(model.id)).where(model.organization_id.in_(chunk))) or 0)
            counts[model.__tablename__] = counts.get(model.__tablename__, 0) + cnt

        asset_paths.extend(
            p for p in db.scalars(select(m.Asset.path).where(m.Asset.organization_id.in_(chunk))).all() if p
        )

    counts[m.Organization.__tablename__] = len(org_ids)
    return counts, asset_paths


def _remaining_org_asset_paths(db: Session, m: Any, expired_org_ids: list[str]) -> set[Path]:
    """Return resolved asset paths still referenced by organizations NOT being deleted."""
    expired_set = set(expired_org_ids)
    if len(expired_org_ids) <= _CHUNK_SIZE:
        raw_paths = db.scalars(
            select(m.Asset.path)
            .where(m.Asset.organization_id.not_in(expired_org_ids))
            .distinct()
        ).all()
    else:
        rows = db.execute(select(m.Asset.organization_id, m.Asset.path)).all()
        raw_paths = [p for org_id, p in rows if org_id not in expired_set and p]
    return {Path(p).expanduser().resolve(strict=False) for p in raw_paths if p}


def _classify_upload_path(raw_path: str, upload_root: Path) -> tuple[Path | None, str]:
    """Validate that ``raw_path`` is a regular file strictly inside ``upload_root`` with no symlinks.

    Returns ``(resolved_path, status)`` where status is ``"safe"``, ``"missing"``, or ``"unsafe"``.
    """
    candidate = Path(raw_path).expanduser()
    try:
        if candidate.is_symlink():
            return None, "unsafe"
        resolved = candidate.resolve(strict=False)
    except OSError:
        return None, "unsafe"

    if not resolved.is_relative_to(upload_root) or resolved == upload_root:
        return None, "unsafe"

    # Reject any symlinked parent directories strictly below upload_root
    # (stopping at upload_root avoids false positives on OS symlinks like /var -> /private/var).
    cur = candidate.parent
    for _ in range(128):
        try:
            cur_resolved = cur.resolve(strict=False)
        except OSError:
            return None, "unsafe"
        if cur_resolved == upload_root:
            break
        if cur.is_symlink():
            return None, "unsafe"
        if not cur_resolved.is_relative_to(upload_root):
            return None, "unsafe"
        parent = cur.parent
        if parent == cur:
            break
        cur = parent

    if not resolved.is_file():
        return None, "missing"
    return resolved, "safe"


def _plan_file_deletions(
    db: Session,
    m: Any,
    raw_asset_paths: list[str],
    expired_org_ids: list[str],
    upload_root: Path,
) -> tuple[list[Path], int, int]:
    """Filter candidate asset paths for boundary/symlink safety and cross-org shared references."""
    unique_raw_paths = list(dict.fromkeys(raw_asset_paths))
    remaining_paths = _remaining_org_asset_paths(db, m, expired_org_ids)

    deletable: list[Path] = []
    seen_resolved: set[Path] = set()
    skipped_unsafe = 0
    skipped_shared = 0

    for raw_path in unique_raw_paths:
        resolved, status = _classify_upload_path(raw_path, upload_root)
        if status == "unsafe":
            skipped_unsafe += 1
            continue
        if status == "missing" or resolved is None:
            continue
        if resolved in seen_resolved:
            continue
        seen_resolved.add(resolved)
        if resolved in remaining_paths:
            skipped_shared += 1
            continue
        deletable.append(resolved)

    return deletable, skipped_unsafe, skipped_shared


def cleanup_demo_sandboxes(
    db: Session,
    *,
    days: int = 7,
    dry_run: bool = False,
    now: datetime | None = None,
    upload_dir: str | Path | None = None,
) -> dict[str, Any]:
    """Delete expired ``demo-*`` sandbox organizations and their safe, unshared uploaded files."""
    if days < 0:
        raise ValueError("days must be >= 0")

    m = _load_models()
    ref_now = _naive_utc(now) if now is not None else m.now()
    cutoff = ref_now - timedelta(days=days)
    effective_upload_dir = upload_dir if upload_dir is not None else _default_upload_dir()
    upload_root = Path(effective_upload_dir).expanduser().resolve(strict=False)

    # SQL LIKE narrows the scan; Python is_demo_org_id enforces exact lowercase "demo-<suffix>" on SQLite & PG.
    candidates = db.scalars(
        select(m.Organization)
        .where(m.Organization.id.like(f"{DEMO_ORG_PREFIX}%"))
        .order_by(m.Organization.created_at.asc())
    ).all()
    demo_orgs = [org for org in candidates if is_demo_org_id(org.id)]

    expired_orgs: list[tuple[str, datetime]] = []
    active_org_ids: list[str] = []
    for org in demo_orgs:
        last_ts = last_activity_for_org(db, org)
        if last_ts < cutoff:
            expired_orgs.append((org.id, last_ts))
        else:
            active_org_ids.append(org.id)

    expired_org_ids = [org_id for org_id, _ in expired_orgs]

    if not expired_org_ids:
        return {
            "dry_run": dry_run,
            "days": days,
            "cutoff_utc": cutoff.isoformat() + "Z",
            "upload_dir": str(upload_root),
            "scanned_demo_orgs": len(demo_orgs),
            "active_demo_orgs_kept": len(active_org_ids),
            "organizations_matched": 0,
            "organizations_deleted": 0,
            "expired_org_ids": [],
            "rows_matched": 0,
            "rows_deleted": 0,
            "rows_by_table": {},
            "files_matched": 0,
            "files_deleted": 0,
            "files_skipped_unsafe": 0,
            "files_skipped_shared": 0,
            "files_failed": 0,
            "file_errors": [],
        }

    # Hard safety invariant before any delete query is constructed.
    for org_id in expired_org_ids:
        if not is_demo_org_id(org_id):  # pragma: no cover - defensive belt-and-suspenders
            raise RuntimeError(f"Refusing to delete non-demo organization: {org_id!r}")

    rows_by_table, raw_asset_paths = _count_org_rows(db, m, expired_org_ids)
    deletable_files, files_skipped_unsafe, files_skipped_shared = _plan_file_deletions(
        db, m, raw_asset_paths, expired_org_ids, upload_root
    )
    rows_matched = sum(rows_by_table.values())

    if dry_run:
        return {
            "dry_run": True,
            "days": days,
            "cutoff_utc": cutoff.isoformat() + "Z",
            "upload_dir": str(upload_root),
            "scanned_demo_orgs": len(demo_orgs),
            "active_demo_orgs_kept": len(active_org_ids),
            "organizations_matched": len(expired_org_ids),
            "organizations_deleted": 0,
            "expired_org_ids": expired_org_ids,
            "rows_matched": rows_matched,
            "rows_deleted": 0,
            "rows_by_table": rows_by_table,
            "files_matched": len(deletable_files),
            "files_deleted": 0,
            "files_skipped_unsafe": files_skipped_unsafe,
            "files_skipped_shared": files_skipped_shared,
            "files_failed": 0,
            "file_errors": [],
        }

    pre_models = _pre_receipt_models(m)
    post_models = _post_receipt_models(m)
    deleted_by_table: dict[str, int] = {}
    try:
        for chunk in _chunks(expired_org_ids):
            for model in pre_models:
                res = db.execute(delete(model).where(model.organization_id.in_(chunk)))
                deleted_by_table[model.__tablename__] = deleted_by_table.get(model.__tablename__, 0) + max(
                    0, int(res.rowcount or 0)
                )

            res = db.execute(delete(m.IntakeReceipt).where(_receipt_condition(m, chunk)))
            deleted_by_table[m.IntakeReceipt.__tablename__] = deleted_by_table.get(
                m.IntakeReceipt.__tablename__, 0
            ) + max(0, int(res.rowcount or 0))

            for model in post_models:
                res = db.execute(delete(model).where(model.organization_id.in_(chunk)))
                deleted_by_table[model.__tablename__] = deleted_by_table.get(model.__tablename__, 0) + max(
                    0, int(res.rowcount or 0)
                )

            res = db.execute(delete(m.Organization).where(m.Organization.id.in_(chunk)))
            deleted_by_table[m.Organization.__tablename__] = deleted_by_table.get(
                m.Organization.__tablename__, 0
            ) + max(0, int(res.rowcount or 0))

        db.commit()
    except Exception:
        db.rollback()
        raise

    files_deleted = 0
    files_failed = 0
    file_errors: list[dict[str, str]] = []
    for file_path in deletable_files:
        try:
            file_path.unlink()
            files_deleted += 1
        except FileNotFoundError:
            pass
        except OSError as exc:
            files_failed += 1
            file_errors.append({"path": str(file_path), "error": str(exc)})

    return {
        "dry_run": False,
        "days": days,
        "cutoff_utc": cutoff.isoformat() + "Z",
        "upload_dir": str(upload_root),
        "scanned_demo_orgs": len(demo_orgs),
        "active_demo_orgs_kept": len(active_org_ids),
        "organizations_matched": len(expired_org_ids),
        "organizations_deleted": deleted_by_table.get(m.Organization.__tablename__, 0),
        "expired_org_ids": expired_org_ids,
        "rows_matched": rows_matched,
        "rows_deleted": sum(deleted_by_table.values()),
        "rows_by_table": deleted_by_table,
        "files_matched": len(deletable_files),
        "files_deleted": files_deleted,
        "files_skipped_unsafe": files_skipped_unsafe,
        "files_skipped_shared": files_skipped_shared,
        "files_failed": files_failed,
        "file_errors": file_errors,
    }


def _open_session(database_url: str | None) -> tuple[Session, Any | None]:
    if not database_url:
        from app.db import SessionLocal

        return SessionLocal(), None
    is_sqlite = database_url.startswith("sqlite")
    connect_args = {"check_same_thread": False} if is_sqlite else {}
    engine_kwargs: dict[str, Any] = {"connect_args": connect_args, "future": True}
    if database_url.startswith("postgresql"):
        engine_kwargs["pool_pre_ping"] = True
    custom_engine = create_engine(database_url, **engine_kwargs)
    if is_sqlite:
        @event.listens_for(custom_engine, "connect")
        def _sqlite_fk(dbapi_connection, _):
            dbapi_connection.execute("PRAGMA foreign_keys=ON")
            dbapi_connection.execute("PRAGMA busy_timeout=5000")
    factory = sessionmaker(bind=custom_engine, autoflush=False, expire_on_commit=False, future=True)
    return factory(), custom_engine


def format_summary_text(summary: dict[str, Any]) -> str:
    mode = "DRY-RUN" if summary["dry_run"] else "CLEANUP"
    lines = [
        f"[{mode}] demo-* sandbox retention: > {summary['days']} days inactive (cutoff {summary['cutoff_utc']})",
        (
            f"  demo orgs scanned: {summary['scanned_demo_orgs']} | "
            f"active kept: {summary['active_demo_orgs_kept']} | "
            f"expired matched: {summary['organizations_matched']} | "
            f"deleted: {summary['organizations_deleted']}"
        ),
        (
            f"  DB rows matched: {summary['rows_matched']} | deleted: {summary['rows_deleted']} | "
            f"files matched: {summary['files_matched']} | deleted: {summary['files_deleted']} | "
            f"skipped(unsafe={summary['files_skipped_unsafe']}, shared={summary['files_skipped_shared']}) | "
            f"failed: {summary['files_failed']}"
        ),
    ]
    if summary["expired_org_ids"]:
        lines.append(f"  expired org IDs: {', '.join(summary['expired_org_ids'])}")
    non_zero = {k: v for k, v in summary["rows_by_table"].items() if v}
    if non_zero:
        lines.append("  rows by table: " + json.dumps(non_zero, ensure_ascii=False))
    if summary["file_errors"]:
        lines.append("  file errors: " + json.dumps(summary["file_errors"], ensure_ascii=False))
    return "\n".join(lines)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Clean up expired demo-* sandbox organizations and uploaded files.")
    parser.add_argument("--days", type=int, default=7, help="Delete demo-* orgs inactive for more than N days (default: 7).")
    parser.add_argument("--dry-run", action="store_true", help="Inspect and report matches without deleting DB rows or files.")
    parser.add_argument("--database-url", default=None, help="Optional SQLAlchemy DATABASE_URL override.")
    parser.add_argument("--upload-dir", default=None, help="Optional UPLOAD_DIR boundary override (defaults to settings.upload_dir).")
    parser.add_argument("--json", action="store_true", dest="as_json", help="Print machine-readable JSON summary only.")
    args = parser.parse_args(argv)

    if args.days < 0:
        parser.error("--days must be >= 0")

    # Apply --database-url before lazy-importing app.models/app.db so default SQLite dirs are never created.
    if args.database_url and "app.db" not in sys.modules:
        os.environ["DATABASE_URL"] = args.database_url

    db, custom_engine = _open_session(args.database_url)
    try:
        summary = cleanup_demo_sandboxes(
            db,
            days=args.days,
            dry_run=args.dry_run,
            upload_dir=args.upload_dir,
        )
    finally:
        db.close()
        if custom_engine is not None:
            custom_engine.dispose()

    if args.as_json:
        print(json.dumps(summary, ensure_ascii=False, indent=2))
    else:
        print(format_summary_text(summary))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

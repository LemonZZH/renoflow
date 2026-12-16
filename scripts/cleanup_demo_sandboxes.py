#!/usr/bin/env python3
"""Clean up inactive demo-* sandbox organizations, DB rows, and uploaded files.

Safety invariants:
- ONLY touches organizations whose ID starts with the exact lowercase prefix ``demo-``.
- NEVER touches ``default`` or any non-demo organization.
- Supports ``--dry-run`` to inspect matched organizations, rows, and files without deleting.
- Works with both SQLite and PostgreSQL using ``app.db`` and ``app.models``.
"""

from __future__ import annotations

import argparse
from datetime import datetime, timedelta, timezone
import json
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

from app import models as m  # noqa: E402
from app.db import SessionLocal  # noqa: E402

DEMO_ORG_PREFIX = "demo-"
_CHUNK_SIZE = 200

# All timestamp columns checked per demo-* organization to determine last activity.
_ACTIVITY_COLUMNS = (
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

# Tables deleted before IntakeReceipt (leaf-first FK order).
_PRE_RECEIPT_ORG_MODELS = (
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

# Tables deleted after IntakeReceipt (leaf-first FK order, ending before Organization).
_POST_RECEIPT_ORG_MODELS = (
    m.AnalysisRun,
    m.Intake,
    m.Asset,
    m.Project,
    m.Lead,
    m.User,
)


def is_demo_org_id(org_id: str | None) -> bool:
    """Return True strictly for lowercase ``demo-*`` sandbox IDs."""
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


def last_activity_for_org(db: Session, org: m.Organization) -> datetime:
    """Return the latest activity timestamp across all tables for a given organization."""
    latest = _naive_utc(org.created_at) or datetime.min
    for _model, org_col, ts_col in _ACTIVITY_COLUMNS:
        ts = _naive_utc(db.scalar(select(func.max(ts_col)).where(org_col == org.id)))
        if ts is not None and ts > latest:
            latest = ts
    return latest


def _count_org_rows(db: Session, org_ids: list[str]) -> tuple[dict[str, int], list[str], list[str], list[str]]:
    """Count rows to be removed per table and collect user IDs, intake IDs, and asset paths."""
    counts: dict[str, int] = {}
    all_user_ids: list[str] = []
    all_intake_ids: list[str] = []
    asset_paths: list[str] = []

    for chunk in _chunks(org_ids):
        for model in _PRE_RECEIPT_ORG_MODELS:
            cnt = int(db.scalar(select(func.count(model.id)).where(model.organization_id.in_(chunk))) or 0)
            counts[model.__tablename__] = counts.get(model.__tablename__, 0) + cnt

        chunk_users = list(db.scalars(select(m.User.id).where(m.User.organization_id.in_(chunk))).all())
        chunk_intakes = list(db.scalars(select(m.Intake.id).where(m.Intake.organization_id.in_(chunk))).all())
        all_user_ids.extend(chunk_users)
        all_intake_ids.extend(chunk_intakes)

        receipt_conds = []
        if chunk_intakes:
            receipt_conds.append(m.IntakeReceipt.intake_id.in_(chunk_intakes))
        if chunk_users:
            receipt_conds.append(m.IntakeReceipt.user_id.in_(chunk_users))
        if receipt_conds:
            rcnt = int(db.scalar(select(func.count(m.IntakeReceipt.id)).where(or_(*receipt_conds))) or 0)
        else:
            rcnt = 0
        counts[m.IntakeReceipt.__tablename__] = counts.get(m.IntakeReceipt.__tablename__, 0) + rcnt

        for model in _POST_RECEIPT_ORG_MODELS:
            cnt = int(db.scalar(select(func.count(model.id)).where(model.organization_id.in_(chunk))) or 0)
            counts[model.__tablename__] = counts.get(model.__tablename__, 0) + cnt

        asset_paths.extend(
            p for p in db.scalars(select(m.Asset.path).where(m.Asset.organization_id.in_(chunk))).all() if p
        )

    counts[m.Organization.__tablename__] = len(org_ids)
    return counts, all_user_ids, all_intake_ids, asset_paths


def cleanup_demo_sandboxes(
    db: Session,
    *,
    days: int = 7,
    dry_run: bool = False,
    now: datetime | None = None,
) -> dict[str, Any]:
    """Delete expired ``demo-*`` sandbox organizations and their uploaded files."""
    if days < 0:
        raise ValueError("days must be >= 0")

    ref_now = _naive_utc(now) if now is not None else m.now()
    cutoff = ref_now - timedelta(days=days)

    # SQL LIKE narrows the scan; Python startswith enforces exact case-sensitive "demo-" on SQLite & PG.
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
        }

    # Hard safety invariant before any delete query is constructed.
    for org_id in expired_org_ids:
        if not is_demo_org_id(org_id):  # pragma: no cover - defensive belt-and-suspenders
            raise RuntimeError(f"Refusing to delete non-demo organization: {org_id!r}")

    rows_by_table, _user_ids, _intake_ids, raw_asset_paths = _count_org_rows(db, expired_org_ids)
    unique_paths = list(dict.fromkeys(raw_asset_paths))
    existing_files = [Path(p) for p in unique_paths if Path(p).is_file()]
    rows_matched = sum(rows_by_table.values())

    if dry_run:
        return {
            "dry_run": True,
            "days": days,
            "cutoff_utc": cutoff.isoformat() + "Z",
            "scanned_demo_orgs": len(demo_orgs),
            "active_demo_orgs_kept": len(active_org_ids),
            "organizations_matched": len(expired_org_ids),
            "organizations_deleted": 0,
            "expired_org_ids": expired_org_ids,
            "rows_matched": rows_matched,
            "rows_deleted": 0,
            "rows_by_table": rows_by_table,
            "files_matched": len(existing_files),
            "files_deleted": 0,
        }

    deleted_by_table: dict[str, int] = {}
    try:
        for chunk in _chunks(expired_org_ids):
            for model in _PRE_RECEIPT_ORG_MODELS:
                res = db.execute(delete(model).where(model.organization_id.in_(chunk)))
                deleted_by_table[model.__tablename__] = deleted_by_table.get(model.__tablename__, 0) + max(
                    0, int(res.rowcount or 0)
                )

            chunk_users = list(db.scalars(select(m.User.id).where(m.User.organization_id.in_(chunk))).all())
            chunk_intakes = list(db.scalars(select(m.Intake.id).where(m.Intake.organization_id.in_(chunk))).all())
            receipt_conds = []
            if chunk_intakes:
                receipt_conds.append(m.IntakeReceipt.intake_id.in_(chunk_intakes))
            if chunk_users:
                receipt_conds.append(m.IntakeReceipt.user_id.in_(chunk_users))
            if receipt_conds:
                res = db.execute(delete(m.IntakeReceipt).where(or_(*receipt_conds)))
                deleted_by_table[m.IntakeReceipt.__tablename__] = deleted_by_table.get(
                    m.IntakeReceipt.__tablename__, 0
                ) + max(0, int(res.rowcount or 0))
            else:
                deleted_by_table.setdefault(m.IntakeReceipt.__tablename__, 0)

            for model in _POST_RECEIPT_ORG_MODELS:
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
    for file_path in existing_files:
        try:
            file_path.unlink()
            files_deleted += 1
        except FileNotFoundError:
            pass

    return {
        "dry_run": False,
        "days": days,
        "cutoff_utc": cutoff.isoformat() + "Z",
        "scanned_demo_orgs": len(demo_orgs),
        "active_demo_orgs_kept": len(active_org_ids),
        "organizations_matched": len(expired_org_ids),
        "organizations_deleted": deleted_by_table.get(m.Organization.__tablename__, 0),
        "expired_org_ids": expired_org_ids,
        "rows_matched": rows_matched,
        "rows_deleted": sum(deleted_by_table.values()),
        "rows_by_table": deleted_by_table,
        "files_matched": len(existing_files),
        "files_deleted": files_deleted,
    }


def _open_session(database_url: str | None) -> tuple[Session, Any | None]:
    if not database_url:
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
            f"files matched: {summary['files_matched']} | deleted: {summary['files_deleted']}"
        ),
    ]
    if summary["expired_org_ids"]:
        lines.append(f"  expired org IDs: {', '.join(summary['expired_org_ids'])}")
    non_zero = {k: v for k, v in summary["rows_by_table"].items() if v}
    if non_zero:
        lines.append("  rows by table: " + json.dumps(non_zero, ensure_ascii=False))
    return "\n".join(lines)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Clean up expired demo-* sandbox organizations and uploaded files.")
    parser.add_argument("--days", type=int, default=7, help="Delete demo-* orgs inactive for more than N days (default: 7).")
    parser.add_argument("--dry-run", action="store_true", help="Inspect and report matches without deleting DB rows or files.")
    parser.add_argument("--database-url", default=None, help="Optional SQLAlchemy DATABASE_URL override.")
    parser.add_argument("--json", action="store_true", dest="as_json", help="Print machine-readable JSON summary only.")
    args = parser.parse_args(argv)

    if args.days < 0:
        parser.error("--days must be >= 0")

    db, custom_engine = _open_session(args.database_url)
    try:
        summary = cleanup_demo_sandboxes(db, days=args.days, dry_run=args.dry_run)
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

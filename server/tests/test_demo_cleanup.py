"""Unit tests for scripts/cleanup_demo_sandboxes.py."""

from __future__ import annotations

from datetime import datetime, timedelta
import importlib.util
import json
from pathlib import Path

import pytest
from sqlalchemy import func, select

from app import models as m
from app.db import Base, SessionLocal, engine

_SCRIPT_PATH = Path(__file__).resolve().parents[2] / "scripts" / "cleanup_demo_sandboxes.py"
_SPEC = importlib.util.spec_from_file_location("cleanup_demo_sandboxes", _SCRIPT_PATH)
assert _SPEC and _SPEC.loader
cleanup_mod = importlib.util.module_from_spec(_SPEC)
_SPEC.loader.exec_module(cleanup_mod)


@pytest.fixture
def clean_db():
    Base.metadata.drop_all(engine)
    Base.metadata.create_all(engine)
    with SessionLocal() as db:
        yield db


def _seed_full_org(
    db,
    *,
    org_id: str,
    created_at: datetime,
    upload_dir: Path,
    recent_audit_at: datetime | None = None,
) -> Path:
    """Populate every table linked to an organization plus one uploaded file on disk."""
    upload_dir.mkdir(parents=True, exist_ok=True)
    file_path = upload_dir / f"{org_id}-floorplan.txt"
    file_path.write_text(f"sample floorplan for {org_id}", encoding="utf-8")

    org = m.Organization(id=org_id, name=f"Org {org_id}", created_at=created_at)
    db.add(org)
    db.flush()

    customer = m.User(
        organization_id=org_id,
        name="客户甲",
        role="customer",
        created_at=created_at,
    )
    staff = m.User(
        organization_id=org_id,
        name="管理员",
        role="company_admin",
        created_at=created_at,
    )
    db.add_all([customer, staff])
    db.flush()

    lead = m.Lead(
        organization_id=org_id,
        customer_user_id=customer.id,
        customer_name="客户甲",
        consent_at=created_at,
        created_at=created_at,
    )
    db.add(lead)
    db.flush()

    project = m.Project(
        organization_id=org_id,
        lead_id=lead.id,
        name=f"{org_id} 装修项目",
        created_at=created_at,
    )
    db.add(project)
    db.flush()

    asset = m.Asset(
        organization_id=org_id,
        uploaded_by=customer.id,
        lead_id=lead.id,
        project_id=project.id,
        filename=file_path.name,
        mime_type="text/plain",
        path=str(file_path),
        size_bytes=file_path.stat().st_size,
        created_at=created_at,
    )
    db.add(asset)
    db.flush()

    intake = m.Intake(
        organization_id=org_id,
        lead_id=lead.id,
        project_id=project.id,
        text="89平两居室，厨房收纳和卫生间防水重点处理。",
        asset_ids=[asset.id],
        created_at=created_at,
    )
    db.add(intake)
    db.flush()

    receipt = m.IntakeReceipt(
        user_id=customer.id,
        request_id=f"req-{org_id}",
        intake_id=intake.id,
        digest="a" * 64,
    )
    db.add(receipt)

    run = m.AnalysisRun(
        organization_id=org_id,
        intake_id=intake.id,
        project_id=project.id,
        status="approved",
        result_json={"summary": "ok"},
        meta_json={"trace_id": f"trace-{org_id}"},
        approved_at=created_at,
        created_at=created_at,
    )
    db.add(run)
    db.flush()

    db.add_all([
        m.Task(
            organization_id=org_id,
            project_id=project.id,
            title="现场量房复核",
            source_analysis_id=run.id,
            created_at=created_at,
        ),
        m.ChangeRequest(
            organization_id=org_id,
            project_id=project.id,
            title="卫生间增项防水",
            source_analysis_id=run.id,
            created_at=created_at,
        ),
        m.MarketingDraft(
            organization_id=org_id,
            project_id=project.id,
            draft_type="moments",
            title="案例草稿",
            body="正文",
            created_at=created_at,
        ),
        m.ClientUpdate(
            organization_id=org_id,
            project_id=project.id,
            body="阶段进度汇报",
            created_at=created_at,
        ),
        m.AuditEvent(
            organization_id=org_id,
            actor_user_id=staff.id,
            action="demo_login",
            entity_type="User",
            entity_id=staff.id,
            detail_json={"sandbox_id": org_id},
            created_at=recent_audit_at or created_at,
        ),
    ])

    doc = m.KnowledgeDocument(
        organization_id=org_id,
        asset_id=asset.id,
        lead_id=lead.id,
        project_id=project.id,
        uploaded_by=staff.id,
        title="防水验收标准",
        content_sha256="b" * 64,
        chunk_count=1,
        created_at=created_at,
    )
    db.add(doc)
    db.flush()

    chunk = m.KnowledgeChunk(
        organization_id=org_id,
        document_id=doc.id,
        content="卫生间淋浴区防水涂刷高度不低于1800mm，闭水试验不少于48小时。",
        created_at=created_at,
    )
    db.add(chunk)

    session = m.KnowledgeSession(
        organization_id=org_id,
        user_id=staff.id,
        title="防水咨询",
        message_count=2,
        created_at=created_at,
        updated_at=created_at,
    )
    db.add(session)
    db.flush()

    db.add(
        m.KnowledgeMessage(
            organization_id=org_id,
            session_id=session.id,
            user_id=staff.id,
            role="assistant",
            content="闭水试验需48小时。",
            created_at=created_at,
        )
    )
    db.commit()
    return file_path


def _org_row_count(db, org_id: str) -> int:
    total = 0
    for model in (
        m.User,
        m.Lead,
        m.Project,
        m.Asset,
        m.Intake,
        m.AnalysisRun,
        m.Task,
        m.ChangeRequest,
        m.MarketingDraft,
        m.ClientUpdate,
        m.AuditEvent,
        m.KnowledgeDocument,
        m.KnowledgeChunk,
        m.KnowledgeSession,
        m.KnowledgeMessage,
    ):
        total += int(db.scalar(select(func.count(model.id)).where(model.organization_id == org_id)) or 0)
    if db.get(m.Organization, org_id) is not None:
        total += 1
    return total


def test_dry_run_reports_without_deleting(clean_db, tmp_path):
    now = datetime(2026, 12, 16, 12, 0, 0)
    expired_file = _seed_full_org(
        clean_db,
        org_id="demo-expired001",
        created_at=now - timedelta(days=10),
        upload_dir=tmp_path,
    )
    before_rows = _org_row_count(clean_db, "demo-expired001")
    before_receipts = int(clean_db.scalar(select(func.count(m.IntakeReceipt.id))) or 0)

    summary = cleanup_mod.cleanup_demo_sandboxes(clean_db, days=7, dry_run=True, now=now)

    assert summary["dry_run"] is True
    assert summary["organizations_matched"] == 1
    assert summary["organizations_deleted"] == 0
    assert summary["expired_org_ids"] == ["demo-expired001"]
    assert summary["rows_matched"] == before_rows + before_receipts
    assert summary["rows_deleted"] == 0
    assert summary["files_matched"] == 1
    assert summary["files_deleted"] == 0

    # Nothing deleted in DB or on disk.
    assert _org_row_count(clean_db, "demo-expired001") == before_rows
    assert int(clean_db.scalar(select(func.count(m.IntakeReceipt.id))) or 0) == before_receipts
    assert expired_file.is_file()


def test_cleanup_cascades_expired_demo_and_preserves_active_and_formal_orgs(clean_db, tmp_path):
    now = datetime(2026, 12, 16, 12, 0, 0)

    # 1. Formal "default" org (very old -> MUST NEVER be deleted)
    default_file = _seed_full_org(
        clean_db,
        org_id="default",
        created_at=now - timedelta(days=60),
        upload_dir=tmp_path,
    )
    # 2. Non-demo formal org + uppercase DEMO- org (very old -> MUST NEVER be deleted)
    enterprise_file = _seed_full_org(
        clean_db,
        org_id="enterprise-prod",
        created_at=now - timedelta(days=45),
        upload_dir=tmp_path,
    )
    uppercase_file = _seed_full_org(
        clean_db,
        org_id="DEMO-uppercase",
        created_at=now - timedelta(days=45),
        upload_dir=tmp_path,
    )
    # 3. Expired demo org (10 days inactive -> MUST be cascade deleted + file unlinked)
    expired_file = _seed_full_org(
        clean_db,
        org_id="demo-stale99999",
        created_at=now - timedelta(days=10),
        upload_dir=tmp_path,
    )
    # 4. Recent demo org (created 2 days ago -> MUST be preserved)
    recent_file = _seed_full_org(
        clean_db,
        org_id="demo-fresh12345",
        created_at=now - timedelta(days=2),
        upload_dir=tmp_path,
    )
    # 5. Old demo org with recent activity (created 20 days ago, audit 1 day ago -> MUST be preserved)
    revived_file = _seed_full_org(
        clean_db,
        org_id="demo-active7777",
        created_at=now - timedelta(days=20),
        recent_audit_at=now - timedelta(days=1),
        upload_dir=tmp_path,
    )

    default_before = _org_row_count(clean_db, "default")
    enterprise_before = _org_row_count(clean_db, "enterprise-prod")
    uppercase_before = _org_row_count(clean_db, "DEMO-uppercase")
    recent_before = _org_row_count(clean_db, "demo-fresh12345")
    revived_before = _org_row_count(clean_db, "demo-active7777")
    expired_before = _org_row_count(clean_db, "demo-stale99999")

    summary = cleanup_mod.cleanup_demo_sandboxes(clean_db, days=7, dry_run=False, now=now)

    assert summary["dry_run"] is False
    assert summary["scanned_demo_orgs"] == 3
    assert summary["active_demo_orgs_kept"] == 2
    assert summary["organizations_matched"] == 1
    assert summary["organizations_deleted"] == 1
    assert summary["expired_org_ids"] == ["demo-stale99999"]
    assert summary["rows_deleted"] == expired_before + 1  # +1 for IntakeReceipt
    assert summary["files_matched"] == 1
    assert summary["files_deleted"] == 1

    # Expired demo org completely removed from all tables and disk.
    assert _org_row_count(clean_db, "demo-stale99999") == 0
    assert not expired_file.exists()
    assert clean_db.scalar(
        select(m.IntakeReceipt).where(m.IntakeReceipt.request_id == "req-demo-stale99999")
    ) is None

    # Formal default / non-demo / uppercase orgs completely untouched.
    assert _org_row_count(clean_db, "default") == default_before
    assert default_file.is_file()
    assert _org_row_count(clean_db, "enterprise-prod") == enterprise_before
    assert enterprise_file.is_file()
    assert _org_row_count(clean_db, "DEMO-uppercase") == uppercase_before
    assert uppercase_file.is_file()

    # Active & recent demo orgs completely untouched.
    assert _org_row_count(clean_db, "demo-fresh12345") == recent_before
    assert recent_file.is_file()
    assert _org_row_count(clean_db, "demo-active7777") == revived_before
    assert revived_file.is_file()


def test_cli_json_output_dry_run_and_execute(clean_db, tmp_path, capsys):
    old_ts = m.now() - timedelta(days=15)
    expired_file = _seed_full_org(
        clean_db,
        org_id="demo-clitest01",
        created_at=old_ts,
        upload_dir=tmp_path,
    )
    default_file = _seed_full_org(
        clean_db,
        org_id="default",
        created_at=old_ts,
        upload_dir=tmp_path,
    )

    rc_dry = cleanup_mod.main(["--days", "7", "--dry-run", "--json"])
    assert rc_dry == 0
    dry_payload = json.loads(capsys.readouterr().out)
    assert dry_payload["dry_run"] is True
    assert dry_payload["expired_org_ids"] == ["demo-clitest01"]
    assert expired_file.is_file()

    rc_real = cleanup_mod.main(["--days", "7", "--json"])
    assert rc_real == 0
    real_payload = json.loads(capsys.readouterr().out)
    assert real_payload["dry_run"] is False
    assert real_payload["organizations_deleted"] == 1
    assert real_payload["files_deleted"] == 1
    assert not expired_file.exists()
    assert default_file.is_file()

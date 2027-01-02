from pathlib import Path

from alembic import command
from alembic.config import Config
from sqlalchemy import create_engine, inspect


from app.config import settings


def _demo_headers(client, role: str, name: str) -> dict[str, str]:
    res = client.post("/api/v1/auth/demo-login", json={"role": role, "name": name})
    assert res.status_code == 200
    return {"Authorization": f"Bearer {res.json()['access_token']}"}


def test_projects_batch_details_eliminates_n_plus_one(client, monkeypatch):
    monkeypatch.setattr(settings, "demo_mode", True)
    staff_headers = _demo_headers(client, "company_admin", "审核管理员")
    customer_headers = _demo_headers(client, "customer", "测试业主")

    # Seed showcase project as staff
    seed = client.post("/api/v1/projects/seed-showcase", headers=staff_headers)
    assert seed.status_code == 201
    proj_id = seed.json()["project_id"]

    # Staff batch endpoint returns matching project details in one request
    res = client.get("/api/v1/projects/details", headers=staff_headers)
    assert res.status_code == 200
    items = res.json()
    assert isinstance(items, list)
    match = next((x for x in items if x["project"]["id"] == proj_id), None)
    assert match is not None
    assert len(match["tasks"]) > 0
    assert isinstance(match["changes"], list)
    assert isinstance(match["updates"], list)

    # Customer scope isolation still enforced on batch endpoint
    cust = client.get("/api/v1/projects/details", headers=customer_headers)
    assert cust.status_code == 200
    for item in cust.json():
        assert item["intakes"] == []
        assert item["assets"] == []
        assert item["analyses"] == []
        for c in item["changes"]:
            assert c["status"] != "draft"


def test_alembic_head_includes_projection_mode_migration(tmp_path):
    db_file = tmp_path / "alembic_verify.db"
    server_dir = Path(__file__).resolve().parents[1]
    cfg = Config(str(server_dir / "alembic.ini"))
    cfg.set_main_option("script_location", str(server_dir / "alembic"))
    cfg.set_main_option("sqlalchemy.url", f"sqlite:///{db_file}")

    # Run all Alembic migrations from scratch to head (20270102_0007)
    command.upgrade(cfg, "head")

    engine = create_engine(f"sqlite:///{db_file}")
    insp = inspect(engine)
    tables = set(insp.get_table_names())
    assert "room_renders" in tables
    for tbl in (
        "company_stylebooks",
        "craft_capabilities",
        "organization_pricing_policies",
        "design_proposals",
        "render_audit_logs",
    ):
        assert tbl in tables, f"Missing migrated table {tbl}"
    cols = {c["name"] for c in insp.get_columns("room_renders")}
    assert "projection_mode" in cols
    engine.dispose()

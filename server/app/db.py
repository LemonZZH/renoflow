from pathlib import Path

from sqlalchemy import create_engine, event, inspect, text
from sqlalchemy.orm import declarative_base, sessionmaker

from .config import settings


if settings.database_url.startswith("sqlite"):
    from sqlalchemy.engine import make_url
    database = make_url(settings.database_url).database
    if database and database != ":memory:":
        Path(database).parent.mkdir(parents=True, exist_ok=True)

connect_args = {"check_same_thread": False} if settings.database_url.startswith("sqlite") else {}
engine = create_engine(settings.database_url, connect_args=connect_args, future=True)
if settings.database_url.startswith("sqlite"):
    @event.listens_for(engine, "connect")
    def sqlite_constraints(dbapi_connection, _):
        dbapi_connection.execute("PRAGMA foreign_keys=ON")
        dbapi_connection.execute("PRAGMA busy_timeout=5000")

SessionLocal = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False, future=True)
Base = declarative_base()


def ensure_compat_schema() -> None:
    """Apply additive SQLite changes for databases created by earlier MVP builds."""
    if not settings.database_url.startswith("sqlite"):
        return
    inspector = inspect(engine)
    tables = set(inspector.get_table_names())
    with engine.begin() as connection:
        if "users" in tables:
            columns = {column["name"] for column in inspector.get_columns("users")}
            if "login_name" not in columns:
                connection.execute(text("ALTER TABLE users ADD COLUMN login_name VARCHAR(120)"))
            if "password_hash" not in columns:
                connection.execute(text("ALTER TABLE users ADD COLUMN password_hash VARCHAR(240)"))
            if "is_active" not in columns:
                connection.execute(text("ALTER TABLE users ADD COLUMN is_active BOOLEAN NOT NULL DEFAULT 1"))
            connection.execute(text("CREATE INDEX IF NOT EXISTS ix_users_login_name ON users (login_name)"))
        if "analysis_runs" in tables:
            run_columns = {column["name"] for column in inspector.get_columns("analysis_runs")}
            if "meta_json" not in run_columns:
                connection.execute(text("ALTER TABLE analysis_runs ADD COLUMN meta_json JSON NOT NULL DEFAULT '{}'"))


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()

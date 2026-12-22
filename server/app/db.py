import logging
from pathlib import Path

from sqlalchemy import create_engine, event, inspect, text
from sqlalchemy.orm import declarative_base, sessionmaker

from .config import settings

logger = logging.getLogger("renoflow.db")
IS_SQLITE = settings.database_url.startswith("sqlite")
IS_POSTGRES = settings.database_url.startswith("postgresql")

if IS_SQLITE:
    from sqlalchemy.engine import make_url
    database = make_url(settings.database_url).database
    if database and database != ":memory:":
        Path(database).parent.mkdir(parents=True, exist_ok=True)

connect_args = {"check_same_thread": False} if IS_SQLITE else {}
engine_kwargs = {"connect_args": connect_args, "future": True}
if IS_POSTGRES:
    engine_kwargs["pool_pre_ping"] = True

engine = create_engine(settings.database_url, **engine_kwargs)
if IS_SQLITE:
    @event.listens_for(engine, "connect")
    def sqlite_constraints(dbapi_connection, _):
        dbapi_connection.execute("PRAGMA foreign_keys=ON")
        dbapi_connection.execute("PRAGMA busy_timeout=5000")

SessionLocal = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False, future=True)
Base = declarative_base()
PGVECTOR_ENABLED = False


def has_pgvector() -> bool:
    return PGVECTOR_ENABLED


def ensure_compat_schema() -> None:
    """Apply additive SQLite changes or initialize PostgreSQL + pgvector indexes."""
    global PGVECTOR_ENABLED
    inspector = inspect(engine)
    tables = set(inspector.get_table_names())
    if IS_SQLITE:
        with engine.begin() as connection:
            if "users" in tables:
                columns = {column["name"] for column in inspector.get_columns("users")}
                if "login_name" not in columns:
                    connection.execute(text("ALTER TABLE users ADD COLUMN login_name VARCHAR(120)"))
                if "password_hash" not in columns:
                    connection.execute(text("ALTER TABLE users ADD COLUMN password_hash VARCHAR(240)"))
                if "is_active" not in columns:
                    connection.execute(text("ALTER TABLE users ADD COLUMN is_active BOOLEAN NOT NULL DEFAULT 1"))
                if "real_name" not in columns:
                    connection.execute(text("ALTER TABLE users ADD COLUMN real_name VARCHAR(120)"))
                if "job_title" not in columns:
                    connection.execute(text("ALTER TABLE users ADD COLUMN job_title VARCHAR(120)"))
                if "phone" not in columns:
                    connection.execute(text("ALTER TABLE users ADD COLUMN phone VARCHAR(40)"))
                if "email" not in columns:
                    connection.execute(text("ALTER TABLE users ADD COLUMN email VARCHAR(160)"))
                connection.execute(text("CREATE INDEX IF NOT EXISTS ix_users_login_name ON users (login_name)"))
            if "analysis_runs" in tables:
                run_columns = {column["name"] for column in inspector.get_columns("analysis_runs")}
                if "meta_json" not in run_columns:
                    connection.execute(text("ALTER TABLE analysis_runs ADD COLUMN meta_json JSON NOT NULL DEFAULT '{}'"))
            if "projects" in tables:
                proj_columns = {column["name"] for column in inspector.get_columns("projects")}
                if "spatial_plan_json" not in proj_columns:
                    connection.execute(text("ALTER TABLE projects ADD COLUMN spatial_plan_json JSON"))
                if "service_tier" not in proj_columns:
                    connection.execute(text("ALTER TABLE projects ADD COLUMN service_tier VARCHAR(40) NOT NULL DEFAULT 'standard'"))
            if "room_renders" in tables:
                render_columns = {column["name"] for column in inspector.get_columns("room_renders")}
                if "projection_mode" not in render_columns:
                    connection.execute(
                        text("ALTER TABLE room_renders ADD COLUMN projection_mode VARCHAR(32) NOT NULL DEFAULT 'perspective'")
                    )
        if "projects" in tables and hasattr(engine, "_run_ddl_visitor"):
            missing_studio = [name for name in ("room_renders", "site_inspections") if name not in tables]
            if missing_studio:
                from . import models as _models  # noqa: F401
                target_tables = [Base.metadata.tables[name] for name in missing_studio if name in Base.metadata.tables]
                if target_tables:
                    Base.metadata.create_all(bind=engine, tables=target_tables)
        return

    if IS_POSTGRES and "projects" in tables:
        proj_columns = {column["name"] for column in inspector.get_columns("projects")}
        with engine.begin() as connection:
            if "spatial_plan_json" not in proj_columns:
                connection.execute(text("ALTER TABLE projects ADD COLUMN spatial_plan_json JSON"))
            if "service_tier" not in proj_columns:
                connection.execute(text("ALTER TABLE projects ADD COLUMN service_tier VARCHAR(40) NOT NULL DEFAULT 'standard'"))
            if "room_renders" in tables:
                render_columns = {column["name"] for column in inspector.get_columns("room_renders")}
                if "projection_mode" not in render_columns:
                    connection.execute(
                        text("ALTER TABLE room_renders ADD COLUMN projection_mode VARCHAR(32) NOT NULL DEFAULT 'perspective'")
                    )
        if hasattr(engine, "_run_ddl_visitor"):
            missing_studio = [name for name in ("room_renders", "site_inspections") if name not in tables]
            if missing_studio:
                from . import models as _models  # noqa: F401
                target_tables = [Base.metadata.tables[name] for name in missing_studio if name in Base.metadata.tables]
                if target_tables:
                    Base.metadata.create_all(bind=engine, tables=target_tables)

    if IS_POSTGRES and "knowledge_chunks" in tables:
        dim = max(64, int(settings.ai_embedding_dim))
        try:
            with engine.begin() as connection:
                connection.execute(text("CREATE EXTENSION IF NOT EXISTS vector"))
                col_type = connection.execute(text(
                    "SELECT format_type(a.atttypid, a.atttypmod) "
                    "FROM pg_attribute a "
                    "JOIN pg_class c ON a.attrelid = c.oid "
                    "JOIN pg_namespace n ON c.relnamespace = n.oid "
                    "WHERE c.relname = 'knowledge_chunks' "
                    "AND n.nspname = current_schema() "
                    "AND a.attname = 'embedding' AND NOT a.attisdropped"
                )).scalar()
                expected_type = f"vector({dim})"
                if col_type is None:
                    connection.execute(text(f"ALTER TABLE knowledge_chunks ADD COLUMN embedding vector({dim})"))
                    res = connection.execute(
                        text("UPDATE knowledge_chunks SET embedding_dim = 0 WHERE embedding IS NULL")
                    )
                    affected = res.rowcount if res.rowcount is not None and res.rowcount >= 0 else 0
                    if affected > 0:
                        logger.warning(
                            "Added knowledge_chunks.embedding (%s); marked %d existing chunks with NULL vectors as "
                            "embedding_dim = 0. Run seed_builtin_kb() / reindex_stale_documents() to recompute embeddings.",
                            expected_type,
                            affected,
                        )
                elif col_type != expected_type:
                    connection.execute(text("DROP INDEX IF EXISTS ix_knowledge_chunks_embedding_hnsw"))
                    res = connection.execute(
                        text("UPDATE knowledge_chunks SET embedding = NULL, embedding_dim = 0")
                    )
                    affected = res.rowcount if res.rowcount is not None and res.rowcount >= 0 else 0
                    connection.execute(text(
                        f"ALTER TABLE knowledge_chunks ALTER COLUMN embedding TYPE vector({dim})"
                    ))
                    logger.warning(
                        "Reconciled knowledge_chunks.embedding from %s to %s; cleared %d existing chunk vectors "
                        "(embedding = NULL, embedding_dim = 0). Run seed_builtin_kb() / reindex_stale_documents() "
                        "to recompute embeddings.",
                        col_type,
                        expected_type,
                        affected,
                    )
                connection.execute(text(
                    "CREATE INDEX IF NOT EXISTS ix_knowledge_chunks_embedding_hnsw "
                    "ON knowledge_chunks USING hnsw (embedding vector_cosine_ops)"
                ))
                connection.execute(text(
                    "CREATE INDEX IF NOT EXISTS ix_knowledge_chunks_content_tsv "
                    "ON knowledge_chunks USING gin (to_tsvector('simple', content))"
                ))
            PGVECTOR_ENABLED = True
        except Exception as exc:  # pragma: no cover - fallback when PG lacks pgvector extension
            PGVECTOR_ENABLED = False
            logger.warning("pgvector extension unavailable, falling back to JSON cosine search: %s", exc)


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()

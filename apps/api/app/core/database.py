from sqlalchemy import event, text
from sqlmodel import create_engine, SQLModel, Session
from app.core.config import settings

_raw_db_url = settings.DATABASE_URL
if _raw_db_url.startswith("postgres://"):
    _raw_db_url = "postgresql+psycopg://" + _raw_db_url[len("postgres://"):]
elif _raw_db_url.startswith("postgresql://"):
    _raw_db_url = "postgresql+psycopg://" + _raw_db_url[len("postgresql://"):]

_is_sqlite = _raw_db_url.startswith("sqlite")
connect_args = {"check_same_thread": False, "timeout": 5.0} if _is_sqlite else {}
engine_kwargs = {"echo": False, "connect_args": connect_args}
if not _is_sqlite:
    engine_kwargs["pool_pre_ping"] = True

engine = create_engine(_raw_db_url, **engine_kwargs)

if _is_sqlite:
    @event.listens_for(engine, "connect")
    def _set_sqlite_pragmas(dbapi_connection, _connection_record):
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA journal_mode=WAL;")
        cursor.execute("PRAGMA busy_timeout=5000;")
        cursor.execute("PRAGMA foreign_keys=ON;")
        cursor.execute("PRAGMA synchronous=NORMAL;")
        cursor.close()


def init_db():
    import app.models.schemas  # noqa: F401
    SQLModel.metadata.create_all(engine)
    # Idempotently ensure composite indexes exist on pre-existing SQLite/Postgres DBs
    index_ddl = (
        "CREATE INDEX IF NOT EXISTS ix_racestrategy_user_year_gp ON racestrategy (user_id, year, grand_prix)",
        "CREATE INDEX IF NOT EXISTS ix_racestrategy_created_at ON racestrategy (created_at)",
        "CREATE INDEX IF NOT EXISTS ix_telemetrybookmark_user_session ON telemetrybookmark (user_id, session_id)",
    )
    with engine.begin() as conn:
        for stmt in index_ddl:
            conn.execute(text(stmt))


def get_session():
    with Session(engine) as session:
        yield session

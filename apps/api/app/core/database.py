from sqlmodel import create_engine, SQLModel, Session
from app.core.config import settings

# SQLite supports multi-threaded requests in FastAPI with check_same_thread=False
connect_args = {"check_same_thread": False} if settings.DATABASE_URL.startswith("sqlite") else {}

engine = create_engine(
    settings.DATABASE_URL,
    echo=False,
    connect_args=connect_args
)


def init_db():
    import app.models.schemas  # noqa: F401
    SQLModel.metadata.create_all(engine)


def get_session():
    with Session(engine) as session:
        yield session

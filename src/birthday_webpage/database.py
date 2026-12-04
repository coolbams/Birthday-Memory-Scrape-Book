from __future__ import annotations

from pathlib import Path

from sqlalchemy import Engine, create_engine, event, select, text
from sqlalchemy.orm import Session, sessionmaker

from .config import Settings
from .models import Base, Birthday


def create_db_engine(db_path: Path) -> Engine:
    """Create a SQLite engine configured with WAL mode, foreign keys, and busy timeout."""
    db_path.parent.mkdir(parents=True, exist_ok=True)
    engine = create_engine(
        f"sqlite:///{db_path}",
        connect_args={"check_same_thread": False, "timeout": 15},
    )

    @event.listens_for(engine, "connect")
    def _configure_sqlite_pragmas(dbapi_connection, _connection_record) -> None:
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA journal_mode=WAL")
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.execute("PRAGMA busy_timeout=5000")
        cursor.close()

    return engine


def create_session_factory(engine: Engine) -> sessionmaker[Session]:
    """Return a SQLAlchemy session factory bound to the given engine."""
    return sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)


def _ensure_column(engine: Engine, table_name: str, column_name: str, ddl: str) -> None:
    """Idempotently add a column to an existing SQLite table if missing."""
    with engine.begin() as conn:
        columns = {
            row[1]
            for row in conn.execute(text(f"PRAGMA table_info({table_name})")).fetchall()
        }
        if column_name not in columns:
            conn.execute(text(f"ALTER TABLE {table_name} ADD COLUMN {column_name} {ddl}"))


def init_db(engine: Engine) -> None:
    """Create database tables if they do not already exist and migrate missing columns."""
    Base.metadata.create_all(engine)
    _ensure_column(engine, "access_codes", "code_type", "VARCHAR(16) NOT NULL DEFAULT 'guest'")
    _ensure_column(engine, "sessions", "role", "VARCHAR(16) NOT NULL DEFAULT 'guest'")
    _ensure_column(engine, "sessions", "source_code_id", "INTEGER REFERENCES access_codes(id) ON DELETE SET NULL")


def seed_default_birthday(session: Session, settings: Settings) -> Birthday:
    """Ensure a default birthday celebration record exists."""
    existing = session.scalar(select(Birthday).order_by(Birthday.id.asc()))
    if existing is not None:
        return existing

    birthday = Birthday(
        title=settings.default_title,
        honoree_name=settings.default_honoree,
        birthday_date=settings.default_date,
    )
    session.add(birthday)
    session.commit()
    session.refresh(birthday)
    return birthday

"""Database engine and session handling."""

from collections.abc import Iterator

from sqlalchemy import create_engine, event, inspect, text
from sqlalchemy.engine import Engine
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from app.core.config import get_settings


class Base(DeclarativeBase):
    """Base class for all SQLAlchemy models."""


def make_engine(url: str) -> Engine:
    """Create an engine; SQLite gets thread-safe settings and foreign keys on."""
    connect_args = {"check_same_thread": False} if url.startswith("sqlite") else {}
    engine = create_engine(url, connect_args=connect_args)
    if url.startswith("sqlite"):

        @event.listens_for(engine, "connect")
        def _fk_on(dbapi_conn, _record) -> None:  # type: ignore[no-untyped-def]
            cursor = dbapi_conn.cursor()
            cursor.execute("PRAGMA foreign_keys=ON")
            cursor.close()

    return engine


engine = make_engine(get_settings().database_url)
SessionLocal = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)


def get_db() -> Iterator[Session]:
    """FastAPI dependency that yields a DB session and always closes it."""
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def init_db(bind: Engine | None = None) -> None:
    """Create all tables. Imports models so they register with the metadata."""
    import app.models  # noqa: F401

    Base.metadata.create_all(bind=bind or engine)
    add_missing_columns(bind)


def add_missing_columns(bind: Engine | None = None) -> list[str]:
    """Add columns that newer code expects to an existing SQLite database.

    There are no migrations in v1. `create_all` makes new tables but never changes old ones,
    so a column added later (for example `auctions.sounds_enabled`) is added here, with its
    server default (or as a plain nullable column), plus any missing indexes. Only plain
    additions are handled; returns "table.column" for each one.
    """
    target = bind or engine
    if target.dialect.name != "sqlite":
        return []
    added: list[str] = []
    inspector = inspect(target)
    with target.begin() as conn:
        for table in Base.metadata.sorted_tables:
            if not inspector.has_table(table.name):
                continue
            existing = {c["name"] for c in inspector.get_columns(table.name)}
            for column in table.columns:
                if column.name in existing:
                    continue
                ddl_type = column.type.compile(dialect=target.dialect)
                if column.server_default is None:
                    if column.nullable:  # a plain nullable column needs no default
                        ddl = f'ALTER TABLE "{table.name}" ADD COLUMN "{column.name}" {ddl_type}'
                        conn.execute(text(ddl))
                        added.append(f"{table.name}.{column.name}")
                    continue
                default = column.server_default.arg  # type: ignore[attr-defined]
                default_sql = (
                    default.compile(dialect=target.dialect)
                    if hasattr(default, "compile")
                    else "'" + str(default).replace("'", "''") + "'"
                )
                not_null = "" if column.nullable else " NOT NULL"
                conn.execute(
                    text(
                        f'ALTER TABLE "{table.name}" ADD COLUMN "{column.name}" '
                        f"{ddl_type}{not_null} DEFAULT {default_sql}"
                    )
                )
                added.append(f"{table.name}.{column.name}")
            for index in table.indexes:  # e.g. the unique index on users.email
                index.create(conn, checkfirst=True)
    return added

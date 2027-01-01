"""Local repository. Writes acquire a SQLite reservation before loading a snapshot."""
from __future__ import annotations

import os
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path
from uuid import uuid4

from alembic import command
from alembic.config import Config
from sqlalchemy import JSON, Boolean, Float, ForeignKey, Integer, String, URL, create_engine, event
from sqlalchemy.orm import DeclarativeBase, Mapped, Session, mapped_column


BACKEND = Path(__file__).resolve().parents[1]


def data_path() -> Path:
    return Path(os.getenv("RESEARCH_DATA_DIR", BACKEND.parent / "data" / "runtime")).resolve()


def uid() -> str:
    return uuid4().hex


class Base(DeclarativeBase):
    pass


class Owner(Base):
    __tablename__ = "owners"
    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=uid)
    invite_hash: Mapped[str] = mapped_column(String(64), unique=True)


class Login(Base):
    __tablename__ = "logins"
    digest: Mapped[str] = mapped_column(String(64), primary_key=True)
    owner_id: Mapped[str] = mapped_column(ForeignKey("owners.id"), index=True)
    expires: Mapped[float] = mapped_column(Float)


class Source(Base):
    __tablename__ = "sources"
    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=uid)
    owner_id: Mapped[str] = mapped_column(ForeignKey("owners.id"), index=True)
    filename: Mapped[str] = mapped_column(String(255))
    field_spec: Mapped[dict] = mapped_column(JSON)
    created_at: Mapped[str] = mapped_column(String)
    digest: Mapped[str] = mapped_column(String(64))
    revoked: Mapped[bool] = mapped_column(Boolean, default=False)


class Research(Base):
    __tablename__ = "research"
    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=uid)
    owner_id: Mapped[str] = mapped_column(ForeignKey("owners.id"), index=True)
    source_id: Mapped[str | None] = mapped_column(ForeignKey("sources.id"), index=True)
    created_at: Mapped[str] = mapped_column(String)
    revision: Mapped[int] = mapped_column(Integer, default=0)
    status: Mapped[str] = mapped_column(String(16), index=True)
    question: Mapped[str] = mapped_column(String(500))
    subject: Mapped[str] = mapped_column(String(100))
    as_of: Mapped[str] = mapped_column(String(10))
    mapping: Mapped[dict] = mapped_column(JSON)
    suggestion: Mapped[str] = mapped_column(String(16), default="none")
    tasks: Mapped[list] = mapped_column(JSON)
    events: Mapped[list] = mapped_column(JSON)
    saved: Mapped[list] = mapped_column(JSON, default=list)
    analysis: Mapped[dict | None] = mapped_column(JSON)
    error: Mapped[str | None] = mapped_column(String)

    @property
    def is_sample(self) -> bool:
        return self.source_id is None


class Database:
    def __init__(self, path: Path):
        self.path = path.resolve()
        self.path.mkdir(mode=0o700, parents=True, exist_ok=True)
        self.files = self.path / "uploads"
        self.files.mkdir(mode=0o700, exist_ok=True)
        self.engine = create_engine(
            URL.create("sqlite", database=str(self.path / "research.sqlite3")),
            connect_args={"check_same_thread": False, "timeout": 10},
        )

        @event.listens_for(self.engine, "connect")
        def configure(connection, _):
            connection.execute("PRAGMA foreign_keys=ON")
            connection.execute("PRAGMA busy_timeout=10000")

    def migrate(self):
        config = Config()
        config.set_main_option("script_location", str(BACKEND / "alembic").replace("%", "%%"))
        with self.engine.begin() as conn:
            conn.exec_driver_sql("PRAGMA journal_mode=WAL")
            config.attributes["connection"] = conn
            command.upgrade(config, "head")

    @contextmanager
    def read(self) -> Iterator[Session]:
        with Session(self.engine, expire_on_commit=False) as session:
            yield session

    @contextmanager
    def write(self) -> Iterator[Session]:
        with self.read() as session, session.begin():
            session.connection().exec_driver_sql("BEGIN IMMEDIATE")
            yield session

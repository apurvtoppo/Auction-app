"""Test fixtures: a fresh in-memory database per test."""

import contextlib
import os

os.environ["DATABASE_URL"] = "sqlite://"  # never touch the real DB file in tests

from collections.abc import Iterator

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool

from app.core.db import Base, get_db
from app.main import create_app
from app.models.user import Role
from app.repositories.user_repository import UserRepository
from app.services.auth_service import login_throttle
from app.services.chat_service import chat_throttle
from app.services.clock import FakeClock
from app.services.import_staging import import_staging
from app.services.user_service import UserService


@pytest.fixture()
def db() -> Iterator[Session]:
    engine = create_engine(
        "sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool
    )
    import app.models  # noqa: F401

    Base.metadata.create_all(engine)
    maker = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)
    session = maker()
    yield session
    session.close()
    engine.dispose()


@pytest.fixture()
def client(db: Session) -> Iterator[TestClient]:
    login_throttle._state.clear()
    import_staging.clear()
    chat_throttle.clear()
    app = create_app()
    app.dependency_overrides[get_db] = lambda: db
    # Timer tasks use the test database, and tests control the clock.
    app.state.runtime.session_scope = lambda: contextlib.nullcontext(db)
    app.state.runtime.clock = FakeClock()
    with TestClient(app) as c:
        yield c
    login_throttle._state.clear()
    import_staging.clear()


@pytest.fixture()
def users(db: Session) -> UserService:
    return UserService(UserRepository(db))


@pytest.fixture()
def admin(users: UserService):
    return users.create_user("Admin", "The Admin", "1234", [Role.ADMIN])


def login(client: TestClient, username: str, pin: str):
    return client.post("/api/v1/auth/login", json={"username": username, "pin": pin})


def auth_header(client: TestClient, username: str, pin: str) -> dict[str, str]:
    token = login(client, username, pin).json()["access_token"]
    return {"Authorization": f"Bearer {token}"}

"""Login, tokens and the PIN lockout."""

import pytest
from fastapi.testclient import TestClient

from app.models.user import Role
from app.services.auth_service import AuthService, LoginThrottle
from app.services.errors import InvalidCredentialsError, LockedOutError
from app.services.user_service import UserService
from tests.conftest import auth_header, login


def test_health(client: TestClient) -> None:
    assert client.get("/api/v1/health").json() == {"status": "ok"}


def test_login_returns_jwt_and_roles(client: TestClient, admin) -> None:
    res = login(client, "admin", "1234")
    assert res.status_code == 200
    body = res.json()
    assert body["token_type"] == "bearer"
    assert body["access_token"]
    assert body["user"]["username"] == "admin"
    assert body["user"]["roles"] == ["admin"]
    assert "pin_hash" not in body["user"]


def test_username_is_case_insensitive(client: TestClient, admin) -> None:
    assert login(client, "  ADMIN ", "1234").status_code == 200


def test_wrong_pin_and_unknown_user_give_same_error(client: TestClient, admin) -> None:
    wrong_pin = login(client, "admin", "9999")
    unknown = login(client, "nobody", "1234")
    assert wrong_pin.status_code == unknown.status_code == 401
    assert wrong_pin.json() == unknown.json() == {"detail": "Incorrect username, email or PIN."}


def test_me_requires_token(client: TestClient, admin) -> None:
    assert client.get("/api/v1/auth/me").status_code == 401
    bad = client.get("/api/v1/auth/me", headers={"Authorization": "Bearer nonsense"})
    assert bad.status_code == 401
    good = client.get("/api/v1/auth/me", headers=auth_header(client, "admin", "1234"))
    assert good.status_code == 200
    assert good.json()["display_name"] == "The Admin"


def test_lockout_after_repeated_wrong_pins(client: TestClient, admin) -> None:
    for _ in range(5):
        assert login(client, "admin", "0000").status_code == 401
    locked = login(client, "admin", "1234")
    assert locked.status_code == 429
    assert "Too many wrong PINs" in locked.json()["detail"]


def test_lockout_expires(users: UserService) -> None:
    users.create_user("bob", "Bob", "4321", [Role.BIDDER])
    now = [0.0]
    throttle = LoginThrottle(max_failures=2, lockout_seconds=60, clock=lambda: now[0])
    svc = AuthService(users.users, throttle)
    for _ in range(2):
        with pytest.raises(InvalidCredentialsError):
            svc.login("bob", "0000")
    with pytest.raises(LockedOutError):
        svc.login("bob", "4321")
    now[0] = 61.0
    token, user = svc.login("bob", "4321")
    assert token and user.username == "bob"

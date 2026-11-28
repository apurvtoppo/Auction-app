"""Role rules (SPEC.md section 2) and the require_role dependency."""

import pytest
from fastapi.testclient import TestClient

from app.models.user import Role
from app.services.errors import RoleConflictError
from app.services.role_rules import validate_roles
from app.services.user_service import UserService
from tests.conftest import auth_header


@pytest.mark.parametrize(
    "roles",
    [
        [Role.ADMIN],
        [Role.ADMIN, Role.AUCTIONEER],
        [Role.ADMIN, Role.BIDDER],
        [Role.BIDDER, Role.SPECTATOR],
        [Role.AUCTIONEER, Role.SPECTATOR],
    ],
)
def test_allowed_role_combinations(roles: list[Role]) -> None:
    assert set(validate_roles(roles)) == set(roles)


@pytest.mark.parametrize(
    "roles",
    [
        [Role.AUCTIONEER, Role.BIDDER],
        [Role.ADMIN, Role.AUCTIONEER, Role.BIDDER],
    ],
)
def test_auctioneer_and_bidder_rejected(roles: list[Role]) -> None:
    with pytest.raises(RoleConflictError, match="both Auctioneer and Bidder"):
        validate_roles(roles)


def test_duplicate_roles_are_collapsed() -> None:
    assert validate_roles([Role.BIDDER, Role.BIDDER]) == [Role.BIDDER]


def test_admin_creates_user_with_two_roles(client: TestClient, admin) -> None:
    headers = auth_header(client, "admin", "1234")
    res = client.post(
        "/api/v1/users",
        headers=headers,
        json={
            "username": "priya",
            "display_name": "Priya",
            "pin": "5678",
            "roles": ["bidder", "admin"],
        },
    )
    assert res.status_code == 201, res.text
    assert res.json()["roles"] == ["admin", "bidder"]


def test_api_rejects_auctioneer_plus_bidder(client: TestClient, admin) -> None:
    headers = auth_header(client, "admin", "1234")
    res = client.post(
        "/api/v1/users",
        headers=headers,
        json={
            "username": "sam",
            "display_name": "Sam",
            "pin": "5678",
            "roles": ["auctioneer", "bidder"],
        },
    )
    assert res.status_code == 422
    assert res.json() == {"detail": "A user cannot be both Auctioneer and Bidder."}


def test_role_update_rejects_auctioneer_plus_bidder(
    client: TestClient, admin, users: UserService
) -> None:
    sam = users.create_user("sam", "Sam", "5678", [Role.AUCTIONEER])
    headers = auth_header(client, "admin", "1234")
    res = client.put(
        f"/api/v1/users/{sam.id}/roles", headers=headers, json={"roles": ["auctioneer", "bidder"]}
    )
    assert res.status_code == 422
    ok = client.put(
        f"/api/v1/users/{sam.id}/roles", headers=headers, json={"roles": ["bidder", "spectator"]}
    )
    assert ok.status_code == 200
    assert ok.json()["roles"] == ["bidder", "spectator"]


def test_last_admin_cannot_drop_admin_role(client: TestClient, admin) -> None:
    headers = auth_header(client, "admin", "1234")
    res = client.put(
        f"/api/v1/users/{admin.id}/roles", headers=headers, json={"roles": ["spectator"]}
    )
    assert res.status_code == 422
    assert "last admin" in res.json()["detail"]


def test_non_admin_cannot_manage_users(client: TestClient, admin, users: UserService) -> None:
    users.create_user("viewer", "Viewer", "1111", [Role.SPECTATOR])
    headers = auth_header(client, "viewer", "1111")
    assert client.get("/api/v1/users", headers=headers).status_code == 403
    assert client.get("/api/v1/users").status_code == 401


def test_duplicate_username_rejected(client: TestClient, admin) -> None:
    headers = auth_header(client, "admin", "1234")
    res = client.post(
        "/api/v1/users",
        headers=headers,
        json={"username": "ADMIN", "display_name": "x", "pin": "1234", "roles": ["spectator"]},
    )
    assert res.status_code == 409


def test_pin_must_be_4_to_6_digits(client: TestClient, admin, users: UserService) -> None:
    headers = auth_header(client, "admin", "1234")
    res = client.post(
        "/api/v1/users",
        headers=headers,
        json={"username": "kid", "display_name": "Kid", "pin": "12a", "roles": ["spectator"]},
    )
    assert res.status_code == 422
    from app.services.errors import ServiceError

    with pytest.raises(ServiceError, match="4 to 6 digits"):
        users.create_user("kid", "Kid", "1234567", [Role.SPECTATOR])

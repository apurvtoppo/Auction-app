"""Profiles: email sign-up, Google sign-in, and a PIN only for staff roles."""

import pytest
from fastapi.testclient import TestClient

from app.core.config import get_settings
from app.core.deps import get_google_verifier
from app.models.user import Role
from app.services.errors import InvalidCredentialsError, ServiceError
from app.services.google_identity import GoogleIdentity, identity_from_claims
from app.services.profile_rules import username_from_email
from app.services.user_service import UserService
from tests.conftest import auth_header

API = "/api/v1"


def signup(client: TestClient, name: str, email: str):
    return client.post(f"{API}/auth/signup", json={"display_name": name, "email": email})


class FakeVerifier:
    """Stands in for Google: any credential 'good:<sub>:<email>:<name>' is valid."""

    def verify(self, credential: str) -> GoogleIdentity:
        parts = credential.split(":")
        if parts[0] != "good-token":
            raise InvalidCredentialsError("Google sign-in didn't work. Please try again.")
        return GoogleIdentity(
            sub=parts[1], email=parts[2] or None, email_verified=True, name=parts[3]
        )


@pytest.fixture()
def google(client: TestClient):
    client.app.dependency_overrides[get_google_verifier] = FakeVerifier  # type: ignore[attr-defined]
    yield
    client.app.dependency_overrides.pop(get_google_verifier, None)  # type: ignore[attr-defined]


def google_login(client: TestClient, sub: str, email: str, name: str = "", **extra: str):
    body = {"credential": f"good-token:{sub}:{email}:{name}", **extra}
    return client.post(f"{API}/auth/google", json=body)


# ----- email sign-up -----


def test_signup_creates_spectator_without_pin(client: TestClient) -> None:
    res = signup(client, "  Priya   Sharma ", "Priya.S@Example.com")
    assert res.status_code == 201
    user = res.json()["user"]
    assert user["display_name"] == "Priya Sharma"
    assert user["email"] == "priya.s@example.com"
    assert user["username"] == "priya.s"
    assert user["roles"] == ["spectator"]
    assert user["has_pin"] is False
    me = client.get(
        f"{API}/auth/me", headers={"Authorization": f"Bearer {res.json()['access_token']}"}
    )
    assert me.status_code == 200


def test_signup_needs_name_and_valid_email(client: TestClient) -> None:
    assert signup(client, "   ", "a@b.co").status_code == 400
    bad = signup(client, "Priya", "not-an-email")
    assert bad.status_code == 400
    assert bad.json()["detail"] == "Enter a valid email address."


def test_signup_rejects_taken_email(client: TestClient) -> None:
    assert signup(client, "Priya", "p@example.com").status_code == 201
    again = signup(client, "Someone", "P@example.com ")
    assert again.status_code == 409


def test_signup_usernames_stay_unique(client: TestClient) -> None:
    first = signup(client, "A", "sam@one.com").json()["user"]["username"]
    second = signup(client, "B", "sam@two.com").json()["user"]["username"]
    assert (first, second) == ("sam", "sam2")


def test_signup_can_be_switched_off(client: TestClient, monkeypatch) -> None:
    monkeypatch.setattr(get_settings(), "allow_signup", False)
    assert signup(client, "Priya", "p@example.com").status_code == 403
    assert client.get(f"{API}/auth/config").json()["signup_enabled"] is False


def test_username_from_email() -> None:
    assert username_from_email("Jo@x.com") == "user-jo"
    assert username_from_email("..@x.com") == "user"
    assert username_from_email("anna+football@x.com") == "annafootball"


# ----- login without and with a PIN -----


def test_spectator_logs_in_with_email_and_no_pin(client: TestClient) -> None:
    signup(client, "Priya", "p@example.com")
    res = client.post(f"{API}/auth/login", json={"username": "P@Example.com"})
    assert res.status_code == 200
    assert res.json()["user"]["roles"] == ["spectator"]
    by_username = client.post(f"{API}/auth/login", json={"username": "user-p", "pin": ""})
    assert by_username.status_code == 200


def test_staff_roles_still_need_their_pin(client: TestClient, users: UserService) -> None:
    users.create_user("bina", "Bina", "3331", [Role.BIDDER], email="bina@example.com")
    no_pin = client.post(f"{API}/auth/login", json={"username": "bina@example.com"})
    assert no_pin.status_code == 401
    assert "needs its PIN" in no_pin.json()["detail"]
    wrong = client.post(f"{API}/auth/login", json={"username": "bina", "pin": "0000"})
    assert wrong.status_code == 401
    ok = client.post(f"{API}/auth/login", json={"username": "bina@example.com", "pin": "3331"})
    assert ok.status_code == 200


def test_missing_pin_does_not_count_towards_lockout(client: TestClient, users: UserService) -> None:
    users.create_user("bina", "Bina", "3331", [Role.BIDDER])
    for _ in range(6):
        client.post(f"{API}/auth/login", json={"username": "bina"})
    assert (
        client.post(f"{API}/auth/login", json={"username": "bina", "pin": "3331"}).status_code
        == 200
    )


# ----- admin rules for PINs -----


def test_admin_creates_spectator_without_pin_but_staff_need_one(users: UserService) -> None:
    viewer = users.create_user(None, "Viewer", None, [Role.SPECTATOR], email="v@example.com")
    assert viewer.username == "user-v" and not viewer.has_pin
    with pytest.raises(ServiceError, match="need a PIN"):
        users.create_user("host", "Host", None, [Role.AUCTIONEER])
    with pytest.raises(ServiceError, match="username or an email"):
        users.create_user(None, "Nobody", None, [Role.SPECTATOR])


def test_promoting_a_spectator_needs_a_pin(client: TestClient, admin) -> None:
    headers = auth_header(client, "admin", "1234")
    user_id = signup(client, "Priya", "p@example.com").json()["user"]["id"]
    refused = client.put(
        f"{API}/users/{user_id}/roles", json={"roles": ["bidder"]}, headers=headers
    )
    assert refused.status_code == 400
    assert "Set a PIN" in refused.json()["detail"]
    ok = client.put(
        f"{API}/users/{user_id}/roles", json={"roles": ["bidder"], "pin": "5151"}, headers=headers
    )
    assert ok.status_code == 200
    assert ok.json()["has_pin"] is True
    login = client.post(f"{API}/auth/login", json={"username": "p@example.com", "pin": "5151"})
    assert login.status_code == 200


def test_admin_can_set_and_clear_an_email(client: TestClient, admin, users: UserService) -> None:
    headers = auth_header(client, "admin", "1234")
    bob = users.create_user("bob", "Bob", None, [Role.SPECTATOR])
    res = client.patch(f"{API}/users/{bob.id}", json={"email": "Bob@Example.com"}, headers=headers)
    assert res.json()["email"] == "bob@example.com"
    res = client.patch(f"{API}/users/{bob.id}", json={"email": ""}, headers=headers)
    assert res.json()["email"] is None


# ----- Google sign-in -----


def test_google_is_hidden_until_configured(client: TestClient) -> None:
    assert client.get(f"{API}/auth/config").json()["google_client_id"] is None
    res = client.post(f"{API}/auth/google", json={"credential": "x" * 20})
    assert res.status_code == 404


def test_google_creates_spectator_with_entered_name(client: TestClient, google) -> None:
    res = google_login(client, "g-1", "meera@gmail.com", "Meera G", display_name="Meera")
    assert res.status_code == 200
    user = res.json()["user"]
    assert user["display_name"] == "Meera"
    assert user["roles"] == ["spectator"]
    assert user["google_linked"] is True
    again = google_login(client, "g-1", "meera@gmail.com", "Meera G")
    assert again.json()["user"]["id"] == user["id"]


def test_google_needs_a_name_for_new_profiles(client: TestClient, google) -> None:
    res = google_login(client, "g-2", "x@gmail.com", "")
    assert res.status_code == 400
    assert res.json()["detail"] == "Enter your name to create a profile."


def test_google_links_existing_profile_by_email_and_keeps_pin_rule(
    client: TestClient, google, users: UserService
) -> None:
    host = users.create_user("host", "Host", "2222", [Role.AUCTIONEER], email="host@gmail.com")
    no_pin = google_login(client, "g-3", "host@gmail.com", "Host")
    assert no_pin.status_code == 401
    ok = google_login(client, "g-3", "host@gmail.com", "Host", pin="2222")
    assert ok.status_code == 200
    assert ok.json()["user"]["id"] == host.id
    assert ok.json()["user"]["google_linked"] is True


def test_google_rejects_bad_token(client: TestClient, google) -> None:
    res = client.post(f"{API}/auth/google", json={"credential": "forged-token-123"})
    assert res.status_code == 401


def test_identity_from_claims_ignores_unverified_email_flag() -> None:
    identity = identity_from_claims({"sub": "1", "email": "A@B.com", "email_verified": "true"})
    assert identity.email == "a@b.com"
    assert identity.email_verified is False


def test_old_users_table_gets_email_and_google_columns(tmp_path) -> None:
    """An auction.db from before profiles keeps its users and gains the new columns."""
    from sqlalchemy import create_engine, inspect, text

    from app.core.db import add_missing_columns

    engine = create_engine(f"sqlite:///{tmp_path / 'old.db'}")
    with engine.begin() as conn:
        conn.execute(
            text(
                "CREATE TABLE users (id INTEGER PRIMARY KEY, username VARCHAR(50), "
                "display_name VARCHAR(100), pin_hash VARCHAR(200), is_active BOOLEAN)"
            )
        )
        conn.execute(text("INSERT INTO users VALUES (1, 'admin', 'Admin', 'x', 1)"))
    added = add_missing_columns(engine)
    assert {"users.email", "users.google_sub"} <= set(added)
    indexes = {i["name"]: i for i in inspect(engine).get_indexes("users")}
    assert indexes["ix_users_email"]["unique"]
    with engine.begin() as conn:
        assert conn.execute(text("SELECT email FROM users")).scalar() is None
    engine.dispose()


# ---------- Admin edits and deletes profiles ----------


def test_admin_edits_username_name_and_email(client, users, admin) -> None:
    h = auth_header(client, "admin", "1234")
    u = users.create_user("watcher", "Watcher", None, [Role.SPECTATOR]).id
    users.create_user("taken", "Taken", None, [Role.SPECTATOR])
    body = {"username": "Fan.One", "display_name": "Fan One", "email": "fan@example.com"}
    res = client.patch(f"/api/v1/users/{u}", headers=h, json=body)
    assert res.status_code == 200, res.text
    assert res.json()["username"] == "fan.one" and res.json()["display_name"] == "Fan One"
    clash = client.patch(f"/api/v1/users/{u}", headers=h, json={"username": "taken"})
    assert clash.status_code == 409


def test_admin_deletes_profiles_with_safety_rules(client, users, admin, db) -> None:
    h = auth_header(client, "admin", "1234")
    fan = users.create_user("fan", "Fan", None, [Role.SPECTATOR]).id
    assert client.delete(f"/api/v1/users/{fan}", headers=h).status_code == 204
    assert all(u["id"] != fan for u in client.get("/api/v1/users", headers=h).json())
    assert client.delete(f"/api/v1/users/{fan}", headers=h).status_code == 404

    # not yourself (which also covers the last admin)
    mine = client.delete(f"/api/v1/users/{admin.id}", headers=h)
    assert mine.status_code == 422 and "your own" in mine.json()["detail"]

    # not a team owner
    cap = users.create_user("cap", "Captain", "3331", [Role.BIDDER]).id
    auction = client.post("/api/v1/auctions", headers=h, json={"name": "Cup"}).json()["id"]
    client.post(
        f"/api/v1/auctions/{auction}/teams", headers=h, json={"name": "Lions", "owner_user_id": cap}
    )
    owner = client.delete(f"/api/v1/users/{cap}", headers=h)
    assert owner.status_code == 422 and "Lions" in owner.json()["detail"]

    # a deleted user's login stops working
    other = users.create_user("admin2", "Second", "5555", [Role.ADMIN]).id
    h2 = auth_header(client, "admin2", "5555")
    assert client.delete(f"/api/v1/users/{other}", headers=h).status_code == 204
    assert client.get("/api/v1/users", headers=h2).status_code == 401


def test_only_admin_deletes_profiles(client, users, admin) -> None:
    users.create_user("bid", "Bidder", "3333", [Role.BIDDER])
    h = auth_header(client, "bid", "3333")
    assert client.delete(f"/api/v1/users/{admin.id}", headers=h).status_code == 403

"""Auction setup (build step 3): rules, teams, points, owners, captains and readiness."""

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.models.auction import Auction, AuctionStatus
from app.models.user import Role
from tests.conftest import auth_header

API = "/api/v1"


@pytest.fixture()
def headers(client: TestClient, admin) -> dict[str, str]:
    return auth_header(client, "admin", "1234")


@pytest.fixture()
def auction_id(client: TestClient, headers) -> int:
    body = {"name": "Cup", "tier_limits": {"A": 1, "B": 3}}
    return client.post(f"{API}/auctions", headers=headers, json=body).json()["id"]


@pytest.fixture()
def bidders(users) -> list[int]:
    return [users.create_user(f"bid{i}", f"Bidder {i}", "1111", [Role.BIDDER]).id for i in (1, 2)]


def set_status(db: Session, auction_id: int, status: AuctionStatus) -> None:
    auction = db.get(Auction, auction_id)
    assert auction is not None
    auction.status = status
    db.commit()


def rules(client, headers, auction_id, body):
    return client.patch(f"{API}/auctions/{auction_id}", headers=headers, json=body)


def team(client, headers, auction_id, **body):
    return client.post(f"{API}/auctions/{auction_id}/teams", headers=headers, json=body)


def player(client, headers, auction_id, **body):
    data = {"name": "P", "base_points": 50, **body}
    return client.post(f"{API}/auctions/{auction_id}/players", headers=headers, json=data).json()


def assign(client, headers, auction_id, player_id, team_id):
    url = f"{API}/auctions/{auction_id}/players/{player_id}/team"
    return client.put(url, headers=headers, json={"team_id": team_id})


# ---------- Rules ----------


def test_admin_sets_every_rule(client, headers, auction_id) -> None:
    body = {
        "name": "Office Cup",
        "theme": "retro",
        "starting_points": 5000,
        "increment": 25,
        "timer_enabled": True,
        "timer_seconds": 20,
        "late_bid_reset_seconds": 5,
        "min_players": 3,
        "max_players": 8,
        "tier_limits": {"A": 2, "B": 4},
    }
    res = rules(client, headers, auction_id, body)
    assert res.status_code == 200, res.text
    out = res.json()
    assert {k: out[k] for k in body} == body

    res = rules(client, headers, auction_id, {"late_bid_reset_seconds": None})
    assert res.json()["late_bid_reset_seconds"] is None  # late bids add no time
    assert res.json()["increment"] == 25  # untouched


@pytest.mark.parametrize(
    ("body", "message"),
    [
        ({"min_players": 9, "max_players": 8}, "can't be more than the maximum"),
        ({"timer_seconds": 10, "late_bid_reset_seconds": 15}, "can't be longer"),
        ({"max_players": 4, "tier_limits": {"A": 5}}, "more than the squad maximum"),
        ({"tier_limits": {"A": 1, " a ": 2}}, "listed twice"),
        ({"tier_limits": {"A": -1}}, "can't be negative"),
        ({"max_players": 2}, "more than the squad maximum"),  # B allows 3
    ],
)
def test_rules_are_checked_together(client, headers, auction_id, body, message) -> None:
    res = rules(client, headers, auction_id, body)
    assert res.status_code == 400 and message in res.json()["detail"]


@pytest.mark.parametrize(
    "body", [{"increment": 0}, {"starting_points": 0}, {"timer_seconds": 2}, {"theme": "neon"}]
)
def test_out_of_range_values_are_rejected(client, headers, auction_id, body) -> None:
    assert rules(client, headers, auction_id, body).status_code == 422


def test_tier_used_by_players_cant_be_removed(client, headers, auction_id) -> None:
    player(client, headers, auction_id, tier="b")
    res = rules(client, headers, auction_id, {"tier_limits": {"A": 1}})
    assert res.status_code == 400 and "Players still use tier B" in res.json()["detail"]
    assert rules(client, headers, auction_id, {"tier_limits": {"a": 1, "B": 2}}).status_code == 200


def test_live_auction_locks_squad_rules_but_not_increment(client, headers, auction_id, db) -> None:
    set_status(db, auction_id, AuctionStatus.LIVE)
    res = rules(client, headers, auction_id, {"max_players": 12})
    assert res.status_code == 409 and "max players" in res.json()["detail"]
    res = rules(client, headers, auction_id, {"increment": 50, "theme": "quiz", "name": "Cup 2"})
    assert res.status_code == 200 and res.json()["increment"] == 50
    # Sending an unchanged draft-only value is fine (a full form resubmits everything).
    assert rules(client, headers, auction_id, {"max_players": 15}).status_code == 200

    set_status(db, auction_id, AuctionStatus.COMPLETED)
    assert rules(client, headers, auction_id, {"increment": 60}).status_code == 409


def test_starting_points_can_apply_to_all_teams(client, headers, auction_id) -> None:
    team(client, headers, auction_id, name="Lions")
    team(client, headers, auction_id, name="Tigers", points_budget=700)
    rules(client, headers, auction_id, {"starting_points": 2000})
    teams = client.get(f"{API}/auctions/{auction_id}/teams", headers=headers).json()
    assert [t["points_budget"] for t in teams] == [1000, 700]  # existing teams untouched

    body = {"starting_points": 3000, "apply_points_to_all_teams": True}
    assert rules(client, headers, auction_id, body).status_code == 200
    teams = client.get(f"{API}/auctions/{auction_id}/teams", headers=headers).json()
    assert [t["points_budget"] for t in teams] == [3000, 3000]
    assert team(client, headers, auction_id, name="Bears").json()["points_budget"] == 3000


# ---------- Auctioneer settings ----------


def test_auctioneer_changes_only_increment_and_timer(client, users, auction_id) -> None:
    users.create_user("caller", "Caller", "2222", [Role.AUCTIONEER])
    h = auth_header(client, "caller", "2222")
    url = f"{API}/auctions/{auction_id}/bidding-settings"
    res = client.patch(url, headers=h, json={"increment": 20, "timer_enabled": True})
    assert res.status_code == 200 and res.json()["timer_enabled"] is True
    assert client.get(url, headers=h).json()["increment"] == 20

    assert client.patch(url, headers=h, json={"max_players": 3}).status_code == 422
    assert rules(client, h, auction_id, {"max_players": 3}).status_code == 403
    assert client.get(f"{API}/auctions/{auction_id}/setup", headers=h).status_code == 403


def test_bidder_cant_change_bidding_settings(client, users, auction_id, bidders) -> None:
    h = auth_header(client, "bid1", "1111")
    url = f"{API}/auctions/{auction_id}/bidding-settings"
    assert client.patch(url, headers=h, json={"increment": 1}).status_code == 403


# ---------- Teams ----------


def test_create_and_edit_team(client, headers, auction_id, bidders) -> None:
    res = team(client, headers, auction_id, name=" Lions ", colour="#FF0000", logo="🦁")
    assert res.status_code == 201, res.text
    lions = res.json()
    assert lions["name"] == "Lions" and lions["colour"] == "#ff0000"
    assert lions["points_budget"] == 1000 and lions["points_left"] == 1000
    assert lions["owner_user_id"] is None and lions["players"] == []

    url = f"{API}/auctions/{auction_id}/teams/{lions['id']}"
    body = {"points_budget": 1200, "owner_user_id": bidders[0]}
    res = client.patch(url, headers=headers, json=body)
    assert res.status_code == 200 and res.json()["owner_name"] == "Bidder 1"
    assert res.json()["points_budget"] == 1200

    res = client.patch(url, headers=headers, json={"owner_user_id": None})
    assert res.json()["owner_user_id"] is None and res.json()["points_budget"] == 1200


def test_team_names_are_unique_ignoring_case(client, headers, auction_id) -> None:
    team(client, headers, auction_id, name="Lions")
    res = team(client, headers, auction_id, name="LIONS")
    assert res.status_code == 409 and "already a team called 'Lions'" in res.json()["detail"]
    assert team(client, headers, auction_id, name="Tigers").status_code == 201


@pytest.mark.parametrize(
    "body", [{"colour": "red"}, {"name": ""}, {"points_budget": -1}, {"logo": "toolongtext"}]
)
def test_bad_team_values(client, headers, auction_id, body) -> None:
    assert team(client, headers, auction_id, **{"name": "T", **body}).status_code == 422


def test_owner_must_be_a_bidder_with_one_team_per_auction(
    client, headers, users, auction_id, bidders
) -> None:
    spectator = users.create_user("watch", "Watcher", "3333", [Role.SPECTATOR]).id
    res = team(client, headers, auction_id, name="A", owner_user_id=spectator)
    assert res.status_code == 400 and "needs the Bidder role" in res.json()["detail"]
    assert team(client, headers, auction_id, name="B", owner_user_id=999).status_code == 404

    assert team(client, headers, auction_id, name="C", owner_user_id=bidders[0]).status_code == 201
    res = team(client, headers, auction_id, name="D", owner_user_id=bidders[0])
    assert res.status_code == 409 and "already owns C" in res.json()["detail"]

    other = client.post(f"{API}/auctions", headers=headers, json={"name": "Other"}).json()["id"]
    assert team(client, headers, other, name="C", owner_user_id=bidders[0]).status_code == 201


def test_team_changes_after_the_start(client, headers, auction_id, db, bidders) -> None:
    lions = team(client, headers, auction_id, name="Lions").json()
    url = f"{API}/auctions/{auction_id}/teams/{lions['id']}"
    set_status(db, auction_id, AuctionStatus.LIVE)

    assert client.patch(url, headers=headers, json={"points_budget": 5}).status_code == 409
    res = client.patch(url, headers=headers, json={"name": "Big Cats", "owner_user_id": bidders[1]})
    assert res.status_code == 200 and res.json()["name"] == "Big Cats"
    assert team(client, headers, auction_id, name="Late").status_code == 409
    assert client.delete(url, headers=headers).status_code == 409

    set_status(db, auction_id, AuctionStatus.DRAFT)
    assert client.delete(url, headers=headers).status_code == 204
    assert client.get(f"{API}/auctions/{auction_id}/teams", headers=headers).json() == []


def test_team_from_another_auction_is_not_found(client, headers, auction_id) -> None:
    other = client.post(f"{API}/auctions", headers=headers, json={"name": "Other"}).json()["id"]
    t = team(client, headers, other, name="X").json()
    url = f"{API}/auctions/{auction_id}/teams/{t['id']}"
    assert client.patch(url, headers=headers, json={"name": "Y"}).status_code == 404


# ---------- Bidder renames own team ----------


def test_bidder_renames_only_their_own_team(client, headers, users, auction_id, bidders) -> None:
    mine = team(client, headers, auction_id, name="Lions", owner_user_id=bidders[0]).json()
    theirs = team(client, headers, auction_id, name="Tigers", owner_user_id=bidders[1]).json()
    h = auth_header(client, "bid1", "1111")

    listed = client.get(f"{API}/me/teams", headers=h).json()
    assert [t["name"] for t in listed] == ["Lions"]

    res = client.patch(f"{API}/me/teams/{mine['id']}", headers=h, json={"name": "Roar FC"})
    assert res.status_code == 200 and res.json()["name"] == "Roar FC"
    res = client.patch(f"{API}/me/teams/{theirs['id']}", headers=h, json={"name": "Mine now"})
    assert res.status_code == 404
    res = client.patch(f"{API}/me/teams/{mine['id']}", headers=h, json={"name": "tigers"})
    assert res.status_code == 409

    users.create_user("watch", "Watcher", "3333", [Role.SPECTATOR])
    sh = auth_header(client, "watch", "3333")
    assert client.get(f"{API}/me/teams", headers=sh).status_code == 403


# ---------- Captains ----------


def test_captain_joins_team_at_zero_points(client, headers, auction_id) -> None:
    lions = team(client, headers, auction_id, name="Lions").json()
    cap = player(client, headers, auction_id, name="Cap", tier="A", is_captain=True)
    res = assign(client, headers, auction_id, cap["id"], lions["id"])
    assert res.status_code == 200, res.text
    assert res.json()["sold_team_id"] == lions["id"] and res.json()["sold_points"] == 0

    t = client.get(f"{API}/auctions/{auction_id}/teams", headers=headers).json()[0]
    assert t["points_left"] == 1000
    assert t["players"] == [
        {"id": cap["id"], "name": "Cap", "tier": "A", "points": 0, "is_captain": True}
    ]

    res = assign(client, headers, auction_id, cap["id"], None)
    assert res.json()["sold_team_id"] is None and res.json()["status"] == "available"


def test_only_captains_are_pre_assigned(client, headers, auction_id) -> None:
    lions = team(client, headers, auction_id, name="Lions").json()
    p = player(client, headers, auction_id, name="Normal")
    res = assign(client, headers, auction_id, p["id"], lions["id"])
    assert res.status_code == 400 and "not a captain" in res.json()["detail"]


def test_captains_count_towards_tier_and_squad_limits(client, headers, auction_id) -> None:
    assert (
        rules(
            client, headers, auction_id, {"max_players": 2, "tier_limits": {"A": 1, "B": 2}}
        ).status_code
        == 200
    )
    lions = team(client, headers, auction_id, name="Lions").json()
    caps = [
        player(client, headers, auction_id, name=n, tier=t, is_captain=True)
        for n, t in (("C1", "A"), ("C2", "A"), ("C3", "B"), ("C4", "B"))
    ]
    assert assign(client, headers, auction_id, caps[0]["id"], lions["id"]).status_code == 200
    res = assign(client, headers, auction_id, caps[1]["id"], lions["id"])
    assert res.status_code == 409 and "tier A" in res.json()["detail"]
    assert assign(client, headers, auction_id, caps[2]["id"], lions["id"]).status_code == 200
    res = assign(client, headers, auction_id, caps[3]["id"], lions["id"])
    assert res.status_code == 409 and "maximum of 2 players" in res.json()["detail"]

    # Rules can't shrink below what assigned captains already use.
    res = rules(client, headers, auction_id, {"tier_limits": {"A": 0, "B": 2}})
    assert res.status_code == 400 and "Unassign a captain first" in res.json()["detail"]
    res = rules(client, headers, auction_id, {"max_players": 1, "tier_limits": {"A": 1, "B": 1}})
    assert res.status_code == 400


def test_assigned_captain_tier_is_locked(client, headers, auction_id) -> None:
    lions = team(client, headers, auction_id, name="Lions").json()
    cap = player(client, headers, auction_id, name="Cap", tier="A", is_captain=True)
    assign(client, headers, auction_id, cap["id"], lions["id"])
    url = f"{API}/auctions/{auction_id}/players/{cap['id']}"
    assert client.patch(url, headers=headers, json={"tier": "B"}).status_code == 409
    assert client.patch(url, headers=headers, json={"is_captain": False}).status_code == 409
    assert client.patch(url, headers=headers, json={"base_points": 10}).status_code == 200


def test_deleting_a_team_frees_its_captain(client, headers, auction_id) -> None:
    lions = team(client, headers, auction_id, name="Lions").json()
    cap = player(client, headers, auction_id, name="Cap", is_captain=True)
    assign(client, headers, auction_id, cap["id"], lions["id"])
    client.delete(f"{API}/auctions/{auction_id}/teams/{lions['id']}", headers=headers)
    players = client.get(f"{API}/auctions/{auction_id}/players", headers=headers).json()
    assert players[0]["sold_team_id"] is None and players[0]["status"] == "available"


def test_captains_assigned_only_in_draft(client, headers, auction_id, db) -> None:
    lions = team(client, headers, auction_id, name="Lions").json()
    cap = player(client, headers, auction_id, name="Cap", is_captain=True)
    set_status(db, auction_id, AuctionStatus.LIVE)
    assert assign(client, headers, auction_id, cap["id"], lions["id"]).status_code == 409


# ---------- Users and roles ----------


def test_team_owner_keeps_bidder_role(client, headers, auction_id, bidders) -> None:
    team(client, headers, auction_id, name="Lions", owner_user_id=bidders[0])
    url = f"{API}/users/{bidders[0]}/roles"
    res = client.put(url, headers=headers, json={"roles": ["spectator"]})
    assert res.status_code == 422 and "owns Lions" in res.json()["detail"]
    res = client.put(url, headers=headers, json={"roles": ["bidder", "admin"]})
    assert res.status_code == 200
    assert (
        client.put(
            f"{API}/users/{bidders[1]}/roles", headers=headers, json={"roles": ["spectator"]}
        ).status_code
        == 200
    )


def test_admin_edits_name_and_resets_pin(client, headers, bidders) -> None:
    url = f"{API}/users/{bidders[0]}"
    res = client.patch(url, headers=headers, json={"display_name": "Asha", "pin": "987654"})
    assert res.status_code == 200 and res.json()["display_name"] == "Asha"
    login = client.post(f"{API}/auth/login", json={"username": "bid1", "pin": "987654"})
    assert login.status_code == 200
    assert client.patch(url, headers=headers, json={"pin": "12"}).status_code == 422


# ---------- Setup overview ----------


def test_setup_overview_lists_what_to_fix(client, headers, auction_id, bidders) -> None:
    url = f"{API}/auctions/{auction_id}/setup"
    first = client.get(url, headers=headers).json()
    assert first["ready"] is False
    messages = [c["message"] for c in first["checks"]]
    assert "Add at least 2 teams." in messages
    assert "There are no players to auction yet." in messages

    rules(client, headers, auction_id, {"min_players": 2})
    lions = team(client, headers, auction_id, name="Lions", owner_user_id=bidders[0]).json()
    team(client, headers, auction_id, name="Tigers", points_budget=50)
    cap = player(client, headers, auction_id, name="Cap", tier="A", is_captain=True)
    for i in range(3):
        player(client, headers, auction_id, name=f"P{i}", tier="B", base_points=40)

    setup = client.get(url, headers=headers).json()
    checks = {c["message"]: c["level"] for c in setup["checks"]}
    assert checks["1 captain isn't assigned to a team yet."] == "error"
    assert checks["Tigers has no bidder."] == "warning"
    assert (
        checks["Tigers has 50 points, but 2 players at the lowest base of 40 cost 80."] == "warning"
    )
    assert "Teams need 4 more players" in " ".join(checks)
    assert setup["player_count"] == 4 and setup["captain_count"] == 1
    assert setup["tiers_in_use"] == {"A": 1, "B": 3}
    assert [p["name"] for p in setup["unassigned_captains"]] == ["Cap"]

    assign(client, headers, auction_id, cap["id"], lions["id"])
    setup = client.get(url, headers=headers).json()
    assert setup["ready"] is True  # only warnings left
    assert setup["teams"][0]["players"][0]["name"] == "Cap"


# ---------- Delete and edit an auction ----------


def test_admin_renames_and_deletes_a_draft_auction(
    client, headers, auction_id, bidders, db
) -> None:
    from sqlalchemy import func, select

    from app.models.auction import Lot, Team

    assert rules(client, headers, auction_id, {"name": "Summer Cup"}).json()["name"] == "Summer Cup"
    team(client, headers, auction_id, name="Reds", owner_user_id=bidders[0])
    player(client, headers, auction_id, name="Asha")
    res = client.delete(f"{API}/auctions/{auction_id}", headers=headers)
    assert res.status_code == 204
    assert client.get(f"{API}/auctions/{auction_id}", headers=headers).status_code == 404
    assert db.scalar(select(func.count()).select_from(Lot)) == 0
    assert db.scalar(select(func.count()).select_from(Team)) == 0


@pytest.mark.parametrize("status", [AuctionStatus.LIVE, AuctionStatus.PAUSED])
def test_running_auction_cant_be_deleted(client, headers, auction_id, db, status) -> None:
    set_status(db, auction_id, status)
    res = client.delete(f"{API}/auctions/{auction_id}", headers=headers)
    assert res.status_code == 409
    assert "End it before deleting" in res.json()["detail"]


def test_completed_auction_can_be_deleted(client, headers, auction_id, db) -> None:
    set_status(db, auction_id, AuctionStatus.COMPLETED)
    assert client.delete(f"{API}/auctions/{auction_id}", headers=headers).status_code == 204


def test_only_admin_deletes_auctions(client, users, auction_id) -> None:
    users.create_user("caller", "Caller", "2222", [Role.AUCTIONEER])
    res = client.delete(
        f"{API}/auctions/{auction_id}", headers=auth_header(client, "caller", "2222")
    )
    assert res.status_code == 403

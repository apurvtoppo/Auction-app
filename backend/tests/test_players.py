"""Players section (SPEC.md section 5): add, edit tier/base points/captain, delete."""

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.models.auction import Auction, AuctionStatus, Bid, Lot, LotStatus, Team
from tests.conftest import auth_header


@pytest.fixture()
def headers(client: TestClient, admin) -> dict[str, str]:
    return auth_header(client, "admin", "1234")


@pytest.fixture()
def auction_id(client: TestClient, headers) -> int:
    body = {"name": "Cup", "tier_limits": {"Gold": 2, "Silver": 4}}
    return client.post("/api/v1/auctions", headers=headers, json=body).json()["id"]


def add(client, headers, auction_id, **fields):
    body = {"name": "Kiran", "base_points": 100, **fields}
    return client.post(f"/api/v1/auctions/{auction_id}/players", headers=headers, json=body)


def patch(client, headers, auction_id, player_id, body):
    url = f"/api/v1/auctions/{auction_id}/players/{player_id}"
    return client.patch(url, headers=headers, json=body)


def test_admin_edits_tier_base_points_and_captain(client, headers, auction_id) -> None:
    player = add(client, headers, auction_id, tier="gold", category="Forward").json()
    assert player["tier"] == "Gold" and player["position"] == 1

    res = patch(client, headers, auction_id, player["id"], {"tier": "silver", "base_points": 75})
    assert res.status_code == 200, res.text
    assert res.json()["tier"] == "Silver" and res.json()["base_points"] == 75
    assert res.json()["category"] == "Forward"  # untouched

    res = patch(client, headers, auction_id, player["id"], {"is_captain": True})
    assert res.json()["is_captain"] is True and res.json()["base_points"] == 75


def test_edit_rejects_bad_values(client, headers, auction_id) -> None:
    player = add(client, headers, auction_id).json()
    res = patch(client, headers, auction_id, player["id"], {"tier": "Bronze"})
    assert res.status_code == 400 and "Unknown tier 'Bronze'" in res.json()["detail"]
    res = patch(client, headers, auction_id, player["id"], {"base_points": -5})
    assert res.status_code == 422
    res = patch(client, headers, auction_id, player["id"], {"name": "   "})
    assert res.status_code == 400


def test_delete_player(client, headers, auction_id) -> None:
    player = add(client, headers, auction_id).json()
    url = f"/api/v1/auctions/{auction_id}/players/{player['id']}"
    assert client.delete(url, headers=headers).status_code == 204
    assert client.get(f"/api/v1/auctions/{auction_id}/players", headers=headers).json() == []
    assert client.delete(url, headers=headers).status_code == 404


def test_player_from_other_auction_is_not_found(client, headers, auction_id) -> None:
    player = add(client, headers, auction_id).json()
    other = client.post("/api/v1/auctions", headers=headers, json={"name": "B"}).json()["id"]
    assert patch(client, headers, other, player["id"], {"base_points": 1}).status_code == 404


def test_live_auction_only_edits_players_not_yet_up(
    client, headers, auction_id, db: Session
) -> None:
    waiting = add(client, headers, auction_id, name="Waiting").json()
    sold = add(client, headers, auction_id, name="Sold").json()
    bid_on = add(client, headers, auction_id, name="BidOn").json()
    team = Team(auction_id=auction_id, name="Reds", points_budget=1000)
    db.add(team)
    db.flush()
    db.get(Lot, sold["id"]).status = LotStatus.SOLD
    db.add(Bid(auction_id=auction_id, lot_id=bid_on["id"], team_id=team.id, amount=100))
    db.get(Auction, auction_id).status = AuctionStatus.LIVE
    db.commit()

    assert patch(client, headers, auction_id, waiting["id"], {"base_points": 5}).status_code == 200
    for player in (sold, bid_on):
        res = patch(client, headers, auction_id, player["id"], {"base_points": 5})
        assert res.status_code == 409 and "already been up" in res.json()["detail"]


def test_completed_auction_is_locked(client, headers, auction_id, db: Session) -> None:
    player = add(client, headers, auction_id).json()
    db.get(Auction, auction_id).status = AuctionStatus.COMPLETED
    db.commit()
    assert patch(client, headers, auction_id, player["id"], {"tier": "Gold"}).status_code == 409
    assert add(client, headers, auction_id).status_code == 409


def test_no_tiers_configured_accepts_any_tier(client, headers) -> None:
    auction = client.post("/api/v1/auctions", headers=headers, json={"name": "Free"}).json()
    assert add(client, headers, auction["id"], tier="Platinum").json()["tier"] == "Platinum"


def test_auction_tier_names_must_be_unique(client, headers) -> None:
    res = client.post(
        "/api/v1/auctions", headers=headers, json={"name": "X", "tier_limits": {"A": 1, "a": 2}}
    )
    assert res.status_code == 400


def test_players_section_is_admin_only(client, auction_id, users) -> None:
    from app.models.user import Role

    users.create_user("aud", "Auctioneer", "2222", [Role.AUCTIONEER])
    h = auth_header(client, "aud", "2222")
    assert client.get(f"/api/v1/auctions/{auction_id}/players", headers=h).status_code == 403


def test_player_list_for_every_role(client, headers, auction_id, users, db):
    from app.models.user import Role

    kiran = add(client, headers, auction_id, tier="Gold", attributes={"Club": "Reds"}).json()
    add(client, headers, auction_id, name="Asha")
    team = client.post(
        f"/api/v1/auctions/{auction_id}/teams", headers=headers, json={"name": "Lions"}
    ).json()
    lot = db.get(Lot, kiran["id"])
    lot.status, lot.sold_team_id, lot.sold_points = LotStatus.SOLD, team["id"], 140
    db.commit()

    users.create_user("aud", "Auctioneer", "2222", [Role.AUCTIONEER])
    users.create_user("bid", "Bidder", "3333", [Role.BIDDER])
    users.create_user("watch", "Watcher", None, [Role.SPECTATOR])
    url = f"/api/v1/lobby/auctions/{auction_id}/players"
    for who, pin in (("admin", "1234"), ("aud", "2222"), ("bid", "3333")):
        res = client.get(url, headers=auth_header(client, who, pin))
        assert res.status_code == 200, who
        body = res.json()
        assert body["auction"]["name"] == "Cup"
        assert [p["name"] for p in body["players"]] == ["Kiran", "Asha"]
        first = body["players"][0]
        assert first["sold_team_name"] == "Lions" and first["sold_points"] == 140
        assert first["attributes"] == {"Club": "Reds"}
    spectator = client.post("/api/v1/auth/login", json={"username": "watch"}).json()
    res = client.get(url, headers={"Authorization": f"Bearer {spectator['access_token']}"})
    assert res.status_code == 200  # spectators see the player pool too (SPEC 4.9)
    assert [p["name"] for p in res.json()["players"]] == ["Kiran", "Asha"]
    assert client.get(url).status_code == 401

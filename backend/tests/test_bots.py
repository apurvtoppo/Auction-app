"""'Simulate bidders' bots (build step 8): same bid rules as people, only for absent owners."""

import random
import time

import pytest
from sqlalchemy.orm import Session

from app.models.auction import Bid, Lot, Team
from app.services.bot_service import PRICE_RANGE, private_price
from tests.test_bidding import API, World, make_world


class Eager(random.Random):
    """A bot RNG that never takes a quiet turn, so tests are deterministic."""

    def random(self) -> float:
        return 0.99


@pytest.fixture()
def w(client, users) -> World:
    world = make_world(client, users)
    runtime = client.app.state.runtime
    runtime.rng = Eager(7)
    return world


def turns(w: World, db: Session, n: int) -> None:
    runtime = w.client.app.state.runtime
    for _ in range(n):
        w.client.portal.call(runtime.bot_turn, w.auction_id, db)


def bids(db: Session, lot_id: int) -> list[Bid]:
    return list(db.query(Bid).filter(Bid.lot_id == lot_id).order_by(Bid.id))


def test_bots_bid_with_the_normal_rules(w: World, db: Session) -> None:
    w.ok("show-player")
    turns(w, db, 3)
    assert bids(db, w.players[0]) == []  # bidding not open yet
    w.ok("start-bid")
    turns(w, db, 60)
    placed = bids(db, w.players[0])
    assert placed, "bots should have bid"
    assert placed[0].amount == 100  # first bid is the base points
    for before, after in zip(placed, placed[1:], strict=False):
        assert after.amount == before.amount + 10  # exact increment
        assert after.team_id != before.team_id  # never outbid themselves
    assert all(b.user_id is None for b in placed)
    state = w.state()
    assert state["phase"] == "bidding"  # bots never run Going or Sell
    assert state["player"]["name"] == "Asha"


def test_bots_stop_at_their_private_price(w: World, db: Session) -> None:
    w.ok("show-player")
    w.ok("start-bid")
    turns(w, db, 200)
    placed = bids(db, w.players[0])
    lot = db.get(Lot, w.players[0])
    teams = {t.id: t for t in db.query(Team).all()}
    seed = w.client.app.state.runtime._bot_seeds[w.auction_id]
    for b in placed:
        assert b.amount <= private_price(seed, lot, teams[b.team_id])
    assert placed[-1].amount <= 100 * PRICE_RANGE[1]
    count = len(placed)
    turns(w, db, 20)
    assert len(bids(db, w.players[0])) == count  # nobody wants it any more


def test_bots_only_play_teams_without_a_connected_owner(w: World, db: Session, users) -> None:
    owner = db.get(Team, w.teams[0]).owner_user_id
    w.client.app.state.runtime.presence = lambda _id: {owner}
    w.ok("show-player")
    w.ok("start-bid")
    turns(w, db, 60)
    teams = {b.team_id for b in bids(db, w.players[0])}
    assert teams and w.teams[0] not in teams
    res = w.client.put(f"{w.url}/bots", headers=w.admin, json={"enabled": True})
    assert res.json()["bots"] == {"enabled": True, "team_ids": w.teams[1:]}
    w.client.put(f"{w.url}/bots", headers=w.admin, json={"enabled": False})


def test_bots_keep_points_for_the_minimum_squad(client, users, db: Session) -> None:
    # 150 points, minimum squad 3, cheapest other player 50: max bid = 150 - 2 x 50 = 50.
    w = make_world(client, users, starting_points=150, min_players=3)
    client.app.state.runtime.rng = Eager(1)
    w.ok("show-player")  # Asha, base 100
    w.ok("start-bid")
    turns(w, db, 30)
    assert bids(db, w.players[0]) == []
    assert (
        "to keep enough" in w.client.get(f"{w.url}/my-bid", headers=w.bidders[0]).json()["reason"]
    )


def test_bots_respect_tier_caps(w: World, db: Session) -> None:
    w.ok("show-player")
    w.sell_current(0, 100)  # Asha (tier A, limit 1) to team 0
    w.ok("show-player")
    w.ok("unsold")  # Bala
    w.ok("show-player")
    w.ok("unsold")  # Chen
    w.ok("show-player")
    w.ok("unsold")  # Dev
    w.ok("unsold-round")
    late = w.add_player("Esha", 40, "A")
    w.ok("show-player", player_id=late)
    w.ok("start-bid")
    turns(w, db, 60)
    teams = {b.team_id for b in bids(db, late)}
    assert teams and w.teams[0] not in teams


def test_bots_obey_their_budget(client, users, db: Session) -> None:
    w = make_world(client, users, starting_points=130)
    client.app.state.runtime.rng = Eager(3)
    w.ok("show-player")
    w.ok("start-bid")
    turns(w, db, 200)
    assert all(b.amount <= 130 for b in bids(db, w.players[0]))


def test_simulate_bidders_switch_is_admin_only(w: World) -> None:
    url = f"{w.url}/bots"
    assert w.client.put(url, headers=w.auctioneer, json={"enabled": True}).status_code == 403
    assert w.client.put(url, headers=w.spectator, json={"enabled": True}).status_code == 403
    res = w.client.put(url, headers=w.admin, json={"enabled": True})
    assert res.status_code == 200, res.text
    assert res.json()["bots"] == {"enabled": True, "team_ids": w.teams}  # nobody is connected
    assert w.state()["bots"]["enabled"] is True
    res = w.client.put(url, headers=w.admin, json={"enabled": False})
    assert res.json()["bots"] == {"enabled": False, "team_ids": []}
    assert (
        w.client.put(
            f"{API}/auctions/999/live/bots", headers=w.admin, json={"enabled": True}
        ).status_code
        == 404
    )


def test_bots_cannot_start_after_the_auction_ends(w: World) -> None:
    w.ok("end-auction")
    res = w.client.put(f"{w.url}/bots", headers=w.admin, json={"enabled": True})
    assert res.status_code == 409


def test_running_bots_bid_on_their_own(w: World, db: Session) -> None:
    runtime = w.client.app.state.runtime
    runtime.bot_delay = (0.01, 0.02)
    w.ok("show-player")
    w.ok("start-bid")
    w.client.put(f"{w.url}/bots", headers=w.admin, json={"enabled": True})
    deadline = time.monotonic() + 5
    while time.monotonic() < deadline and not w.state()["bids"]:
        time.sleep(0.05)
    assert w.state()["bids"], "the bot task should bid by itself"
    w.client.put(f"{w.url}/bots", headers=w.admin, json={"enabled": False})
    assert not runtime.bots_enabled(w.auction_id)


def test_bot_loop_stops_when_the_auction_ends(w: World) -> None:
    runtime = w.client.app.state.runtime
    runtime.bot_delay = (0.01, 0.02)
    w.client.put(f"{w.url}/bots", headers=w.admin, json={"enabled": True})
    w.ok("end-auction")
    deadline = time.monotonic() + 5
    while time.monotonic() < deadline and runtime.bots_enabled(w.auction_id):
        time.sleep(0.05)
    assert not runtime.bots_enabled(w.auction_id)
    assert w.state()["bots"]["enabled"] is False


def test_live_state_carries_theme_and_sounds(w: World) -> None:
    state = w.state()
    assert (state["theme"], state["sounds_enabled"]) == ("classic", True)
    w.rules(theme="retro", sounds_enabled=False)
    state = w.state()
    assert (state["theme"], state["sounds_enabled"]) == ("retro", False)
    res = w.client.patch(f"{API}/auctions/{w.auction_id}", headers=w.admin, json={"theme": "disco"})
    assert res.status_code == 422

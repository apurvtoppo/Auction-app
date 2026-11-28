"""Bidding engine (build step 4): the live state machine, bid rules, timer and unsold round."""

from dataclasses import dataclass

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.models.auction import Auction
from app.models.user import Role
from app.services.bidding_service import max_bid
from app.services.clock import FakeClock
from tests.conftest import auth_header

API = "/api/v1"


@dataclass
class World:
    """A ready auction: 3 teams with bidders, an auctioneer, a spectator and 4 players."""

    client: TestClient
    auction_id: int
    admin: dict[str, str]
    auctioneer: dict[str, str]
    spectator: dict[str, str]
    bidders: list[dict[str, str]]
    teams: list[int]
    players: list[int]

    @property
    def url(self) -> str:
        return f"{API}/auctions/{self.auction_id}/live"

    @property
    def clock(self) -> FakeClock:
        return self.client.app.state.runtime.clock  # type: ignore[attr-defined]

    def control(self, action: str, **body: object):
        return self.client.post(f"{self.url}/{action}", headers=self.auctioneer, json=body or None)

    def ok(self, action: str, **body: object) -> dict:
        res = self.control(action, **body)
        assert res.status_code == 200, res.text
        return res.json()

    def bid(self, team: int, amount: int):
        return self.client.post(
            f"{self.url}/bids", headers=self.bidders[team], json={"amount": amount}
        )

    def bid_ok(self, team: int, amount: int) -> dict:
        res = self.bid(team, amount)
        assert res.status_code == 200, res.text
        return res.json()

    def state(self) -> dict:
        res = self.client.get(self.url, headers=self.spectator)
        assert res.status_code == 200, res.text
        return res.json()

    def rules(self, **body: object) -> None:
        url = f"{API}/auctions/{self.auction_id}"
        res = self.client.patch(url, headers=self.admin, json=body)
        assert res.status_code == 200, res.text

    def add_player(self, name: str, base: int = 100, tier: str = "B", **extra: object) -> int:
        body = {"name": name, "base_points": base, "tier": tier, **extra}
        url = f"{API}/auctions/{self.auction_id}/players"
        res = self.client.post(url, headers=self.admin, json=body)
        assert res.status_code == 201, res.text
        return res.json()["id"]

    def team(self, index: int) -> dict:
        return next(t for t in self.state()["teams"] if t["id"] == self.teams[index])

    def sell_current(self, team: int, amount: int) -> dict:
        """Start bid, one bid, Going x3 and Sell."""
        self.ok("start-bid")
        self.bid_ok(team, amount)
        for _ in range(3):
            self.ok("going")
        return self.ok("sell")


def make_world(client: TestClient, users, *, start: bool = True, **rules: object) -> World:
    users.create_user("admin", "The Admin", "1234", [Role.ADMIN])
    users.create_user("host", "Host", "2222", [Role.AUCTIONEER])
    users.create_user("watch", "Watcher", "3333", [Role.SPECTATOR])
    bidder_ids = [
        users.create_user(f"bid{i}", f"Bidder {i}", "1111", [Role.BIDDER]).id for i in range(3)
    ]
    admin = auth_header(client, "admin", "1234")
    body = {"name": "Cup", "tier_limits": {"A": 1, "B": 5}}
    auction_id = client.post(f"{API}/auctions", headers=admin, json=body).json()["id"]
    defaults: dict[str, object] = {
        "starting_points": 1000,
        "apply_points_to_all_teams": True,
        "increment": 10,
        "min_players": 0,
        "max_players": 5,
    }
    res = client.patch(f"{API}/auctions/{auction_id}", headers=admin, json=defaults | rules)
    assert res.status_code == 200, res.text
    teams = []
    for i, owner in enumerate(bidder_ids):
        body = {"name": f"Team {i}", "owner_user_id": owner}
        res = client.post(f"{API}/auctions/{auction_id}/teams", headers=admin, json=body)
        assert res.status_code == 201, res.text
        teams.append(res.json()["id"])
    world = World(
        client=client,
        auction_id=auction_id,
        admin=admin,
        auctioneer=auth_header(client, "host", "2222"),
        spectator=auth_header(client, "watch", "3333"),
        bidders=[auth_header(client, f"bid{i}", "1111") for i in range(3)],
        teams=teams,
        players=[],
    )
    world.players = [
        world.add_player("Asha", 100, "A"),
        world.add_player("Bala", 50),
        world.add_player("Chen", 80),
        world.add_player("Dev", 60),
    ]
    if start:
        world.ok("start-auction")
    return world


@pytest.fixture()
def w(client: TestClient, users) -> World:
    return make_world(client, users)


# ---------- Starting the auction ----------


def test_auction_starts_only_when_setup_is_ready(client, users) -> None:
    world = make_world(client, users, start=False)
    world.add_player("Cap", 0, is_captain=True)  # an unassigned captain blocks the start
    res = world.control("start-auction")
    assert res.status_code == 409
    assert "captain" in res.json()["detail"]
    assert world.state()["status"] == "draft"


def test_bids_are_refused_before_the_auction_starts(client, users) -> None:
    world = make_world(client, users, start=False)
    res = world.bid(0, 100)
    assert res.status_code == 409
    assert res.json()["detail"] == "The auction hasn't started yet."


# ---------- Flow of one player ----------


def test_full_flow_show_start_bid_going_sell(w: World) -> None:
    state = w.ok("show-player")
    assert state["status"] == "live"
    assert state["phase"] == "showing"
    assert state["player"]["name"] == "Asha"
    assert state["player"]["status"] == "in_play"
    assert state["next_amount"] == 100

    res = w.bid(0, 100)
    assert res.status_code == 409
    assert res.json()["detail"] == "Bidding for Asha hasn't started yet."

    assert w.ok("start-bid")["phase"] == "bidding"
    state = w.bid_ok(0, 100)  # the first bid is the base points
    assert state["high_bid"] == {"team_id": w.teams[0], "team_name": "Team 0", "amount": 100}
    assert state["next_amount"] == 110
    w.bid_ok(1, 110)
    w.bid_ok(0, 120)

    assert w.ok("going")["phase"] == "going_1"
    assert w.ok("going")["phase"] == "going_2"
    state = w.ok("going")
    assert state["phase"] == "going_3"
    assert state["sold_pending"] is True
    assert w.bid(1, 130).json()["detail"] == "Bidding for Asha has closed."

    state = w.ok("sell")
    assert state["phase"] == "idle"
    assert state["player"] is None
    team = w.team(0)
    assert team["points_left"] == 880
    assert [p["name"] for p in team["players"]] == ["Asha"]
    assert [b["amount"] for b in state["bids"]] == []

    assert w.ok("show-player")["player"]["name"] == "Bala"  # list order


def test_going_needs_a_bid_and_each_step_its_own_click(w: World) -> None:
    w.ok("show-player")
    assert w.control("going").json()["detail"] == "Press Start bid first."
    w.ok("start-bid")
    assert "Nobody has bid yet" in w.control("going").json()["detail"]
    w.bid_ok(0, 100)
    assert w.ok("going")["phase"] == "going_1"
    res = w.control("sell")
    assert res.status_code == 409
    assert res.json()["detail"] == "Go through Going 1, 2 and 3 before selling."


def test_a_bid_during_going_returns_to_open_bidding(w: World) -> None:
    w.ok("show-player")
    w.ok("start-bid")
    w.bid_ok(0, 100)
    w.ok("going")
    assert w.ok("going")["phase"] == "going_2"
    state = w.bid_ok(1, 110)
    assert state["phase"] == "bidding"
    assert w.ok("going")["phase"] == "going_1"  # the countdown starts again


def test_selling_is_never_automatic(w: World) -> None:
    w.ok("show-player")
    w.ok("start-bid")
    w.bid_ok(0, 100)
    for _ in range(3):
        w.ok("going")
    state = w.state()
    assert state["phase"] == "going_3"
    assert state["player"]["status"] == "in_play"
    assert w.team(0)["players"] == []


def test_start_bid_only_once_per_player(w: World) -> None:
    assert w.control("start-bid").status_code == 409  # nobody on stage
    w.ok("show-player")
    w.ok("start-bid")
    assert w.control("start-bid").status_code == 409
    assert w.control("show-player").json()["detail"] == "Finish the player on stage first."


# ---------- Bid amounts ----------


def test_bids_must_be_exactly_the_next_amount(w: World) -> None:
    w.ok("show-player")
    w.ok("start-bid")
    res = w.bid(0, 90)
    assert res.status_code == 409
    assert res.json()["detail"] == "You were outbid. The next bid is 100 points."
    res = w.bid(0, 150)
    assert res.status_code == 400
    assert "Bids go up by 10 points" in res.json()["detail"]
    w.bid_ok(0, 100)
    res = w.bid(1, 100)  # two bidders pressed at the same price: the second is outbid
    assert res.status_code == 409
    assert "outbid" in res.json()["detail"]


def test_a_team_cannot_outbid_itself(w: World) -> None:
    w.ok("show-player")
    w.ok("start-bid")
    w.bid_ok(0, 100)
    res = w.bid(0, 110)
    assert res.status_code == 409
    assert res.json()["detail"] == "You already have the highest bid."


def test_increment_changes_only_between_players(w: World) -> None:
    url = f"{API}/auctions/{w.auction_id}/bidding-settings"
    w.ok("show-player")
    res = w.client.patch(url, headers=w.auctioneer, json={"increment": 25})
    assert res.status_code == 409
    w.ok("start-bid")
    w.bid_ok(0, 100)
    for _ in range(3):
        w.ok("going")
    w.ok("sell")
    res = w.client.patch(url, headers=w.auctioneer, json={"increment": 25})
    assert res.status_code == 200, res.text
    w.ok("show-player")  # Bala, base 50
    w.ok("start-bid")
    w.bid_ok(0, 50)
    assert w.bid_ok(1, 75)["next_amount"] == 100


# ---------- Points and squad limits ----------


def test_a_team_cannot_bid_more_than_its_points(client, users) -> None:
    w = make_world(client, users, increment=500)
    w.ok("show-player")
    w.ok("start-bid")
    w.bid_ok(0, 100)
    w.bid_ok(1, 600)
    res = w.bid(0, 1100)
    assert res.status_code == 409
    assert res.json()["detail"] == "Not enough points: the bid is 1100 and Team 0 has 1000 left."


def test_a_team_keeps_points_for_its_minimum_squad(client, users) -> None:
    # Min squad 3: after Asha, 2 more places; the lowest base still to come is 50 (Bala).
    # Max bid = 1000 - (3 - 0 - 1) x 50 = 900.
    w = make_world(client, users, min_players=3, increment=100)
    w.ok("show-player")
    w.ok("start-bid")
    w.bid_ok(0, 100)
    for team, amount in ((1, 200), (0, 300), (1, 400), (0, 500), (1, 600), (0, 700)):
        w.bid_ok(team, amount)
    w.bid_ok(1, 800)
    w.bid_ok(0, 900)
    res = w.bid(1, 1000)
    assert res.status_code == 409
    assert "at most 900 points" in res.json()["detail"]
    elig = w.client.get(f"{w.url}/my-bid", headers=w.bidders[1]).json()
    assert elig["can_bid"] is False
    assert elig["max_bid"] == 900
    assert elig["points_left"] == 1000


def test_squad_and_tier_limits_block_bids(client, users) -> None:
    w = make_world(client, users, max_players=2, tier_limits={"A": 1, "B": 2})
    w.ok("show-player")
    w.sell_current(0, 100)  # Asha
    w.ok("show-player")
    w.sell_current(0, 50)  # Bala: Team 0 is full (2 players)
    w.ok("show-player")  # Chen
    w.ok("start-bid")
    res = w.bid(0, 80)
    assert res.status_code == 409
    assert res.json()["detail"] == "Team 0 already has the maximum of 2 players."


def test_tier_limit_blocks_a_bid(w: World) -> None:
    w.ok("show-player")
    w.sell_current(0, 100)  # Asha, tier A (limit 1)
    for _ in range(3):  # Bala, Chen, Dev go unsold
        w.ok("show-player")
        w.ok("unsold")
    w.ok("unsold-round")
    assert len(w.state()["unsold_pool"]) == 3
    esha = w.add_player("Esha", 70, "A")  # added late: can be picked in the unsold round
    w.ok("show-player", player_id=esha)
    w.ok("start-bid")
    res = w.bid(0, 70)
    assert res.status_code == 409
    assert res.json()["detail"] == "Team 0 already has 1 tier A players (limit 1)."
    w.bid_ok(1, 70)


# ---------- Eligibility (the Bid button hint) ----------


def test_bid_button_hint_follows_the_rules(w: World) -> None:
    url = f"{w.url}/my-bid"
    elig = w.client.get(url, headers=w.bidders[0]).json()
    assert elig == {
        "team_id": w.teams[0],
        "can_bid": False,
        "reason": "No player is up right now.",
        "next_amount": None,
        "max_bid": None,
        "points_left": 1000,
    }
    w.ok("show-player")
    w.ok("start-bid")
    elig = w.client.get(url, headers=w.bidders[0]).json()
    assert elig["can_bid"] is True
    assert elig["next_amount"] == 100
    w.bid_ok(0, 100)
    elig = w.client.get(url, headers=w.bidders[0]).json()
    assert elig["can_bid"] is False
    assert elig["reason"] == "You already have the highest bid."
    assert w.client.get(url, headers=w.bidders[1]).json()["next_amount"] == 110


# ---------- Undo ----------


def test_undo_last_bid(w: World) -> None:
    w.ok("show-player")
    w.ok("start-bid")
    assert w.control("undo-bid").json()["detail"] == "There are no bids to undo."
    w.bid_ok(0, 100)
    w.bid_ok(1, 110)
    w.ok("going")
    w.ok("going")
    state = w.ok("undo-bid")
    assert state["phase"] == "bidding"
    assert state["high_bid"]["team_id"] == w.teams[0]
    assert state["next_amount"] == 110
    w.bid_ok(2, 110)  # bidding is open again


# ---------- Unsold players ----------


def test_unsold_round(w: World) -> None:
    w.ok("show-player")
    w.ok("start-bid")
    w.bid_ok(0, 100)
    res = w.control("unsold")
    assert res.status_code == 409
    assert "has bids" in res.json()["detail"]
    w.ok("undo-bid")
    state = w.ok("unsold")
    assert state["phase"] == "idle"
    assert [p["name"] for p in state["unsold_pool"]] == ["Asha"]
    assert state["can_open_unsold_round"] is False

    res = w.control("unsold-round")
    assert res.status_code == 409
    assert "haven't been up yet" in res.json()["detail"]
    res = w.control("show-player", player_id=w.players[0])
    assert res.status_code == 400  # first round goes in list order

    w.ok("show-player")
    w.ok("unsold")  # Bala, straight from showing
    w.ok("show-player")
    w.sell_current(1, 80)  # Chen
    w.ok("show-player")
    w.ok("unsold")  # Dev
    state = w.state()
    assert state["players_left"] == 0
    assert state["can_open_unsold_round"] is True
    assert w.control("show-player").json()["detail"] == (
        "Every player has been up once. Open the unsold round."
    )

    assert w.ok("unsold-round")["round"] == "unsold"
    assert w.control("show-player").json()["detail"] == "Pick which unsold player comes back."
    chen = w.players[2]
    assert w.control("show-player", player_id=chen).status_code == 409  # sold, not unsold
    state = w.ok("show-player", player_id=w.players[3])  # the auctioneer picks Dev
    assert state["player"]["name"] == "Dev"
    assert state["next_amount"] == 60  # same base points
    w.ok("start-bid")
    w.bid_ok(2, 60)
    for _ in range(3):
        w.ok("going")
    w.ok("sell")
    w.ok("show-player", player_id=w.players[1])  # Bala can go unsold again
    w.ok("unsold")
    assert sorted(p["name"] for p in w.state()["unsold_pool"]) == ["Asha", "Bala"]


# ---------- Pause and end ----------


def test_pause_blocks_bids_and_controls(w: World) -> None:
    w.ok("show-player")
    w.ok("start-bid")
    assert w.ok("pause")["status"] == "paused"
    assert w.bid(0, 100).json()["detail"] == "The auction is paused."
    assert w.control("going").json()["detail"] == "The auction is paused. Resume it first."
    assert w.ok("resume")["status"] == "live"
    w.bid_ok(0, 100)


def test_end_auction(w: World) -> None:
    w.ok("show-player")
    res = w.control("end-auction")
    assert res.status_code == 409
    w.ok("unsold")
    assert w.ok("end-auction")["status"] == "completed"
    assert w.control("show-player").json()["detail"] == "The auction has ended."
    assert w.bid(0, 50).json()["detail"] == "The auction has ended."


def test_player_on_stage_cannot_be_edited(w: World) -> None:
    w.ok("show-player")
    url = f"{API}/auctions/{w.auction_id}/players/{w.players[0]}"
    res = w.client.patch(url, headers=w.admin, json={"base_points": 5})
    assert res.status_code == 409
    url = f"{API}/auctions/{w.auction_id}/players/{w.players[1]}"
    assert w.client.patch(url, headers=w.admin, json={"base_points": 5}).status_code == 200


# ---------- Timer ----------


def test_timer_runs_out_and_waits_for_sell(client, users) -> None:
    w = make_world(client, users, timer_enabled=True, timer_seconds=30)
    w.ok("show-player")
    state = w.ok("start-bid")
    assert state["timer"]["active"] is True
    assert state["timer"]["running"] is True
    assert state["timer"]["remaining_ms"] == 30_000
    w.bid_ok(0, 100)
    w.clock.advance(10)
    assert w.state()["timer"]["remaining_ms"] == 20_000  # late bids add no time by default
    w.clock.advance(20)
    state = w.state()
    assert state["phase"] == "closed"
    assert state["sold_pending"] is True
    assert state["timer"]["remaining_ms"] == 0
    assert w.bid(1, 110).json()["detail"] == "Bidding for Asha has closed."
    assert w.team(0)["players"] == []  # still not sold
    w.ok("sell")
    assert w.team(0)["points_left"] == 900


def test_timer_runs_out_with_no_bids(client, users) -> None:
    w = make_world(client, users, timer_enabled=True, timer_seconds=10)
    w.ok("show-player")
    w.ok("start-bid")
    w.clock.advance(11)
    assert (
        w.control("sell").json()["detail"] == "Nobody bid on this player. Mark them unsold instead."
    )
    assert w.ok("unsold")["phase"] == "idle"


def test_late_bid_resets_the_clock(client, users) -> None:
    w = make_world(client, users, timer_enabled=True, timer_seconds=30, late_bid_reset_seconds=10)
    w.ok("show-player")
    w.ok("start-bid")
    w.clock.advance(15)
    assert w.bid_ok(0, 100)["timer"]["remaining_ms"] == 15_000  # not in the last 10 s
    w.clock.advance(12)
    assert w.bid_ok(1, 110)["timer"]["remaining_ms"] == 10_000  # reset to 10 s
    w.clock.advance(9)
    assert w.state()["phase"] == "bidding"
    w.clock.advance(1)
    assert w.state()["phase"] == "closed"


def test_going_and_pause_freeze_the_clock(client, users) -> None:
    w = make_world(client, users, timer_enabled=True, timer_seconds=30)
    w.ok("show-player")
    w.ok("start-bid")
    w.bid_ok(0, 100)
    w.clock.advance(5)
    state = w.ok("going")
    assert state["timer"] | {"server_time_ms": 0} == {
        "active": True,
        "running": False,
        "remaining_ms": 25_000,
        "ends_at_ms": None,
        "server_time_ms": 0,
    }
    w.clock.advance(100)
    state = w.bid_ok(1, 110)  # back to bidding, the clock runs on from 25 s
    assert state["phase"] == "bidding"
    assert state["timer"]["remaining_ms"] == 25_000
    w.clock.advance(5)
    w.ok("pause")
    w.clock.advance(500)
    state = w.ok("resume")
    assert state["timer"]["remaining_ms"] == 20_000
    assert state["timer"]["running"] is True


def test_timer_off_means_manual_bidding(w: World) -> None:
    w.ok("show-player")
    state = w.ok("start-bid")
    assert state["timer"]["active"] is False
    w.clock.advance(3600)
    assert w.state()["phase"] == "bidding"


def test_undo_after_time_is_up_keeps_bidding_closed(client, users) -> None:
    w = make_world(client, users, timer_enabled=True, timer_seconds=10)
    w.ok("show-player")
    w.ok("start-bid")
    w.bid_ok(0, 100)
    w.bid_ok(1, 110)
    w.clock.advance(10)
    state = w.ok("undo-bid")
    assert state["phase"] == "closed"
    assert state["high_bid"]["team_id"] == w.teams[0]
    w.ok("sell")
    assert w.team(0)["points_left"] == 900


# ---------- Roles ----------


def test_roles(w: World) -> None:
    res = w.client.post(f"{w.url}/show-player", headers=w.bidders[0], json={})
    assert res.status_code == 403
    res = w.client.post(f"{w.url}/show-player", headers=w.spectator, json={})
    assert res.status_code == 403
    res = w.client.post(f"{w.url}/show-player", headers=w.admin, json={})
    assert res.status_code == 200  # the admin can do everything the auctioneer can
    w.ok("start-bid")
    res = w.client.post(f"{w.url}/bids", headers=w.auctioneer, json={"amount": 100})
    assert res.status_code == 403
    res = w.client.post(f"{w.url}/bids", headers=w.admin, json={"amount": 100})
    assert res.status_code == 403
    assert w.client.get(w.url).status_code == 401


def test_bidder_without_a_team_cannot_bid(w: World, users) -> None:
    users.create_user("loner", "Loner", "4444", [Role.BIDDER])
    headers = auth_header(w.client, "loner", "4444")
    w.ok("show-player")
    w.ok("start-bid")
    res = w.client.post(f"{w.url}/bids", headers=headers, json={"amount": 100})
    assert res.status_code == 403
    assert res.json()["detail"] == "You don't have a team in this auction."


def test_state_survives_in_the_database(w: World, db: Session) -> None:
    w.ok("show-player")
    w.ok("start-bid")
    w.bid_ok(0, 100)
    auction = db.get(Auction, w.auction_id)
    assert auction is not None
    db.expire_all()
    assert auction.phase == "bidding"
    assert auction.current_lot_id == w.players[0]


# ---------- The max-bid formula ----------


@pytest.mark.parametrize(
    ("left", "squad", "minimum", "lowest", "expected"),
    [
        (1000, 0, 0, 50, 1000),  # no minimum squad
        (1000, 0, 1, 50, 1000),  # this player is the last one needed
        (1000, 0, 3, 50, 900),  # keep 2 x 50 for the others
        (1000, 4, 3, 50, 1000),  # minimum already reached
        (100, 0, 5, 0, 100),  # no players left to reserve for
    ],
)
def test_max_bid(left: int, squad: int, minimum: int, lowest: int, expected: int) -> None:
    assert max_bid(left, squad, minimum, lowest) == expected

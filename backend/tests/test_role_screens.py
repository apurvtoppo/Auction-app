"""Backend support for the four role screens (build step 6): lobby, live settings, renames."""

import pytest

from tests.test_bidding import API, World, make_world
from tests.test_realtime import socket, until


@pytest.fixture()
def w(client, users) -> World:
    return make_world(client, users)


def settings(w: World, headers: dict[str, str], **body: object):
    return w.client.patch(
        f"{API}/auctions/{w.auction_id}/bidding-settings", headers=headers, json=body
    )


# ---------- Lobby ----------


@pytest.mark.parametrize("who", ["auctioneer", "spectator", "bidder"])
def test_every_role_can_list_auctions_in_the_lobby(w: World, who: str) -> None:
    headers = w.bidders[0] if who == "bidder" else getattr(w, who)
    res = w.client.get(f"{API}/lobby/auctions", headers=headers)
    assert res.status_code == 200, res.text
    assert res.json() == [{"id": w.auction_id, "name": "Cup", "status": "live"}]


def test_lobby_needs_a_login(w: World) -> None:
    assert w.client.get(f"{API}/lobby/auctions").status_code == 401


def test_lobby_hides_rules_and_teams(w: World) -> None:
    (row,) = w.client.get(f"{API}/lobby/auctions", headers=w.spectator).json()
    assert set(row) == {"id", "name", "status"}


# ---------- Auctioneer settings reach every screen ----------


def test_increment_change_is_broadcast(w: World) -> None:
    with socket(w, w.spectator) as watcher:
        res = settings(w, w.auctioneer, increment=25)
        assert res.status_code == 200, res.text
        event = until(watcher, "settings_changed")
    assert event["state"]["increment"] == 25


def test_timer_change_is_broadcast(w: World) -> None:
    with socket(w, w.bidders[0]) as bidder:
        assert settings(w, w.auctioneer, timer_seconds=30).status_code == 200
        state = until(bidder, "settings_changed")["state"]
    assert state["timer_enabled"] is True  # every player is on the clock
    assert state["timer_seconds"] == 30


def test_timer_cannot_change_while_a_player_is_up(w: World) -> None:
    w.ok("show-player")
    res = settings(w, w.auctioneer, timer_seconds=45)
    assert res.status_code == 409
    assert res.json()["detail"] == "The timer can be changed between players, not during one."


def test_timer_switch_and_late_bid_reset_are_gone(w: World) -> None:
    for body in ({"timer_enabled": False}, {"late_bid_reset_seconds": 5}):
        assert settings(w, w.auctioneer, **body).status_code == 422


def test_spectators_and_bidders_cannot_change_settings(w: World) -> None:
    assert settings(w, w.spectator, increment=5).status_code == 403
    assert settings(w, w.bidders[0], increment=5).status_code == 403


# ---------- Team names ----------


def test_bidder_rename_is_broadcast(w: World) -> None:
    with socket(w, w.spectator) as watcher:
        res = w.client.patch(
            f"{API}/me/teams/{w.teams[0]}", headers=w.bidders[0], json={"name": "Rockets"}
        )
        assert res.status_code == 200, res.text
        state = until(watcher, "team_updated")["state"]
    names = {t["id"]: t["name"] for t in state["teams"]}
    assert names[w.teams[0]] == "Rockets"


def test_bidder_cannot_rename_another_team(w: World) -> None:
    res = w.client.patch(f"{API}/me/teams/{w.teams[1]}", headers=w.bidders[0], json={"name": "X"})
    assert res.status_code == 404


def test_admin_team_edit_is_broadcast(w: World) -> None:
    with socket(w, w.auctioneer) as host:
        url = f"{API}/auctions/{w.auction_id}/teams/{w.teams[2]}"
        assert w.client.patch(url, headers=w.admin, json={"colour": "#ff0000"}).status_code == 200
        state = until(host, "team_updated")["state"]
    colours = {t["id"]: t["colour"] for t in state["teams"]}
    assert colours[w.teams[2]] == "#ff0000"


# ---------- Squads show the price paid ----------


def test_live_state_lists_each_team_squad_with_prices(w: World) -> None:
    w.ok("show-player")
    w.sell_current(1, 100)
    team = w.team(1)
    assert [(p["name"], p["points"]) for p in team["players"]] == [("Asha", 100)]
    assert team["points_left"] == 1000 - 100


def test_live_state_carries_squad_limits(w: World) -> None:
    state = w.state()
    assert (state["min_players"], state["max_players"]) == (0, 5)
    assert state["tier_limits"] == {"A": 1, "B": 5}
    assert state["late_bid_reset_seconds"] is None


# ---------- Bidder PC screen: formation, upcoming players, rivals ----------


def test_bidder_sets_own_formation(w: World) -> None:
    url = f"{API}/me/teams/{w.teams[0]}/formation"
    mine = w.state()["teams"][0]
    # This world has no minimum and a maximum of 5, so the pitch is 5 a side with no bench.
    assert (mine["side_size"], mine["substitutes"]) == (5, 0)
    assert mine["formation"] == "2-1-1" and mine["formation_options"][0] == "2-1-1"
    res = w.client.put(url, headers=w.bidders[0], json={"formation": "1-2-1"})
    assert res.status_code == 200, res.text
    assert next(t for t in w.state()["teams"] if t["id"] == w.teams[0])["formation"] == "1-2-1"
    bad = w.client.put(url, headers=w.bidders[0], json={"formation": "4-4-2"})  # an 11-a-side shape
    assert bad.status_code == 400
    assert "Pick one of these formations" in bad.json()["detail"]
    other = w.client.put(url, headers=w.bidders[1], json={"formation": "2-2"})
    assert other.status_code == 404  # not their team
    assert w.client.put(url, headers=w.spectator, json={"formation": "2-2"}).status_code == 403


def test_live_state_lists_upcoming_players_and_positions(w: World) -> None:
    w.add_player("Gina", 40, "B", category="Goalkeeper")
    state = w.state()
    assert [p["name"] for p in state["upcoming"]] == ["Asha", "Bala", "Chen", "Dev", "Gina"]
    assert state["to_come_by_position"] == {"GK": 1}
    assert state["lowest_base_to_come"] == 40
    w.ok("show-player")
    assert [p["name"] for p in w.state()["upcoming"]][0] == "Bala"  # Asha is on stage


def test_rivals_show_who_can_bid(w: World) -> None:
    assert w.state()["rivals"] == []  # nobody on stage
    w.ok("show-player")
    w.ok("start-bid")
    w.bid_ok(0, 100)
    rivals = {r["team_id"]: r for r in w.state()["rivals"]}
    assert rivals[w.teams[0]]["can_bid"] is False  # already the highest bidder
    assert rivals[w.teams[1]] == {
        "team_id": w.teams[1],
        "can_bid": True,
        "max_bid": 1000,
        "reason": None,
    }

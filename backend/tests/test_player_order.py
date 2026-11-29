"""Player order: group by tier or category, group order, entry or random order inside."""

from types import SimpleNamespace

from app.services.player_order import flat_order, group_names
from tests.test_bidding import API, make_world


def lot(id_: int, tier: str = "", category: str = "", position: int | None = None):
    return SimpleNamespace(
        id=id_, tier=tier, category=category, position=position if position else id_
    )


LOTS = [
    lot(1, "B", "Bat"),
    lot(2, "A", "Bowl"),
    lot(3, "C", "Bat"),
    lot(4, "A", "Bat"),
    lot(5, "", "Bowl"),
    lot(6, "b", "Keep"),
]


def ids(lots) -> list[int]:
    return [x.id for x in lots]


def test_no_grouping_keeps_entry_order() -> None:
    assert ids(flat_order(LOTS, "none", [], "entry", 0)) == [1, 2, 3, 4, 5, 6]


def test_tier_groups_follow_chosen_order_then_rest_then_blank() -> None:
    assert group_names(LOTS, "tier", ["a", "Z"]) == ["A", "B", "C", ""]
    assert ids(flat_order(LOTS, "tier", ["A"], "entry", 0)) == [2, 4, 1, 6, 3, 5]
    assert ids(flat_order(LOTS, "category", ["Keep", "Bowl"], "entry", 0)) == [6, 2, 5, 1, 3, 4]


def test_random_inside_groups_is_stable_and_stays_in_group() -> None:
    first = ids(flat_order(LOTS, "tier", ["C", "A", "B"], "random", 42))
    assert first == ids(flat_order(LOTS, "tier", ["C", "A", "B"], "random", 42))
    assert first[0] == 3 and set(first[1:3]) == {2, 4} and set(first[3:5]) == {1, 6}
    assert first[5] == 5
    # removing one player doesn't reshuffle the others
    without = ids(flat_order([x for x in LOTS if x.id != 2], "tier", ["C", "A", "B"], "random", 42))
    assert without == [i for i in first if i != 2]


def test_random_seeds_give_different_orders() -> None:
    many = [lot(i) for i in range(1, 30)]
    orders = {tuple(ids(flat_order(many, "none", [], "random", s))) for s in (1, 2, 3)}
    assert len(orders) == 3


def test_auctioneer_sets_order_and_show_next_follows_it(client, users) -> None:
    w = make_world(client, users, start=False)  # players: Asha(A), Bala, Chen, Dev (B)
    url = f"{API}/auctions/{w.auction_id}/player-order"
    res = client.patch(url, headers=w.auctioneer, json={"group_by": "tier", "groups": ["B", "A"]})
    assert res.status_code == 200, res.text
    body = res.json()
    assert [g["name"] for g in body["upcoming"]] == ["B", "A"]
    assert [p["name"] for p in body["upcoming"][0]["players"]] == ["Bala", "Chen", "Dev"]
    w.ok("start-auction")
    assert w.ok("show-player")["player"]["name"] == "Bala"
    w.ok("start-bid")
    w.bid_ok(0, 50)
    for _ in range(3):
        w.ok("going")
    w.ok("sell")
    after = client.get(url, headers=w.admin).json()
    assert after["done_count"] == 1
    assert [p["name"] for p in after["upcoming"][0]["players"]] == ["Chen", "Dev"]


def test_random_order_matches_preview(client, users) -> None:
    w = make_world(client, users, start=False)
    for name in "EFGHIJ":
        w.add_player(name, 10)
    url = f"{API}/auctions/{w.auction_id}/player-order"
    preview = client.patch(url, headers=w.admin, json={"within": "random"}).json()
    names = [p["name"] for p in preview["upcoming"][0]["players"]]
    again = client.patch(url, headers=w.admin, json={"reshuffle": True}).json()
    reshuffled = [p["name"] for p in again["upcoming"][0]["players"]]
    assert sorted(names) == sorted(reshuffled)
    w.ok("start-auction")
    assert w.ok("show-player")["player"]["name"] == reshuffled[0]


def test_bidders_cannot_change_order_and_bad_input_is_refused(client, users) -> None:
    w = make_world(client, users, start=False)
    url = f"{API}/auctions/{w.auction_id}/player-order"
    assert client.patch(url, headers=w.bidders[0], json={"within": "random"}).status_code == 403
    assert client.get(url, headers=w.spectator).status_code == 403
    assert client.patch(url, headers=w.admin, json={"group_by": "colour"}).status_code == 422
    dup = client.patch(url, headers=w.admin, json={"group_by": "tier", "groups": ["A", "a"]})
    assert dup.status_code == 400

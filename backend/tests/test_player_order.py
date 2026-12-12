"""Player order: group by tier or category, group order, entry or random order inside."""

from types import SimpleNamespace

from app.services.player_order import Block, flat_order, group_names, plan_order
from tests.test_bidding import API, make_world


def lot(id_: int, tier: str = "", category: str = "", position: int | None = None):
    return SimpleNamespace(
        id=id_, tier=tier, category=category, position=position if position else id_
    )


def plan_ids(lots, blocks, seed: int = 7) -> list[int]:
    return [e.lot.id for e in plan_order(lots, blocks, "none", [], "entry", seed)]


LOTS = [
    lot(1, "B", "Forward"),
    lot(2, "A", "Defender"),
    lot(3, "C", "Forward"),
    lot(4, "A", "Forward"),
    lot(5, "", "Defender"),
    lot(6, "b", "Goalkeeper"),
]


def ids(lots) -> list[int]:
    return [x.id for x in lots]


def test_no_grouping_keeps_entry_order() -> None:
    assert ids(flat_order(LOTS, "none", [], "entry", 0)) == [1, 2, 3, 4, 5, 6]


def test_tier_groups_follow_chosen_order_then_rest_then_blank() -> None:
    assert group_names(LOTS, "tier", ["a", "Z"]) == ["A", "B", "C", ""]
    assert ids(flat_order(LOTS, "tier", ["A"], "entry", 0)) == [2, 4, 1, 6, 3, 5]
    assert ids(flat_order(LOTS, "category", ["Goalkeeper", "Defender"], "entry", 0)) == [
        6,
        2,
        5,
        1,
        3,
        4,
    ]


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


# ----- Tier blocks (SPEC 4.8, v1.8) -----

# 50 players: 15 in tier A (ids 1-15), 15 in B (16-30), 20 in C (31-50)
FIFTY = (
    [lot(i, "A", "Forward") for i in range(1, 16)]
    + [lot(i, "B", "Midfielder") for i in range(16, 31)]
    + [lot(i, "C", "Defender") for i in range(31, 51)]
)


def test_blocks_run_first_in_order_with_their_counts() -> None:
    order = plan_ids(FIFTY, [Block("B", 5, "random"), Block("a", 10, "random")])
    assert len(order) == 50 and len(set(order)) == 50
    assert all(16 <= i <= 30 for i in order[:5])
    assert all(1 <= i <= 15 for i in order[5:15])
    # the rest follow in entry order
    rest = [i for i in range(1, 51) if i not in order[:15]]
    assert order[15:] == rest


def test_same_tier_twice_never_repeats_a_player_and_short_tier_gives_what_it_has() -> None:
    order = plan_ids(
        FIFTY, [Block("A", 10, "random"), Block("B", 3, "random"), Block("A", 9, "random")]
    )
    first_a, second_a = order[:10], order[13:18]
    assert not set(first_a) & set(second_a)
    assert sorted(first_a + second_a) == list(range(1, 16))  # only 5 A players were left
    assert all(16 <= i <= 30 for i in order[18:30])  # then the rest, in entry order


def test_hand_picked_block_keeps_the_picked_order_and_random_blocks_skip_them() -> None:
    order = plan_ids(FIFTY, [Block("A", 14, "random"), Block("A", 2, "manual", (9, 3))])
    # only 13 A players are free to draw, so the random block gets 13
    assert order[13:15] == [9, 3]
    assert all(1 <= i <= 15 for i in order[:13]) and not {3, 9} & set(order[:13])


def test_random_blocks_are_stable_for_a_seed() -> None:
    blocks = [Block("C", 6, "random")]
    assert plan_ids(FIFTY, blocks, 5) == plan_ids(FIFTY, blocks, 5)
    assert plan_ids(FIFTY, blocks, 5)[:6] != plan_ids(FIFTY, blocks, 6)[:6]


def test_blocks_and_total_through_the_api(client, users) -> None:
    w = make_world(client, users, start=False)  # Asha (A); Bala, Chen, Dev (B)
    w.add_player("Eli", 10, tier="A")
    w.add_player("Faro", 10, tier="A")
    url = f"{API}/auctions/{w.auction_id}/player-order"
    ids = {
        p["name"]: p["id"]
        for p in client.get(f"{API}/auctions/{w.auction_id}/players", headers=w.admin).json()
    }
    body = {
        "blocks": [
            {"tier": "b", "count": 2, "pick": "random"},
            {"tier": "A", "pick": "manual", "player_ids": [ids["Faro"], ids["Asha"]]},
        ],
        "total": 5,
    }
    res = client.patch(url, headers=w.auctioneer, json=body)
    assert res.status_code == 200, res.text
    out = res.json()
    assert [(b["tier"], b["count"], b["found"]) for b in out["blocks"]] == [
        ("B", 2, 2),
        ("A", 2, 2),
    ]
    assert [(g["block"], g["name"]) for g in out["upcoming"]][:2] == [(1, "B"), (2, "A")]
    assert [p["name"] for p in out["upcoming"][1]["players"]] == ["Faro", "Asha"]
    flat = [p["name"] for g in out["upcoming"] for p in g["players"]]
    assert len(flat) == 5 and len(out["left_out"]) == 1
    # the player list for every role shows the same order, the left-out player last
    listed = client.get(f"{API}/lobby/auctions/{w.auction_id}/players", headers=w.spectator).json()
    players = listed["players"]
    assert [p["name"] for p in players[:5]] == flat
    assert [p["order_no"] for p in players[:5]] == [1, 2, 3, 4, 5]
    assert players[5]["left_out"] and players[5]["order_no"] is None
    # the auction follows it and stops after 5 players
    w.ok("start-auction")
    for name in flat:
        assert w.ok("show-player")["player"]["name"] == name
        w.ok("start-bid")
        w.ok("unsold")
    assert w.control("show-player").status_code == 409
    # clearing the total brings the left-out player back
    out = client.patch(url, headers=w.admin, json={"total": None}).json()
    assert out["total"] is None and out["left_out"] == []
    assert out["done_count"] == 5


def test_bad_blocks_are_refused(client, users) -> None:
    w = make_world(client, users, start=False)
    url = f"{API}/auctions/{w.auction_id}/player-order"
    ids = {
        p["name"]: p["id"]
        for p in client.get(f"{API}/auctions/{w.auction_id}/players", headers=w.admin).json()
    }
    bad = [
        {"blocks": [{"tier": "Z", "count": 2}]},
        {"blocks": [{"tier": "A", "pick": "manual", "player_ids": [ids["Bala"]]}]},
        {"blocks": [{"tier": "B", "pick": "manual", "player_ids": []}]},
        {
            "blocks": [
                {"tier": "B", "pick": "manual", "player_ids": [ids["Bala"]]},
                {"tier": "B", "pick": "manual", "player_ids": [ids["Bala"]]},
            ]
        },
        {"total": 0},
    ]
    for body in bad:
        assert client.patch(url, headers=w.admin, json=body).status_code == 400, body
    assert client.patch(url, headers=w.bidders[0], json={"total": 2}).status_code == 403

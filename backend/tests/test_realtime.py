"""Realtime layer (build step 5): the auction WebSocket, its rooms, roles and the chat."""

import asyncio
from collections.abc import Iterator
from contextlib import contextmanager
from typing import Any

import pytest
from starlette.testclient import WebSocketTestSession
from starlette.websockets import WebSocketDisconnect

from app.models.user import Role
from app.realtime.events import AuctionEvent, CommandType, ControlAction, EventBus, EventType
from app.realtime.manager import CLOSE_SENTINEL, RoomManager, Viewer
from app.schemas.realtime import Command
from tests.test_bidding import API, World, make_world

Message = dict[str, Any]


@pytest.fixture()
def w(client, users) -> World:
    return make_world(client, users)


def token(headers: dict[str, str]) -> str:
    return headers["Authorization"].removeprefix("Bearer ")


@contextmanager
def socket(world: World, headers: dict[str, str]) -> Iterator[WebSocketTestSession]:
    """An authenticated socket whose first message (state_sync) has been read."""
    with world.client.websocket_connect(f"{API}/auctions/{world.auction_id}/ws") as ws:
        ws.send_json({"type": "auth", "token": token(headers)})
        sync = ws.receive_json()
        assert sync["type"] == "state_sync", sync
        ws.sync = sync  # type: ignore[attr-defined]
        yield ws


def until(ws: WebSocketTestSession, message_type: str, limit: int = 20) -> Message:
    """Read messages until one of `message_type` arrives."""
    seen = []
    for _ in range(limit):
        message = ws.receive_json()
        if message["type"] == message_type:
            return message
        seen.append(message["type"])
    raise AssertionError(f"No {message_type} in {seen}")


def command(ws: WebSocketTestSession, body: Message) -> Message:
    """Send a command with a ref and return its ack or error."""
    ref = f"r{id(body)}"
    ws.send_json({**body, "ref": ref})
    for _ in range(20):
        message = ws.receive_json()
        if message["type"] in ("ack", "error", "pong", "state_sync") and message.get("ref") in (
            ref,
            None,
        ):
            if message["type"] in ("ack", "error", "pong"):
                assert message["ref"] == ref
            return message
    raise AssertionError("no reply")


# ---------- Handshake ----------


def test_socket_needs_a_valid_token(w: World) -> None:
    with w.client.websocket_connect(f"{API}/auctions/{w.auction_id}/ws") as ws:
        ws.send_json({"type": "auth", "token": "not-a-jwt"})
        with pytest.raises(WebSocketDisconnect) as exc:
            ws.receive_json()
    assert exc.value.code == 4401


def test_first_message_must_be_auth(w: World) -> None:
    with w.client.websocket_connect(f"{API}/auctions/{w.auction_id}/ws") as ws:
        ws.send_json({"type": "ping"})
        with pytest.raises(WebSocketDisconnect) as exc:
            ws.receive_json()
    assert exc.value.code == 4401


def test_unknown_auction_closes_with_not_found(w: World) -> None:
    with w.client.websocket_connect(f"{API}/auctions/999/ws") as ws:
        ws.send_json({"type": "auth", "token": token(w.spectator)})
        with pytest.raises(WebSocketDisconnect) as exc:
            ws.receive_json()
    assert exc.value.code == 4404


def test_connect_sends_full_state_sync(w: World) -> None:
    w.ok("show-player")
    with socket(w, w.spectator) as ws:
        sync = ws.sync  # type: ignore[attr-defined]
    assert sync["auction_id"] == w.auction_id
    assert sync["state"]["phase"] == "showing"
    assert sync["state"]["player"]["name"] == "Asha"
    assert len(sync["state"]["teams"]) == 3
    assert sync["data"]["chat"] == {"messages": [], "muted_user_ids": []}
    assert sync["data"]["you"]["roles"] == ["spectator"]
    assert sync["data"]["you"]["muted"] is False


def test_reconnect_restores_current_state_and_recent_chat(w: World) -> None:
    with socket(w, w.spectator) as ws:
        assert command(ws, {"type": "chat_send", "text": "Hello all"})["type"] == "ack"
    w.ok("show-player")
    w.ok("start-bid")
    w.bid_ok(0, 100)
    with socket(w, w.spectator) as ws:
        sync = ws.sync  # type: ignore[attr-defined]
    assert sync["state"]["phase"] == "bidding"
    assert sync["state"]["high_bid"]["amount"] == 100
    assert [m["text"] for m in sync["data"]["chat"]["messages"]] == ["Hello all"]


def test_resync_command_sends_a_fresh_state_sync(w: World) -> None:
    with socket(w, w.spectator) as ws:
        w.ok("show-player")
        until(ws, "lot_shown")
        ws.send_json({"type": "resync"})
        sync = until(ws, "state_sync")
    assert sync["state"]["phase"] == "showing"


def test_ping_gets_pong(w: World) -> None:
    with socket(w, w.spectator) as ws:
        assert command(ws, {"type": "ping"})["type"] == "pong"


def test_bad_commands_get_an_error_and_the_socket_stays_open(w: World) -> None:
    with socket(w, w.spectator) as ws:
        ws.send_text("not json")
        assert ws.receive_json() == {
            "type": "error",
            "ref": None,
            "status": 422,
            "detail": "That message wasn't understood.",
        }
        reply = command(ws, {"type": "action", "action": "drop_tables"})
        assert reply["status"] == 422
        assert command(ws, {"type": "ping"})["type"] == "pong"


def test_oversized_message_closes_the_socket(w: World) -> None:
    with socket(w, w.spectator) as ws:
        ws.send_text("x" * 9000)
        with pytest.raises(WebSocketDisconnect) as exc:
            ws.receive_json()
    assert exc.value.code == 1009


# ---------- Rooms: every screen sees every change ----------


def test_every_screen_in_the_room_sees_rest_actions(w: World) -> None:
    with socket(w, w.spectator) as watcher, socket(w, w.auctioneer) as host:
        w.ok("show-player")
        w.ok("start-bid")
        w.bid_ok(1, 100)
        for ws in (watcher, host):
            assert until(ws, "lot_shown")["state"]["phase"] == "showing"
            assert until(ws, "lot_started")["state"]["phase"] == "bidding"
            placed = until(ws, "bid_placed")
            assert placed["state"]["high_bid"] == {
                "team_id": w.teams[1],
                "team_name": "Team 1",
                "amount": 100,
            }


def test_rooms_are_per_auction(w: World, users) -> None:
    other = w.client.post(f"{API}/auctions", headers=w.admin, json={"name": "Other"}).json()["id"]
    with w.client.websocket_connect(f"{API}/auctions/{other}/ws") as ws:
        ws.send_json({"type": "auth", "token": token(w.spectator)})
        assert ws.receive_json()["type"] == "state_sync"
        w.ok("show-player")  # in the first auction
        assert command(ws, {"type": "ping"})["type"] == "pong"  # no lot_shown came first


# ---------- Commands and roles ----------


def test_auctioneer_runs_the_flow_over_the_socket(w: World) -> None:
    with socket(w, w.auctioneer) as host, socket(w, w.spectator) as watcher:
        for action in ("show_player", "start_bid"):
            assert command(host, {"type": "action", "action": action})["type"] == "ack"
        assert until(watcher, "lot_started")["state"]["phase"] == "bidding"
    assert w.state()["phase"] == "bidding"


def test_bidder_bids_over_the_socket_and_gets_eligibility(w: World) -> None:
    w.ok("show-player")
    w.ok("start-bid")
    with socket(w, w.bidders[0]) as bidder, socket(w, w.spectator) as watcher:
        first = until(bidder, "bid_eligibility")  # after the state_sync
        assert first["data"]["can_bid"] is True
        assert first["data"]["next_amount"] == 100
        bidder.send_json({"type": "bid", "amount": 100, "ref": "b1"})
        seen = [bidder.receive_json() for _ in range(3)]
        assert [m["type"] for m in seen] == ["bid_placed", "ack", "bid_eligibility"]
        assert seen[2]["data"]["can_bid"] is False
        assert seen[2]["data"]["reason"] == "You already have the highest bid."
        assert until(watcher, "bid_placed")["state"]["high_bid"]["amount"] == 100


def test_outbid_bidder_gets_the_server_reason(w: World) -> None:
    w.ok("show-player")
    w.ok("start-bid")
    w.bid_ok(1, 100)
    with socket(w, w.bidders[0]) as bidder:
        reply = command(bidder, {"type": "bid", "amount": 100})
    assert reply["type"] == "error"
    assert reply["status"] == 409
    assert reply["detail"] == "You were outbid. The next bid is 110 points."


@pytest.mark.parametrize(
    ("who", "body"),
    [
        ("spectator", {"type": "action", "action": "show_player"}),
        ("bidder", {"type": "action", "action": "show_player"}),
        ("spectator", {"type": "bid", "amount": 100}),
        ("auctioneer", {"type": "bid", "amount": 100}),
        ("auctioneer", {"type": "chat_delete", "message_id": 1}),
        ("bidder", {"type": "chat_mute", "user_id": 1}),
    ],
)
def test_roles_are_checked_for_every_command(w: World, who: str, body: Message) -> None:
    headers = {"spectator": w.spectator, "bidder": w.bidders[0], "auctioneer": w.auctioneer}[who]
    with socket(w, headers) as ws:
        reply = command(ws, body)
    assert reply == {
        "type": "error",
        "ref": reply["ref"],
        "status": 403,
        "detail": "You don't have permission to do that.",
    }
    assert w.state()["phase"] == "idle"


def test_admin_can_control_too(w: World) -> None:
    with socket(w, w.admin) as admin:
        assert command(admin, {"type": "action", "action": "show_player"})["type"] == "ack"
    assert w.state()["phase"] == "showing"


def test_service_errors_come_back_as_error_replies(w: World) -> None:
    with socket(w, w.auctioneer) as host:
        reply = command(host, {"type": "action", "action": "going"})
    assert reply["type"] == "error"
    assert reply["status"] == 409


def test_role_changes_apply_to_an_open_socket(w: World, users, db) -> None:
    with socket(w, w.spectator) as ws:
        watcher = users.users.get_by_username("watch")
        users.set_roles(watcher.id, [Role.ADMIN])
        assert command(ws, {"type": "action", "action": "show_player"})["type"] == "ack"


# ---------- Chat ----------


def test_everyone_sees_chat_and_admin_can_delete(w: World) -> None:
    with socket(w, w.spectator) as watcher, socket(w, w.admin) as admin:
        assert command(watcher, {"type": "chat_send", "text": "  Go Team 1!  "})["type"] == "ack"
        posted = until(admin, "chat_message")["data"]["message"]
        assert posted["text"] == "Go Team 1!"
        assert posted["author_name"] == "Watcher"
        assert command(admin, {"type": "chat_delete", "message_id": posted["id"]})["type"] == "ack"
        assert until(watcher, "chat_deleted")["data"] == {"message_id": posted["id"]}
    history = w.client.get(f"{API}/auctions/{w.auction_id}/chat", headers=w.spectator).json()
    assert history["messages"] == []


def test_muted_user_cannot_post_until_unmuted(w: World, users) -> None:
    watcher_id = users.users.get_by_username("watch").id
    with socket(w, w.spectator) as watcher, socket(w, w.admin) as admin:
        assert command(admin, {"type": "chat_mute", "user_id": watcher_id})["type"] == "ack"
        assert until(watcher, "chat_muted")["data"] == {
            "user_id": watcher_id,
            "display_name": "Watcher",
        }
        reply = command(watcher, {"type": "chat_send", "text": "hi"})
        assert (reply["status"], reply["detail"]) == (403, "The admin has muted you in this chat.")
        assert command(admin, {"type": "chat_unmute", "user_id": watcher_id})["type"] == "ack"
        assert command(watcher, {"type": "chat_send", "text": "hi"})["type"] == "ack"


def test_muted_flag_is_in_state_sync(w: World, users) -> None:
    watcher_id = users.users.get_by_username("watch").id
    url = f"{API}/auctions/{w.auction_id}/chat/mutes/{watcher_id}"
    assert w.client.put(url, headers=w.admin).status_code == 204
    with socket(w, w.spectator) as ws:
        sync = ws.sync  # type: ignore[attr-defined]
    assert sync["data"]["you"]["muted"] is True
    assert sync["data"]["chat"]["muted_user_ids"] == [watcher_id]


def test_admins_cannot_be_muted(w: World, users) -> None:
    admin_id = users.users.get_by_username("admin").id
    res = w.client.put(f"{API}/auctions/{w.auction_id}/chat/mutes/{admin_id}", headers=w.admin)
    assert res.status_code == 409


def test_chat_is_throttled(w: World) -> None:
    url = f"{API}/auctions/{w.auction_id}/chat"
    for i in range(5):
        assert w.client.post(url, headers=w.spectator, json={"text": f"m{i}"}).status_code == 201
    res = w.client.post(url, headers=w.spectator, json={"text": "too fast"})
    assert res.status_code == 429
    w.clock.advance(10)
    assert w.client.post(url, headers=w.spectator, json={"text": "ok now"}).status_code == 201


@pytest.mark.parametrize(
    ("text", "detail"),
    [("   ", "Type a message first."), ("x" * 301, "Messages can be at most 300 characters.")],
)
def test_chat_text_rules(w: World, text: str, detail: str) -> None:
    res = w.client.post(
        f"{API}/auctions/{w.auction_id}/chat", headers=w.spectator, json={"text": text}
    )
    assert (res.status_code, res.json()["detail"]) == (409, detail)


def test_chat_text_is_stored_as_plain_data(w: World) -> None:
    text = "<img src=x onerror=alert(1)>"
    res = w.client.post(
        f"{API}/auctions/{w.auction_id}/chat", headers=w.spectator, json={"text": text}
    )
    assert res.json()["text"] == text  # escaping is the UI's job; never rendered as HTML


def test_rest_chat_delete_needs_admin(w: World) -> None:
    url = f"{API}/auctions/{w.auction_id}/chat"
    message_id = w.client.post(url, headers=w.spectator, json={"text": "hi"}).json()["id"]
    assert w.client.delete(f"{url}/{message_id}", headers=w.auctioneer).status_code == 403
    assert w.client.delete(f"{url}/{message_id}", headers=w.admin).status_code == 204
    assert w.client.delete(f"{url}/{message_id}", headers=w.admin).status_code == 404


def test_chat_history_keeps_the_latest_50(w: World) -> None:
    url = f"{API}/auctions/{w.auction_id}/chat"
    for i in range(55):
        if i % 5 == 0:
            w.clock.advance(10)
        w.client.post(url, headers=w.spectator, json={"text": f"m{i}"})
    messages = w.client.get(url, headers=w.spectator).json()["messages"]
    assert len(messages) == 50
    assert (messages[0]["text"], messages[-1]["text"]) == ("m5", "m54")


# ---------- Room manager ----------


def viewer() -> Viewer:
    return Viewer(user_id=1, display_name="V", roles=frozenset({Role.SPECTATOR}))


def test_manager_fans_events_out_to_one_room_only() -> None:
    bus = EventBus()
    rooms = RoomManager(lambda: 0)
    rooms.attach(bus)

    async def scenario() -> tuple[int, int]:
        a, b = rooms.join(1, viewer()), rooms.join(2, viewer())
        bus.publish(AuctionEvent(type=EventType.CHAT_DELETED, auction_id=1, data={"x": 1}))
        return a.queue.qsize(), b.queue.qsize()

    assert asyncio.run(scenario()) == (1, 0)


def test_slow_client_is_dropped_and_told_to_reconnect() -> None:
    rooms = RoomManager(lambda: 0)

    async def scenario() -> list[Message]:
        conn = rooms.join(1, viewer())
        for i in range(300):
            rooms.broadcast(1, {"type": "chat_deleted", "data": {"message_id": i}})
        return [conn.queue.get_nowait() for _ in range(conn.queue.qsize())]

    assert asyncio.run(scenario()) == [CLOSE_SENTINEL]


def test_timer_ticks_once_a_second_while_the_clock_runs() -> None:
    now = {"ms": 0}

    async def sleep(seconds: float) -> None:
        now["ms"] += int(seconds * 1000)
        await asyncio.sleep(0)

    rooms = RoomManager(lambda: now["ms"], sleep=sleep)
    running = {"timer": {"running": True, "ends_at_ms": 3000}}

    async def scenario() -> list[int]:
        conn = rooms.join(1, viewer())
        rooms.track_timer(1, running)
        rooms.track_timer(1, running)  # same clock: still one task
        for _ in range(10):
            await asyncio.sleep(0)
        ticks = [conn.queue.get_nowait() for _ in range(conn.queue.qsize())]
        return [t["data"]["remaining_ms"] for t in ticks]

    assert asyncio.run(scenario()) == [3000, 2000, 1000]


def test_timer_ticks_stop_when_the_clock_stops() -> None:
    rooms = RoomManager(lambda: 0)

    async def scenario() -> bool:
        rooms.join(1, viewer())
        rooms.track_timer(1, {"timer": {"running": True, "ends_at_ms": 60_000}})
        task = rooms._ticks[1][1]
        rooms.track_timer(1, {"timer": {"running": False, "ends_at_ms": None}})
        await asyncio.sleep(0)
        return task.cancelled() and 1 not in rooms._ticks

    assert asyncio.run(scenario())


# ---------- Event and command names stay in step ----------


def test_every_command_type_has_a_schema() -> None:
    from typing import get_args

    union = get_args(Command)[0]
    literals = {get_args(m.model_fields["type"].annotation)[0] for m in get_args(union)}
    assert literals | {"auth"} == {c.value for c in CommandType}


def test_control_actions_are_service_methods() -> None:
    from app.services.live_auction_service import LiveAuctionService

    for action in ControlAction:
        assert callable(getattr(LiveAuctionService, action.value))


def test_screens_get_timer_ticks_while_the_clock_runs(client, users) -> None:
    world = make_world(client, users, timer_enabled=True, timer_seconds=30)
    world.ok("show-player")
    with socket(world, world.spectator) as ws:
        world.ok("start-bid")
        tick = until(ws, "timer_tick")
    assert tick["data"]["remaining_ms"] == 30_000
    assert tick["data"]["ends_at_ms"] == world.clock.now_ms() + 30_000

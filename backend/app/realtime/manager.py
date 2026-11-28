"""WebSocket rooms: one room per auction.

The manager listens to the event bus and copies each event into the queue of every
connection in that auction's room. Each connection's own sender task drains its queue, so a
slow phone never holds up the auction. While the clock runs, the room also gets a
`timer_tick` once a second (the timer itself lives in the AuctionRuntime).
"""

import asyncio
import contextlib
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field
from typing import Any

from app.models.user import Role
from app.realtime.events import AuctionEvent, EventBus, EventType

Message = dict[str, Any]
NowMs = Callable[[], int]
Sleep = Callable[[float], Awaitable[None]]

CLOSE_SENTINEL: Message = {"type": "__close__"}


@dataclass(frozen=True)
class Viewer:
    """Who is on the other end of a connection (a snapshot taken at connect time)."""

    user_id: int
    display_name: str
    roles: frozenset[Role]


@dataclass(eq=False)
class Connection:
    """One open socket in one room, with its own bounded outbox."""

    auction_id: int
    viewer: Viewer
    queue: asyncio.Queue[Message] = field(default_factory=lambda: asyncio.Queue(maxsize=256))
    overflowed: bool = False

    def push(self, message: Message) -> None:
        """Queue a message. If the client is too far behind, drop it; it will reconnect
        and get a fresh `state_sync`."""
        if self.overflowed:
            return
        try:
            self.queue.put_nowait(message)
        except asyncio.QueueFull:
            self.overflowed = True
            while not self.queue.empty():
                self.queue.get_nowait()
            self.queue.put_nowait(CLOSE_SENTINEL)


class RoomManager:
    """Tracks the open connections of every auction and fans events out to them."""

    def __init__(self, now_ms: NowMs, sleep: Sleep = asyncio.sleep, tick_seconds: float = 1.0):
        self.now_ms = now_ms
        self.sleep = sleep
        self.tick_seconds = tick_seconds
        self._rooms: dict[int, set[Connection]] = {}
        self._ticks: dict[int, tuple[int, asyncio.Task[None]]] = {}

    def attach(self, bus: EventBus) -> Callable[[], None]:
        """Start forwarding bus events. Returns a function that stops it."""
        return bus.subscribe(self.on_event)

    def join(self, auction_id: int, viewer: Viewer) -> Connection:
        conn = Connection(auction_id=auction_id, viewer=viewer)
        self._rooms.setdefault(auction_id, set()).add(conn)
        return conn

    def leave(self, conn: Connection) -> None:
        room = self._rooms.get(conn.auction_id)
        if room is None:
            return
        room.discard(conn)
        if not room:
            del self._rooms[conn.auction_id]
            self._stop_ticks(conn.auction_id)

    def user_ids(self, auction_id: int) -> set[int]:
        """Who is connected to this auction right now (used to pick the bots' teams)."""
        return {c.viewer.user_id for c in self._rooms.get(auction_id, ())}

    def room_size(self, auction_id: int) -> int:
        return len(self._rooms.get(auction_id, ()))

    def broadcast(self, auction_id: int, message: Message) -> None:
        for conn in list(self._rooms.get(auction_id, ())):
            conn.push(message)

    def on_event(self, event: AuctionEvent) -> None:
        """Bus listener: copy the event to its room, and keep timer ticks in step."""
        self.broadcast(event.auction_id, event.message())
        if event.state is not None:
            self.track_timer(event.auction_id, event.state)

    def track_timer(self, auction_id: int, state: Message) -> None:
        """Run one tick task per room while the state says the clock is running."""
        timer = state.get("timer") or {}
        ends_at = timer.get("ends_at_ms") if timer.get("running") else None
        current = self._ticks.get(auction_id)
        if current is not None and current[0] == ends_at and not current[1].done():
            return
        self._stop_ticks(auction_id)
        if ends_at is not None and self.room_size(auction_id):
            task = asyncio.get_running_loop().create_task(self._tick(auction_id, ends_at))
            self._ticks[auction_id] = (ends_at, task)

    async def shutdown(self) -> None:
        tasks = [task for _, task in self._ticks.values()]
        self._ticks.clear()
        for task in tasks:
            task.cancel()
        for task in tasks:
            with contextlib.suppress(asyncio.CancelledError):
                await task
        for room in self._rooms.values():
            for conn in room:
                conn.push(CLOSE_SENTINEL)

    # ----- internals -----

    def _stop_ticks(self, auction_id: int) -> None:
        current = self._ticks.pop(auction_id, None)
        if current is not None and current[1] is not asyncio.current_task():
            current[1].cancel()

    async def _tick(self, auction_id: int, ends_at_ms: int) -> None:
        """Send the time left once a second until zero. The runtime closes bidding at zero."""
        while (remaining := ends_at_ms - self.now_ms()) > 0:
            self.broadcast(
                auction_id,
                AuctionEvent(
                    type=EventType.TIMER_TICK,
                    auction_id=auction_id,
                    data={
                        "remaining_ms": remaining,
                        "ends_at_ms": ends_at_ms,
                        "server_time_ms": self.now_ms(),
                    },
                ).message(),
            )
            await self.sleep(min(self.tick_seconds, remaining / 1000))

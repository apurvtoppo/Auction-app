"""Typed realtime events and commands, defined in one place (CLAUDE.md).

Mirror every name here in `frontend/src/api/realtime.ts`.

- `EventType`: what the server tells a room. The bidding engine and the chat service publish
  `AuctionEvent`s on the `EventBus`; the WebSocket layer forwards each one to the auction's room.
- `ReplyType`: messages sent to one connection only (answers to its commands, its own bid
  eligibility).
- `CommandType` / `ControlAction`: what a client may send over the socket.
"""

from collections.abc import Callable
from dataclasses import dataclass
from enum import StrEnum
from typing import Any


class EventType(StrEnum):
    # Live auction (payload: `state`, the full live state after the change)
    AUCTION_STARTED = "auction_started"
    AUCTION_PAUSED = "auction_paused"
    AUCTION_RESUMED = "auction_resumed"
    AUCTION_ENDED = "auction_ended"
    LOT_SHOWN = "lot_shown"
    LOT_STARTED = "lot_started"
    BID_PLACED = "bid_placed"
    BID_UNDONE = "bid_undone"
    GOING = "going"  # the clock reached a Going call in its last seconds
    BIDDING_CLOSED = "bidding_closed"
    LOT_SOLD = "lot_sold"
    LOT_UNSOLD = "lot_unsold"
    UNSOLD_ROUND_OPENED = "unsold_round_opened"
    SETTINGS_CHANGED = "settings_changed"  # increment or timer changed
    TEAM_UPDATED = "team_updated"  # a team was renamed or edited
    BOTS_CHANGED = "bots_changed"  # "Simulate bidders" was switched on or off
    # Once a second while the clock runs (`data`: remaining_ms, ends_at_ms, server_time_ms)
    TIMER_TICK = "timer_tick"
    # Sent to one connection on connect, reconnect or `resync` (payload: `state` and `data`)
    STATE_SYNC = "state_sync"
    # Chat (payload: `data`)
    CHAT_MESSAGE = "chat_message"
    CHAT_DELETED = "chat_deleted"
    CHAT_MUTED = "chat_muted"
    CHAT_UNMUTED = "chat_unmuted"


class ReplyType(StrEnum):
    """Messages for one connection only."""

    ACK = "ack"  # a command worked; echoes the command's `ref`
    ERROR = "error"  # a command failed; `detail` is shown to the user
    PONG = "pong"
    BID_ELIGIBILITY = "bid_eligibility"  # bidders only: can my team make the next bid?


class CommandType(StrEnum):
    """What a client may send. The first message must be `auth`."""

    AUTH = "auth"
    PING = "ping"
    RESYNC = "resync"
    ACTION = "action"  # auctioneer and admin
    BID = "bid"  # bidders
    CHAT_SEND = "chat_send"  # everyone
    CHAT_DELETE = "chat_delete"  # admin
    CHAT_MUTE = "chat_mute"  # admin
    CHAT_UNMUTE = "chat_unmute"  # admin


class ControlAction(StrEnum):
    """Auctioneer controls. The value is the LiveAuctionService method it calls."""

    START_AUCTION = "start_auction"
    SHOW_PLAYER = "show_player"
    START_BID = "start_bid"
    SELL = "sell"
    UNSOLD = "mark_unsold"
    UNDO_BID = "undo_last_bid"
    PAUSE = "pause"
    RESUME = "resume"
    UNSOLD_ROUND = "open_unsold_round"
    END_AUCTION = "end_auction"


@dataclass(frozen=True)
class AuctionEvent:
    """One event for one auction's room.

    Live auction events carry `state`, the full live state after the change. Chat and timer
    events carry a small `data` payload instead.
    """

    type: EventType
    auction_id: int
    state: dict[str, Any] | None = None
    data: dict[str, Any] | None = None

    def message(self) -> dict[str, Any]:
        """The JSON the WebSocket sends for this event."""
        out: dict[str, Any] = {"type": self.type.value, "auction_id": self.auction_id}
        if self.state is not None:
            out["state"] = self.state
        if self.data is not None:
            out["data"] = self.data
        return out


Listener = Callable[[AuctionEvent], None]


class EventBus:
    """In-process publish/subscribe. Listeners must be quick and must not raise."""

    def __init__(self) -> None:
        self._listeners: list[Listener] = []

    def subscribe(self, listener: Listener) -> Callable[[], None]:
        """Add a listener. Returns a function that removes it again."""
        self._listeners.append(listener)
        return lambda: self._listeners.remove(listener)

    def publish(self, event: AuctionEvent) -> None:
        for listener in list(self._listeners):
            listener(event)

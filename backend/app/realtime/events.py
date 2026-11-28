"""Typed auction events, defined in one place (CLAUDE.md). Mirror these in the frontend.

The bidding engine publishes an event after every change. The WebSocket layer (build step 5)
subscribes to the bus and forwards each event, with the new state, to the auction's room.
"""

from collections.abc import Callable
from dataclasses import dataclass
from enum import StrEnum
from typing import Any


class EventType(StrEnum):
    AUCTION_STARTED = "auction_started"
    AUCTION_PAUSED = "auction_paused"
    AUCTION_RESUMED = "auction_resumed"
    AUCTION_ENDED = "auction_ended"
    LOT_SHOWN = "lot_shown"
    LOT_STARTED = "lot_started"
    BID_PLACED = "bid_placed"
    BID_UNDONE = "bid_undone"
    GOING = "going"
    BIDDING_CLOSED = "bidding_closed"
    LOT_SOLD = "lot_sold"
    LOT_UNSOLD = "lot_unsold"
    UNSOLD_ROUND_OPENED = "unsold_round_opened"
    TIMER_TICK = "timer_tick"
    STATE_SYNC = "state_sync"


@dataclass(frozen=True)
class AuctionEvent:
    """One event for one auction. `state` is the full live state after the change."""

    type: EventType
    auction_id: int
    state: dict[str, Any]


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

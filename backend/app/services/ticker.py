"""The live ticker (SPEC.md section 6): short lines on what just happened in an auction.

Kept in memory per auction, newest first, so a screen that connects later still sees the
latest lines. A server restart starts the ticker empty again; the auction itself is unharmed.
"""

from collections import deque
from dataclasses import dataclass, field
from typing import Literal

from pydantic import BaseModel

TickerKind = Literal["info", "player", "bid", "going", "sold", "unsold", "undo"]
TICKER_SIZE = 20


class TickerItem(BaseModel):
    id: int
    at_ms: int
    kind: TickerKind
    text: str


@dataclass
class TickerLog:
    """The latest ticker lines for every auction."""

    size: int = TICKER_SIZE
    _lines: dict[int, deque[TickerItem]] = field(default_factory=dict)
    _next_id: int = 1

    def add(self, auction_id: int, at_ms: int, kind: TickerKind, text: str) -> None:
        lines = self._lines.setdefault(auction_id, deque(maxlen=self.size))
        lines.appendleft(TickerItem(id=self._next_id, at_ms=at_ms, kind=kind, text=text))
        self._next_id += 1

    def recent(self, auction_id: int) -> list[TickerItem]:
        """Newest first."""
        return list(self._lines.get(auction_id, ()))

    def forget(self, auction_id: int) -> None:
        self._lines.pop(auction_id, None)

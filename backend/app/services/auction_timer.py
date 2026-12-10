"""The per-player clock (SPEC.md section 4.5). Pure functions on the auction's stored clock.

Every player is on the clock (60 seconds by default). Bidding starts it, every bid restarts it
at the full time, and the last seconds are called Going 1, Going 2, Going 3 (`going_call`).

The clock is kept as epoch milliseconds so it survives a server restart:
- running: `timer_ends_at_ms` is set and `timer_remaining_ms` is None;
- stopped (Going, pause): `timer_remaining_ms` holds what is left and `timer_ends_at_ms` is None;
- no timer for this player: both are None.
"""

from app.models.auction import Auction, AuctionPhase, AuctionStatus


def start(auction: Auction, now_ms: int) -> None:
    """Start the clock at the full time when bidding opens. Every bid calls this again."""
    auction.timer_remaining_ms = None
    auction.timer_ends_at_ms = now_ms + auction.timer_seconds * 1000


def clear(auction: Auction) -> None:
    auction.timer_ends_at_ms = None
    auction.timer_remaining_ms = None


def stop(auction: Auction, now_ms: int) -> None:
    """Freeze the clock (Going or pause), keeping the time left."""
    if auction.timer_ends_at_ms is not None:
        auction.timer_remaining_ms = max(0, auction.timer_ends_at_ms - now_ms)
        auction.timer_ends_at_ms = None


def resume(auction: Auction, now_ms: int) -> None:
    """Run a frozen clock again from where it stopped."""
    if auction.timer_remaining_ms is not None:
        auction.timer_ends_at_ms = now_ms + auction.timer_remaining_ms
        auction.timer_remaining_ms = None


def remaining_ms(auction: Auction, now_ms: int) -> int | None:
    if auction.timer_ends_at_ms is not None:
        return max(0, auction.timer_ends_at_ms - now_ms)
    return auction.timer_remaining_ms


def is_running(auction: Auction) -> bool:
    return auction.timer_ends_at_ms is not None


# The last seconds of the clock, called out on every screen: (ms left at or below, call).
GOING_CALLS: tuple[tuple[int, int], ...] = ((2000, 3), (4000, 2), (6000, 1))
GOING_WINDOW_MS = 6000


def going_call(remaining: int | None) -> int | None:
    """1, 2 or 3 in the last 6 seconds (Going 1 from 6 s, Going 2 from 4 s, Going 3 from 2 s)."""
    if remaining is None or remaining <= 0:
        return None
    for limit, call in GOING_CALLS:
        if remaining <= limit:
            return call
    return None


def expired(auction: Auction, now_ms: int) -> bool:
    """True when bidding is open, the clock is running and it has reached zero."""
    return (
        auction.status == AuctionStatus.LIVE
        and auction.phase == AuctionPhase.BIDDING
        and auction.timer_ends_at_ms is not None
        and now_ms >= auction.timer_ends_at_ms
    )

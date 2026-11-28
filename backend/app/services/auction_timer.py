"""The per-player clock (SPEC.md section 4.5). Pure functions on the auction's stored clock.

The clock is kept as epoch milliseconds so it survives a server restart:
- running: `timer_ends_at_ms` is set and `timer_remaining_ms` is None;
- stopped (Going, pause): `timer_remaining_ms` holds what is left and `timer_ends_at_ms` is None;
- no timer for this player: both are None.
"""

from app.models.auction import Auction, AuctionPhase, AuctionStatus


def start(auction: Auction, now_ms: int) -> None:
    """Start the clock at the full time when bidding opens, if the timer is on."""
    auction.timer_remaining_ms = None
    auction.timer_ends_at_ms = (
        now_ms + auction.timer_seconds * 1000 if auction.timer_enabled else None
    )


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


def apply_late_bid_reset(auction: Auction, now_ms: int) -> None:
    """A bid in the last N seconds resets the clock to N seconds, if that option is on."""
    reset = auction.late_bid_reset_seconds
    if reset is None or auction.timer_ends_at_ms is None:
        return
    if auction.timer_ends_at_ms - now_ms < reset * 1000:
        auction.timer_ends_at_ms = now_ms + reset * 1000


def expired(auction: Auction, now_ms: int) -> bool:
    """True when bidding is open, the clock is running and it has reached zero."""
    return (
        auction.status == AuctionStatus.LIVE
        and auction.phase == AuctionPhase.BIDDING
        and auction.timer_ends_at_ms is not None
        and now_ms >= auction.timer_ends_at_ms
    )

"""Schemas for the live auction: the full state everyone sees, bids and bid eligibility."""

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field

from app.models.auction import AuctionPhase, AuctionStatus
from app.schemas.auction import PlayerOut, TeamOut
from app.services.ticker import TickerItem


class BidIn(BaseModel):
    """A bidder's bid. `amount` is the price the bidder saw on the button."""

    amount: int = Field(ge=0, le=10_000_000)


class ShowPlayerIn(BaseModel):
    """In the unsold round the auctioneer picks the player. In the first round, leave it out."""

    player_id: int | None = None


class BidOut(BaseModel):
    id: int
    team_id: int
    team_name: str
    amount: int
    created_at: datetime


class HighBid(BaseModel):
    team_id: int
    team_name: str
    amount: int


class TimerState(BaseModel):
    """The server's clock for the player on stage. Clients only display it."""

    active: bool = Field(description="This player is on the clock")
    running: bool = Field(description="The clock is counting down right now")
    remaining_ms: int | None
    ends_at_ms: int | None = Field(description="UTC epoch ms, set while running")
    server_time_ms: int


class BotsState(BaseModel):
    """'Simulate bidders' (SPEC.md section 8): bots bid for teams with no connected owner."""

    enabled: bool
    team_ids: list[int] = Field(description="Teams the bots are playing right now")


class BotsIn(BaseModel):
    enabled: bool


class LiveState(BaseModel):
    """Everything a screen needs to draw the live auction. This is the `state_sync` payload."""

    auction_id: int
    name: str
    theme: str = Field(description="classic, ipl, quiz or retro")
    sounds_enabled: bool = Field(description="The admin's switch; each viewer can still mute")
    bots: BotsState
    status: AuctionStatus
    phase: AuctionPhase
    round: Literal["first", "unsold"]
    increment: int
    timer_enabled: bool
    timer_seconds: int
    late_bid_reset_seconds: int | None
    min_players: int
    max_players: int
    tier_limits: dict[str, int]
    player: PlayerOut | None
    high_bid: HighBid | None
    next_amount: int | None = Field(description="The only amount the next bid can be")
    sold_pending: bool = Field(description="The clock ran out with a high bid; waiting for Sell")
    going_call: int | None = Field(
        default=None, description="1, 2 or 3 in the last 6 seconds of the clock, with a high bid"
    )
    bids: list[BidOut] = Field(description="Bids on the player on stage, newest first")
    timer: TimerState
    players_left: int = Field(description="Players not yet up in the first round")
    unsold_pool: list[PlayerOut]
    can_open_unsold_round: bool
    teams: list[TeamOut]
    ticker: list[TickerItem] = Field(default_factory=list, description="Newest first")


class BidEligibility(BaseModel):
    """Whether a bidder's team can make the next bid. The Bid button state is only a hint."""

    team_id: int | None
    can_bid: bool
    reason: str | None
    next_amount: int | None
    max_bid: int | None = Field(description="Most the team may bid and still fill its squad")
    points_left: int | None

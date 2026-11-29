"""Results of an auction (SPEC.md sections 4.7 and 5): every squad with the price paid."""

from typing import Literal

from pydantic import BaseModel, Field

from app.models.auction import AuctionStatus

PlayerOutcome = Literal["sold", "captain", "unsold", "not_auctioned"]


class ResultPlayer(BaseModel):
    id: int
    position: int
    name: str
    category: str
    tier: str
    base_points: int
    outcome: PlayerOutcome
    photo_url: str | None = None
    team_id: int | None
    team_name: str | None
    points: int | None = Field(description="Price paid; 0 for captains, None if not drafted")


class ResultTeam(BaseModel):
    id: int
    name: str
    colour: str
    logo: str
    logo_url: str | None = None
    owner_name: str | None
    points_budget: int
    points_spent: int
    points_left: int
    players: list[ResultPlayer] = Field(description="Captains first, then by price paid")
    player_count: int
    tier_counts: dict[str, int]
    below_minimum: bool = Field(description="Fewer players than the auction's minimum squad")
    players_short: int = Field(description="How many more the team needed for the minimum")


class ResultTotals(BaseModel):
    players: int
    sold: int
    captains: int
    unsold: int
    not_auctioned: int
    points_spent: int
    top_buy: ResultPlayer | None


class AuctionResults(BaseModel):
    auction_id: int
    name: str
    status: AuctionStatus
    final: bool = Field(description="True once the auction has ended")
    min_players: int
    max_players: int
    teams: list[ResultTeam]
    unsold: list[ResultPlayer]
    not_auctioned: list[ResultPlayer] = Field(
        description="Never sold or put up (auction cut short)"
    )
    totals: ResultTotals

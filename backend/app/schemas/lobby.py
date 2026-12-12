"""What any logged-in user sees when picking an auction to open."""

from typing import Any

from pydantic import BaseModel, ConfigDict

from app.models.auction import AuctionStatus, LotStatus


class AuctionSummary(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    status: AuctionStatus


class PlayerListEntry(BaseModel):
    """One player as the admin, auctioneer and bidders see it in the player list."""

    id: int
    position: int
    name: str
    category: str
    tier: str
    base_points: int
    is_captain: bool
    attributes: dict[str, Any]
    status: LotStatus
    sold_team_id: int | None
    sold_team_name: str | None
    sold_points: int | None
    photo_url: str | None = None
    # 1-based place in the first-round order (SPEC 4.8); None for captains and players left out.
    order_no: int | None = None
    left_out: bool = False  # not in the first round: past the total number of players


class PlayerList(BaseModel):
    """Every player in one auction, in the play order the admin or auctioneer set."""

    auction: AuctionSummary
    players: list[PlayerListEntry]

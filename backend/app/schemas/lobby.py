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


class PlayerList(BaseModel):
    """Every player in one auction, in auction order."""

    auction: AuctionSummary
    players: list[PlayerListEntry]

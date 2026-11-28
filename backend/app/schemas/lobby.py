"""What any logged-in user sees when picking an auction to open."""

from pydantic import BaseModel, ConfigDict

from app.models.auction import AuctionStatus


class AuctionSummary(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    status: AuctionStatus

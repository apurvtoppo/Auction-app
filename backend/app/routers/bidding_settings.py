"""Increment and timer settings, which the auctioneer may change as well as the admin."""

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.core.db import get_db
from app.core.deps import require_role
from app.models.user import Role
from app.repositories.auction_repository import AuctionRepository
from app.schemas.auction import AuctionOut, BiddingSettingsUpdate
from app.services.auction_service import AuctionService

router = APIRouter(
    prefix="/auctions",
    tags=["bidding settings"],
    dependencies=[Depends(require_role(Role.ADMIN, Role.AUCTIONEER))],
)


def _auctions(db: Session = Depends(get_db)) -> AuctionService:
    return AuctionService(AuctionRepository(db))


@router.get("/{auction_id}/bidding-settings", response_model=AuctionOut)
def get_settings(auction_id: int, svc: AuctionService = Depends(_auctions)) -> AuctionOut:
    return AuctionOut.model_validate(svc.get(auction_id))


@router.patch("/{auction_id}/bidding-settings", response_model=AuctionOut)
def update_settings(
    auction_id: int, body: BiddingSettingsUpdate, svc: AuctionService = Depends(_auctions)
) -> AuctionOut:
    return AuctionOut.model_validate(svc.update_bidding_settings(auction_id, body))

"""Auctions anyone logged in can open: auctioneers, bidders and spectators pick one here."""

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.core.db import get_db
from app.core.deps import get_current_user
from app.models.user import User
from app.repositories.auction_repository import AuctionRepository
from app.schemas.lobby import AuctionSummary
from app.services.auction_service import AuctionService

router = APIRouter(prefix="/lobby", tags=["lobby"])


def _auctions(db: Session = Depends(get_db)) -> AuctionService:
    return AuctionService(AuctionRepository(db))


@router.get("/auctions", response_model=list[AuctionSummary])
def lobby_auctions(
    _user: User = Depends(get_current_user), svc: AuctionService = Depends(_auctions)
) -> list[AuctionSummary]:
    """Every auction's id, name and status. Rules and teams stay admin-only."""
    return [AuctionSummary.model_validate(a) for a in svc.list_auctions()]

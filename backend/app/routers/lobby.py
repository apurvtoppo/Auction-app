"""Auctions anyone logged in can open: auctioneers, bidders and spectators pick one here."""

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.core.db import get_db
from app.core.deps import get_current_user, require_role
from app.models.user import Role, User
from app.repositories.auction_repository import AuctionRepository, LotRepository, TeamRepository
from app.schemas.lobby import AuctionSummary, PlayerList
from app.services.auction_service import AuctionService
from app.services.player_service import PlayerService

router = APIRouter(prefix="/lobby", tags=["lobby"])


def _auctions(db: Session = Depends(get_db)) -> AuctionService:
    return AuctionService(AuctionRepository(db))


@router.get("/auctions", response_model=list[AuctionSummary])
def lobby_auctions(
    _user: User = Depends(get_current_user), svc: AuctionService = Depends(_auctions)
) -> list[AuctionSummary]:
    """Every auction's id, name and status. Rules and teams stay admin-only."""
    return [AuctionSummary.model_validate(a) for a in svc.list_auctions()]


def _players(db: Session = Depends(get_db)) -> PlayerService:
    return PlayerService(AuctionRepository(db), LotRepository(db), TeamRepository(db))


@router.get(
    "/auctions/{auction_id}/players",
    response_model=PlayerList,
    dependencies=[Depends(require_role(Role.ADMIN, Role.AUCTIONEER, Role.BIDDER, Role.SPECTATOR))],
)
def lobby_players(auction_id: int, svc: PlayerService = Depends(_players)) -> PlayerList:
    """Every player with their status and buying team, for every role. Only the admin edits."""
    return svc.player_list(auction_id)

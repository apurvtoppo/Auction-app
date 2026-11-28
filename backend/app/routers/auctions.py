"""Admin endpoints for auctions and their players. Thin: all rules live in services."""

from fastapi import APIRouter, Depends, Response, status
from sqlalchemy.orm import Session

from app.core.db import get_db
from app.core.deps import require_role
from app.models.user import Role
from app.repositories.auction_repository import AuctionRepository, LotRepository
from app.schemas.auction import AuctionCreate, AuctionOut, PlayerCreate, PlayerOut, PlayerUpdate
from app.services.player_service import AuctionService, PlayerService

router = APIRouter(
    prefix="/auctions", tags=["auctions"], dependencies=[Depends(require_role(Role.ADMIN))]
)


def _auctions(db: Session = Depends(get_db)) -> AuctionService:
    return AuctionService(AuctionRepository(db))


def _players(db: Session = Depends(get_db)) -> PlayerService:
    return PlayerService(AuctionRepository(db), LotRepository(db))


@router.get("", response_model=list[AuctionOut])
def list_auctions(svc: AuctionService = Depends(_auctions)) -> list[AuctionOut]:
    return [AuctionOut.model_validate(a) for a in svc.list_auctions()]


@router.post("", response_model=AuctionOut, status_code=status.HTTP_201_CREATED)
def create_auction(body: AuctionCreate, svc: AuctionService = Depends(_auctions)) -> AuctionOut:
    return AuctionOut.model_validate(svc.create(body.name, body.tier_limits))


@router.get("/{auction_id}", response_model=AuctionOut)
def get_auction(auction_id: int, svc: AuctionService = Depends(_auctions)) -> AuctionOut:
    return AuctionOut.model_validate(svc.get(auction_id))


@router.get("/{auction_id}/players", response_model=list[PlayerOut])
def list_players(auction_id: int, svc: PlayerService = Depends(_players)) -> list[PlayerOut]:
    return [PlayerOut.model_validate(p) for p in svc.list_players(auction_id)]


@router.post("/{auction_id}/players", response_model=PlayerOut, status_code=status.HTTP_201_CREATED)
def add_player(
    auction_id: int, body: PlayerCreate, svc: PlayerService = Depends(_players)
) -> PlayerOut:
    return PlayerOut.model_validate(svc.add_player(auction_id, body))


@router.patch("/{auction_id}/players/{player_id}", response_model=PlayerOut)
def update_player(
    auction_id: int, player_id: int, body: PlayerUpdate, svc: PlayerService = Depends(_players)
) -> PlayerOut:
    return PlayerOut.model_validate(svc.update_player(auction_id, player_id, body))


@router.delete("/{auction_id}/players/{player_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_player(
    auction_id: int, player_id: int, svc: PlayerService = Depends(_players)
) -> Response:
    svc.delete_player(auction_id, player_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)

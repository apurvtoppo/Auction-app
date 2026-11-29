"""Increment, timer and player order, which the auctioneer may change as well as the admin."""

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.core.db import get_db
from app.core.deps import get_runtime, require_role
from app.models.user import Role
from app.realtime.events import EventType
from app.repositories.auction_repository import AuctionRepository, LotRepository
from app.schemas.auction import AuctionOut, BiddingSettingsUpdate, PlayerOrderOut, PlayerOrderUpdate
from app.services.auction_runtime import AuctionRuntime
from app.services.auction_service import AuctionService
from app.services.live_auction_service import LiveAuctionService
from app.services.player_order_service import PlayerOrderService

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
async def update_settings(
    auction_id: int,
    body: BiddingSettingsUpdate,
    svc: AuctionService = Depends(_auctions),
    db: Session = Depends(get_db),
    runtime: AuctionRuntime = Depends(get_runtime),
) -> AuctionOut:
    """Runs under the auction's lock, so no bid lands half-way through the change."""

    def call(live: LiveAuctionService) -> AuctionOut:
        out = AuctionOut.model_validate(svc.update_bidding_settings(auction_id, body))
        live.announce(EventType.SETTINGS_CHANGED)
        return out

    return await runtime.run(auction_id, db, call)


def _order(db: Session = Depends(get_db)) -> PlayerOrderService:
    return PlayerOrderService(AuctionRepository(db), LotRepository(db))


@router.get("/{auction_id}/player-order", response_model=PlayerOrderOut)
def get_player_order(auction_id: int, svc: PlayerOrderService = Depends(_order)) -> PlayerOrderOut:
    """The order settings and the upcoming first-round players, grouped, in play order."""
    return svc.get(auction_id)


@router.patch("/{auction_id}/player-order", response_model=PlayerOrderOut)
async def update_player_order(
    auction_id: int,
    body: PlayerOrderUpdate,
    svc: PlayerOrderService = Depends(_order),
    db: Session = Depends(get_db),
    runtime: AuctionRuntime = Depends(get_runtime),
) -> PlayerOrderOut:
    """Applies from the next Show next player; runs under the auction's lock."""

    def call(live: LiveAuctionService) -> PlayerOrderOut:
        out = svc.update(auction_id, body)
        live.announce(EventType.SETTINGS_CHANGED)
        return out

    return await runtime.run(auction_id, db, call)

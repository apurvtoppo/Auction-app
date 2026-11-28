"""Live auction endpoints: auctioneer controls, bids and the live state. No rules here.

Every action goes through the AuctionRuntime, which holds the auction's lock.
"""

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.core.db import get_db
from app.core.deps import get_current_user, get_runtime, require_role
from app.models.user import Role, User
from app.schemas.live import BidEligibility, BidIn, BotsIn, LiveState, ShowPlayerIn
from app.services.auction_runtime import AuctionRuntime
from app.services.live_auction_service import LiveAuctionService

router = APIRouter(prefix="/auctions/{auction_id}/live", tags=["live auction"])
_control = require_role(Role.ADMIN, Role.AUCTIONEER)
_bidder = require_role(Role.BIDDER)
_admin = require_role(Role.ADMIN)


async def _do(
    runtime: AuctionRuntime, db: Session, auction_id: int, action: str, *args: object
) -> LiveState:
    """Run one LiveAuctionService method by name, then return the new state."""

    def call(svc: LiveAuctionService) -> LiveState:
        getattr(svc, action)(auction_id, *args)
        return svc.state(auction_id)

    return await runtime.run(auction_id, db, call)


@router.get("", response_model=LiveState)
async def live_state(
    auction_id: int,
    _user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    runtime: AuctionRuntime = Depends(get_runtime),
) -> LiveState:
    """Anyone logged in may watch (spectators too)."""
    return await runtime.state(auction_id, db)


# ----- bidders -----


@router.get("/my-bid", response_model=BidEligibility)
async def my_bid(
    auction_id: int,
    user: User = Depends(_bidder),
    db: Session = Depends(get_db),
    runtime: AuctionRuntime = Depends(get_runtime),
) -> BidEligibility:
    return await runtime.run(auction_id, db, lambda svc: svc.bid_eligibility(auction_id, user))


@router.post("/bids", response_model=LiveState)
async def place_bid(
    auction_id: int,
    body: BidIn,
    user: User = Depends(_bidder),
    db: Session = Depends(get_db),
    runtime: AuctionRuntime = Depends(get_runtime),
) -> LiveState:
    return await _do(runtime, db, auction_id, "place_bid", user, body.amount)


# ----- admin -----


@router.put("/bots", response_model=LiveState)
async def simulate_bidders(
    auction_id: int,
    body: BotsIn,
    _user: User = Depends(_admin),
    db: Session = Depends(get_db),
    runtime: AuctionRuntime = Depends(get_runtime),
) -> LiveState:
    """Simulate bidders: bots bid for teams with no connected owner, within every rule."""
    return await runtime.set_bots(auction_id, db, body.enabled)


# ----- auctioneer and admin -----


def _control_route(path: str, action: str, summary: str) -> None:
    """Register a POST control endpoint that takes no body."""

    async def endpoint(
        auction_id: int,
        _user: User = Depends(_control),
        db: Session = Depends(get_db),
        runtime: AuctionRuntime = Depends(get_runtime),
    ) -> LiveState:
        return await _do(runtime, db, auction_id, action)

    endpoint.__name__ = action
    router.add_api_route(
        path, endpoint, methods=["POST"], response_model=LiveState, summary=summary
    )


@router.post("/show-player", response_model=LiveState)
async def show_player(
    auction_id: int,
    body: ShowPlayerIn | None = None,
    _user: User = Depends(_control),
    db: Session = Depends(get_db),
    runtime: AuctionRuntime = Depends(get_runtime),
) -> LiveState:
    """First round: the next player in order. Unsold round: the player the auctioneer picks."""
    return await _do(runtime, db, auction_id, "show_player", body.player_id if body else None)


for _path, _action, _summary in (
    ("/start-auction", "start_auction", "Start the auction (draft to live)"),
    ("/start-bid", "start_bid", "Start bid: open bidding for the player on stage"),
    ("/going", "going", "Going 1, 2, 3: one step per press"),
    ("/sell", "sell", "Sell player to the highest bidder"),
    ("/unsold", "mark_unsold", "Mark the player on stage unsold (no bids only)"),
    ("/undo-bid", "undo_last_bid", "Undo the last bid"),
    ("/pause", "pause", "Pause: freeze the timer and block bids"),
    ("/resume", "resume", "Resume after a pause"),
    ("/unsold-round", "open_unsold_round", "Open the unsold round"),
    ("/end-auction", "end_auction", "End the auction"),
):
    _control_route(_path, _action, _summary)

"""Read and change the order players come up in (see services/player_order.py)."""

import secrets

from app.models.auction import Auction, AuctionStatus, Lot, LotStatus
from app.repositories.auction_repository import AuctionRepository, LotRepository
from app.schemas.auction import OrderGroup, OrderPlayer, PlayerOrderOut, PlayerOrderUpdate
from app.services.errors import ConflictError, NotFoundError, ServiceError
from app.services.player_order import order_lots


def first_round_pending(lot: Lot) -> bool:
    """Still to come up in the first round (captains are never auctioned)."""
    return lot.status == LotStatus.AVAILABLE and not lot.is_captain


def next_player(auction: Auction, lots: list[Lot]) -> Lot | None:
    """The next player for Show next player, following the auction's order settings."""
    pending = [lot for lot in lots if first_round_pending(lot)]
    groups = order_lots(
        pending,
        auction.order_group_by,
        auction.order_groups or [],
        auction.order_within,
        auction.order_seed,
    )
    for _, members in groups:
        if members:
            return members[0]
    return None


class PlayerOrderService:
    """The admin or auctioneer decides how players come up: grouped by tier or category, in
    a chosen group order, and in entry or random order inside each group. It can change at
    any time; it applies from the next Show next player."""

    def __init__(self, auctions: AuctionRepository, lots: LotRepository) -> None:
        self.auctions = auctions
        self.lots = lots

    def get(self, auction_id: int) -> PlayerOrderOut:
        auction = self._auction(auction_id)
        lots = self.lots.list_for_auction(auction_id)
        pending = [lot for lot in lots if first_round_pending(lot)]
        groups = order_lots(
            pending,
            auction.order_group_by,
            auction.order_groups or [],
            auction.order_within,
            auction.order_seed,
        )
        return PlayerOrderOut(
            group_by=auction.order_group_by,  # type: ignore[arg-type]
            groups=list(auction.order_groups or []),
            within=auction.order_within,  # type: ignore[arg-type]
            upcoming=[
                OrderGroup(
                    name=name,
                    players=[
                        OrderPlayer(
                            id=p.id,
                            name=p.name,
                            tier=p.tier,
                            category=p.category,
                            base_points=p.base_points,
                            status=p.status,
                        )
                        for p in members
                    ],
                )
                for name, members in groups
                if members
            ],
            done_count=len(lots) - len(pending),
        )

    def update(self, auction_id: int, data: PlayerOrderUpdate) -> PlayerOrderOut:
        auction = self._auction(auction_id)
        if auction.status == AuctionStatus.COMPLETED:
            raise ConflictError("This auction has ended.")
        changes: dict[str, object] = {}
        if data.group_by is not None:
            changes["order_group_by"] = data.group_by
            if data.group_by != auction.order_group_by and data.groups is None:
                changes["order_groups"] = []  # old tier names mean nothing for categories
        if data.groups is not None:
            changes["order_groups"] = self._clean_groups(data.groups)
        if data.within is not None:
            changes["order_within"] = data.within
        if data.reshuffle or (data.within == "random" and auction.order_seed == 0):
            changes["order_seed"] = secrets.randbelow(2**31 - 1) + 1
        if changes:
            self.auctions.update(auction, changes)
        return self.get(auction_id)

    @staticmethod
    def _clean_groups(groups: list[str]) -> list[str]:
        clean: list[str] = []
        for g in groups:
            name = g.strip()
            if not name or len(name) > 60:
                raise ServiceError("Group names must be 1 to 60 characters.")
            if name.casefold() in {c.casefold() for c in clean}:
                raise ServiceError(f"'{name}' is listed twice.")
            clean.append(name)
        return clean

    def _auction(self, auction_id: int) -> Auction:
        auction = self.auctions.get(auction_id)
        if auction is None:
            raise NotFoundError("Auction not found.")
        return auction

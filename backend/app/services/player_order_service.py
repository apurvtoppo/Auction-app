"""Read and change the order players come up in (see services/player_order.py)."""

import secrets
from dataclasses import dataclass, field

from app.models.auction import Auction, AuctionStatus, Lot, LotStatus
from app.repositories.auction_repository import AuctionRepository, LotRepository
from app.schemas.auction import (
    OrderBlockIn,
    OrderBlockOut,
    OrderGroup,
    OrderPlayer,
    PlayerOrderOut,
    PlayerOrderUpdate,
)
from app.services.errors import ConflictError, NotFoundError, ServiceError
from app.services.player_order import PlanEntry, blocks_from_json, plan_order


def first_round_pending(lot: Lot) -> bool:
    """Still to come up in the first round (captains are never auctioned)."""
    return lot.status == LotStatus.AVAILABLE and not lot.is_captain


@dataclass
class FirstRound:
    """The first round in play order: players already up and players to come, plus the
    players left out by the total-players cap."""

    order: list[PlanEntry]
    left_out: list[Lot] = field(default_factory=list)

    @property
    def pending(self) -> list[PlanEntry]:
        return [e for e in self.order if first_round_pending(e.lot)]

    def left_out_ids(self) -> set[int]:
        return {lot.id for lot in self.left_out}


def first_round(auction: Auction, lots: list[Lot]) -> FirstRound:
    """Order every non-captain player by the auction's settings, then apply the cap.

    Players already up (sold, unsold or on stage) always count towards the total, so
    changing the plan half-way never brings more players than the total.
    """
    plan = plan_order(
        [lot for lot in lots if not lot.is_captain],
        blocks_from_json(auction.order_blocks),
        auction.order_group_by,
        auction.order_groups or [],
        auction.order_within,
        auction.order_seed,
    )
    if auction.order_total is None:
        return FirstRound(plan)
    room = auction.order_total - sum(1 for e in plan if e.lot.status != LotStatus.AVAILABLE)
    result = FirstRound([])
    for entry in plan:
        if entry.lot.status != LotStatus.AVAILABLE:
            result.order.append(entry)
        elif room > 0:
            result.order.append(entry)
            room -= 1
        else:
            result.left_out.append(entry.lot)
    return result


def next_player(auction: Auction, lots: list[Lot]) -> Lot | None:
    """The next player for Show next player, following the auction's order settings."""
    pending = first_round(auction, lots).pending
    return pending[0].lot if pending else None


def _player(p: Lot) -> OrderPlayer:
    return OrderPlayer(
        id=p.id,
        name=p.name,
        tier=p.tier,
        category=p.category,
        base_points=p.base_points,
        status=p.status,
    )


class PlayerOrderService:
    """The admin or auctioneer decides how players come up: tier blocks first (each with a
    count, drawn at random or hand-picked), then the rest grouped by tier or category, in
    entry or random order; optionally only the first N players. It can change at any time;
    it applies from the next Show next player."""

    MAX_TOTAL = 10_000

    def __init__(self, auctions: AuctionRepository, lots: LotRepository) -> None:
        self.auctions = auctions
        self.lots = lots

    def get(self, auction_id: int) -> PlayerOrderOut:
        auction = self._auction(auction_id)
        lots = self.lots.list_for_auction(auction_id)
        rnd = first_round(auction, lots)
        upcoming: list[OrderGroup] = []
        for entry in rnd.pending:
            last = upcoming[-1] if upcoming else None
            if last is None or last.block != entry.block or last.name != entry.group:
                last = OrderGroup(name=entry.group, block=entry.block, players=[])
                upcoming.append(last)
            last.players.append(_player(entry.lot))
        blocks = blocks_from_json(auction.order_blocks)
        found = [0] * len(blocks)
        for entry in rnd.order:
            if entry.block is not None:
                found[entry.block - 1] += 1
        return PlayerOrderOut(
            group_by=auction.order_group_by,  # type: ignore[arg-type]
            groups=list(auction.order_groups or []),
            within=auction.order_within,  # type: ignore[arg-type]
            blocks=[
                OrderBlockOut(
                    tier=b.tier,
                    count=b.count,
                    pick=b.pick,  # type: ignore[arg-type]
                    player_ids=list(b.player_ids),
                    found=found[i],
                )
                for i, b in enumerate(blocks)
            ],
            total=auction.order_total,
            player_count=sum(1 for lot in lots if not lot.is_captain),
            upcoming=upcoming,
            left_out=[_player(p) for p in rnd.left_out],
            done_count=len(rnd.order) - len(rnd.pending),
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
        if data.blocks is not None:
            changes["order_blocks"] = self._clean_blocks(auction_id, data.blocks)
        if "total" in data.model_fields_set:
            if data.total is not None and not 1 <= data.total <= self.MAX_TOTAL:
                raise ServiceError("The number of players must be at least 1.")
            changes["order_total"] = data.total
        wants_random = data.within == "random" or any(b.pick == "random" for b in data.blocks or [])
        if data.reshuffle or (wants_random and auction.order_seed == 0):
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

    def _clean_blocks(self, auction_id: int, blocks: list[OrderBlockIn]) -> list[dict[str, object]]:
        """Check each block: a tier that exists, a count, and hand-picked players who are in
        that tier, not captains, and not picked twice."""
        lots = {lot.id: lot for lot in self.lots.list_for_auction(auction_id)}
        tiers = {
            lot.tier.strip().casefold(): lot.tier.strip()
            for lot in lots.values()
            if lot.tier.strip() and not lot.is_captain
        }
        picked: set[int] = set()
        clean: list[dict[str, object]] = []
        for number, block in enumerate(blocks, start=1):
            tier = tiers.get(block.tier.strip().casefold())
            if tier is None:
                raise ServiceError(f"Block {number}: no players are in tier '{block.tier}'.")
            ids: list[int] = []
            if block.pick == "manual":
                for pid in block.player_ids:
                    lot = lots.get(pid)
                    if lot is None:
                        raise ServiceError(f"Block {number}: player {pid} isn't in this auction.")
                    if lot.is_captain:
                        raise ServiceError(f"Block {number}: {lot.name} is a captain.")
                    if lot.tier.strip().casefold() != tier.casefold():
                        raise ServiceError(f"Block {number}: {lot.name} isn't in tier {tier}.")
                    if pid in picked:
                        raise ServiceError(f"{lot.name} is picked twice.")
                    picked.add(pid)
                    ids.append(pid)
                if not ids:
                    raise ServiceError(f"Block {number}: pick at least one player.")
                count = len(ids)
            else:
                count = block.count
            clean.append({"tier": tier, "count": count, "pick": block.pick, "player_ids": ids})
        return clean

    def _auction(self, auction_id: int) -> Auction:
        auction = self.auctions.get(auction_id)
        if auction is None:
            raise NotFoundError("Auction not found.")
        return auction

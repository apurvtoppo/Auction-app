"""Auctions (minimal, until auction setup) and the admin's Players section.

SPEC.md section 5: the admin adds, edits or deletes players, including tier, base points and
the captain flag. Editing is allowed while the auction is a draft, and during a live or paused
auction only for players who have not been up yet.
"""

from typing import Any

from app.models.auction import Auction, AuctionStatus, Lot, LotStatus
from app.repositories.auction_repository import AuctionRepository, LotRepository
from app.schemas.auction import PlayerCreate, PlayerUpdate
from app.services.errors import ConflictError, NotFoundError, ServiceError
from app.services.player_rules import ATTRIBUTE_MAX, resolve_tier


class AuctionService:
    """Create and look up auctions. Rules, teams and budgets arrive with auction setup."""

    def __init__(self, auctions: AuctionRepository) -> None:
        self.auctions = auctions

    def list_auctions(self) -> list[Auction]:
        return self.auctions.list_all()

    def get(self, auction_id: int) -> Auction:
        auction = self.auctions.get(auction_id)
        if auction is None:
            raise NotFoundError("Auction not found.")
        return auction

    def create(self, name: str, tier_limits: dict[str, int]) -> Auction:
        """Create a draft auction. Tier names must be unique (ignoring case)."""
        clean: dict[str, int] = {}
        for tier, limit in tier_limits.items():
            label = tier.strip()
            if not label or len(label) > 30:
                raise ServiceError("Tier names must be 1 to 30 characters.")
            if limit < 0:
                raise ServiceError("Tier limits can't be negative.")
            if label.casefold() in {t.casefold() for t in clean}:
                raise ServiceError(f"Tier '{label}' is listed twice.")
            clean[label] = limit
        return self.auctions.create(name.strip(), clean)


class PlayerService:
    """Add, edit and delete players in one auction."""

    def __init__(self, auctions: AuctionRepository, lots: LotRepository) -> None:
        self.auctions = auctions
        self.lots = lots

    def list_players(self, auction_id: int) -> list[Lot]:
        self._auction(auction_id)
        return self.lots.list_for_auction(auction_id)

    def add_player(self, auction_id: int, data: PlayerCreate) -> Lot:
        """Add one player at the end of the list."""
        auction = self._auction(auction_id)
        if auction.status == AuctionStatus.COMPLETED:
            raise ConflictError("This auction has ended, so players can't be added.")
        fields = self._clean(auction, data.model_dump())
        fields["position"] = self.lots.max_position(auction_id) + 1
        return self.lots.create(auction_id, fields)

    def update_player(self, auction_id: int, player_id: int, data: PlayerUpdate) -> Lot:
        """Change only the fields that were sent (tier, base points, captain flag, ...)."""
        auction = self._auction(auction_id)
        lot = self._editable_lot(auction, player_id)
        changes = self._clean(auction, data.model_dump(exclude_unset=True))
        if not changes:
            return lot
        return self.lots.update(lot, changes)

    def delete_player(self, auction_id: int, player_id: int) -> None:
        auction = self._auction(auction_id)
        self.lots.delete(self._editable_lot(auction, player_id))

    # ----- helpers -----

    def _auction(self, auction_id: int) -> Auction:
        auction = self.auctions.get(auction_id)
        if auction is None:
            raise NotFoundError("Auction not found.")
        return auction

    def _editable_lot(self, auction: Auction, player_id: int) -> Lot:
        lot = self.lots.get(player_id)
        if lot is None or lot.auction_id != auction.id:
            raise NotFoundError("Player not found.")
        if auction.status == AuctionStatus.COMPLETED:
            raise ConflictError("This auction has ended, so players can't be changed.")
        if auction.status != AuctionStatus.DRAFT:
            up_already = lot.status != LotStatus.AVAILABLE or self.lots.has_bids(lot.id)
            if up_already:
                raise ConflictError("This player has already been up, so they can't be changed.")
        return lot

    def _clean(self, auction: Auction, fields: dict[str, Any]) -> dict[str, Any]:
        """Trim text, match the tier to the auction's tiers, and drop nulls."""
        clean = {k: v for k, v in fields.items() if v is not None}
        for key in ("name", "category"):
            if key in clean:
                clean[key] = clean[key].strip()
        if "name" in clean and not clean["name"]:
            raise ServiceError("Name can't be blank.")
        if "tier" in clean:
            clean["tier"] = resolve_tier(clean["tier"], (auction.tier_limits or {}).keys())
        if "attributes" in clean:
            clean["attributes"] = {
                k.strip()[:60]: v.strip()[:ATTRIBUTE_MAX]
                for k, v in clean["attributes"].items()
                if k.strip() and v.strip()
            }
        return clean

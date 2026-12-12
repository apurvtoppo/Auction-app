"""The admin's Players section.

SPEC.md section 5: the admin adds, edits or deletes players, including tier, base points and
the captain flag. Editing is allowed while the auction is a draft, and during a live or paused
auction only for players who have not been up yet.
"""

from typing import Any

from app.models.auction import Auction, AuctionStatus, Lot, LotStatus
from app.repositories.auction_repository import AuctionRepository, LotRepository, TeamRepository
from app.schemas.auction import PlayerCreate, PlayerUpdate
from app.schemas.lobby import AuctionSummary, PlayerList, PlayerListEntry
from app.services.errors import ConflictError, NotFoundError, ServiceError
from app.services.player_order_service import first_round
from app.services.player_rules import ATTRIBUTE_MAX, resolve_tier


class PlayerService:
    """Add, edit and delete players in one auction."""

    def __init__(
        self,
        auctions: AuctionRepository,
        lots: LotRepository,
        teams: TeamRepository | None = None,
    ) -> None:
        self.auctions = auctions
        self.lots = lots
        self.teams = teams

    def list_players(self, auction_id: int) -> list[Lot]:
        self._auction(auction_id)
        return self.lots.list_for_auction(auction_id)

    def player_list(self, auction_id: int) -> PlayerList:
        """The read-only player list for the admin, auctioneer and bidders, with the team
        each sold player went to."""
        auction = self._auction(auction_id)
        team_names = (
            {t.id: t.name for t in self.teams.list_for_auction(auction_id)} if self.teams else {}
        )
        lots = self.lots.list_for_auction(auction_id)
        rnd = first_round(auction, lots)
        order_no = {e.lot.id: n for n, e in enumerate(rnd.order, start=1)}
        left_out = rnd.left_out_ids()

        def sort_key(lot: Lot) -> tuple[int, int, int]:
            # play order first, then players left out, then captains (never auctioned)
            if lot.id in order_no:
                return (0, order_no[lot.id], 0)
            return (1 if lot.id in left_out else 2, lot.position, lot.id)

        entries = [
            PlayerListEntry(
                id=lot.id,
                position=lot.position,
                name=lot.name,
                category=lot.category,
                tier=lot.tier,
                base_points=lot.base_points,
                is_captain=lot.is_captain,
                attributes=lot.attributes or {},
                status=lot.status,
                sold_team_id=lot.sold_team_id,
                sold_team_name=team_names.get(lot.sold_team_id) if lot.sold_team_id else None,
                sold_points=lot.sold_points,
                photo_url=lot.photo_url,
                order_no=order_no.get(lot.id),
                left_out=lot.id in left_out,
            )
            for lot in sorted(lots, key=sort_key)
        ]
        return PlayerList(auction=AuctionSummary.model_validate(auction), players=entries)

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
        assigned = lot.is_captain and lot.sold_team_id is not None
        if assigned and ({"tier", "is_captain"} & changes.keys()):
            if changes.get("tier", lot.tier) != lot.tier or not changes.get("is_captain", True):
                raise ConflictError(
                    "This captain is assigned to a team. Unassign them first to change "
                    "their tier or captain flag."
                )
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

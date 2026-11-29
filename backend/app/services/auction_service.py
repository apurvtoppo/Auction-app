"""Auctions and their rules (SPEC.md section 4).

The admin sets every rule. The auctioneer may change only the increment and the timer
(SPEC.md section 4, heading). Squad size, tier limits and starting points are fixed once the
auction leaves draft; the increment can still change between players, and the timer at any
time (a timer change applies from the next Start bid).
"""

from typing import Any

from app.models.auction import Auction, AuctionPhase, AuctionStatus
from app.repositories.auction_repository import AuctionRepository, LotRepository, TeamRepository
from app.schemas.auction import AuctionRulesUpdate, BiddingSettingsUpdate
from app.services.errors import ConflictError, NotFoundError, ServiceError
from app.services.player_rules import TIER_MAX
from app.services.squad_rules import squad_limit_breaks

# Rules that only make sense to change before the auction starts.
DRAFT_ONLY_FIELDS = frozenset({"starting_points", "min_players", "max_players", "tier_limits"})


def clean_tier_limits(
    tier_limits: dict[str, int], max_players: int | None = None
) -> dict[str, int]:
    """Trim tier names and check them: unique (ignoring case), 1-30 chars, limits 0..max_players."""
    clean: dict[str, int] = {}
    for tier, limit in tier_limits.items():
        label = tier.strip()
        if not label or len(label) > TIER_MAX:
            raise ServiceError(f"Tier names must be 1 to {TIER_MAX} characters.")
        if limit < 0:
            raise ServiceError("Tier limits can't be negative.")
        if max_players is not None and limit > max_players:
            raise ServiceError(
                f"Tier {label} allows {limit} players, "
                f"more than the squad maximum of {max_players}."
            )
        if label.casefold() in {t.casefold() for t in clean}:
            raise ServiceError(f"Tier '{label}' is listed twice.")
        clean[label] = limit
    return clean


class AuctionService:
    """Create auctions, look them up, and change their rules."""

    def __init__(
        self,
        auctions: AuctionRepository,
        lots: LotRepository | None = None,
        teams: TeamRepository | None = None,
    ) -> None:
        self.auctions = auctions
        self.lots = lots
        self.teams = teams

    def list_auctions(self) -> list[Auction]:
        return self.auctions.list_all()

    def get(self, auction_id: int) -> Auction:
        auction = self.auctions.get(auction_id)
        if auction is None:
            raise NotFoundError("Auction not found.")
        return auction

    def create(self, name: str, tier_limits: dict[str, int]) -> Auction:
        """Create a draft auction with default rules. Tier names must be unique (ignoring case)."""
        return self.auctions.create(name.strip(), clean_tier_limits(tier_limits))

    def delete(self, auction_id: int) -> None:
        """Delete an auction with its players, teams, bids and chat.

        A running or paused auction can't be deleted: end it first, so no screen is left
        mid-bid. Draft and completed auctions can go.
        """
        auction = self.get(auction_id)
        if auction.status in (AuctionStatus.LIVE, AuctionStatus.PAUSED):
            raise ConflictError("This auction is running. End it before deleting it.")
        self.auctions.delete(auction)

    def update_rules(self, auction_id: int, data: AuctionRulesUpdate) -> Auction:
        """Admin edit of any rule. Squad, tier and points rules can change only in draft."""
        auction = self.get(auction_id)
        changes = data.model_dump(exclude_unset=True)
        apply_to_teams = bool(changes.pop("apply_points_to_all_teams", False))
        for key in [k for k, v in changes.items() if v is None and k != "late_bid_reset_seconds"]:
            del changes[key]  # null means "leave as is", except for the late-bid reset
        self._check_status(auction, changes, apply_to_teams)
        if "name" in changes:
            changes["name"] = changes["name"].strip()
            if not changes["name"]:
                raise ServiceError("Name can't be blank.")
        self._check_rules(auction, changes)
        if apply_to_teams and auction.status == AuctionStatus.DRAFT:
            points = changes.get("starting_points", auction.starting_points)
            return self.auctions.set_all_team_budgets(auction, changes, points)
        return self.auctions.update(auction, changes) if changes else auction

    def update_bidding_settings(self, auction_id: int, data: BiddingSettingsUpdate) -> Auction:
        """Auctioneer (or admin) edit of the increment and the timer."""
        auction = self.get(auction_id)
        changes = data.model_dump(exclude_unset=True)
        for key in [k for k, v in changes.items() if v is None and k != "late_bid_reset_seconds"]:
            del changes[key]
        if auction.status == AuctionStatus.COMPLETED:
            raise ConflictError("This auction has ended, so its settings can't change.")
        self._check_rules(auction, changes)
        return self.auctions.update(auction, changes) if changes else auction

    # ----- helpers -----

    def _check_status(
        self, auction: Auction, changes: dict[str, Any], apply_to_teams: bool
    ) -> None:
        if auction.status == AuctionStatus.COMPLETED:
            raise ConflictError("This auction has ended, so its rules can't change.")
        if auction.status == AuctionStatus.DRAFT:
            return
        locked = sorted(
            k for k in DRAFT_ONLY_FIELDS & changes.keys() if changes[k] != getattr(auction, k)
        )
        if locked or apply_to_teams:
            what = ", ".join(k.replace("_", " ") for k in locked) or "team points"
            raise ConflictError(f"The auction has started, so {what} can't change any more.")

    def _check_rules(self, auction: Auction, changes: dict[str, Any]) -> None:
        """Check the rules as they will be after the change, all together."""
        new_increment = changes.get("increment", auction.increment)
        if new_increment != auction.increment and auction.phase != AuctionPhase.IDLE:
            raise ConflictError("The increment can be changed between players, not during one.")
        timer_changed = any(
            k in changes and changes[k] != getattr(auction, k)
            for k in ("timer_enabled", "timer_seconds")
        )
        if timer_changed and auction.phase != AuctionPhase.IDLE:
            raise ConflictError("The timer can be changed between players, not during one.")
        min_players = changes.get("min_players", auction.min_players)
        max_players = changes.get("max_players", auction.max_players)
        if min_players > max_players:
            raise ServiceError(
                f"Minimum players ({min_players}) can't be more than the maximum ({max_players})."
            )
        timer_seconds = changes.get("timer_seconds", auction.timer_seconds)
        reset = changes.get("late_bid_reset_seconds", auction.late_bid_reset_seconds)
        if reset is not None and reset > timer_seconds:
            raise ServiceError(
                f"The late-bid reset ({reset} s) can't be longer "
                f"than the timer ({timer_seconds} s)."
            )
        if "tier_limits" in changes:
            changes["tier_limits"] = clean_tier_limits(changes["tier_limits"], max_players)
            self._check_tiers_in_use(auction, changes["tier_limits"])
        elif "max_players" in changes:
            clean_tier_limits(auction.tier_limits or {}, max_players)
        if {"max_players", "tier_limits"} & changes.keys():
            self._check_existing_squads(auction, max_players, changes.get("tier_limits"))

    def _check_tiers_in_use(self, auction: Auction, new_limits: dict[str, int]) -> None:
        """A tier can't be removed while players still use it."""
        if self.lots is None or not new_limits:
            return
        known = {t.casefold() for t in new_limits}
        used = sorted(
            {p.tier for p in self.lots.list_for_auction(auction.id) if p.tier}, key=str.casefold
        )
        missing = [t for t in used if t.casefold() not in known]
        if missing:
            raise ServiceError(
                f"Players still use tier {', '.join(missing)}. "
                "Change those players first, or keep the tier."
            )

    def _check_existing_squads(
        self, auction: Auction, max_players: int, limits: dict[str, int] | None
    ) -> None:
        """Pre-assigned captains must still fit the new squad and tier limits."""
        if self.teams is None:
            return
        tier_limits = limits if limits is not None else (auction.tier_limits or {})
        for team in self.teams.list_for_auction(auction.id):
            squad = self.teams.drafted_players(team.id)
            problems = squad_limit_breaks(team.name, squad, max_players, tier_limits)
            if problems:
                raise ServiceError(f"{problems[0]} Unassign a captain first, or raise the limit.")

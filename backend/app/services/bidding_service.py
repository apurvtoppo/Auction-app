"""Every bid is validated here (CLAUDE.md, SPEC.md sections 4.1, 4.2 and 4.4).

A bid is accepted only when all of these hold:
- the user holds the Bidder role and owns a team in this auction (or a "Simulate bidders"
  bot plays a team with no connected owner: same checks from here on);
- the auction is live (not draft, paused or completed);
- a player is on stage and bidding is open (bidding, Going 1 or Going 2);
- the amount is exactly the next bid: base points for the first bid, then high bid + increment;
- the team doesn't already hold the highest bid (no self-outbid);
- the team has room in its squad and in the player's tier;
- the team can afford it and still fill its minimum squad:
  max bid = points left - (players still needed for the minimum - 1) x lowest base points
  among the players still to come.

Callers run this inside the auction's lock, so bids are handled one at a time, in order.
"""

from app.models.auction import Auction, AuctionPhase, AuctionStatus, Bid, Lot, LotStatus, Team
from app.models.user import Role, User
from app.repositories.auction_repository import (
    AuctionRepository,
    BidRepository,
    LotRepository,
    TeamRepository,
)
from app.schemas.live import BidEligibility
from app.services import auction_timer
from app.services.clock import Clock
from app.services.errors import ConflictError, ForbiddenError, NotFoundError, ServiceError
from app.services.player_order_service import first_round
from app.services.squad_rules import squad_block_reason

OPEN_PHASES = frozenset({AuctionPhase.BIDDING, AuctionPhase.GOING_1, AuctionPhase.GOING_2})
STILL_TO_COME = frozenset({LotStatus.AVAILABLE, LotStatus.UNSOLD})


def next_amount(auction: Auction, lot: Lot, high_bid: Bid | None) -> int:
    """The only amount the next bid can be (SPEC.md section 4.1)."""
    return lot.base_points if high_bid is None else high_bid.amount + auction.increment


def max_bid(points_left: int, squad_size: int, min_players: int, lowest_base: int) -> int:
    """The most a team may bid now and still afford its minimum squad (SPEC.md 4.1).

    The player on stage fills one of the missing places, so only the others are reserved.
    """
    needed = max(0, min_players - squad_size)
    return points_left - max(0, needed - 1) * lowest_base


class BiddingService:
    """Check and record bids."""

    def __init__(
        self,
        auctions: AuctionRepository,
        lots: LotRepository,
        teams: TeamRepository,
        bids: BidRepository,
        clock: Clock,
    ) -> None:
        self.auctions = auctions
        self.lots = lots
        self.teams = teams
        self.bids = bids
        self.clock = clock

    # ----- public -----

    def eligibility(self, auction_id: int, user: User) -> BidEligibility:
        """Can this bidder's team make the next bid? Drives the Bid button (a hint only)."""
        auction = self._auction(auction_id)
        team = self._own_team(auction, user, required=False)
        if team is None:
            return BidEligibility(
                team_id=None,
                can_bid=False,
                reason="You don't have a team in this auction.",
                next_amount=None,
                max_bid=None,
                points_left=None,
            )
        squad = self.teams.drafted_players(team.id)
        left = self.points_left(team, squad)
        lot = self._current_lot(auction)
        if lot is None:
            reason = self._auction_block_reason(auction, None)
            return BidEligibility(
                team_id=team.id,
                can_bid=False,
                reason=reason,
                next_amount=None,
                max_bid=None,
                points_left=left,
            )
        high = self.bids.last_for_lot(lot.id)
        amount = next_amount(auction, lot, high)
        limit = max_bid(left, len(squad), auction.min_players, self.lowest_base_to_come(auction))
        reason = self._auction_block_reason(auction, lot) or self._team_block_reason(
            auction, team, squad, lot, high, amount, left, limit
        )
        return BidEligibility(
            team_id=team.id,
            can_bid=reason is None,
            reason=reason,
            next_amount=amount,
            max_bid=limit,
            points_left=left,
        )

    def place_bid(self, auction_id: int, user: User, amount: int) -> Bid:
        """Validate and record one bid. A bid during Going returns the player to open bidding."""
        if Role.BIDDER not in user.roles:
            raise ForbiddenError("Only bidders can bid.")
        auction = self._auction(auction_id)
        team = self._own_team(auction, user, required=True)
        assert team is not None
        lot = self._current_lot(auction)
        reason = self._auction_block_reason(auction, lot)
        if reason:
            raise ConflictError(reason)
        assert lot is not None
        high = self.bids.last_for_lot(lot.id)
        expected = next_amount(auction, lot, high)
        if amount < expected:
            raise ConflictError(f"You were outbid. The next bid is {expected} points.")
        if amount > expected:
            raise ServiceError(
                f"Bids go up by {auction.increment} points. The next bid is {expected} points."
            )
        return self._record(auction, team, lot, high, amount, user.id)

    def place_bot_bid(self, auction_id: int, team_id: int, amount: int) -> Bid:
        """A "Simulate bidders" bot bids for `team_id`. Exactly the same checks as a person.

        Which teams a bot may play (no connected owner) is decided by the caller.
        """
        auction = self._auction(auction_id)
        team = self.teams.get(team_id)
        if team is None or team.auction_id != auction.id:
            raise NotFoundError("Team not found.")
        lot = self._current_lot(auction)
        reason = self._auction_block_reason(auction, lot)
        if reason:
            raise ConflictError(reason)
        assert lot is not None
        high = self.bids.last_for_lot(lot.id)
        expected = next_amount(auction, lot, high)
        if amount != expected:
            raise ConflictError(f"The next bid is {expected} points.")
        return self._record(auction, team, lot, high, amount, None)

    def team_eligibility(self, auction: Auction, team: Team) -> tuple[int | None, int, str | None]:
        """(next amount, max bid, reason it can't bid or None) for one team, right now."""
        lot = self._current_lot(auction)
        squad = self.teams.drafted_players(team.id)
        left = self.points_left(team, squad)
        limit = max_bid(left, len(squad), auction.min_players, self.lowest_base_to_come(auction))
        if lot is None:
            return None, limit, self._auction_block_reason(auction, None)
        high = self.bids.last_for_lot(lot.id)
        amount = next_amount(auction, lot, high)
        reason = self._auction_block_reason(auction, lot) or self._team_block_reason(
            auction, team, squad, lot, high, amount, left, limit
        )
        return amount, limit, reason

    def _record(
        self,
        auction: Auction,
        team: Team,
        lot: Lot,
        high: Bid | None,
        amount: int,
        user_id: int | None,
    ) -> Bid:
        """Check the team's limits, then save the bid. Shared by people and bots."""
        squad = self.teams.drafted_players(team.id)
        left = self.points_left(team, squad)
        limit = max_bid(left, len(squad), auction.min_players, self.lowest_base_to_come(auction))
        reason = self._team_block_reason(auction, team, squad, lot, high, amount, left, limit)
        if reason:
            raise ConflictError(reason)

        now = self.clock.now_ms()
        bid = self.bids.add(
            Bid(
                auction_id=auction.id,
                lot_id=lot.id,
                team_id=team.id,
                user_id=user_id,
                amount=amount,
            )
        )
        auction.phase = AuctionPhase.BIDDING
        auction_timer.start(auction, now)  # every bid restarts the clock at the full time
        self.bids.commit()
        return bid

    # ----- shared helpers (also used by the live auction service) -----

    @staticmethod
    def points_left(team: Team, squad: list[Lot]) -> int:
        return team.points_budget - sum(p.sold_points or 0 for p in squad)

    def lowest_base_to_come(self, auction: Auction) -> int:
        """Lowest base points among players not yet sold and not on stage (0 if none)."""
        lots = self.lots.list_for_auction(auction.id)
        left_out = first_round(auction, lots).left_out_ids()
        bases = [
            p.base_points
            for p in lots
            if p.status in STILL_TO_COME and not p.is_captain and p.id not in left_out
        ]
        return min(bases, default=0)

    def team_block_reason(
        self, auction: Auction, team: Team, lot: Lot, high: Bid | None
    ) -> str | None:
        """Why `team` can't take `lot` at its current price, or None. Used again at Sell."""
        squad = self.teams.drafted_players(team.id)
        left = self.points_left(team, squad)
        amount = high.amount if high else next_amount(auction, lot, None)
        limit = max_bid(left, len(squad), auction.min_players, self.lowest_base_to_come(auction))
        return self._team_block_reason(auction, team, squad, lot, None, amount, left, limit)

    # ----- private -----

    def _auction(self, auction_id: int) -> Auction:
        auction = self.auctions.get(auction_id)
        if auction is None:
            raise NotFoundError("Auction not found.")
        return auction

    def _current_lot(self, auction: Auction) -> Lot | None:
        return self.lots.get(auction.current_lot_id) if auction.current_lot_id else None

    def _own_team(self, auction: Auction, user: User, *, required: bool) -> Team | None:
        for team in self.teams.list_owned_by(user.id):
            if team.auction_id == auction.id:
                return team
        if required:
            raise ForbiddenError("You don't have a team in this auction.")
        return None

    @staticmethod
    def _auction_block_reason(auction: Auction, lot: Lot | None) -> str | None:
        """Reasons nobody can bid right now."""
        if auction.status == AuctionStatus.DRAFT:
            return "The auction hasn't started yet."
        if auction.status == AuctionStatus.COMPLETED:
            return "The auction has ended."
        if auction.status == AuctionStatus.PAUSED:
            return "The auction is paused."
        if lot is None:
            return "No player is up right now."
        if auction.phase == AuctionPhase.SHOWING:
            return f"Bidding for {lot.name} hasn't started yet."
        if auction.phase not in OPEN_PHASES:
            return f"Bidding for {lot.name} has closed."
        return None

    @staticmethod
    def _team_block_reason(
        auction: Auction,
        team: Team,
        squad: list[Lot],
        lot: Lot,
        high: Bid | None,
        amount: int,
        left: int,
        limit: int,
    ) -> str | None:
        """Reasons this team can't make this bid."""
        if high is not None and high.team_id == team.id:
            return "You already have the highest bid."
        squad_reason = squad_block_reason(
            team.name, squad, lot, auction.max_players, auction.tier_limits or {}
        )
        if squad_reason:
            return squad_reason
        if amount > left:
            return f"Not enough points: the bid is {amount} and {team.name} has {left} left."
        if amount > limit:
            needed = auction.min_players - len(squad)
            return (
                f"{team.name} can bid at most {limit} points now, to keep enough for "
                f"{needed - 1} more players to reach the minimum squad of {auction.min_players}."
            )
        return None

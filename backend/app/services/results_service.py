"""Auction results (SPEC.md sections 4.7 and 5).

Each team's squad with the price paid for every player, points spent and left, and a warning
for teams below the minimum squad. Unsold players and players never put up are listed apart.
Results can be read at any time; they are `final` once the auction has ended.
"""

from app.models.appearance import image_url
from app.models.auction import Auction, AuctionStatus, Lot, LotStatus, Team
from app.repositories.auction_repository import AuctionRepository, LotRepository, TeamRepository
from app.repositories.user_repository import UserRepository
from app.schemas.results import (
    AuctionResults,
    PlayerOutcome,
    ResultPlayer,
    ResultTeam,
    ResultTotals,
)
from app.services.errors import NotFoundError


def outcome_of(lot: Lot) -> PlayerOutcome:
    if lot.status == LotStatus.SOLD:
        return "captain" if lot.is_captain else "sold"
    if lot.status == LotStatus.UNSOLD:
        return "unsold"
    return "not_auctioned"


class ResultsService:
    """Builds the results page and the data the export writes."""

    def __init__(
        self,
        auctions: AuctionRepository,
        lots: LotRepository,
        teams: TeamRepository,
        users: UserRepository,
    ) -> None:
        self.auctions = auctions
        self.lots = lots
        self.teams = teams
        self.users = users

    def results(self, auction_id: int) -> AuctionResults:
        """Every squad with prices paid, the unsold list, and totals."""
        auction = self.auctions.get(auction_id)
        if auction is None:
            raise NotFoundError("Auction not found.")
        teams = self.teams.list_for_auction(auction_id)
        names = {t.id: t.name for t in teams}
        players = [self._player(p, names) for p in self.lots.list_for_auction(auction_id)]
        result_teams = [self._team(auction, t, players) for t in teams]
        drafted = [p for p in players if p.outcome == "sold"]
        return AuctionResults(
            auction_id=auction.id,
            name=auction.name,
            status=auction.status,
            final=auction.status == AuctionStatus.COMPLETED,
            min_players=auction.min_players,
            max_players=auction.max_players,
            teams=result_teams,
            unsold=[p for p in players if p.outcome == "unsold"],
            not_auctioned=[p for p in players if p.outcome == "not_auctioned"],
            totals=ResultTotals(
                players=len(players),
                sold=len(drafted),
                captains=sum(1 for p in players if p.outcome == "captain"),
                unsold=sum(1 for p in players if p.outcome == "unsold"),
                not_auctioned=sum(1 for p in players if p.outcome == "not_auctioned"),
                points_spent=sum(t.points_spent for t in result_teams),
                top_buy=max(drafted, key=lambda p: (p.points or 0, -p.position), default=None),
            ),
        )

    # ----- helpers -----

    @staticmethod
    def _player(lot: Lot, team_names: dict[int, str]) -> ResultPlayer:
        outcome = outcome_of(lot)
        drafted = outcome in ("sold", "captain")
        return ResultPlayer(
            id=lot.id,
            position=lot.position,
            name=lot.name,
            category=lot.category,
            tier=lot.tier,
            base_points=lot.base_points,
            outcome=outcome,
            photo_url=lot.photo_url,
            team_id=lot.sold_team_id if drafted else None,
            team_name=team_names.get(lot.sold_team_id) if drafted and lot.sold_team_id else None,
            points=(lot.sold_points or 0) if drafted else None,
        )

    def _team(self, auction: Auction, team: Team, players: list[ResultPlayer]) -> ResultTeam:
        squad = [p for p in players if p.team_id == team.id]
        squad.sort(key=lambda p: (p.outcome != "captain", -(p.points or 0), p.position))
        spent = sum(p.points or 0 for p in squad)
        owner = self.users.get_by_id(team.owner_user_id) if team.owner_user_id else None
        short = max(0, auction.min_players - len(squad))
        return ResultTeam(
            id=team.id,
            name=team.name,
            colour=team.colour,
            logo=team.logo,
            logo_url=image_url(team.logo_image_id),
            owner_name=owner.display_name if owner else None,
            points_budget=team.points_budget,
            points_spent=spent,
            points_left=team.points_budget - spent,
            players=squad,
            player_count=len(squad),
            tier_counts=self._tiers(squad),
            below_minimum=short > 0,
            players_short=short,
        )

    @staticmethod
    def _tiers(squad: list[ResultPlayer]) -> dict[str, int]:
        """Players per tier (ignoring case), keeping the first spelling seen."""
        counts: dict[str, int] = {}
        labels: dict[str, str] = {}
        for p in squad:
            key = p.tier.strip().casefold()
            if not key:
                continue
            label = labels.setdefault(key, p.tier.strip())
            counts[label] = counts.get(label, 0) + 1
        return counts

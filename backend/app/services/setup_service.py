"""The admin's auction setup page: rules, teams and players in one view, plus readiness checks."""

from app.models.auction import LotStatus
from app.repositories.auction_repository import LotRepository
from app.schemas.auction import AuctionOut, AuctionSetup, PlayerOut, SetupCheck, TeamOut
from app.services.auction_service import AuctionService
from app.services.team_service import TeamService


class SetupService:
    """Build the setup overview and list what still needs fixing before the auction starts."""

    def __init__(self, auctions: AuctionService, teams: TeamService, lots: LotRepository) -> None:
        self.auctions = auctions
        self.teams = teams
        self.lots = lots

    def overview(self, auction_id: int) -> AuctionSetup:
        auction = self.auctions.get(auction_id)
        teams = self.teams.list_teams(auction_id)
        players = self.lots.list_for_auction(auction_id)
        captains = [p for p in players if p.is_captain]
        unassigned = [p for p in captains if p.sold_team_id is None]
        to_auction = [p for p in players if not p.is_captain and p.status == LotStatus.AVAILABLE]
        tiers: dict[str, int] = {}
        for p in players:
            if p.tier:
                tiers[p.tier] = tiers.get(p.tier, 0) + 1

        checks = self._checks(
            teams,
            to_auction_count=len(to_auction),
            lowest_base=min((p.base_points for p in to_auction), default=0),
            unassigned_captains=len(unassigned),
            min_players=auction.min_players,
        )
        return AuctionSetup(
            auction=AuctionOut.model_validate(auction),
            teams=teams,
            player_count=len(players),
            captain_count=len(captains),
            unassigned_captains=[PlayerOut.model_validate(p) for p in unassigned],
            tiers_in_use=tiers,
            checks=checks,
            ready=not any(c.level == "error" for c in checks),
        )

    @staticmethod
    def _checks(
        teams: list[TeamOut],
        *,
        to_auction_count: int,
        lowest_base: int,
        unassigned_captains: int,
        min_players: int,
    ) -> list[SetupCheck]:
        """Errors block the start of the auction; warnings are worth a look."""
        checks: list[SetupCheck] = []
        if len(teams) < 2:
            checks.append(SetupCheck(level="error", message="Add at least 2 teams."))
        if to_auction_count == 0:
            checks.append(SetupCheck(level="error", message="There are no players to auction yet."))
        if unassigned_captains:
            noun = "captain isn't" if unassigned_captains == 1 else "captains aren't"
            checks.append(
                SetupCheck(
                    level="error",
                    message=f"{unassigned_captains} {noun} assigned to a team yet.",
                )
            )
        for team in teams:
            if team.owner_user_id is None:
                checks.append(SetupCheck(level="warning", message=f"{team.name} has no bidder."))
        needed_total = 0
        for team in teams:
            needed = max(0, min_players - len(team.players))
            needed_total += needed
            if needed and needed * lowest_base > team.points_left:
                checks.append(
                    SetupCheck(
                        level="warning",
                        message=(
                            f"{team.name} has {team.points_left} points, but {needed} players "
                            f"at the lowest base of {lowest_base} cost {needed * lowest_base}."
                        ),
                    )
                )
        if teams and needed_total > to_auction_count:
            checks.append(
                SetupCheck(
                    level="warning",
                    message=(
                        f"Teams need {needed_total} more players to reach the minimum squad, "
                        f"but only {to_auction_count} are up for auction."
                    ),
                )
            )
        return checks

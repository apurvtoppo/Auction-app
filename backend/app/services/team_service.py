"""Teams, their points and owners, and captain pre-assignment (SPEC.md sections 3, 4.1, 4.3).

- The admin creates teams with a name, colour, logo and points. Points default to the
  auction's starting points and can be adjusted per team while the auction is a draft.
- A team's owner must hold the Bidder role and owns at most one team per auction.
- The team's own bidder may rename it (SPEC.md section 2).
- Captains are not auctioned: the admin assigns each one to a team at 0 points before the
  auction starts. Captains count towards squad size and tier limits.
"""

from typing import Any

from app.models.appearance import image_url
from app.models.auction import Auction, AuctionStatus, Lot, LotStatus, Team
from app.models.user import Role, User
from app.repositories.auction_repository import AuctionRepository, LotRepository, TeamRepository
from app.repositories.user_repository import UserRepository
from app.schemas.auction import TeamCreate, TeamOut, TeamPlayerOut, TeamUpdate
from app.services import formation as formations
from app.services.errors import ConflictError, NotFoundError, ServiceError
from app.services.squad_rules import squad_block_reason


class TeamService:
    """Create, edit and delete teams, assign owners, and pre-assign captains."""

    def __init__(
        self,
        auctions: AuctionRepository,
        teams: TeamRepository,
        lots: LotRepository,
        users: UserRepository,
    ) -> None:
        self.auctions = auctions
        self.teams = teams
        self.lots = lots
        self.users = users

    # ----- reading -----

    def list_teams(self, auction_id: int) -> list[TeamOut]:
        self._auction(auction_id)
        return self.views(self.teams.list_for_auction(auction_id))

    def teams_owned_by(self, user: User) -> list[TeamOut]:
        """The teams a bidder owns, one per auction at most."""
        return self.views(self.teams.list_owned_by(user.id))

    def views(self, teams: list[Team]) -> list[TeamOut]:
        """Teams with owner names, drafted players and points left."""
        owners = {
            u.id: u.display_name
            for u in self.users.list_by_ids([t.owner_user_id for t in teams if t.owner_user_id])
        }
        result: list[TeamOut] = []
        auctions: dict[int, Auction] = {}
        for team in teams:
            if team.auction_id not in auctions:
                auctions[team.auction_id] = self._auction(team.auction_id)
            low, high = auctions[team.auction_id].min_players, auctions[team.auction_id].max_players
            squad = self.teams.drafted_players(team.id)
            spent = sum(p.sold_points or 0 for p in squad)
            result.append(
                TeamOut(
                    id=team.id,
                    auction_id=team.auction_id,
                    name=team.name,
                    colour=team.colour,
                    logo=team.logo,
                    logo_url=image_url(team.logo_image_id),
                    points_budget=team.points_budget,
                    points_left=team.points_budget - spent,
                    owner_user_id=team.owner_user_id,
                    owner_name=owners.get(team.owner_user_id) if team.owner_user_id else None,
                    formation=formations.resolve(team.formation, low, high),
                    formation_options=formations.formations_for(low, high),
                    side_size=formations.side_size(low, high),
                    substitutes=formations.substitutes(low, high),
                    players=[
                        TeamPlayerOut(
                            id=p.id,
                            name=p.name,
                            tier=p.tier,
                            category=p.category,
                            points=p.sold_points or 0,
                            is_captain=p.is_captain,
                        )
                        for p in squad
                    ],
                )
            )
        return result

    # ----- admin edits -----

    def create_team(self, auction_id: int, data: TeamCreate) -> TeamOut:
        """Add a team. Only while the auction is a draft."""
        auction = self._auction(auction_id)
        self._require_draft(auction, "Teams can only be added before the auction starts.")
        fields = self._clean(auction, data.model_dump(), team=None)
        if fields["points_budget"] is None:
            fields["points_budget"] = auction.starting_points
        return self.views([self.teams.create(auction_id, fields)])[0]

    def update_team(self, auction_id: int, team_id: int, data: TeamUpdate) -> TeamOut:
        """Admin edit. Points change only in draft; name, colour, logo and owner until the end."""
        auction = self._auction(auction_id)
        team = self._team(auction, team_id)
        self._require_not_completed(auction)
        changes = data.model_dump(exclude_unset=True)
        for key in [k for k, v in changes.items() if v is None and k != "owner_user_id"]:
            del changes[key]
        if "points_budget" in changes and changes["points_budget"] != team.points_budget:
            self._require_draft(auction, "Team points can't change once the auction has started.")
        changes = self._clean(auction, changes, team=team)
        return self.views([self.teams.update(team, changes) if changes else team])[0]

    def delete_team(self, auction_id: int, team_id: int) -> None:
        """Delete a team. Only in draft; its captains go back to the unassigned list."""
        auction = self._auction(auction_id)
        team = self._team(auction, team_id)
        self._require_draft(auction, "Teams can't be deleted once the auction has started.")
        self.teams.delete(team)

    def rename_own_team(self, user: User, team_id: int, name: str) -> TeamOut:
        """A bidder renames the team they own (SPEC.md section 2)."""
        team = self.teams.get(team_id)
        if team is None or team.owner_user_id != user.id:
            raise NotFoundError("You don't own that team.")
        auction = self._auction(team.auction_id)
        self._require_not_completed(auction)
        changes = self._clean(auction, {"name": name}, team=team)
        return self.views([self.teams.update(team, changes)])[0]

    def set_own_formation(self, user: User, team_id: int, formation: str) -> TeamOut:
        """A bidder picks their team's formation for the squad pitch. It is a guide only."""
        team = self.teams.get(team_id)
        if team is None or team.owner_user_id != user.id:
            raise NotFoundError("You don't own that team.")
        auction = self._auction(team.auction_id)
        self._require_not_completed(auction)
        options = formations.formations_for(auction.min_players, auction.max_players)
        if formation not in options:
            raise ServiceError(f"Pick one of these formations: {', '.join(options)}.")
        return self.views([self.teams.update(team, {"formation": formation})])[0]

    def assign_captain(self, auction_id: int, player_id: int, team_id: int | None) -> Lot:
        """Put a captain in a team at 0 points, or take them out (`team_id=None`). Draft only."""
        auction = self._auction(auction_id)
        self._require_draft(auction, "Captains are assigned before the auction starts.")
        lot = self.lots.get(player_id)
        if lot is None or lot.auction_id != auction.id:
            raise NotFoundError("Player not found.")
        if not lot.is_captain:
            raise ServiceError(f"{lot.name} is not a captain. Only captains are pre-assigned.")
        if team_id is None:
            return self.lots.update(
                lot, {"sold_team_id": None, "sold_points": None, "status": LotStatus.AVAILABLE}
            )
        team = self._team(auction, team_id)
        if lot.sold_team_id == team.id:
            return lot
        squad = self.teams.drafted_players(team.id)
        reason = squad_block_reason(
            team.name, squad, lot, auction.max_players, auction.tier_limits or {}
        )
        if reason:
            raise ConflictError(reason)
        return self.lots.update(
            lot, {"sold_team_id": team.id, "sold_points": 0, "status": LotStatus.SOLD}
        )

    # ----- helpers -----

    def _auction(self, auction_id: int) -> Auction:
        auction = self.auctions.get(auction_id)
        if auction is None:
            raise NotFoundError("Auction not found.")
        return auction

    def _team(self, auction: Auction, team_id: int) -> Team:
        team = self.teams.get(team_id)
        if team is None or team.auction_id != auction.id:
            raise NotFoundError("Team not found.")
        return team

    @staticmethod
    def _require_draft(auction: Auction, message: str) -> None:
        if auction.status != AuctionStatus.DRAFT:
            raise ConflictError(message)

    @staticmethod
    def _require_not_completed(auction: Auction) -> None:
        if auction.status == AuctionStatus.COMPLETED:
            raise ConflictError("This auction has ended, so its teams can't change.")

    def _clean(self, auction: Auction, fields: dict[str, Any], team: Team | None) -> dict[str, Any]:
        """Trim text, keep team names unique, and check the owner is a free bidder."""
        clean = dict(fields)
        if "name" in clean:
            clean["name"] = clean["name"].strip()
            if not clean["name"]:
                raise ServiceError("Team name can't be blank.")
            self._check_unique_name(auction, clean["name"], team)
        if "logo" in clean:
            clean["logo"] = clean["logo"].strip()
        if "colour" in clean:
            clean["colour"] = clean["colour"].lower()
        if clean.get("owner_user_id") is not None:
            self._check_owner(auction, clean["owner_user_id"], team)
        return clean

    def _check_unique_name(self, auction: Auction, name: str, team: Team | None) -> None:
        for other in self.teams.list_for_auction(auction.id):
            if other.id != (team.id if team else None) and other.name.casefold() == name.casefold():
                raise ConflictError(f"There is already a team called '{other.name}'.")

    def _check_owner(self, auction: Auction, user_id: int, team: Team | None) -> None:
        owner = self.users.get_by_id(user_id)
        if owner is None or not owner.is_active:
            raise NotFoundError("That user doesn't exist.")
        if Role.BIDDER not in owner.roles:
            raise ServiceError(f"{owner.display_name} needs the Bidder role to own a team.")
        for other in self.teams.list_for_auction(auction.id):
            if other.owner_user_id == user_id and other.id != (team.id if team else None):
                raise ConflictError(f"{owner.display_name} already owns {other.name}.")

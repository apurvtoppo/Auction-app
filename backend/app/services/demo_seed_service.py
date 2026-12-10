"""The demo auction used for the dress rehearsal (SPEC.md section 10, criteria 3 to 6).

It creates, through the normal services so every rule is checked:
- 5 users with known PINs: 1 auctioneer, 3 bidders, 1 spectator (the admin comes from .env);
- 1 draft football auction with 30 players (goalkeepers, defenders, midfielders, forwards) in
  tiers A, B and C, and squad and tier limits;
- 3 teams, each owned by one of the bidders.

Running it again resets the demo users' PINs and roles. With `reset=True` the demo auction is
deleted and made again from scratch; without it an existing demo auction is left alone.
"""

from dataclasses import dataclass

from sqlalchemy.orm import Session

from app.models.auction import Auction
from app.models.user import Role, User
from app.repositories.auction_repository import AuctionRepository, LotRepository, TeamRepository
from app.repositories.user_repository import UserRepository
from app.schemas.auction import AuctionRulesUpdate, PlayerCreate, TeamCreate
from app.services.auction_service import AuctionService
from app.services.auth_service import normalise_username
from app.services.player_service import PlayerService
from app.services.team_service import TeamService
from app.services.user_service import UserService

DEMO_AUCTION_NAME = "Cognizant Football League Auction (demo)"


@dataclass(frozen=True)
class DemoUser:
    username: str
    display_name: str
    pin: str
    roles: tuple[Role, ...]


AUCTIONEER = DemoUser("auctioneer", "Asha (Auctioneer)", "2222", (Role.AUCTIONEER,))
BIDDERS = (
    DemoUser("bidder1", "Bina (Bidder)", "3331", (Role.BIDDER,)),
    DemoUser("bidder2", "Chetan (Bidder)", "3332", (Role.BIDDER,)),
    DemoUser("bidder3", "Divya (Bidder)", "3333", (Role.BIDDER,)),
)
# Spectators need no PIN; "4444" is kept so old notes still work (a spectator's PIN is ignored).
SPECTATOR = DemoUser("spectator", "Esha (Spectator)", "4444", (Role.SPECTATOR,))
DEMO_USERS = (AUCTIONEER, *BIDDERS, SPECTATOR)

# (name, colour, logo); team i is owned by BIDDERS[i].
TEAMS = (
    ("Mumbai Mariners FC", "#2563eb", "⚓"),
    ("Delhi Thunder FC", "#dc2626", "⚡"),
    ("Chennai Tuskers FC", "#ca8a04", "🐘"),
)

# 30 football players: (name, position, tier, base points, country, age, preferred foot).
# Tier A players cost the most, and each team may hold at most two of them.
PLAYERS = (
    ("Rafael Costa", "Forward", "A", 200, "Brazil", 26, "Right"),
    ("Arjun Menon", "Midfielder", "A", 200, "India", 24, "Right"),
    ("Kai Lindqvist", "Defender", "A", 200, "Sweden", 28, "Left"),
    ("Mateo Herrera", "Forward", "A", 200, "Argentina", 23, "Left"),
    ("Yusuf Adeyemi", "Midfielder", "A", 200, "Nigeria", 25, "Right"),
    ("Lukas Brandt", "Goalkeeper", "A", 200, "Germany", 29, "Right"),
    ("Sunil Thapa", "Forward", "B", 100, "Nepal", 22, "Right"),
    ("Tomas Novak", "Defender", "B", 100, "Czechia", 27, "Right"),
    ("Hiro Tanaka", "Midfielder", "B", 100, "Japan", 24, "Both"),
    ("Pierre Lambert", "Midfielder", "B", 100, "France", 30, "Left"),
    ("Daniel Mensah", "Defender", "B", 100, "Ghana", 26, "Right"),
    ("Vikram Bhutia", "Goalkeeper", "B", 100, "India", 31, "Right"),
    ("Luis Ortega", "Forward", "B", 100, "Spain", 21, "Left"),
    ("Sean Gallagher", "Defender", "B", 100, "Ireland", 29, "Right"),
    ("Omar Haddad", "Midfielder", "B", 100, "Morocco", 23, "Right"),
    ("Jae-won Park", "Forward", "B", 100, "South Korea", 25, "Right"),
    ("Nikhil Fernandes", "Midfielder", "B", 100, "India", 22, "Left"),
    ("Marco Rossi", "Defender", "B", 100, "Italy", 32, "Right"),
    ("Aditya Rawat", "Forward", "C", 50, "India", 20, "Right"),
    ("Ben Whitaker", "Goalkeeper", "C", 50, "England", 24, "Left"),
    ("Joel Pinto", "Defender", "C", 50, "India", 21, "Right"),
    ("Samuel Okoro", "Midfielder", "C", 50, "Nigeria", 19, "Right"),
    ("Ravi Lalremsanga", "Forward", "C", 50, "India", 23, "Left"),
    ("Erik Johansen", "Defender", "C", 50, "Norway", 27, "Right"),
    ("Carlos Mendes", "Midfielder", "C", 50, "Portugal", 20, "Right"),
    ("Imran Siddiqui", "Defender", "C", 50, "India", 25, "Left"),
    ("Ahmed Karim", "Midfielder", "C", 50, "Egypt", 22, "Right"),
    ("Liam Doyle", "Forward", "C", 50, "Scotland", 24, "Right"),
    ("Kevin D'Souza", "Goalkeeper", "C", 50, "India", 26, "Right"),
    ("Tariq Al-Sayed", "Defender", "C", 50, "Qatar", 21, "Left"),
)

RULES = AuctionRulesUpdate(
    theme="ipl",
    starting_points=2000,
    increment=20,
    timer_seconds=60,
    min_players=6,
    max_players=10,
    tier_limits={"A": 2, "B": 4, "C": 5},
)


@dataclass
class DemoSeedResult:
    auction: Auction
    created: bool
    users: list[User]


class DemoSeedService:
    """Create (or refresh) the demo users and the demo auction."""

    def __init__(self, db: Session) -> None:
        self.user_repo = UserRepository(db)
        self.auction_repo = AuctionRepository(db)
        team_repo = TeamRepository(db)
        lot_repo = LotRepository(db)
        self.users = UserService(self.user_repo, team_repo)
        self.auctions = AuctionService(self.auction_repo, lot_repo, team_repo)
        self.players = PlayerService(self.auction_repo, lot_repo)
        self.teams = TeamService(self.auction_repo, team_repo, lot_repo, self.user_repo)

    def run(self, reset: bool = False) -> DemoSeedResult:
        """Make sure the demo users exist with the listed PINs, then build the demo auction."""
        users = [self._ensure_user(u) for u in DEMO_USERS]
        existing = self.auction_repo.find_by_name(DEMO_AUCTION_NAME)
        if existing and not reset:
            return DemoSeedResult(existing[0], created=False, users=users)
        for auction in existing:
            self.auction_repo.delete(auction)
        return DemoSeedResult(self._build_auction(users), created=True, users=users)

    def _ensure_user(self, spec: DemoUser) -> User:
        """Create the user, or put an existing one back to the demo PIN and roles."""
        user = self.user_repo.get_by_username(normalise_username(spec.username))
        if user is None:
            return self.users.create_user(
                spec.username, spec.display_name, spec.pin, list(spec.roles)
            )
        self.users.update_user(user.id, spec.display_name, spec.pin)
        if not user.is_active:
            self.user_repo.update(user, {"is_active": True})
        return self.users.set_roles(user.id, list(spec.roles))

    def _build_auction(self, users: list[User]) -> Auction:
        auction = self.auctions.create(DEMO_AUCTION_NAME, {})
        auction = self.auctions.update_rules(auction.id, RULES)
        for name, category, tier, base, country, age, foot in PLAYERS:
            self.players.add_player(
                auction.id,
                PlayerCreate(
                    name=name,
                    category=category,
                    tier=tier,
                    base_points=base,
                    attributes={"Country": country, "Age": str(age), "Preferred foot": foot},
                ),
            )
        by_name = {u.username: u for u in users}
        for (name, colour, logo), bidder in zip(TEAMS, BIDDERS, strict=True):
            self.teams.create_team(
                auction.id,
                TeamCreate(
                    name=name, colour=colour, logo=logo, owner_user_id=by_name[bidder.username].id
                ),
            )
        return auction

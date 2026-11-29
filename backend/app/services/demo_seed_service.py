"""The demo auction used for the dress rehearsal (SPEC.md section 10, criteria 3 to 6).

It creates, through the normal services so every rule is checked:
- 5 users with known PINs: 1 auctioneer, 3 bidders, 1 spectator (the admin comes from .env);
- 1 draft auction with 10 players in tiers A, B and C, and squad and tier limits;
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

DEMO_AUCTION_NAME = "Demo auction"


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
    ("Mumbai Mavericks", "#2563eb", "🦈"),
    ("Delhi Dynamos", "#dc2626", "🔥"),
    ("Chennai Chargers", "#ca8a04", "⚡"),
)

# Tier A players cost the most, and each team may hold only one of them.
PLAYERS = (
    ("Arjun Rao", "Batter", "A", 200, "India"),
    ("Kabir Mehta", "Bowler", "A", 200, "India"),
    ("Liam Foster", "All-rounder", "A", 200, "England"),
    ("Rohan Iyer", "Wicketkeeper", "B", 100, "India"),
    ("Sam Okafor", "Bowler", "B", 100, "South Africa"),
    ("Vikram Shah", "Batter", "B", 100, "India"),
    ("Noah Williams", "All-rounder", "B", 100, "Australia"),
    ("Dev Patel", "Batter", "C", 50, "India"),
    ("Imran Qureshi", "Bowler", "C", 50, "Pakistan"),
    ("Tom Becker", "Bowler", "C", 50, "New Zealand"),
)

RULES = AuctionRulesUpdate(
    theme="ipl",
    starting_points=1000,
    increment=20,
    timer_enabled=False,
    timer_seconds=30,
    min_players=3,
    max_players=4,
    tier_limits={"A": 1, "B": 2, "C": 2},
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
        for name, category, tier, base, country in PLAYERS:
            self.players.add_player(
                auction.id,
                PlayerCreate(
                    name=name,
                    category=category,
                    tier=tier,
                    base_points=base,
                    attributes={"Country": country},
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

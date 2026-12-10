"""The live auction state machine (SPEC.md sections 4.4 to 4.7). The server owns it.

Flow of one player (SPEC v1.5):
    idle --show--> showing --start bid--> bidding (60 s clock) --clock at 0--> closed --sell--> idle
- Every bid restarts the clock at the full time (BiddingService.place_bid).
- In the last 6 seconds every screen shows Going 1, Going 2, Going 3 (auction_timer.going_call);
  the runtime adds each call to the ticker. At zero bidding closes: "SOLD to <team>" (pending).
- Selling is never automatic: the auctioneer presses Sell player. Sell player (with a high bid)
  and Unsold work at any time while a player is on stage, and stop the clock.
- Unsold sends the player to the unsold pool (any bids on them are dropped) and returns to idle.
- Undo removes the last bid and reopens bidding with a fresh clock.
- Pause freezes the clock and blocks bids until Resume.
- After every player has been up once, the auctioneer opens the unsold round and picks who
  comes back. A returning player starts again at the same base points.

Each method records the events it caused in `self.events`; the runtime publishes them.
"""

from collections.abc import Callable

from app.models.auction import Auction, AuctionPhase, AuctionStatus, Bid, Lot, LotStatus
from app.models.user import User
from app.realtime.events import EventType
from app.repositories.auction_repository import (
    AuctionRepository,
    BidRepository,
    LotRepository,
    TeamRepository,
)
from app.schemas.auction import PlayerOut, TeamOut
from app.schemas.live import (
    BidEligibility,
    BidOut,
    BotsState,
    HighBid,
    LiveState,
    TeamBidView,
    TimerState,
)
from app.services import auction_timer
from app.services.bidding_service import OPEN_PHASES, BiddingService, next_amount
from app.services.bot_service import BotBidder
from app.services.clock import Clock
from app.services.errors import ConflictError, NotFoundError, ServiceError
from app.services.formation import position_of
from app.services.player_order import flat_order
from app.services.player_order_service import next_player
from app.services.ticker import TickerKind, TickerLog

ON_STAGE = frozenset(
    {
        AuctionPhase.SHOWING,
        AuctionPhase.BIDDING,
        AuctionPhase.GOING_1,
        AuctionPhase.GOING_2,
        AuctionPhase.GOING_3,
        AuctionPhase.CLOSED,
    }
)
UNDO_REOPENS = frozenset(
    {AuctionPhase.BIDDING, AuctionPhase.GOING_1, AuctionPhase.GOING_2, AuctionPhase.GOING_3}
)
# Sell player works at any time once bidding has started (SPEC v1.5), as long as someone bid.
SELLABLE = UNDO_REOPENS | {AuctionPhase.CLOSED}
# Old databases may still hold a Going phase from v1.4; they count as open bidding.
OPEN_OR_GOING = UNDO_REOPENS

# Returns the readiness errors from the setup page; empty means the auction can start.
ReadinessCheck = Callable[[int], list[str]]
TeamViews = Callable[[int], list[TeamOut]]
# Whether "Simulate bidders" is on, and which teams the bots play (kept by the runtime).
BotStatus = Callable[[int], BotsState]


def _no_bots(_auction_id: int) -> BotsState:
    return BotsState(enabled=False, team_ids=[])


class LiveAuctionService:
    """Auctioneer and admin controls for a live auction, plus the state everyone sees."""

    def __init__(
        self,
        auctions: AuctionRepository,
        lots: LotRepository,
        teams: TeamRepository,
        bids: BidRepository,
        clock: Clock,
        readiness: ReadinessCheck,
        team_views: TeamViews,
        bot_status: BotStatus = _no_bots,
        ticker: TickerLog | None = None,
    ) -> None:
        self.auctions = auctions
        self.lots = lots
        self.teams = teams
        self.bids = bids
        self.clock = clock
        self.readiness = readiness
        self.team_views = team_views
        self.bot_status = bot_status
        self.ticker = ticker if ticker is not None else TickerLog()
        self.bidding = BiddingService(auctions, lots, teams, bids, clock)
        self.events: list[EventType] = []

    # ----- auction lifecycle -----

    def start_auction(self, auction_id: int) -> None:
        """Draft -> live, once the setup page shows no errors."""
        auction = self._auction(auction_id)
        if auction.status != AuctionStatus.DRAFT:
            raise ConflictError("The auction has already started.")
        problems = self.readiness(auction_id)
        if problems:
            raise ConflictError(f"The auction isn't ready: {problems[0]}")
        auction.status = AuctionStatus.LIVE
        auction.phase = AuctionPhase.IDLE
        self._note(auction, "info", f"{auction.name} is live!")
        self._save(EventType.AUCTION_STARTED)

    def pause(self, auction_id: int) -> None:
        """Freeze the clock and block bids until Resume."""
        auction = self._live(auction_id)
        auction_timer.stop(auction, self.clock.now_ms())
        auction.status = AuctionStatus.PAUSED
        self._note(auction, "info", "Auction paused")
        self._save(EventType.AUCTION_PAUSED)

    def resume(self, auction_id: int) -> None:
        auction = self._auction(auction_id)
        if auction.status != AuctionStatus.PAUSED:
            raise ConflictError("The auction isn't paused.")
        auction.status = AuctionStatus.LIVE
        if auction.phase == AuctionPhase.BIDDING:
            auction_timer.resume(auction, self.clock.now_ms())
        self._note(auction, "info", "Auction resumed")
        self._save(EventType.AUCTION_RESUMED)

    def end_auction(self, auction_id: int) -> None:
        """Live or paused -> completed. Only with no player on stage."""
        auction = self._auction(auction_id)
        if auction.status not in (AuctionStatus.LIVE, AuctionStatus.PAUSED):
            raise ConflictError("Only a live or paused auction can be ended.")
        if auction.phase != AuctionPhase.IDLE:
            raise ConflictError("Sell the player on stage or mark them unsold first.")
        auction.status = AuctionStatus.COMPLETED
        auction_timer.clear(auction)
        self._note(auction, "info", "The auction has ended. Thanks for playing!")
        self._save(EventType.AUCTION_ENDED)

    # ----- one player -----

    def show_player(self, auction_id: int, player_id: int | None) -> Lot:
        """Bring up the next player. First round: the order the admin or auctioneer set
        (services/player_order.py). Unsold round: the auctioneer picks."""
        auction = self._live(auction_id)
        if auction.phase != AuctionPhase.IDLE:
            raise ConflictError("Finish the player on stage first.")
        if auction.unsold_round:
            lot = self._pick_for_unsold_round(auction, player_id)
        else:
            if player_id is not None:
                raise ServiceError(
                    "In the first round players come up in the set player order. "
                    "You can pick players in the unsold round."
                )
            lot = self._next_in_order(auction)
            if lot is None:
                raise ConflictError("Every player has been up once. Open the unsold round.")
        lot.status = LotStatus.IN_PLAY
        auction.current_lot_id = lot.id
        auction.phase = AuctionPhase.SHOWING
        auction_timer.clear(auction)
        self._note(auction, "player", f"Up next: {lot.name}{_facts(lot)}")
        self._save(EventType.LOT_SHOWN)
        return lot

    def start_bid(self, auction_id: int) -> None:
        """Open bidding for the player on stage and start the clock."""
        auction = self._live(auction_id)
        if auction.phase != AuctionPhase.SHOWING:
            raise ConflictError("Show a player first. Bidding can start only once per player.")
        lot = self._stage_lot(auction)
        auction.phase = AuctionPhase.BIDDING
        auction_timer.start(auction, self.clock.now_ms())
        self._note(
            auction,
            "info",
            f"Bidding open for {lot.name} from {lot.base_points} pts: "
            f"{auction.timer_seconds} seconds on the clock",
        )
        self._save(EventType.LOT_STARTED)

    def call_going(self, auction_id: int, ends_at_ms: int) -> int | None:
        """Called by the runtime's clock task in the last seconds: announce Going 1, 2 or 3.

        Nothing happens if the clock was restarted meanwhile (`ends_at_ms` changed), bidding
        isn't open, or nobody has bid.
        """
        auction = self.auctions.get(auction_id)
        if (
            auction is None
            or auction.status != AuctionStatus.LIVE
            or auction.phase not in OPEN_OR_GOING
            or auction.timer_ends_at_ms != ends_at_ms
        ):
            return None
        call = auction_timer.going_call(auction_timer.remaining_ms(auction, self.clock.now_ms()))
        lot = self._stage_lot(auction)
        high = self.bids.last_for_lot(lot.id)
        if call is None or high is None:
            return None
        team = self.teams.get(high.team_id)
        self._note(
            auction,
            "going",
            f"Going {call}... {lot.name} at {high.amount} pts to {team.name if team else 'a team'}",
        )
        self.events.append(EventType.GOING)
        return call

    def sell(self, auction_id: int) -> Lot:
        """Sell player: draft the player to the highest bidder and take the points."""
        auction = self._live(auction_id)
        if auction.phase not in SELLABLE:
            raise ConflictError("Press Start bid first.")
        lot = self._stage_lot(auction)
        high = self.bids.last_for_lot(lot.id)
        if high is None:
            raise ConflictError("Nobody bid on this player. Mark them unsold instead.")
        team = self.teams.get(high.team_id)
        if team is None:
            raise ConflictError("The highest bidder's team no longer exists. Undo the bid.")
        reason = self.bidding.team_block_reason(auction, team, lot, high)
        if reason:
            raise ConflictError(f"{reason} Undo the bid first.")
        lot.status = LotStatus.SOLD
        lot.sold_team_id = team.id
        lot.sold_points = high.amount
        self._leave_stage(auction)
        self._note(auction, "sold", f"SOLD! {lot.name} joins {team.name} for {high.amount} pts")
        self._save(EventType.LOT_SOLD)
        return lot

    def mark_unsold(self, auction_id: int) -> Lot:
        """Send the player on stage to the unsold pool. Works at any time (SPEC v1.5); any bids
        on the player are dropped, so they come back at their base points."""
        auction = self._live(auction_id)
        if auction.phase not in ON_STAGE:
            raise ConflictError("No player is on stage.")
        lot = self._stage_lot(auction)
        for bid in self.bids.for_lot(lot.id):
            self.bids.delete(bid)
        lot.status = LotStatus.UNSOLD
        self._leave_stage(auction)
        self._note(auction, "unsold", f"{lot.name} goes unsold")
        self._save(EventType.LOT_UNSOLD)
        return lot

    def undo_last_bid(self, auction_id: int) -> Bid:
        """Remove the latest bid and reopen bidding with a fresh clock."""
        auction = self._live(auction_id)
        if auction.phase not in UNDO_REOPENS | {AuctionPhase.CLOSED}:
            raise ConflictError("There is no bidding to undo right now.")
        lot = self._stage_lot(auction)
        last = self.bids.last_for_lot(lot.id)
        if last is None:
            raise ConflictError("There are no bids to undo.")
        self.bids.delete(last)
        auction.phase = AuctionPhase.BIDDING
        auction_timer.start(auction, self.clock.now_ms())
        team = self.teams.get(last.team_id)
        self._note(
            auction,
            "undo",
            f"Bid of {last.amount} pts by {team.name if team else 'a team'} was undone",
        )
        self._save(EventType.BID_UNDONE)
        return last

    def open_unsold_round(self, auction_id: int) -> None:
        """After every player has been up once, let the auctioneer pick unsold players."""
        auction = self._live(auction_id)
        if auction.phase != AuctionPhase.IDLE:
            raise ConflictError("Finish the player on stage first.")
        reason = self._unsold_round_refusal(auction)
        if reason:
            raise ConflictError(reason)
        auction.unsold_round = True
        self._note(auction, "info", "Unsold round open: unsold players get another chance")
        self._save(EventType.UNSOLD_ROUND_OPENED)

    def announce(self, event: EventType) -> None:
        """Tell every screen about a change made elsewhere (settings, team names)."""
        self.events.append(event)

    # ----- bids (rules live in BiddingService) -----

    def place_bid(self, auction_id: int, user: User, amount: int) -> Bid:
        bid = self.bidding.place_bid(auction_id, user, amount)
        self._note_bid(bid)
        self.events.append(EventType.BID_PLACED)
        return bid

    def bid_eligibility(self, auction_id: int, user: User) -> BidEligibility:
        return self.bidding.eligibility(auction_id, user)

    def bot_turn(self, auction_id: int, team_ids: list[int], bots: BotBidder) -> Bid | None:
        """One "Simulate bidders" turn: maybe one bot bids, through the normal bid checks.

        `team_ids` are the teams with no connected owner; only those may be played by bots.
        """
        auction = self.auctions.get(auction_id)
        if auction is None or auction.status != AuctionStatus.LIVE:
            return None
        if auction.phase not in OPEN_PHASES:
            return None
        lot = self.lots.get(auction.current_lot_id) if auction.current_lot_id else None
        teams = [t for t in self.teams.list_for_auction(auction_id) if t.id in set(team_ids)]
        choice = bots.choose(auction, lot, teams)
        if choice is None:
            return None
        bid = self.bidding.place_bot_bid(auction_id, choice.team_id, choice.amount)
        self._note_bid(bid)
        self.events.append(EventType.BID_PLACED)
        return bid

    # ----- clock -----

    def settle_clock(self, auction_id: int) -> bool:
        """Close bidding if the clock has run out. Called before every action and by the timer."""
        auction = self.auctions.get(auction_id)
        if auction is None or not auction_timer.expired(auction, self.clock.now_ms()):
            return False
        auction.phase = AuctionPhase.CLOSED
        auction.timer_ends_at_ms = None
        auction.timer_remaining_ms = 0
        lot = self.lots.get(auction.current_lot_id) if auction.current_lot_id else None
        high = self.bids.last_for_lot(lot.id) if lot else None
        team = self.teams.get(high.team_id) if high else None
        if lot and high and team:
            self._note(
                auction,
                "sold",
                f"SOLD to {team.name}! {lot.name} for {high.amount} pts "
                "(waiting for the auctioneer)",
            )
        elif lot:
            self._note(auction, "unsold", f"Time is up: no bids for {lot.name}")
        self._save(EventType.BIDDING_CLOSED)
        return True

    # ----- state -----

    def state(self, auction_id: int) -> LiveState:
        """The full live state. Every screen draws from this."""
        auction = self._auction(auction_id)
        now = self.clock.now_ms()
        lot = self.lots.get(auction.current_lot_id) if auction.current_lot_id else None
        bids = self.bids.for_lot(lot.id) if lot else []
        teams = self.team_views(auction_id)
        names = {t.id: t.name for t in teams}
        high = bids[-1] if bids else None
        players = self.lots.list_for_auction(auction_id)
        remaining = auction_timer.remaining_ms(auction, now)
        open_bidding = auction.status == AuctionStatus.LIVE and auction.phase in OPEN_OR_GOING
        return LiveState(
            auction_id=auction.id,
            name=auction.name,
            theme=auction.theme,
            sounds_enabled=auction.sounds_enabled,
            bots=self.bot_status(auction.id),
            status=auction.status,
            phase=auction.phase,
            round="unsold" if auction.unsold_round else "first",
            increment=auction.increment,
            timer_enabled=True,
            timer_seconds=auction.timer_seconds,
            late_bid_reset_seconds=auction.late_bid_reset_seconds,
            min_players=auction.min_players,
            max_players=auction.max_players,
            tier_limits=auction.tier_limits or {},
            player=PlayerOut.model_validate(lot) if lot else None,
            high_bid=(
                HighBid(
                    team_id=high.team_id, team_name=names.get(high.team_id, ""), amount=high.amount
                )
                if high
                else None
            ),
            next_amount=next_amount(auction, lot, high) if lot else None,
            sold_pending=high is not None and auction.phase == AuctionPhase.CLOSED,
            going_call=(
                auction_timer.going_call(remaining) if open_bidding and high is not None else None
            ),
            bids=[
                BidOut(
                    id=b.id,
                    team_id=b.team_id,
                    team_name=names.get(b.team_id, ""),
                    amount=b.amount,
                    created_at=b.created_at,
                )
                for b in reversed(bids)
            ],
            timer=TimerState(
                active=remaining is not None,
                running=auction_timer.is_running(auction) and auction.status == AuctionStatus.LIVE,
                remaining_ms=remaining,
                ends_at_ms=auction.timer_ends_at_ms,
                server_time_ms=now,
            ),
            players_left=sum(1 for p in players if self._first_round_pending(p)),
            unsold_pool=[
                PlayerOut.model_validate(p) for p in players if p.status == LotStatus.UNSOLD
            ],
            can_open_unsold_round=(
                auction.status == AuctionStatus.LIVE
                and auction.phase == AuctionPhase.IDLE
                and not auction.unsold_round
                and self._unsold_round_refusal(auction) is None
            ),
            teams=teams,
            ticker=self.ticker.recent(auction.id),
            upcoming=[PlayerOut.model_validate(p) for p in self._upcoming(auction, players)],
            lowest_base_to_come=self.bidding.lowest_base_to_come(auction),
            to_come_by_position=self._to_come_by_position(players),
            rivals=self._rivals(auction) if lot else [],
        )

    # ----- helpers -----

    def _note(self, auction: Auction, kind: TickerKind, text: str) -> None:
        self.ticker.add(auction.id, self.clock.now_ms(), kind, text)

    def _note_bid(self, bid: Bid) -> None:
        auction, lot, team = (
            self.auctions.get(bid.auction_id),
            self.lots.get(bid.lot_id),
            self.teams.get(bid.team_id),
        )
        if auction and lot and team:
            self._note(auction, "bid", f"{team.name} bids {bid.amount} pts for {lot.name}")

    def _save(self, event: EventType) -> None:
        self.bids.commit()
        self.events.append(event)

    def _auction(self, auction_id: int) -> Auction:
        auction = self.auctions.get(auction_id)
        if auction is None:
            raise NotFoundError("Auction not found.")
        return auction

    def _live(self, auction_id: int) -> Auction:
        """The auction, which must be live (not draft, paused or completed)."""
        auction = self._auction(auction_id)
        if auction.status == AuctionStatus.DRAFT:
            raise ConflictError("Start the auction first.")
        if auction.status == AuctionStatus.PAUSED:
            raise ConflictError("The auction is paused. Resume it first.")
        if auction.status == AuctionStatus.COMPLETED:
            raise ConflictError("The auction has ended.")
        return auction

    def _stage_lot(self, auction: Auction) -> Lot:
        lot = self.lots.get(auction.current_lot_id) if auction.current_lot_id else None
        if lot is None:
            raise ConflictError("No player is on stage.")
        return lot

    def _leave_stage(self, auction: Auction) -> None:
        auction.current_lot_id = None
        auction.phase = AuctionPhase.IDLE
        auction_timer.clear(auction)

    UPCOMING_COUNT = 5

    def _upcoming(self, auction: Auction, players: list[Lot]) -> list[Lot]:
        """The next players in the first-round order. Empty in the unsold round."""
        if auction.unsold_round:
            return []
        pending = [p for p in players if self._first_round_pending(p)]
        order = flat_order(
            pending,
            auction.order_group_by,
            auction.order_groups or [],
            auction.order_within,
            auction.order_seed,
        )
        return order[: self.UPCOMING_COUNT]

    @staticmethod
    def _to_come_by_position(players: list[Lot]) -> dict[str, int]:
        counts: dict[str, int] = {}
        for p in players:
            if p.is_captain or p.status not in (LotStatus.AVAILABLE, LotStatus.UNSOLD):
                continue
            code = position_of(p.category)
            if code:
                counts[code] = counts.get(code, 0) + 1
        return counts

    def _rivals(self, auction: Auction) -> list[TeamBidView]:
        """For every team: could it make the next bid, and its max bid (SPEC 4.1)."""
        views = []
        for team in self.teams.list_for_auction(auction.id):
            amount, limit, reason = self.bidding.team_eligibility(auction, team)
            views.append(
                TeamBidView(
                    team_id=team.id,
                    can_bid=reason is None and amount is not None,
                    max_bid=max(0, limit),
                    reason=reason,
                )
            )
        return views

    @staticmethod
    def _first_round_pending(lot: Lot) -> bool:
        return lot.status == LotStatus.AVAILABLE and not lot.is_captain

    def _next_in_order(self, auction: Auction) -> Lot | None:
        return next_player(auction, self.lots.list_for_auction(auction.id))

    def _pick_for_unsold_round(self, auction: Auction, player_id: int | None) -> Lot:
        if player_id is None:
            raise ServiceError("Pick which unsold player comes back.")
        lot = self.lots.get(player_id)
        if lot is None or lot.auction_id != auction.id:
            raise NotFoundError("Player not found.")
        # Players added after the first round ended can be picked too.
        if lot.status != LotStatus.UNSOLD and not self._first_round_pending(lot):
            raise ConflictError(f"{lot.name} isn't in the unsold pool.")
        return lot

    def _unsold_round_refusal(self, auction: Auction) -> str | None:
        if auction.unsold_round:
            return "The unsold round is already open."
        players = self.lots.list_for_auction(auction.id)
        if any(self._first_round_pending(p) for p in players):
            return "Some players haven't been up yet. Finish the first round first."
        if not any(p.status == LotStatus.UNSOLD for p in players):
            return "There are no unsold players."
        return None


def _facts(lot: Lot) -> str:
    """' (Forward, tier A, base 200 pts)' for the ticker."""
    parts = [p for p in (lot.category, f"tier {lot.tier}" if lot.tier else None) if p]
    parts.append(f"base {lot.base_points} pts")
    return f" ({', '.join(parts)})"

"""Runs live auction actions one at a time per auction, and drives the server-side timer.

- One asyncio lock per auction: every action (bids included) runs inside it, so concurrent
  bids are handled strictly in order and the first valid one wins.
- Before each action the clock is settled, so an expired timer always closes bidding first.
- After each action the timer task is rescheduled: while bidding is open on the clock, a
  task wakes at each Going call (6, 4 and 2 seconds left) to announce it, then at zero closes
  bidding, even if nobody calls the API.
- Every change is published on the event bus with the new full state.
- "Simulate bidders": while the admin has it on, a task per auction takes a bot turn every
  second or two. Bots play teams whose owner isn't connected, and each turn runs under the
  same lock and the same bid checks as a person's bid.
"""

import asyncio
import contextlib
import logging
import random
from collections.abc import Awaitable, Callable
from contextlib import AbstractContextManager
from typing import TypeVar

from sqlalchemy.orm import Session

from app.models.auction import AuctionPhase, AuctionStatus, Team
from app.realtime.events import AuctionEvent, EventBus, EventType
from app.repositories.auction_repository import (
    AuctionRepository,
    BidRepository,
    LotRepository,
    TeamRepository,
)
from app.repositories.chat_repository import ChatRepository
from app.repositories.user_repository import UserRepository
from app.schemas.live import BotsState, LiveState
from app.services.auction_service import AuctionService
from app.services.auction_timer import GOING_CALLS
from app.services.bot_service import BotBidder
from app.services.chat_service import ChatService
from app.services.clock import Clock, SystemClock
from app.services.errors import ConflictError, ServiceError
from app.services.live_auction_service import BotStatus, LiveAuctionService
from app.services.setup_service import SetupService
from app.services.team_service import TeamService
from app.services.ticker import TickerLog

log = logging.getLogger(__name__)
T = TypeVar("T")
SessionScope = Callable[[], AbstractContextManager[Session]]
Sleep = Callable[[float], Awaitable[None]]
Presence = Callable[[int], set[int]]


def build_live_service(
    db: Session,
    clock: Clock,
    bot_status: BotStatus | None = None,
    ticker: TickerLog | None = None,
) -> LiveAuctionService:
    """Wire the live auction service to its repositories and the setup readiness checks."""
    auctions, lots, teams = AuctionRepository(db), LotRepository(db), TeamRepository(db)
    team_service = TeamService(auctions, teams, lots, UserRepository(db))
    setup = SetupService(AuctionService(auctions, lots, teams), team_service, lots)

    def readiness(auction_id: int) -> list[str]:
        return [c.message for c in setup.overview(auction_id).checks if c.level == "error"]

    return LiveAuctionService(
        auctions,
        lots,
        teams,
        BidRepository(db),
        clock,
        readiness=readiness,
        team_views=team_service.list_teams,
        ticker=ticker,
        **({"bot_status": bot_status} if bot_status else {}),
    )


class AuctionRuntime:
    """The one place live auction actions run. One instance per app."""

    def __init__(
        self,
        session_scope: SessionScope,
        clock: Clock | None = None,
        bus: EventBus | None = None,
        sleep: Sleep = asyncio.sleep,
        rng: random.Random | None = None,
    ) -> None:
        self.session_scope = session_scope
        self.clock = clock or SystemClock()
        self.bus = bus or EventBus()
        self.sleep = sleep
        self.rng = rng or random.Random()
        # Who is connected to each auction's room (set by the app to the room manager).
        self.presence: Presence = lambda _auction_id: set()
        self.bot_delay = (0.8, 2.2)  # seconds between bot turns
        self._locks: dict[int, asyncio.Lock] = {}
        self._timers: dict[int, asyncio.Task[None]] = {}
        self._timer_ends: dict[int, int] = {}
        self._bots: dict[int, asyncio.Task[None]] = {}
        self._bot_seeds: dict[int, int] = {}
        self.ticker = TickerLog()

    def lock(self, auction_id: int) -> asyncio.Lock:
        return self._locks.setdefault(auction_id, asyncio.Lock())

    async def run(
        self, auction_id: int, db: Session, action: Callable[[LiveAuctionService], T]
    ) -> T:
        """Run one action under the auction's lock, then publish events and reschedule the timer."""
        async with self.lock(auction_id):
            svc = build_live_service(db, self.clock, self._bot_status(db), self.ticker)
            try:
                svc.settle_clock(auction_id)
                result = action(svc)
            except Exception:
                db.rollback()
                self._publish(svc, auction_id)  # a settled clock is still news
                raise
            state = self._publish(svc, auction_id)
        if state is not None:
            self._reschedule(state)
        return result

    async def state(self, auction_id: int, db: Session) -> LiveState:
        return await self.run(auction_id, db, lambda svc: svc.state(auction_id))

    def chat(self, db: Session) -> ChatService:
        """The chat service for this app. Chat needs no auction lock; it publishes on the bus."""
        return ChatService(
            ChatRepository(db),
            AuctionRepository(db),
            UserRepository(db),
            self.clock,
            self.bus.publish,
        )

    # ----- "Simulate bidders" -----

    async def set_bots(self, auction_id: int, db: Session, enabled: bool) -> LiveState:
        """Admin switch for the bots. They can't be switched on once the auction has ended."""

        def toggle(svc: LiveAuctionService) -> LiveState:
            status = svc.state(auction_id).status  # also checks the auction exists
            if enabled and status == AuctionStatus.COMPLETED:
                raise ConflictError("The auction has ended, so bots can't bid any more.")
            if enabled:
                self._start_bots(auction_id)
            else:
                self._stop_bots(auction_id)
            svc.announce(EventType.BOTS_CHANGED)
            return svc.state(auction_id)

        return await self.run(auction_id, db, toggle)

    def bots_enabled(self, auction_id: int) -> bool:
        return auction_id in self._bots

    def bot_team_ids(self, auction_id: int, teams: list[Team]) -> list[int]:
        """Teams with no connected owner. Only these may be played by bots."""
        online = self.presence(auction_id)
        return [t.id for t in teams if t.owner_user_id is None or t.owner_user_id not in online]

    async def bot_turn(self, auction_id: int, db: Session) -> bool:
        """One bot turn under the auction's lock. False once the auction has ended."""

        def turn(svc: LiveAuctionService) -> bool:
            auction = svc.auctions.get(auction_id)
            if auction is None or auction.status == AuctionStatus.COMPLETED:
                return False
            teams = self.bot_team_ids(auction_id, svc.teams.list_for_auction(auction_id))
            seed = self._bot_seeds.setdefault(auction_id, self.rng.randrange(1 << 30))
            svc.bot_turn(auction_id, teams, BotBidder(svc.bidding, self.rng, seed))
            return True

        return await self.run(auction_id, db, turn)

    async def shutdown(self) -> None:
        """Cancel every timer and bot task (app shutdown)."""
        tasks = list(self._timers.values()) + list(self._bots.values())
        self._timers.clear()
        self._bots.clear()
        for task in tasks:
            task.cancel()
        for task in tasks:
            with contextlib.suppress(asyncio.CancelledError):
                await task

    def forget(self, auction_id: int) -> None:
        """Drop everything held for a deleted auction: its timer, bots and lock."""
        timer = self._timers.pop(auction_id, None)
        if timer is not None:
            timer.cancel()
        self._stop_bots(auction_id)
        self._bot_seeds.pop(auction_id, None)
        self._locks.pop(auction_id, None)
        self.ticker.forget(auction_id)

    def timer_task(self, auction_id: int) -> asyncio.Task[None] | None:
        return self._timers.get(auction_id)

    # ----- internals -----

    def _bot_status(self, db: Session) -> BotStatus:
        def status(auction_id: int) -> BotsState:
            if not self.bots_enabled(auction_id):
                return BotsState(enabled=False, team_ids=[])
            teams = TeamRepository(db).list_for_auction(auction_id)
            return BotsState(enabled=True, team_ids=self.bot_team_ids(auction_id, teams))

        return status

    def _start_bots(self, auction_id: int) -> None:
        if auction_id not in self._bots:
            self._bots[auction_id] = asyncio.create_task(self._bot_loop(auction_id))

    def _stop_bots(self, auction_id: int) -> None:
        task = self._bots.pop(auction_id, None)
        if task is not None and task is not asyncio.current_task():
            task.cancel()

    async def _bot_loop(self, auction_id: int) -> None:
        """Take a bot turn every second or two until switched off or the auction ends."""
        while True:
            await self.sleep(self.rng.uniform(*self.bot_delay))
            try:
                with self.session_scope() as db:
                    if not await self.bot_turn(auction_id, db):
                        break
            except ServiceError:
                continue  # e.g. a person's bid got in first; try again next turn
            except Exception:  # never let a bot crash the server
                log.exception("Bot turn for auction %s failed", auction_id)
        self._stop_bots(auction_id)
        try:
            with self.session_scope() as db:
                await self.run(auction_id, db, lambda svc: svc.announce(EventType.BOTS_CHANGED))
        except Exception:
            log.exception("Could not announce bots stopping for auction %s", auction_id)

    def _publish(self, svc: LiveAuctionService, auction_id: int) -> LiveState | None:
        if not svc.events:
            return None
        state = svc.state(auction_id)
        payload = state.model_dump(mode="json")
        for event_type in svc.events:
            self.bus.publish(AuctionEvent(type=event_type, auction_id=auction_id, state=payload))
        svc.events.clear()
        return state

    def _reschedule(self, state: LiveState) -> None:
        """Keep exactly one timer task per auction while its clock is running."""
        auction_id = state.auction_id
        running = (
            state.status == AuctionStatus.LIVE
            and state.phase == AuctionPhase.BIDDING
            and state.timer.ends_at_ms is not None
        )
        current = asyncio.current_task()
        if (
            running
            and self._timers.get(auction_id) is current
            and self._timer_ends.get(auction_id) == state.timer.ends_at_ms
        ):
            return  # the clock task announced a Going call; it carries on as it is
        old = self._timers.pop(auction_id, None)
        self._timer_ends.pop(auction_id, None)
        if old is not None and old is not current:
            old.cancel()
        if running and state.timer.ends_at_ms is not None:
            self._timers[auction_id] = asyncio.create_task(
                self._expire_at(auction_id, state.timer.ends_at_ms)
            )
            self._timer_ends[auction_id] = state.timer.ends_at_ms

    async def _expire_at(self, auction_id: int, ends_at_ms: int) -> None:
        """Announce each Going call in the last seconds, then close bidding at zero.

        A bid restarts the clock: `run` then replaces this task with a new one (see
        `_reschedule`), and this one stops after its current step.
        """
        calls = sorted((limit for limit, _ in GOING_CALLS), reverse=True)  # 6000, 4000, 2000
        for wake_at in [ends_at_ms - limit for limit in calls] + [ends_at_ms]:
            while (delay := wake_at - self.clock.now_ms()) > 0:
                await self.sleep(delay / 1000)
            if self._timers.get(auction_id) is not asyncio.current_task():
                return
            if wake_at < ends_at_ms and self.clock.now_ms() >= ends_at_ms:
                continue  # running late: skip straight to closing
            try:
                with self.session_scope() as db:
                    if wake_at < ends_at_ms:
                        await self.run(
                            auction_id, db, lambda svc: svc.call_going(auction_id, ends_at_ms)
                        )
                    else:
                        await self.run(auction_id, db, lambda svc: None)
            except Exception:  # never let a timer crash the server
                log.exception("Timer for auction %s failed", auction_id)
            if self._timers.get(auction_id) is not asyncio.current_task():
                return


def default_session_scope() -> AbstractContextManager[Session]:
    """A fresh session from the app's engine, closed afterwards."""
    from app.core.db import SessionLocal

    return contextlib.closing(SessionLocal())

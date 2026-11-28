"""Runs live auction actions one at a time per auction, and drives the server-side timer.

- One asyncio lock per auction: every action (bids included) runs inside it, so concurrent
  bids are handled strictly in order and the first valid one wins.
- Before each action the clock is settled, so an expired timer always closes bidding first.
- After each action the timer task is rescheduled: while bidding is open on the clock, a
  task sleeps until zero and then closes bidding, even if nobody calls the API.
- Every change is published on the event bus with the new full state.
"""

import asyncio
import contextlib
import logging
from collections.abc import Awaitable, Callable
from contextlib import AbstractContextManager
from typing import TypeVar

from sqlalchemy.orm import Session

from app.models.auction import AuctionPhase, AuctionStatus
from app.realtime.events import AuctionEvent, EventBus
from app.repositories.auction_repository import (
    AuctionRepository,
    BidRepository,
    LotRepository,
    TeamRepository,
)
from app.repositories.chat_repository import ChatRepository
from app.repositories.user_repository import UserRepository
from app.schemas.live import LiveState
from app.services.auction_service import AuctionService
from app.services.chat_service import ChatService
from app.services.clock import Clock, SystemClock
from app.services.live_auction_service import LiveAuctionService
from app.services.setup_service import SetupService
from app.services.team_service import TeamService

log = logging.getLogger(__name__)
T = TypeVar("T")
SessionScope = Callable[[], AbstractContextManager[Session]]
Sleep = Callable[[float], Awaitable[None]]


def build_live_service(db: Session, clock: Clock) -> LiveAuctionService:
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
    )


class AuctionRuntime:
    """The one place live auction actions run. One instance per app."""

    def __init__(
        self,
        session_scope: SessionScope,
        clock: Clock | None = None,
        bus: EventBus | None = None,
        sleep: Sleep = asyncio.sleep,
    ) -> None:
        self.session_scope = session_scope
        self.clock = clock or SystemClock()
        self.bus = bus or EventBus()
        self.sleep = sleep
        self._locks: dict[int, asyncio.Lock] = {}
        self._timers: dict[int, asyncio.Task[None]] = {}

    def lock(self, auction_id: int) -> asyncio.Lock:
        return self._locks.setdefault(auction_id, asyncio.Lock())

    async def run(
        self, auction_id: int, db: Session, action: Callable[[LiveAuctionService], T]
    ) -> T:
        """Run one action under the auction's lock, then publish events and reschedule the timer."""
        async with self.lock(auction_id):
            svc = build_live_service(db, self.clock)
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

    async def shutdown(self) -> None:
        """Cancel every timer task (app shutdown)."""
        tasks = list(self._timers.values())
        self._timers.clear()
        for task in tasks:
            task.cancel()
        for task in tasks:
            with contextlib.suppress(asyncio.CancelledError):
                await task

    def timer_task(self, auction_id: int) -> asyncio.Task[None] | None:
        return self._timers.get(auction_id)

    # ----- internals -----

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
        old = self._timers.pop(auction_id, None)
        if old is not None and old is not asyncio.current_task():
            old.cancel()
        running = (
            state.status == AuctionStatus.LIVE
            and state.phase == AuctionPhase.BIDDING
            and state.timer.ends_at_ms is not None
        )
        if running and state.timer.ends_at_ms is not None:
            self._timers[auction_id] = asyncio.create_task(
                self._expire_at(auction_id, state.timer.ends_at_ms)
            )

    async def _expire_at(self, auction_id: int, ends_at_ms: int) -> None:
        """Sleep until the clock reaches zero, then close bidding (unless it was extended)."""
        while (delay := ends_at_ms - self.clock.now_ms()) > 0:
            await self.sleep(delay / 1000)
        try:
            with self.session_scope() as db:
                await self.run(auction_id, db, lambda svc: None)
        except Exception:  # never let a timer crash the server
            log.exception("Timer for auction %s failed", auction_id)


def default_session_scope() -> AbstractContextManager[Session]:
    """A fresh session from the app's engine, closed afterwards."""
    from app.core.db import SessionLocal

    return contextlib.closing(SessionLocal())

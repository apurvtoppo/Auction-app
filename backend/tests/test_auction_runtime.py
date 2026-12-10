"""The runtime: one lock per auction, concurrent bids in order, the background timer, events."""

import asyncio
import contextlib

import pytest
from sqlalchemy.orm import Session

from app.models.auction import Auction, AuctionStatus, Lot, Team
from app.models.user import Role
from app.realtime.events import AuctionEvent, EventType
from app.services.auction_runtime import AuctionRuntime
from app.services.clock import FakeClock
from app.services.errors import ConflictError


@pytest.fixture()
def setup(db: Session, users):
    """A live auction with two bidder-owned teams and one player (base 100)."""
    owners = [users.create_user(f"b{i}", f"B{i}", "1111", [Role.BIDDER]) for i in range(2)]
    auction = Auction(name="Cup", status=AuctionStatus.LIVE, increment=10, tier_limits={})
    db.add(auction)
    db.flush()
    for i, owner in enumerate(owners):
        db.add(
            Team(auction_id=auction.id, name=f"T{i}", points_budget=1000, owner_user_id=owner.id)
        )
    db.add(Lot(auction_id=auction.id, name="Asha", base_points=100, position=1))
    db.commit()
    return auction.id, owners


def make_runtime(db: Session, clock: FakeClock) -> tuple[AuctionRuntime, list[AuctionEvent]]:
    async def fast_sleep(seconds: float) -> None:
        clock.advance(seconds)  # time passes instantly in tests
        await asyncio.sleep(0)

    runtime = AuctionRuntime(lambda: contextlib.nullcontext(db), clock=clock, sleep=fast_sleep)
    events: list[AuctionEvent] = []
    runtime.bus.subscribe(events.append)
    return runtime, events


def test_concurrent_bids_first_valid_one_wins(db: Session, setup) -> None:
    auction_id, (b0, b1) = setup
    runtime, events = make_runtime(db, FakeClock())

    async def scenario() -> list[object]:
        await runtime.run(auction_id, db, lambda s: s.show_player(auction_id, None))
        await runtime.run(auction_id, db, lambda s: s.start_bid(auction_id))
        # Both bidders press "Bid 100" at the same moment.
        return await asyncio.gather(
            runtime.run(auction_id, db, lambda s: s.place_bid(auction_id, b0, 100)),
            runtime.run(auction_id, db, lambda s: s.place_bid(auction_id, b1, 100)),
            return_exceptions=True,
        )

    first, second = asyncio.run(scenario())
    assert not isinstance(first, Exception)
    assert isinstance(second, ConflictError)
    assert second.detail == "You were outbid. The next bid is 110 points."
    # The clock task may run on (fake sleeps are instant); leave its Going and close out.
    actions = [e for e in events if e.type not in (EventType.GOING, EventType.BIDDING_CLOSED)]
    assert [e.type for e in actions] == [
        EventType.LOT_SHOWN,
        EventType.LOT_STARTED,
        EventType.BID_PLACED,
    ]
    assert actions[-1].state["high_bid"]["amount"] == 100


def test_many_concurrent_bids_are_processed_in_order(db: Session, setup) -> None:
    auction_id, (b0, b1) = setup
    runtime, _ = make_runtime(db, FakeClock())

    async def scenario() -> list[object]:
        await runtime.run(auction_id, db, lambda s: s.show_player(auction_id, None))
        await runtime.run(auction_id, db, lambda s: s.start_bid(auction_id))
        bids = [(b0 if i % 2 == 0 else b1, 100 + i * 10) for i in range(10)]
        return await asyncio.gather(
            *(
                runtime.run(auction_id, db, lambda s, u=u, a=a: s.place_bid(auction_id, u, a))
                for u, a in bids
            ),
            return_exceptions=True,
        )

    results = asyncio.run(scenario())
    assert not any(isinstance(r, Exception) for r in results)
    state = asyncio.run(runtime.state(auction_id, db))
    assert [b["amount"] for b in state.model_dump()["bids"]] == [190 - i * 10 for i in range(10)]


def test_background_timer_closes_bidding(db: Session, setup) -> None:
    auction_id, (b0, _) = setup
    auction = db.get(Auction, auction_id)
    assert auction is not None
    auction.timer_seconds = 20
    db.commit()
    clock = FakeClock()
    runtime, events = make_runtime(db, clock)

    async def scenario() -> None:
        await runtime.run(auction_id, db, lambda s: s.show_player(auction_id, None))
        await runtime.run(auction_id, db, lambda s: s.start_bid(auction_id))
        await runtime.run(auction_id, db, lambda s: s.place_bid(auction_id, b0, 100))
        task = runtime.timer_task(auction_id)
        assert task is not None
        await task  # nobody calls the API; the server's own clock closes bidding

    asyncio.run(scenario())
    assert events[-1].type == EventType.BIDDING_CLOSED
    assert events[-1].state["phase"] == "closed"
    assert events[-1].state["sold_pending"] is True
    assert clock.now_ms() >= 1_800_000_000_000 + 20_000


def test_clock_task_announces_going_calls_then_closes(db: Session, setup) -> None:
    auction_id, (b0, _) = setup
    auction = db.get(Auction, auction_id)
    assert auction is not None
    auction.timer_seconds = 60
    db.commit()
    runtime, events = make_runtime(db, FakeClock())

    async def scenario() -> None:
        await runtime.run(auction_id, db, lambda s: s.show_player(auction_id, None))
        await runtime.run(auction_id, db, lambda s: s.start_bid(auction_id))
        await runtime.run(auction_id, db, lambda s: s.place_bid(auction_id, b0, 100))
        task = runtime.timer_task(auction_id)
        assert task is not None
        await task

    asyncio.run(scenario())
    tail = events[-4:]
    assert [e.type for e in tail] == [EventType.GOING] * 3 + [EventType.BIDDING_CLOSED]
    assert [e.state["going_call"] for e in tail[:3]] == [1, 2, 3]
    assert tail[0].state["ticker"][0]["text"].startswith("Going 1... ")


def test_a_bid_replaces_the_clock_task(db: Session, setup) -> None:
    auction_id, (b0, b1) = setup
    runtime, _ = make_runtime(db, FakeClock())

    async def scenario() -> None:
        await runtime.run(auction_id, db, lambda s: s.show_player(auction_id, None))
        await runtime.run(auction_id, db, lambda s: s.start_bid(auction_id))
        first = runtime.timer_task(auction_id)
        await runtime.run(auction_id, db, lambda s: s.place_bid(auction_id, b0, 100))
        second = runtime.timer_task(auction_id)
        assert first is not None and second is not None and first is not second
        await runtime.run(auction_id, db, lambda s: s.sell(auction_id))
        assert runtime.timer_task(auction_id) is None
        await runtime.shutdown()

    asyncio.run(scenario())


def test_failed_action_changes_nothing(db: Session, setup) -> None:
    auction_id, (b0, _) = setup
    runtime, events = make_runtime(db, FakeClock())

    async def scenario() -> None:
        await runtime.run(auction_id, db, lambda s: s.show_player(auction_id, None))
        with pytest.raises(ConflictError):
            await runtime.run(auction_id, db, lambda s: s.place_bid(auction_id, b0, 100))

    asyncio.run(scenario())
    assert [e.type for e in events] == [EventType.LOT_SHOWN]

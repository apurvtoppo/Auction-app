"""Auction, team, lot (player) and bid models. Points are whole numbers."""

from datetime import datetime
from enum import StrEnum
from typing import Any

from sqlalchemy import (
    JSON,
    BigInteger,
    DateTime,
    Enum,
    ForeignKey,
    Integer,
    String,
    UniqueConstraint,
    true,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.db import Base
from app.models.appearance import image_url
from app.models.user import utcnow


class AuctionStatus(StrEnum):
    """Auction lifecycle (SPEC.md section 3)."""

    DRAFT = "draft"
    LIVE = "live"
    PAUSED = "paused"
    COMPLETED = "completed"


class LotStatus(StrEnum):
    """Where a player stands in the auction.

    available: not yet up. in_play: on stage now. sold: drafted (or a pre-assigned captain).
    unsold: went unsold and waits in the unsold pool.
    """

    AVAILABLE = "available"
    IN_PLAY = "in_play"
    SOLD = "sold"
    UNSOLD = "unsold"


class AuctionPhase(StrEnum):
    """What is happening to the player on stage (SPEC.md section 4.4).

    idle: no player on stage. showing: player shown, bidding closed. bidding: bids accepted.
    going_1 / going_2: the auctioneer is counting down; a bid returns to bidding.
    going_3: bidding closed after Going 3 ("SOLD pending" when there is a high bid).
    closed: the timer ran out; bidding closed.
    """

    IDLE = "idle"
    SHOWING = "showing"
    BIDDING = "bidding"
    GOING_1 = "going_1"
    GOING_2 = "going_2"
    GOING_3 = "going_3"
    CLOSED = "closed"


class Auction(Base):
    """One auction with its rules (SPEC.md section 4)."""

    __tablename__ = "auctions"

    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(120))
    status: Mapped[AuctionStatus] = mapped_column(
        Enum(AuctionStatus, native_enum=False, length=20), default=AuctionStatus.DRAFT
    )
    theme: Mapped[str] = mapped_column(String(30), default="classic")
    sounds_enabled: Mapped[bool] = mapped_column(default=True, server_default=true())
    starting_points: Mapped[int] = mapped_column(Integer, default=1000)
    increment: Mapped[int] = mapped_column(Integer, default=10)
    # Since SPEC v1.5 every player is on the clock; `timer_enabled` is kept for old databases.
    timer_enabled: Mapped[bool] = mapped_column(default=True)
    timer_seconds: Mapped[int] = mapped_column(Integer, default=60)
    # Not used since SPEC v1.5 (every bid restarts the clock at the full time).
    late_bid_reset_seconds: Mapped[int | None] = mapped_column(Integer, nullable=True)
    min_players: Mapped[int] = mapped_column(Integer, default=0)
    max_players: Mapped[int] = mapped_column(Integer, default=15)
    # e.g. {"A": 2, "B": 4}: max players per tier per team.
    tier_limits: Mapped[dict[str, int]] = mapped_column(JSON, default=dict)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)

    # ----- order players come up in (services/player_order.py) -----
    # "none", "tier" or "category": group players, then run the groups in `order_groups` order.
    order_group_by: Mapped[str] = mapped_column(String(20), default="none", server_default="none")
    order_groups: Mapped[list[str]] = mapped_column(JSON, default=list, server_default="[]")
    # "entry" (list order) or "random" (a stable shuffle from `order_seed`) inside each group.
    order_within: Mapped[str] = mapped_column(String(20), default="entry", server_default="entry")
    order_seed: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    # Tier blocks that run first, in order (SPEC 4.8): [{"tier": "B", "count": 5,
    # "pick": "random" | "manual", "player_ids": [..]}]. Players in no block follow, ordered
    # by the settings above.
    order_blocks: Mapped[list[dict[str, Any]]] = mapped_column(
        JSON, default=list, server_default="[]"
    )
    # How many players come up in the first round (None = all of them).
    order_total: Mapped[int | None] = mapped_column(Integer, nullable=True)

    # ----- live state, owned by the server (services/live_auction_service.py) -----
    phase: Mapped[AuctionPhase] = mapped_column(
        Enum(AuctionPhase, native_enum=False, length=20), default=AuctionPhase.IDLE
    )
    current_lot_id: Mapped[int | None] = mapped_column(
        ForeignKey("lots.id", ondelete="SET NULL", use_alter=True), nullable=True
    )
    unsold_round: Mapped[bool] = mapped_column(default=False)
    # The clock, as UTC epoch milliseconds. While it runs, `timer_ends_at_ms` is set. While it
    # is stopped (Going, pause) `timer_remaining_ms` holds what is left. Both None: no timer.
    timer_ends_at_ms: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    timer_remaining_ms: Mapped[int | None] = mapped_column(Integer, nullable=True)

    teams: Mapped[list["Team"]] = relationship(
        back_populates="auction", cascade="all, delete-orphan"
    )
    lots: Mapped[list["Lot"]] = relationship(
        back_populates="auction",
        cascade="all, delete-orphan",
        foreign_keys="Lot.auction_id",
    )


class Team(Base):
    """A team in one auction. A bidder owns at most one team per auction."""

    __tablename__ = "teams"
    __table_args__ = (UniqueConstraint("auction_id", "owner_user_id", name="uq_team_owner"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    auction_id: Mapped[int] = mapped_column(
        ForeignKey("auctions.id", ondelete="CASCADE"), index=True
    )
    name: Mapped[str] = mapped_column(String(80))
    colour: Mapped[str] = mapped_column(String(20), default="#2563eb")
    logo: Mapped[str] = mapped_column(String(16), default="")
    # An uploaded logo picture (stored_images.id); shown instead of the emoji when set.
    logo_image_id: Mapped[int | None] = mapped_column(
        ForeignKey("stored_images.id", ondelete="SET NULL"), nullable=True
    )
    points_budget: Mapped[int] = mapped_column(Integer)
    # The bidder's chosen formation for the squad pitch (services/formation.py). Guide only.
    formation: Mapped[str] = mapped_column(String(10), default="4-3-3", server_default="4-3-3")
    owner_user_id: Mapped[int | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )

    auction: Mapped[Auction] = relationship(back_populates="teams")


class Lot(Base):
    """A player up for auction. Extra import columns live in `attributes`."""

    __tablename__ = "lots"

    id: Mapped[int] = mapped_column(primary_key=True)
    auction_id: Mapped[int] = mapped_column(
        ForeignKey("auctions.id", ondelete="CASCADE"), index=True
    )
    position: Mapped[int] = mapped_column(Integer, default=0)
    name: Mapped[str] = mapped_column(String(120))
    category: Mapped[str] = mapped_column(String(60), default="")
    tier: Mapped[str] = mapped_column(String(30), default="")
    base_points: Mapped[int] = mapped_column(Integer)
    is_captain: Mapped[bool] = mapped_column(default=False)
    attributes: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict)
    status: Mapped[LotStatus] = mapped_column(
        Enum(LotStatus, native_enum=False, length=20), default=LotStatus.AVAILABLE
    )
    sold_team_id: Mapped[int | None] = mapped_column(
        ForeignKey("teams.id", ondelete="SET NULL"), nullable=True
    )
    sold_points: Mapped[int | None] = mapped_column(Integer, nullable=True)
    # The player's photo (stored_images.id).
    photo_image_id: Mapped[int | None] = mapped_column(
        ForeignKey("stored_images.id", ondelete="SET NULL"), nullable=True
    )

    auction: Mapped[Auction] = relationship(back_populates="lots", foreign_keys=[auction_id])

    @property
    def photo_url(self) -> str | None:
        return image_url(self.photo_image_id)


class Bid(Base):
    """One accepted bid: team, player, points, time (UTC)."""

    __tablename__ = "bids"

    id: Mapped[int] = mapped_column(primary_key=True)
    auction_id: Mapped[int] = mapped_column(
        ForeignKey("auctions.id", ondelete="CASCADE"), index=True
    )
    lot_id: Mapped[int] = mapped_column(ForeignKey("lots.id", ondelete="CASCADE"), index=True)
    team_id: Mapped[int] = mapped_column(ForeignKey("teams.id", ondelete="CASCADE"))
    user_id: Mapped[int | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    amount: Mapped[int] = mapped_column(Integer)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)

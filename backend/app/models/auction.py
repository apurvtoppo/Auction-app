"""Auction, team, lot (player) and bid models. Points are whole numbers."""

from datetime import datetime
from enum import StrEnum
from typing import Any

from sqlalchemy import JSON, DateTime, Enum, ForeignKey, Integer, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.db import Base
from app.models.user import utcnow


class AuctionStatus(StrEnum):
    """Auction lifecycle (SPEC.md section 3)."""

    DRAFT = "draft"
    LIVE = "live"
    PAUSED = "paused"
    COMPLETED = "completed"


class LotStatus(StrEnum):
    """Where a player stands in the auction. Live bidding phases come in slice 4."""

    AVAILABLE = "available"
    SOLD = "sold"
    UNSOLD = "unsold"


class Auction(Base):
    """One auction with its rules (SPEC.md section 4)."""

    __tablename__ = "auctions"

    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(120))
    status: Mapped[AuctionStatus] = mapped_column(
        Enum(AuctionStatus, native_enum=False, length=20), default=AuctionStatus.DRAFT
    )
    theme: Mapped[str] = mapped_column(String(30), default="classic")
    starting_points: Mapped[int] = mapped_column(Integer, default=1000)
    increment: Mapped[int] = mapped_column(Integer, default=10)
    timer_enabled: Mapped[bool] = mapped_column(default=False)
    timer_seconds: Mapped[int] = mapped_column(Integer, default=30)
    # None means late bids never add time (the default in SPEC 4.5).
    late_bid_reset_seconds: Mapped[int | None] = mapped_column(Integer, nullable=True)
    min_players: Mapped[int] = mapped_column(Integer, default=0)
    max_players: Mapped[int] = mapped_column(Integer, default=15)
    # e.g. {"A": 2, "B": 4}: max players per tier per team.
    tier_limits: Mapped[dict[str, int]] = mapped_column(JSON, default=dict)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)

    teams: Mapped[list["Team"]] = relationship(
        back_populates="auction", cascade="all, delete-orphan"
    )
    lots: Mapped[list["Lot"]] = relationship(back_populates="auction", cascade="all, delete-orphan")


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
    points_budget: Mapped[int] = mapped_column(Integer)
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

    auction: Mapped[Auction] = relationship(back_populates="lots")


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

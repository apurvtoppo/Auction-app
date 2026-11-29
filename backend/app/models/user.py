"""User and role models."""

from datetime import UTC, datetime
from enum import StrEnum

from sqlalchemy import DateTime, Enum, ForeignKey, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.db import Base


def utcnow() -> datetime:
    """Current time in UTC (all timestamps are stored in UTC)."""
    return datetime.now(UTC)


class Role(StrEnum):
    """The four roles in SPEC.md section 2."""

    ADMIN = "admin"
    AUCTIONEER = "auctioneer"
    BIDDER = "bidder"
    SPECTATOR = "spectator"


# Roles that must enter a PIN to log in. Spectators never need one (SPEC.md section 2).
PIN_ROLES = frozenset({Role.ADMIN, Role.AUCTIONEER, Role.BIDDER})


class User(Base):
    """A person with a profile. Admins, auctioneers and bidders also log in with a PIN.

    A profile comes from the admin (username) or from sign-up (email, or a Google account).
    `pin_hash` is an empty string when no PIN is set.
    """

    __tablename__ = "users"

    id: Mapped[int] = mapped_column(primary_key=True)
    username: Mapped[str] = mapped_column(String(50), unique=True, index=True)
    display_name: Mapped[str] = mapped_column(String(100))
    email: Mapped[str | None] = mapped_column(String(254), nullable=True, unique=True, index=True)
    google_sub: Mapped[str | None] = mapped_column(
        String(255), nullable=True, unique=True, index=True
    )
    pin_hash: Mapped[str] = mapped_column(String(200), default="")
    is_active: Mapped[bool] = mapped_column(default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)

    role_rows: Mapped[list["UserRole"]] = relationship(
        back_populates="user", cascade="all, delete-orphan", lazy="selectin"
    )

    @property
    def roles(self) -> list[Role]:
        """Roles held by this user, in a stable order."""
        order = list(Role)
        return sorted((r.role for r in self.role_rows), key=order.index)

    @property
    def has_pin(self) -> bool:
        return bool(self.pin_hash)

    @property
    def needs_pin(self) -> bool:
        """True when any role this user holds requires a PIN at login."""
        return bool(PIN_ROLES.intersection(self.roles))

    @property
    def google_linked(self) -> bool:
        return self.google_sub is not None


class UserRole(Base):
    """One role held by one user. A user can hold several roles."""

    __tablename__ = "user_roles"
    __table_args__ = (UniqueConstraint("user_id", "role", name="uq_user_role"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    role: Mapped[Role] = mapped_column(Enum(Role, native_enum=False, length=20))

    user: Mapped[User] = relationship(back_populates="role_rows")

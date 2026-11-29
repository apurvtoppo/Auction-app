"""Look of the whole app: the background picture, chosen by the admin."""

from datetime import datetime

from sqlalchemy import DateTime, Integer, LargeBinary, String
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base
from app.models.user import utcnow


class BackgroundImage(Base):
    """A background picture the admin uploaded. Stored in the database, so it survives
    wherever the database does (no files written with the uploader's filename)."""

    __tablename__ = "background_images"
    # AUTOINCREMENT: a deleted picture's id is never handed to a new one, so cached
    # /image responses can't show the wrong picture.
    __table_args__ = {"sqlite_autoincrement": True}

    id: Mapped[int] = mapped_column(primary_key=True)
    label: Mapped[str] = mapped_column(String(80))
    content_type: Mapped[str] = mapped_column(String(30))
    size_bytes: Mapped[int] = mapped_column(Integer)
    data: Mapped[bytes] = mapped_column(LargeBinary)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class AppSetting(Base):
    """One app-wide setting, e.g. key 'background' = 'builtin:stadium-night'."""

    __tablename__ = "app_settings"

    key: Mapped[str] = mapped_column(String(50), primary_key=True)
    value: Mapped[str] = mapped_column(String(200))


class StoredImage(Base):
    """A picture uploaded for a player (photo) or a team (logo), already converted to WebP
    and resized on the server. Served at /api/v1/images/{id}."""

    __tablename__ = "stored_images"
    # AUTOINCREMENT: ids are never reused, so cached images can't show the wrong picture.
    __table_args__ = {"sqlite_autoincrement": True}

    id: Mapped[int] = mapped_column(primary_key=True)
    content_type: Mapped[str] = mapped_column(String(30))
    width: Mapped[int] = mapped_column(Integer)
    height: Mapped[int] = mapped_column(Integer)
    data: Mapped[bytes] = mapped_column(LargeBinary)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


IMAGE_URL = "/api/v1/images/{id}"


def image_url(image_id: int | None) -> str | None:
    return IMAGE_URL.format(id=image_id) if image_id else None

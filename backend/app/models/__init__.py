"""SQLAlchemy models. Import here so `Base.metadata` sees every table."""

from app.models.appearance import AppSetting, BackgroundImage, StoredImage
from app.models.auction import Auction, AuctionPhase, AuctionStatus, Bid, Lot, LotStatus, Team
from app.models.chat import ChatMessage, ChatMute
from app.models.user import Role, User, UserRole

__all__ = [
    "AppSetting",
    "Auction",
    "AuctionPhase",
    "AuctionStatus",
    "BackgroundImage",
    "Bid",
    "ChatMessage",
    "ChatMute",
    "Lot",
    "LotStatus",
    "Role",
    "StoredImage",
    "Team",
    "User",
    "UserRole",
]

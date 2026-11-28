"""All database access for chat messages and mutes. No business rules here."""

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.models.chat import ChatMessage, ChatMute


class ChatRepository:
    """Reads and writes `chat_messages` and `chat_mutes`."""

    def __init__(self, db: Session) -> None:
        self.db = db

    def recent(self, auction_id: int, limit: int) -> list[ChatMessage]:
        """The newest `limit` messages, oldest first."""
        stmt = (
            select(ChatMessage)
            .where(ChatMessage.auction_id == auction_id)
            .order_by(ChatMessage.id.desc())
            .limit(limit)
        )
        return list(reversed(list(self.db.scalars(stmt))))

    def get(self, message_id: int) -> ChatMessage | None:
        return self.db.get(ChatMessage, message_id)

    def add(self, message: ChatMessage) -> ChatMessage:
        self.db.add(message)
        self._commit()
        return message

    def delete(self, message: ChatMessage) -> None:
        self.db.delete(message)
        self._commit()

    def muted_user_ids(self, auction_id: int) -> list[int]:
        stmt = select(ChatMute.user_id).where(ChatMute.auction_id == auction_id)
        return sorted(self.db.scalars(stmt))

    def is_muted(self, auction_id: int, user_id: int) -> bool:
        stmt = select(ChatMute.id).where(
            ChatMute.auction_id == auction_id, ChatMute.user_id == user_id
        )
        return self.db.scalar(stmt) is not None

    def mute(self, auction_id: int, user_id: int) -> None:
        self.db.add(ChatMute(auction_id=auction_id, user_id=user_id))
        self._commit()

    def unmute(self, auction_id: int, user_id: int) -> None:
        self.db.execute(
            delete(ChatMute).where(ChatMute.auction_id == auction_id, ChatMute.user_id == user_id)
        )
        self._commit()

    def _commit(self) -> None:
        try:
            self.db.commit()
        except Exception:
            self.db.rollback()
            raise

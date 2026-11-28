"""Auction chat: anyone logged in may post (spectators too); the admin deletes and mutes.

Every change is published on the event bus so the WebSocket layer can forward it.
"""

from collections import deque
from collections.abc import Callable
from dataclasses import dataclass, field

from app.models.chat import ChatMessage
from app.models.user import Role, User
from app.realtime.events import AuctionEvent, EventType
from app.repositories.auction_repository import AuctionRepository
from app.repositories.chat_repository import ChatRepository
from app.repositories.user_repository import UserRepository
from app.schemas.chat import CHAT_MAX_LENGTH, ChatHistory, ChatMessageOut
from app.services.clock import Clock
from app.services.errors import ConflictError, ForbiddenError, LockedOutError, NotFoundError

RECENT_LIMIT = 50
Publish = Callable[[AuctionEvent], None]


@dataclass
class ChatThrottle:
    """At most `max_messages` per user per auction in any `window_ms`. Single process (v1)."""

    max_messages: int = 5
    window_ms: int = 10_000
    _sent: dict[tuple[int, int], deque[int]] = field(default_factory=dict)

    def check(self, auction_id: int, user_id: int, now_ms: int) -> None:
        """Record one message, or raise if the user is sending too fast."""
        sent = self._sent.setdefault((auction_id, user_id), deque())
        while sent and now_ms - sent[0] >= self.window_ms:
            sent.popleft()
        if len(sent) >= self.max_messages:
            raise LockedOutError("You're sending messages too fast. Wait a few seconds.")
        sent.append(now_ms)

    def clear(self) -> None:
        self._sent.clear()


chat_throttle = ChatThrottle()


def clean_text(text: str) -> str:
    """Trim the text, fold runs of blank lines, and check the length."""
    lines = [line.rstrip() for line in text.strip().splitlines()]
    folded: list[str] = []
    for line in lines:
        if line or (folded and folded[-1]):
            folded.append(line)
    cleaned = "\n".join(folded)
    if not cleaned:
        raise ConflictError("Type a message first.")
    if len(cleaned) > CHAT_MAX_LENGTH:
        raise ConflictError(f"Messages can be at most {CHAT_MAX_LENGTH} characters.")
    return cleaned


class ChatService:
    """Posts, deletes, mutes and history for one app. Rules live here, storage in the repo."""

    def __init__(
        self,
        chat: ChatRepository,
        auctions: AuctionRepository,
        users: UserRepository,
        clock: Clock,
        publish: Publish,
        throttle: ChatThrottle = chat_throttle,
    ) -> None:
        self.chat = chat
        self.auctions = auctions
        self.users = users
        self.clock = clock
        self.publish = publish
        self.throttle = throttle

    def history(self, auction_id: int) -> ChatHistory:
        """Recent messages (oldest first) and who is muted. Sent on every (re)connect."""
        self._require_auction(auction_id)
        return ChatHistory(
            messages=[
                ChatMessageOut.model_validate(m) for m in self.chat.recent(auction_id, RECENT_LIMIT)
            ],
            muted_user_ids=self.chat.muted_user_ids(auction_id),
        )

    def post(self, auction_id: int, user: User, text: str) -> ChatMessageOut:
        """Post a message. Muted users and users who send too fast are refused."""
        self._require_auction(auction_id)
        cleaned = clean_text(text)
        if self.chat.is_muted(auction_id, user.id):
            raise ForbiddenError("The admin has muted you in this chat.")
        self.throttle.check(auction_id, user.id, self.clock.now_ms())
        message = self.chat.add(
            ChatMessage(
                auction_id=auction_id,
                user_id=user.id,
                author_name=user.display_name,
                text=cleaned,
            )
        )
        out = ChatMessageOut.model_validate(message)
        self._emit(EventType.CHAT_MESSAGE, auction_id, {"message": out.model_dump(mode="json")})
        return out

    def delete(self, auction_id: int, message_id: int) -> None:
        """Admin: remove a message for everyone."""
        message = self.chat.get(message_id)
        if message is None or message.auction_id != auction_id:
            raise NotFoundError("That message no longer exists.")
        self.chat.delete(message)
        self._emit(EventType.CHAT_DELETED, auction_id, {"message_id": message_id})

    def mute(self, auction_id: int, user_id: int) -> None:
        """Admin: stop a user posting in this auction's chat. Admins can't be muted."""
        self._require_auction(auction_id)
        target = self.users.get_by_id(user_id)
        if target is None:
            raise NotFoundError("User not found.")
        if Role.ADMIN in target.roles:
            raise ConflictError("Admins can't be muted.")
        if not self.chat.is_muted(auction_id, user_id):
            self.chat.mute(auction_id, user_id)
        self._emit(EventType.CHAT_MUTED, auction_id, self._who(user_id, target.display_name))

    def unmute(self, auction_id: int, user_id: int) -> None:
        """Admin: let a muted user post again."""
        self._require_auction(auction_id)
        target = self.users.get_by_id(user_id)
        if target is None:
            raise NotFoundError("User not found.")
        self.chat.unmute(auction_id, user_id)
        self._emit(EventType.CHAT_UNMUTED, auction_id, self._who(user_id, target.display_name))

    # ----- helpers -----

    def _require_auction(self, auction_id: int) -> None:
        if self.auctions.get(auction_id) is None:
            raise NotFoundError("Auction not found.")

    @staticmethod
    def _who(user_id: int, name: str) -> dict[str, object]:
        return {"user_id": user_id, "display_name": name}

    def _emit(self, event_type: EventType, auction_id: int, data: dict[str, object]) -> None:
        self.publish(AuctionEvent(type=event_type, auction_id=auction_id, data=data))

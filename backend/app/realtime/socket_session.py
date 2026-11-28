"""One auction WebSocket, from handshake to close.

1. The client's first message is `{"type": "auth", "token": "<jwt>"}` (within 10 seconds).
2. The connection joins the auction's room and gets a full `state_sync`: live state, recent
   chat, who is muted and who "you" are. Reconnects get the same, so nothing is lost.
3. Room events stream out. After each state change, a bidder also gets their own
   `bid_eligibility`.
4. Commands come in: role checks use the same `require_role` as the REST API, and every
   action runs through the AuctionRuntime (one lock per auction), exactly like REST.
"""

import asyncio
import contextlib
import json
import logging
from typing import Any

from fastapi import WebSocket, WebSocketDisconnect
from pydantic import ValidationError

from app.core.deps import FORBIDDEN_DETAIL, require_role, user_from_token
from app.models.user import Role, User
from app.realtime.events import ControlAction, EventType, ReplyType
from app.realtime.manager import CLOSE_SENTINEL, Connection, Message, RoomManager, Viewer
from app.repositories.user_repository import UserRepository
from app.schemas.realtime import (
    ActionCommand,
    AuthCommand,
    BidCommand,
    ChatDeleteCommand,
    ChatMuteCommand,
    ChatSendCommand,
    ChatUnmuteCommand,
    Command,
    PingCommand,
    ResyncCommand,
    command_adapter,
)
from app.services.auction_runtime import AuctionRuntime
from app.services.errors import ForbiddenError, ServiceError
from app.services.live_auction_service import LiveAuctionService

log = logging.getLogger(__name__)

AUTH_TIMEOUT_SECONDS = 10
MAX_MESSAGE_BYTES = 8 * 1024

# Close codes (4000-4999 are for applications).
CLOSE_UNAUTHORISED = 4401
CLOSE_NOT_FOUND = 4404
CLOSE_TOO_SLOW = 1013  # "try again later": the client reconnects and resyncs
CLOSE_TOO_BIG = 1009

can_control = require_role(Role.ADMIN, Role.AUCTIONEER)
can_bid = require_role(Role.BIDDER)
can_moderate = require_role(Role.ADMIN)


class _CloseError(Exception):
    def __init__(self, code: int, reason: str) -> None:
        super().__init__(reason)
        self.code = code
        self.reason = reason


class LiveSocket:
    """Serves one client connection for one auction."""

    def __init__(
        self, ws: WebSocket, auction_id: int, runtime: AuctionRuntime, rooms: RoomManager
    ) -> None:
        self.ws = ws
        self.auction_id = auction_id
        self.runtime = runtime
        self.rooms = rooms

    async def serve(self) -> None:
        await self.ws.accept()
        conn: Connection | None = None
        sender: asyncio.Task[None] | None = None
        try:
            viewer = await self._authenticate()
            conn = self.rooms.join(self.auction_id, viewer)
            conn.push(await self._state_sync(viewer))  # queued after any older events
            sender = asyncio.create_task(self._send_loop(conn))
            await self._receive_loop(conn, sender)
        except _CloseError as close:
            await self._close(close.code, close.reason)
        except WebSocketDisconnect:
            pass
        finally:
            if conn is not None:
                self.rooms.leave(conn)
            if sender is not None:
                sender.cancel()
                with contextlib.suppress(asyncio.CancelledError, Exception):
                    await sender

    # ----- handshake -----

    async def _authenticate(self) -> Viewer:
        try:
            raw = await asyncio.wait_for(self.ws.receive_text(), AUTH_TIMEOUT_SECONDS)
        except TimeoutError as exc:
            raise _CloseError(CLOSE_UNAUTHORISED, "Please log in.") from exc
        try:
            auth = AuthCommand.model_validate_json(raw)
        except ValidationError as exc:
            raise _CloseError(CLOSE_UNAUTHORISED, "Please log in.") from exc
        with self.runtime.session_scope() as db:
            user = user_from_token(db, auth.token)
            if user is None:
                raise _CloseError(CLOSE_UNAUTHORISED, "Please log in.")
            return Viewer(user.id, user.display_name, frozenset(user.roles))

    async def _state_sync(self, viewer: Viewer) -> Message:
        """Everything a screen needs after (re)connecting."""
        with self.runtime.session_scope() as db:
            try:
                state = await self.runtime.state(self.auction_id, db)
                history = self.runtime.chat(db).history(self.auction_id)
            except ServiceError as exc:
                raise _CloseError(CLOSE_NOT_FOUND, exc.detail) from exc
        payload = state.model_dump(mode="json")
        self.rooms.track_timer(self.auction_id, payload)
        return {
            "type": EventType.STATE_SYNC.value,
            "auction_id": self.auction_id,
            "state": payload,
            "data": {
                "chat": history.model_dump(mode="json"),
                "you": {
                    "user_id": viewer.user_id,
                    "display_name": viewer.display_name,
                    "roles": sorted(r.value for r in viewer.roles),
                    "muted": viewer.user_id in history.muted_user_ids,
                },
            },
        }

    # ----- outgoing -----

    async def _send_loop(self, conn: Connection) -> None:
        is_bidder = Role.BIDDER in conn.viewer.roles
        eligibility_due = False
        try:
            while True:
                # A bidder's Bid button depends on the state: after state changes, send their
                # eligibility once the outbox is drained (so a burst of events costs one check).
                if eligibility_due and conn.queue.empty():
                    eligibility_due = False
                    await self.ws.send_json(await self._eligibility(conn.viewer))
                    continue
                message = await conn.queue.get()
                if message is CLOSE_SENTINEL:
                    await self._close(CLOSE_TOO_SLOW, "Reconnecting to catch up.")
                    return
                await self.ws.send_json(message)
                eligibility_due = eligibility_due or (is_bidder and "state" in message)
        except _CloseError as close:
            await self._close(close.code, close.reason)

    async def _eligibility(self, viewer: Viewer) -> Message:
        with self.runtime.session_scope() as db:
            user = self._load_user(db, viewer)
            result = await self.runtime.run(
                self.auction_id, db, lambda svc: svc.bid_eligibility(self.auction_id, user)
            )
        return {
            "type": ReplyType.BID_ELIGIBILITY.value,
            "auction_id": self.auction_id,
            "data": result.model_dump(mode="json"),
        }

    # ----- incoming -----

    async def _receive_loop(self, conn: Connection, sender: asyncio.Task[None]) -> None:
        while not sender.done():
            receive = asyncio.ensure_future(self._receive_text())
            done, _ = await asyncio.wait({receive, sender}, return_when=asyncio.FIRST_COMPLETED)
            if receive not in done:  # the sender closed the socket (slow client or shutdown)
                receive.cancel()
                with contextlib.suppress(asyncio.CancelledError, Exception):
                    await receive
                return
            raw = receive.result()
            if len(raw.encode()) > MAX_MESSAGE_BYTES:
                raise _CloseError(CLOSE_TOO_BIG, "Message too large.")
            conn.push(await self._handle(conn, raw))

    async def _receive_text(self) -> str:
        message = await self.ws.receive()
        if message["type"] == "websocket.disconnect":
            raise WebSocketDisconnect(message.get("code", 1000))
        if message.get("text") is not None:
            return str(message["text"])
        return bytes(message.get("bytes") or b"").decode("utf-8", errors="replace")

    async def _handle(self, conn: Connection, raw: str) -> Message:
        """Run one command and return the reply (ack, pong or error) for this client."""
        ref: str | None = None
        try:
            body: Any = json.loads(raw)
            if isinstance(body, dict) and isinstance(body.get("ref"), str):
                ref = body["ref"][:64]
            command = command_adapter.validate_python(body)
        except (json.JSONDecodeError, ValidationError):
            return _error(ref, 422, "That message wasn't understood.")
        try:
            reply = await self._dispatch(conn, command)
        except ServiceError as exc:
            return _error(ref, exc.status_code, exc.detail)
        except _CloseError:
            raise
        except Exception:
            log.exception("WebSocket command failed (auction %s)", self.auction_id)
            return _error(ref, 500, "Something went wrong. Please try again.")
        return reply if reply is not None else {"type": ReplyType.ACK.value, "ref": ref}

    async def _dispatch(self, conn: Connection, command: Command) -> Message | None:
        if isinstance(command, PingCommand):
            return {"type": ReplyType.PONG.value, "ref": command.ref}
        if isinstance(command, ResyncCommand):
            return await self._state_sync(conn.viewer)
        with self.runtime.session_scope() as db:
            user = self._load_user(db, conn.viewer)
            match command:
                case ActionCommand():
                    self._require(can_control.allows(user))
                    await self.runtime.run(
                        self.auction_id, db, _control_call(self.auction_id, command)
                    )
                case BidCommand(amount=amount):
                    self._require(can_bid.allows(user))
                    await self.runtime.run(
                        self.auction_id,
                        db,
                        lambda svc: svc.place_bid(self.auction_id, user, amount),
                    )
                case ChatSendCommand(text=text):
                    self.runtime.chat(db).post(self.auction_id, user, text)
                case ChatDeleteCommand(message_id=message_id):
                    self._require(can_moderate.allows(user))
                    self.runtime.chat(db).delete(self.auction_id, message_id)
                case ChatMuteCommand(user_id=user_id):
                    self._require(can_moderate.allows(user))
                    self.runtime.chat(db).mute(self.auction_id, user_id)
                case ChatUnmuteCommand(user_id=user_id):
                    self._require(can_moderate.allows(user))
                    self.runtime.chat(db).unmute(self.auction_id, user_id)
        return None

    # ----- helpers -----

    @staticmethod
    def _require(allowed: bool) -> None:
        if not allowed:
            raise ForbiddenError(FORBIDDEN_DETAIL)

    @staticmethod
    def _load_user(db: Any, viewer: Viewer) -> User:
        """Reload the user for each command, so role changes and deactivation apply at once."""
        user = UserRepository(db).get_by_id(viewer.user_id)
        if user is None or not user.is_active:
            raise _CloseError(CLOSE_UNAUTHORISED, "Please log in.")
        return user

    async def _close(self, code: int, reason: str) -> None:
        with contextlib.suppress(Exception):
            await self.ws.close(code=code, reason=reason)


def _control_call(auction_id: int, command: ActionCommand) -> Any:
    """The LiveAuctionService call for one auctioneer control."""

    def call(svc: LiveAuctionService) -> None:
        method = getattr(svc, command.action.value)
        if command.action is ControlAction.SHOW_PLAYER:
            method(auction_id, command.player_id)
        else:
            method(auction_id)

    return call


def _error(ref: str | None, status: int, detail: str) -> Message:
    return {"type": ReplyType.ERROR.value, "ref": ref, "status": status, "detail": detail}

"""Auction chat over REST (the WebSocket offers the same commands). No rules here."""

from fastapi import APIRouter, Depends, status
from sqlalchemy.orm import Session

from app.core.db import get_db
from app.core.deps import get_current_user, get_runtime, require_role
from app.models.user import Role, User
from app.schemas.chat import ChatHistory, ChatIn, ChatMessageOut
from app.services.auction_runtime import AuctionRuntime

router = APIRouter(prefix="/auctions/{auction_id}/chat", tags=["chat"])
_admin = require_role(Role.ADMIN)


@router.get("", response_model=ChatHistory)
def chat_history(
    auction_id: int,
    _user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    runtime: AuctionRuntime = Depends(get_runtime),
) -> ChatHistory:
    return runtime.chat(db).history(auction_id)


@router.post("", response_model=ChatMessageOut, status_code=status.HTTP_201_CREATED)
def post_message(
    auction_id: int,
    body: ChatIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    runtime: AuctionRuntime = Depends(get_runtime),
) -> ChatMessageOut:
    """Anyone logged in may post, spectators included."""
    return runtime.chat(db).post(auction_id, user, body.text)


@router.delete("/{message_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_message(
    auction_id: int,
    message_id: int,
    _user: User = Depends(_admin),
    db: Session = Depends(get_db),
    runtime: AuctionRuntime = Depends(get_runtime),
) -> None:
    runtime.chat(db).delete(auction_id, message_id)


@router.put("/mutes/{user_id}", status_code=status.HTTP_204_NO_CONTENT)
def mute_user(
    auction_id: int,
    user_id: int,
    _user: User = Depends(_admin),
    db: Session = Depends(get_db),
    runtime: AuctionRuntime = Depends(get_runtime),
) -> None:
    runtime.chat(db).mute(auction_id, user_id)


@router.delete("/mutes/{user_id}", status_code=status.HTTP_204_NO_CONTENT)
def unmute_user(
    auction_id: int,
    user_id: int,
    _user: User = Depends(_admin),
    db: Session = Depends(get_db),
    runtime: AuctionRuntime = Depends(get_runtime),
) -> None:
    runtime.chat(db).unmute(auction_id, user_id)

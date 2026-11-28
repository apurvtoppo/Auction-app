"""Schemas for the auction chat."""

from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field

CHAT_MAX_LENGTH = 300


class ChatIn(BaseModel):
    text: str = Field(min_length=1, max_length=CHAT_MAX_LENGTH * 2)


class ChatMessageOut(BaseModel):
    """Message text is plain data: clients must render it as text, never as HTML."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    auction_id: int
    user_id: int
    author_name: str
    text: str
    created_at: datetime


class ChatHistory(BaseModel):
    messages: list[ChatMessageOut] = Field(description="Recent messages, oldest first")
    muted_user_ids: list[int]

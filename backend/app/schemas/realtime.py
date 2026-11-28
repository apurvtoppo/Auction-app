"""Commands a client may send over the auction WebSocket (see app/realtime/events.py)."""

from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, TypeAdapter

from app.realtime.events import ControlAction


class _Command(BaseModel):
    model_config = ConfigDict(extra="forbid")

    ref: str | None = Field(default=None, max_length=64, description="Echoed in ack / error")


class AuthCommand(BaseModel):
    """Must be the first message. Browsers can't set headers on a WebSocket, and a token in
    the URL ends up in logs, so the JWT travels in the first frame instead."""

    type: Literal["auth"]
    token: str = Field(min_length=1, max_length=4096)


class PingCommand(_Command):
    type: Literal["ping"]


class ResyncCommand(_Command):
    type: Literal["resync"]


class ActionCommand(_Command):
    type: Literal["action"]
    action: ControlAction
    player_id: int | None = Field(default=None, description="show_player in the unsold round")


class BidCommand(_Command):
    type: Literal["bid"]
    amount: int = Field(ge=0, le=10_000_000)


class ChatSendCommand(_Command):
    type: Literal["chat_send"]
    text: str = Field(min_length=1, max_length=600)


class ChatDeleteCommand(_Command):
    type: Literal["chat_delete"]
    message_id: int


class ChatMuteCommand(_Command):
    type: Literal["chat_mute"]
    user_id: int


class ChatUnmuteCommand(_Command):
    type: Literal["chat_unmute"]
    user_id: int


Command = Annotated[
    PingCommand
    | ResyncCommand
    | ActionCommand
    | BidCommand
    | ChatSendCommand
    | ChatDeleteCommand
    | ChatMuteCommand
    | ChatUnmuteCommand,
    Field(discriminator="type"),
]
command_adapter: TypeAdapter[Command] = TypeAdapter(Command)

"""The auction WebSocket: one room per auction. No rules here (see app/realtime)."""

from fastapi import APIRouter, WebSocket

from app.realtime.socket_session import LiveSocket

router = APIRouter(tags=["realtime"])


@router.websocket("/auctions/{auction_id}/ws")
async def auction_socket(websocket: WebSocket, auction_id: int) -> None:
    """Live events for one auction. Send `{"type": "auth", "token": ...}` first."""
    app = websocket.app
    await LiveSocket(websocket, auction_id, app.state.runtime, app.state.rooms).serve()

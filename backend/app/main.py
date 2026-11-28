"""FastAPI entry point."""

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.core.config import get_settings
from app.core.db import init_db
from app.realtime.manager import RoomManager
from app.routers import (
    auctions,
    auth,
    bidding_settings,
    chat,
    health,
    imports,
    live,
    lobby,
    my_teams,
    realtime,
    results,
    users,
)
from app.services.auction_runtime import AuctionRuntime, default_session_scope
from app.services.errors import ServiceError

API_PREFIX = "/api/v1"


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    init_db()
    yield
    await app.state.rooms.shutdown()
    await app.state.runtime.shutdown()


def create_app() -> FastAPI:
    """Build the app: routers, CORS and error handlers."""
    app = FastAPI(title="Mock Auction API", version="0.1.0", lifespan=lifespan)
    runtime = AuctionRuntime(default_session_scope)
    app.state.runtime = runtime
    # Read the clock through the runtime, so tests that swap the clock affect both.
    app.state.rooms = RoomManager(lambda: runtime.clock.now_ms())
    app.state.rooms.attach(runtime.bus)
    runtime.presence = app.state.rooms.user_ids
    app.add_middleware(
        CORSMiddleware,
        allow_origins=get_settings().cors_origin_list,
        allow_credentials=False,
        allow_methods=["*"],
        allow_headers=["Authorization", "Content-Type"],
    )

    @app.exception_handler(ServiceError)
    async def _service_error(_req: Request, exc: ServiceError) -> JSONResponse:
        return JSONResponse(status_code=exc.status_code, content={"detail": exc.detail})

    @app.exception_handler(RequestValidationError)
    async def _validation_error(_req: Request, exc: RequestValidationError) -> JSONResponse:
        first = exc.errors()[0] if exc.errors() else {}
        field = ".".join(str(p) for p in first.get("loc", [])[1:]) or "request"
        message = f"{field}: {first.get('msg', 'Invalid input')}"
        return JSONResponse(status_code=422, content={"detail": message})

    routers = (
        health.router,
        auth.router,
        users.router,
        auctions.router,
        bidding_settings.router,
        live.router,
        lobby.router,
        imports.router,
        my_teams.router,
        chat.router,
        realtime.router,
        results.router,
    )
    for router in routers:
        app.include_router(router, prefix=API_PREFIX)
    return app


app = create_app()

"""FastAPI entry point."""

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse

from app.core.config import get_settings
from app.core.db import init_db
from app.realtime.manager import RoomManager
from app.routers import (
    appearance,
    auctions,
    auth,
    bidding_settings,
    chat,
    health,
    images,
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
    problems = get_settings().production_problems()
    if problems:
        raise RuntimeError("Refusing to start in production: " + "; ".join(problems))
    init_db()
    yield
    await app.state.rooms.shutdown()
    await app.state.runtime.shutdown()


def create_app() -> FastAPI:
    """Build the app: routers, CORS and error handlers."""
    app = FastAPI(title="Cognizant Football League Auction API", version="0.1.0", lifespan=lifespan)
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
        appearance.router,
        images.router,
    )
    for router in routers:
        app.include_router(router, prefix=API_PREFIX)
    if get_settings().frontend_dist:
        mount_frontend(app, Path(get_settings().frontend_dist))
    return app


def mount_frontend(app: FastAPI, dist: Path) -> None:
    """Serve the built single-page app from `dist`, so one server hosts pages and API.

    Real files are served as they are; any other path gets index.html so React Router can
    handle it. Paths under /api never fall through to the page.
    """
    root = dist.resolve()
    index = root / "index.html"
    if not index.is_file():
        raise RuntimeError(f"FRONTEND_DIST has no index.html: {root}")

    @app.get("/{full_path:path}", include_in_schema=False, response_model=None)
    async def _spa(full_path: str) -> FileResponse | JSONResponse:
        if full_path == "api" or full_path.startswith("api/"):
            return JSONResponse(status_code=404, content={"detail": "Not found"})
        candidate = (root / full_path).resolve()
        if full_path and candidate.is_relative_to(root) and candidate.is_file():
            return FileResponse(candidate)
        return FileResponse(index, headers={"Cache-Control": "no-cache"})


app = create_app()

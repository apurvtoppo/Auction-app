"""Admin endpoints for auctions, rules, teams, captains and players. Rules live in services."""

from fastapi import APIRouter, Depends, File, Response, UploadFile, status
from fastapi.concurrency import run_in_threadpool
from sqlalchemy.orm import Session

from app.core.db import get_db
from app.core.deps import get_runtime, require_role
from app.models.user import Role
from app.realtime.events import EventType
from app.repositories.auction_repository import AuctionRepository, LotRepository, TeamRepository
from app.repositories.user_repository import UserRepository
from app.routers.images import media_service
from app.schemas.auction import (
    AuctionCreate,
    AuctionOut,
    AuctionRulesUpdate,
    AuctionSetup,
    CaptainAssign,
    PlayerCreate,
    PlayerOut,
    PlayerUpdate,
    TeamCreate,
    TeamOut,
    TeamUpdate,
)
from app.services.auction_runtime import AuctionRuntime
from app.services.auction_service import AuctionService
from app.services.image_service import MAX_UPLOAD_BYTES
from app.services.import_parser import read_limited
from app.services.media_service import MediaService
from app.services.player_service import PlayerService
from app.services.setup_service import SetupService
from app.services.team_service import TeamService

router = APIRouter(
    prefix="/auctions", tags=["auctions"], dependencies=[Depends(require_role(Role.ADMIN))]
)


def _auctions(db: Session = Depends(get_db)) -> AuctionService:
    return AuctionService(AuctionRepository(db), LotRepository(db), TeamRepository(db))


def _teams(db: Session = Depends(get_db)) -> TeamService:
    return TeamService(
        AuctionRepository(db), TeamRepository(db), LotRepository(db), UserRepository(db)
    )


def _setup(
    db: Session = Depends(get_db),
    auctions: AuctionService = Depends(_auctions),
    teams: TeamService = Depends(_teams),
) -> SetupService:
    return SetupService(auctions, teams, LotRepository(db))


def _players(db: Session = Depends(get_db)) -> PlayerService:
    return PlayerService(AuctionRepository(db), LotRepository(db))


@router.get("", response_model=list[AuctionOut])
def list_auctions(svc: AuctionService = Depends(_auctions)) -> list[AuctionOut]:
    return [AuctionOut.model_validate(a) for a in svc.list_auctions()]


@router.post("", response_model=AuctionOut, status_code=status.HTTP_201_CREATED)
def create_auction(body: AuctionCreate, svc: AuctionService = Depends(_auctions)) -> AuctionOut:
    return AuctionOut.model_validate(svc.create(body.name, body.tier_limits))


@router.get("/{auction_id}", response_model=AuctionOut)
def get_auction(auction_id: int, svc: AuctionService = Depends(_auctions)) -> AuctionOut:
    return AuctionOut.model_validate(svc.get(auction_id))


@router.patch("/{auction_id}", response_model=AuctionOut)
async def update_rules(
    auction_id: int,
    body: AuctionRulesUpdate,
    svc: AuctionService = Depends(_auctions),
    db: Session = Depends(get_db),
    runtime: AuctionRuntime = Depends(get_runtime),
) -> AuctionOut:
    """Live screens pick up a new theme, sound switch or timer straight away."""
    auction = AuctionOut.model_validate(svc.update_rules(auction_id, body))
    await runtime.run(auction_id, db, lambda live: live.announce(EventType.SETTINGS_CHANGED))
    return auction


@router.delete("/{auction_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_auction(
    auction_id: int,
    svc: AuctionService = Depends(_auctions),
    runtime: AuctionRuntime = Depends(get_runtime),
) -> Response:
    """Delete a draft or completed auction and everything in it."""
    svc.delete(auction_id)
    runtime.forget(auction_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/{auction_id}/setup", response_model=AuctionSetup)
def get_setup(auction_id: int, svc: SetupService = Depends(_setup)) -> AuctionSetup:
    return svc.overview(auction_id)


# ----- Teams -----


@router.get("/{auction_id}/teams", response_model=list[TeamOut])
def list_teams(auction_id: int, svc: TeamService = Depends(_teams)) -> list[TeamOut]:
    return svc.list_teams(auction_id)


@router.post("/{auction_id}/teams", response_model=TeamOut, status_code=status.HTTP_201_CREATED)
def create_team(auction_id: int, body: TeamCreate, svc: TeamService = Depends(_teams)) -> TeamOut:
    return svc.create_team(auction_id, body)


@router.patch("/{auction_id}/teams/{team_id}", response_model=TeamOut)
async def update_team(
    auction_id: int,
    team_id: int,
    body: TeamUpdate,
    svc: TeamService = Depends(_teams),
    db: Session = Depends(get_db),
    runtime: AuctionRuntime = Depends(get_runtime),
) -> TeamOut:
    team = svc.update_team(auction_id, team_id, body)
    await runtime.run(auction_id, db, lambda live: live.announce(EventType.TEAM_UPDATED))
    return team


@router.delete("/{auction_id}/teams/{team_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_team(auction_id: int, team_id: int, svc: TeamService = Depends(_teams)) -> Response:
    svc.delete_team(auction_id, team_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.put("/{auction_id}/players/{player_id}/team", response_model=PlayerOut)
def assign_captain(
    auction_id: int, player_id: int, body: CaptainAssign, svc: TeamService = Depends(_teams)
) -> PlayerOut:
    return PlayerOut.model_validate(svc.assign_captain(auction_id, player_id, body.team_id))


# ----- Players -----


@router.get("/{auction_id}/players", response_model=list[PlayerOut])
def list_players(auction_id: int, svc: PlayerService = Depends(_players)) -> list[PlayerOut]:
    return [PlayerOut.model_validate(p) for p in svc.list_players(auction_id)]


@router.post("/{auction_id}/players", response_model=PlayerOut, status_code=status.HTTP_201_CREATED)
def add_player(
    auction_id: int, body: PlayerCreate, svc: PlayerService = Depends(_players)
) -> PlayerOut:
    return PlayerOut.model_validate(svc.add_player(auction_id, body))


@router.patch("/{auction_id}/players/{player_id}", response_model=PlayerOut)
def update_player(
    auction_id: int, player_id: int, body: PlayerUpdate, svc: PlayerService = Depends(_players)
) -> PlayerOut:
    return PlayerOut.model_validate(svc.update_player(auction_id, player_id, body))


@router.delete("/{auction_id}/players/{player_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_player(
    auction_id: int, player_id: int, svc: PlayerService = Depends(_players)
) -> Response:
    svc.delete_player(auction_id, player_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# ----- Pictures: player photos and team logos (any format, converted on the server) -----


@router.put("/{auction_id}/players/{player_id}/photo", response_model=PlayerOut)
async def set_player_photo(
    auction_id: int,
    player_id: int,
    file: UploadFile = File(...),
    svc: MediaService = Depends(media_service),
    db: Session = Depends(get_db),
    runtime: AuctionRuntime = Depends(get_runtime),
) -> PlayerOut:
    data = read_limited(file.file, MAX_UPLOAD_BYTES)
    lot = await run_in_threadpool(svc.set_player_photo, auction_id, player_id, data)
    await runtime.run(auction_id, db, lambda live: live.announce(EventType.SETTINGS_CHANGED))
    return PlayerOut.model_validate(lot)


@router.delete("/{auction_id}/players/{player_id}/photo", response_model=PlayerOut)
async def remove_player_photo(
    auction_id: int,
    player_id: int,
    svc: MediaService = Depends(media_service),
    db: Session = Depends(get_db),
    runtime: AuctionRuntime = Depends(get_runtime),
) -> PlayerOut:
    lot = svc.set_player_photo(auction_id, player_id, None)
    await runtime.run(auction_id, db, lambda live: live.announce(EventType.SETTINGS_CHANGED))
    return PlayerOut.model_validate(lot)


@router.put("/{auction_id}/teams/{team_id}/logo", response_model=TeamOut)
async def set_team_logo(
    auction_id: int,
    team_id: int,
    file: UploadFile = File(...),
    svc: MediaService = Depends(media_service),
    teams: TeamService = Depends(_teams),
    db: Session = Depends(get_db),
    runtime: AuctionRuntime = Depends(get_runtime),
) -> TeamOut:
    data = read_limited(file.file, MAX_UPLOAD_BYTES)
    team = await run_in_threadpool(svc.set_team_logo, auction_id, team_id, data)
    await runtime.run(auction_id, db, lambda live: live.announce(EventType.TEAM_UPDATED))
    return teams.views([team])[0]


@router.delete("/{auction_id}/teams/{team_id}/logo", response_model=TeamOut)
async def remove_team_logo(
    auction_id: int,
    team_id: int,
    svc: MediaService = Depends(media_service),
    teams: TeamService = Depends(_teams),
    db: Session = Depends(get_db),
    runtime: AuctionRuntime = Depends(get_runtime),
) -> TeamOut:
    team = svc.set_team_logo(auction_id, team_id, None)
    await runtime.run(auction_id, db, lambda live: live.announce(EventType.TEAM_UPDATED))
    return teams.views([team])[0]

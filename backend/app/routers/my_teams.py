"""A bidder's own team: see it and rename it (SPEC.md section 2)."""

from fastapi import APIRouter, Depends, File, UploadFile
from fastapi.concurrency import run_in_threadpool
from sqlalchemy.orm import Session

from app.core.db import get_db
from app.core.deps import get_runtime, require_role
from app.models.user import Role, User
from app.realtime.events import EventType
from app.repositories.auction_repository import AuctionRepository, LotRepository, TeamRepository
from app.repositories.user_repository import UserRepository
from app.routers.images import media_service
from app.schemas.auction import TeamFormation, TeamOut, TeamRename
from app.services.auction_runtime import AuctionRuntime
from app.services.image_service import MAX_UPLOAD_BYTES
from app.services.import_parser import read_limited
from app.services.media_service import MediaService
from app.services.team_service import TeamService

router = APIRouter(prefix="/me/teams", tags=["my teams"])
_bidder = require_role(Role.BIDDER)


def _teams(db: Session = Depends(get_db)) -> TeamService:
    return TeamService(
        AuctionRepository(db), TeamRepository(db), LotRepository(db), UserRepository(db)
    )


@router.get("", response_model=list[TeamOut])
def my_teams(user: User = Depends(_bidder), svc: TeamService = Depends(_teams)) -> list[TeamOut]:
    return svc.teams_owned_by(user)


@router.patch("/{team_id}", response_model=TeamOut)
async def rename_my_team(
    team_id: int,
    body: TeamRename,
    user: User = Depends(_bidder),
    svc: TeamService = Depends(_teams),
    db: Session = Depends(get_db),
    runtime: AuctionRuntime = Depends(get_runtime),
) -> TeamOut:
    """Every screen in the auction sees the new name straight away."""
    team = svc.rename_own_team(user, team_id, body.name)
    await runtime.run(team.auction_id, db, lambda live: live.announce(EventType.TEAM_UPDATED))
    return team


@router.put("/{team_id}/formation", response_model=TeamOut)
async def set_my_team_formation(
    team_id: int,
    body: TeamFormation,
    user: User = Depends(_bidder),
    svc: TeamService = Depends(_teams),
    db: Session = Depends(get_db),
    runtime: AuctionRuntime = Depends(get_runtime),
) -> TeamOut:
    """The team's bidder picks a formation for their squad pitch (a guide, not a rule)."""
    team = svc.set_own_formation(user, team_id, body.formation)
    await runtime.run(team.auction_id, db, lambda live: live.announce(EventType.TEAM_UPDATED))
    return team


@router.put("/{team_id}/logo", response_model=TeamOut)
async def set_my_team_logo(
    team_id: int,
    file: UploadFile = File(...),
    user: User = Depends(_bidder),
    media: MediaService = Depends(media_service),
    svc: TeamService = Depends(_teams),
    db: Session = Depends(get_db),
    runtime: AuctionRuntime = Depends(get_runtime),
) -> TeamOut:
    """The team owner uploads a logo picture (any format or size)."""
    data = read_limited(file.file, MAX_UPLOAD_BYTES)
    team = await run_in_threadpool(media.set_own_team_logo, user, team_id, data)
    await runtime.run(team.auction_id, db, lambda live: live.announce(EventType.TEAM_UPDATED))
    return svc.views([team])[0]


@router.delete("/{team_id}/logo", response_model=TeamOut)
async def remove_my_team_logo(
    team_id: int,
    user: User = Depends(_bidder),
    media: MediaService = Depends(media_service),
    svc: TeamService = Depends(_teams),
    db: Session = Depends(get_db),
    runtime: AuctionRuntime = Depends(get_runtime),
) -> TeamOut:
    team = media.set_own_team_logo(user, team_id, None)
    await runtime.run(team.auction_id, db, lambda live: live.announce(EventType.TEAM_UPDATED))
    return svc.views([team])[0]

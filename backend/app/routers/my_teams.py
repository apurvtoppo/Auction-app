"""A bidder's own team: see it and rename it (SPEC.md section 2)."""

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.core.db import get_db
from app.core.deps import get_runtime, require_role
from app.models.user import Role, User
from app.realtime.events import EventType
from app.repositories.auction_repository import AuctionRepository, LotRepository, TeamRepository
from app.repositories.user_repository import UserRepository
from app.schemas.auction import TeamOut, TeamRename
from app.services.auction_runtime import AuctionRuntime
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

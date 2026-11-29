"""Admin-only user management."""

from fastapi import APIRouter, Depends, Response, status
from sqlalchemy.orm import Session

from app.core.db import get_db
from app.core.deps import require_role
from app.models.user import Role, User
from app.repositories.auction_repository import TeamRepository
from app.repositories.user_repository import UserRepository
from app.schemas.user import RolesUpdate, UserCreate, UserOut, UserUpdate
from app.services.user_service import UserService

_admin = require_role(Role.ADMIN)
router = APIRouter(prefix="/users", tags=["users"], dependencies=[Depends(_admin)])


def _service(db: Session = Depends(get_db)) -> UserService:
    return UserService(UserRepository(db), TeamRepository(db))


@router.get("", response_model=list[UserOut])
def list_users(svc: UserService = Depends(_service)) -> list[UserOut]:
    return [UserOut.model_validate(u) for u in svc.list_users()]


@router.post("", response_model=UserOut, status_code=status.HTTP_201_CREATED)
def create_user(body: UserCreate, svc: UserService = Depends(_service)) -> UserOut:
    user = svc.create_user(body.username, body.display_name, body.pin, body.roles, email=body.email)
    return UserOut.model_validate(user)


@router.put("/{user_id}/roles", response_model=UserOut)
def set_roles(user_id: int, body: RolesUpdate, svc: UserService = Depends(_service)) -> UserOut:
    return UserOut.model_validate(svc.set_roles(user_id, body.roles, body.pin))


@router.patch("/{user_id}", response_model=UserOut)
def update_user(user_id: int, body: UserUpdate, svc: UserService = Depends(_service)) -> UserOut:
    return UserOut.model_validate(
        svc.update_user(user_id, body.display_name, body.pin, body.email, username=body.username)
    )


@router.delete("/{user_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_user(
    user_id: int, admin: User = Depends(_admin), svc: UserService = Depends(_service)
) -> Response:
    """Delete a profile (not your own, not the last admin, not a team owner)."""
    svc.delete_user(user_id, admin.id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)

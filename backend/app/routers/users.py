"""Admin-only user management."""

from fastapi import APIRouter, Depends, status
from sqlalchemy.orm import Session

from app.core.db import get_db
from app.core.deps import require_role
from app.models.user import Role
from app.repositories.auction_repository import TeamRepository
from app.repositories.user_repository import UserRepository
from app.schemas.user import RolesUpdate, UserCreate, UserOut, UserUpdate
from app.services.user_service import UserService

router = APIRouter(
    prefix="/users", tags=["users"], dependencies=[Depends(require_role(Role.ADMIN))]
)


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
    return UserOut.model_validate(svc.update_user(user_id, body.display_name, body.pin, body.email))

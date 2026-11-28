"""Shared FastAPI dependencies: current user and the reusable role check."""

from collections.abc import Callable

from fastapi import Depends, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session

from app.core.db import get_db
from app.core.security import decode_access_token
from app.models.user import Role, User
from app.repositories.user_repository import UserRepository
from app.services.auction_runtime import AuctionRuntime

_bearer = HTTPBearer(auto_error=False)


def get_current_user(
    creds: HTTPAuthorizationCredentials | None = Depends(_bearer),
    db: Session = Depends(get_db),
) -> User:
    """Resolve the user from the `Authorization: Bearer <jwt>` header."""
    unauthorised = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Please log in.",
        headers={"WWW-Authenticate": "Bearer"},
    )
    if creds is None:
        raise unauthorised
    user_id = decode_access_token(creds.credentials)
    if user_id is None:
        raise unauthorised
    user = UserRepository(db).get_by_id(user_id)
    if user is None or not user.is_active:
        raise unauthorised
    return user


def require_role(*allowed: Role) -> Callable[..., User]:
    """Dependency factory: allow the request if the user holds any of `allowed`.

    Use as `Depends(require_role(Role.ADMIN))`. Never inline role checks.
    """
    allowed_set = frozenset(allowed)

    def _check(user: User = Depends(get_current_user)) -> User:
        if not allowed_set.intersection(user.roles):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You don't have permission to do that.",
            )
        return user

    return _check


def get_runtime(request: Request) -> AuctionRuntime:
    """The app's single live auction runtime (locks, timers, events)."""
    runtime: AuctionRuntime = request.app.state.runtime
    return runtime

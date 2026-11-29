"""Shared FastAPI dependencies: current user and the reusable role check."""

from fastapi import Depends, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.db import get_db
from app.core.security import decode_access_token
from app.models.user import Role, User
from app.repositories.user_repository import UserRepository
from app.services.auction_runtime import AuctionRuntime
from app.services.errors import NotFoundError
from app.services.google_identity import GoogleTokenVerifier, GoogleVerifier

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
    user = user_from_token(db, creds.credentials)
    if user is None:
        raise unauthorised
    return user


class RoleRequirement:
    """A reusable role check. FastAPI calls it as a dependency; the WebSocket layer calls
    `allows()` for each command. This is the only place roles are checked.
    """

    def __init__(self, *allowed: Role) -> None:
        self.allowed = frozenset(allowed)

    def allows(self, user: User) -> bool:
        return bool(self.allowed.intersection(user.roles))

    def __call__(self, user: User = Depends(get_current_user)) -> User:
        if not self.allows(user):
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=FORBIDDEN_DETAIL)
        return user


FORBIDDEN_DETAIL = "You don't have permission to do that."


def require_role(*allowed: Role) -> RoleRequirement:
    """Dependency factory: allow the request if the user holds any of `allowed`.

    Use as `Depends(require_role(Role.ADMIN))`, or `require_role(...).allows(user)` for
    WebSocket commands. Never inline role checks.
    """
    return RoleRequirement(*allowed)


def user_from_token(db: Session, token: str) -> User | None:
    """The active user a JWT belongs to, or None (used by the WebSocket handshake)."""
    user_id = decode_access_token(token)
    if user_id is None:
        return None
    user = UserRepository(db).get_by_id(user_id)
    return user if user is not None and user.is_active else None


def get_runtime(request: Request) -> AuctionRuntime:
    """The app's single live auction runtime (locks, timers, events)."""
    runtime: AuctionRuntime = request.app.state.runtime
    return runtime


_google_verifiers: dict[str, GoogleTokenVerifier] = {}


def get_google_verifier() -> GoogleVerifier:
    """The Google ID token checker, or a 404 when Google sign-in is not configured."""
    client_id = get_settings().google_client_id
    if not client_id:
        raise NotFoundError("Google sign-in is not set up on this server.")
    if client_id not in _google_verifiers:
        _google_verifiers[client_id] = GoogleTokenVerifier(client_id)
    return _google_verifiers[client_id]

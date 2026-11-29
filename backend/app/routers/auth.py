"""Login, sign-up, Google sign-in and current-user endpoints."""

from fastapi import APIRouter, Depends, status
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.db import get_db
from app.core.deps import get_current_user, get_google_verifier
from app.models.user import User
from app.repositories.user_repository import UserRepository
from app.schemas.user import (
    AuthConfig,
    GoogleLoginRequest,
    LoginRequest,
    SignupRequest,
    TokenResponse,
    UserOut,
)
from app.services.auth_service import AuthService
from app.services.google_identity import GoogleVerifier

router = APIRouter(prefix="/auth", tags=["auth"])


def _service(db: Session = Depends(get_db)) -> AuthService:
    return AuthService(UserRepository(db))


def _token(token: str, user: User) -> TokenResponse:
    return TokenResponse(access_token=token, user=UserOut.model_validate(user))


@router.get("/config", response_model=AuthConfig)
def auth_config() -> AuthConfig:
    settings = get_settings()
    return AuthConfig(
        signup_enabled=settings.allow_signup,
        google_client_id=settings.google_client_id or None,
    )


@router.post("/login", response_model=TokenResponse)
def login(body: LoginRequest, svc: AuthService = Depends(_service)) -> TokenResponse:
    return _token(*svc.login(body.username, body.pin))


@router.post("/signup", response_model=TokenResponse, status_code=status.HTTP_201_CREATED)
def signup(body: SignupRequest, svc: AuthService = Depends(_service)) -> TokenResponse:
    return _token(*svc.signup(body.display_name, body.email))


@router.post("/google", response_model=TokenResponse)
def google_login(
    body: GoogleLoginRequest,
    svc: AuthService = Depends(_service),
    verifier: GoogleVerifier = Depends(get_google_verifier),
) -> TokenResponse:
    identity = verifier.verify(body.credential)
    return _token(*svc.google_login(identity, body.pin, body.display_name))


@router.get("/me", response_model=UserOut)
def me(user: User = Depends(get_current_user)) -> UserOut:
    return UserOut.model_validate(user)

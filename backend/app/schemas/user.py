"""Pydantic schemas for auth and users."""

from pydantic import BaseModel, ConfigDict, Field

from app.models.user import Role

PIN_PATTERN = r"^\d{4,6}$"
USERNAME_PATTERN = r"^[A-Za-z0-9_.-]{3,50}$"


class LoginRequest(BaseModel):
    """Username + PIN. Format is checked in the service so bad input gets a plain 401."""

    username: str = Field(min_length=1, max_length=50)
    pin: str = Field(min_length=1, max_length=12)


class UserOut(BaseModel):
    """Public view of a user (never includes the PIN hash)."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    username: str
    display_name: str
    roles: list[Role]


class TokenResponse(BaseModel):
    """Login result: a bearer token plus the user it belongs to."""

    access_token: str
    token_type: str = "bearer"
    user: UserOut


class UserCreate(BaseModel):
    """Admin input for a new user."""

    username: str = Field(pattern=USERNAME_PATTERN)
    display_name: str = Field(min_length=1, max_length=100)
    pin: str = Field(pattern=PIN_PATTERN, description="4 to 6 digits")
    roles: list[Role] = Field(min_length=1)


class RolesUpdate(BaseModel):
    """Admin input to replace a user's roles."""

    roles: list[Role] = Field(min_length=1)


class UserUpdate(BaseModel):
    """Admin edit of a user: display name and/or a new PIN."""

    display_name: str | None = Field(default=None, min_length=1, max_length=100)
    pin: str | None = Field(default=None, pattern=PIN_PATTERN, description="4 to 6 digits")

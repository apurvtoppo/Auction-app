"""Pydantic schemas for auth and users."""

from pydantic import BaseModel, ConfigDict, Field

from app.models.user import Role

PIN_PATTERN = r"^\d{4,6}$"
USERNAME_PATTERN = r"^[A-Za-z0-9_.-]{3,50}$"


class LoginRequest(BaseModel):
    """Username or email, plus the PIN for roles that need one.

    Format is checked in the service so bad input gets a plain 401.
    """

    username: str = Field(min_length=1, max_length=254, description="Username or email")
    pin: str | None = Field(default=None, max_length=12)


class SignupRequest(BaseModel):
    """A new spectator profile: name and email. No PIN."""

    display_name: str = Field(min_length=1, max_length=100)
    email: str = Field(min_length=3, max_length=254)


class GoogleLoginRequest(BaseModel):
    """The ID token from Google Identity Services, plus a PIN for roles that need one.

    `display_name` names a new profile; it falls back to the name on the Google account.
    """

    credential: str = Field(min_length=10, max_length=8192)
    pin: str | None = Field(default=None, max_length=12)
    display_name: str | None = Field(default=None, max_length=100)


class AuthConfig(BaseModel):
    """What the login page should offer."""

    signup_enabled: bool
    google_client_id: str | None


class UserOut(BaseModel):
    """Public view of a user (never includes the PIN hash)."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    username: str
    display_name: str
    roles: list[Role]
    email: str | None = None
    has_pin: bool = False
    google_linked: bool = False


class TokenResponse(BaseModel):
    """Login result: a bearer token plus the user it belongs to."""

    access_token: str
    token_type: str = "bearer"
    user: UserOut


class UserCreate(BaseModel):
    """Admin input for a new user: a username or an email (or both), and a PIN for every
    role except Spectator."""

    username: str | None = Field(default=None, pattern=USERNAME_PATTERN)
    email: str | None = Field(default=None, max_length=254)
    display_name: str = Field(min_length=1, max_length=100)
    pin: str | None = Field(default=None, pattern=PIN_PATTERN, description="4 to 6 digits")
    roles: list[Role] = Field(min_length=1)


class RolesUpdate(BaseModel):
    """Admin input to replace a user's roles. `pin` is needed when a user without a PIN
    gets the Admin, Auctioneer or Bidder role."""

    roles: list[Role] = Field(min_length=1)
    pin: str | None = Field(default=None, pattern=PIN_PATTERN, description="4 to 6 digits")


class UserUpdate(BaseModel):
    """Admin edit of a user: display name, username, email and/or a new PIN. An empty email
    clears it."""

    username: str | None = Field(default=None, pattern=USERNAME_PATTERN)
    display_name: str | None = Field(default=None, min_length=1, max_length=100)
    email: str | None = Field(default=None, max_length=254)
    pin: str | None = Field(default=None, pattern=PIN_PATTERN, description="4 to 6 digits")

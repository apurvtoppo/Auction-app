"""Logging in and creating profiles (SPEC.md section 2).

Admins, auctioneers and bidders log in with their username or email plus a PIN. Spectators
log in with their username or email only. Anyone can create a spectator profile with a name
and an email, or with a Google account; only the admin hands out other roles.
"""

import re
import time
from collections.abc import Callable
from dataclasses import dataclass, field
from threading import Lock

from app.core.config import get_settings
from app.core.security import create_access_token, verify_pin
from app.models.user import Role, User
from app.repositories.user_repository import UserRepository
from app.services.errors import (
    ConflictError,
    ForbiddenError,
    InvalidCredentialsError,
    LockedOutError,
    ServiceError,
)
from app.services.google_identity import GoogleIdentity
from app.services.profile_rules import clean_display_name, free_username, normalise_email

_PIN_RE = re.compile(r"^\d{4,6}$")
_GENERIC_ERROR = "Incorrect username, email or PIN."
PIN_NEEDED = "This profile needs its PIN. Enter it and try again."


@dataclass
class _Attempts:
    failures: int = 0
    locked_until: float = 0.0


@dataclass
class LoginThrottle:
    """In-memory count of failed logins per username.

    A 4-digit PIN is easy to guess, so after `max_failures` wrong tries the
    username is locked for `lockout_seconds`. Single-process only, which fits v1.
    """

    max_failures: int
    lockout_seconds: int
    clock: Callable[[], float] = time.monotonic
    _state: dict[str, _Attempts] = field(default_factory=dict)
    _lock: Lock = field(default_factory=Lock)

    def check(self, key: str) -> None:
        """Raise if the username is currently locked."""
        with self._lock:
            entry = self._state.get(key)
            if entry and entry.locked_until > self.clock():
                wait = int(entry.locked_until - self.clock()) + 1
                raise LockedOutError(f"Too many wrong PINs. Try again in {wait} seconds.")

    def fail(self, key: str) -> None:
        """Record a failure and lock the username when the limit is reached."""
        with self._lock:
            entry = self._state.setdefault(key, _Attempts())
            if entry.locked_until and entry.locked_until <= self.clock():
                entry.failures = 0
                entry.locked_until = 0.0
            entry.failures += 1
            if entry.failures >= self.max_failures:
                entry.locked_until = self.clock() + self.lockout_seconds

    def succeed(self, key: str) -> None:
        """Clear the failure count after a good login."""
        with self._lock:
            self._state.pop(key, None)


_settings = get_settings()
login_throttle = LoginThrottle(_settings.login_max_failures, _settings.login_lockout_seconds)


def normalise_username(username: str) -> str:
    """Usernames are case-insensitive and stored lower-case."""
    return username.strip().lower()


class AuthService:
    """Authenticates users, creates self-service profiles, and issues JWTs."""

    def __init__(self, users: UserRepository, throttle: LoginThrottle = login_throttle) -> None:
        self.users = users
        self.throttle = throttle

    def login(self, identifier: str, pin: str | None = None) -> tuple[str, User]:
        """Return (token, user) for a username or email, plus the PIN when the roles need one.

        Unknown accounts and wrong PINs give the same message so PINs can't be probed.
        """
        key = normalise_username(identifier)
        self.throttle.check(key)
        user = self.users.get_by_username(key)
        if user is None and "@" in key:
            user = self.users.get_by_email(key)
        if user is None or not user.is_active:
            self.throttle.fail(key)
            raise InvalidCredentialsError(_GENERIC_ERROR)
        return self._finish(user, pin, key)

    def signup(self, display_name: str, email: str) -> tuple[str, User]:
        """Create a spectator profile from a name and an email, and log it in."""
        self._check_signup_open()
        clean_email = normalise_email(email)
        if self.users.get_by_email(clean_email):
            raise ConflictError("A profile with this email already exists. Log in instead.")
        user = self.users.create(
            free_username(clean_email, self.users.get_by_username),
            clean_display_name(display_name),
            "",
            [Role.SPECTATOR],
            email=clean_email,
        )
        return create_access_token(user.id), user

    def google_login(
        self, identity: GoogleIdentity, pin: str | None = None, display_name: str | None = None
    ) -> tuple[str, User]:
        """Log in with a verified Google account, linking or creating the profile as needed.

        A Google account matches a profile by its Google id, or else by its verified email.
        A new profile is a spectator named `display_name` (or the name on the Google account).
        Roles that need a PIN still need it.
        """
        key = f"google:{identity.sub}"
        self.throttle.check(key)
        user = self.users.get_by_google_sub(identity.sub)
        if user is None and identity.email and identity.email_verified:
            user = self.users.get_by_email(identity.email)
            if user is not None:
                if user.google_sub is not None:
                    raise ConflictError("This email is linked to a different Google account.")
                user = self.users.update(user, {"google_sub": identity.sub})
        if user is None:
            user = self._create_google_profile(identity, display_name)
        if not user.is_active:
            raise InvalidCredentialsError(_GENERIC_ERROR)
        return self._finish(user, pin, key)

    # ----- helpers -----

    def _finish(self, user: User, pin: str | None, key: str) -> tuple[str, User]:
        """Check the PIN if the user's roles need one, then issue the token."""
        if user.needs_pin:
            if not pin:
                raise InvalidCredentialsError(PIN_NEEDED)
            ok = _PIN_RE.match(pin) is not None and user.has_pin and verify_pin(pin, user.pin_hash)
            if not ok:
                self.throttle.fail(key)
                raise InvalidCredentialsError(_GENERIC_ERROR)
        self.throttle.succeed(key)
        return create_access_token(user.id), user

    def _create_google_profile(self, identity: GoogleIdentity, display_name: str | None) -> User:
        self._check_signup_open()
        name = (display_name or "").strip() or identity.name
        if not name:
            raise ServiceError("Enter your name to create a profile.")
        email = identity.email if identity.email and identity.email_verified else None
        base = email or f"google-{identity.sub[-8:]}@profile"
        return self.users.create(
            free_username(base, self.users.get_by_username),
            clean_display_name(name),
            "",
            [Role.SPECTATOR],
            email=email,
            google_sub=identity.sub,
        )

    @staticmethod
    def _check_signup_open() -> None:
        if not get_settings().allow_signup:
            raise ForbiddenError("New profiles are switched off. Ask the admin for an account.")

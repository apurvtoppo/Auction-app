"""Login with username + PIN, with a simple lockout against PIN guessing."""

import re
import time
from collections.abc import Callable
from dataclasses import dataclass, field
from threading import Lock

from app.core.config import get_settings
from app.core.security import create_access_token, verify_pin
from app.models.user import User
from app.repositories.user_repository import UserRepository
from app.services.errors import InvalidCredentialsError, LockedOutError

_PIN_RE = re.compile(r"^\d{4,6}$")
_GENERIC_ERROR = "Incorrect username or PIN."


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
    """Authenticates users and issues JWTs."""

    def __init__(self, users: UserRepository, throttle: LoginThrottle = login_throttle) -> None:
        self.users = users
        self.throttle = throttle

    def login(self, username: str, pin: str) -> tuple[str, User]:
        """Return (token, user) for a correct username + PIN.

        Every failure gives the same message so usernames can't be probed.
        """
        key = normalise_username(username)
        self.throttle.check(key)
        user = self.users.get_by_username(key)
        ok = (
            user is not None
            and user.is_active
            and _PIN_RE.match(pin) is not None
            and verify_pin(pin, user.pin_hash)
        )
        if not ok or user is None:
            self.throttle.fail(key)
            raise InvalidCredentialsError(_GENERIC_ERROR)
        self.throttle.succeed(key)
        return create_access_token(user.id), user

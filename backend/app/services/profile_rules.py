"""Small rules for profile fields: email format, display names and generated usernames."""

import re
from collections.abc import Callable

from app.services.errors import ServiceError

# Deliberately simple: one @, a dot in the domain, no spaces. The real check is that mail
# (or Google) reaches the person, which v1 does not do.
_EMAIL_RE = re.compile(r"^[^@\s]{1,64}@[^@\s]+\.[^@\s]{2,}$")
_USERNAME_CHARS = re.compile(r"[^a-z0-9_.-]+")
EMAIL_MAX = 254
NAME_MAX = 100


def normalise_email(email: str) -> str:
    """Lower-case, trimmed email, or raise when it doesn't look like an email."""
    clean = email.strip().lower()
    if len(clean) > EMAIL_MAX or not _EMAIL_RE.match(clean):
        raise ServiceError("Enter a valid email address.")
    return clean


def clean_display_name(name: str) -> str:
    """Trimmed display name; a profile must have one."""
    clean = " ".join(name.split())
    if not clean:
        raise ServiceError("Enter your name.")
    if len(clean) > NAME_MAX:
        raise ServiceError(f"Names can be at most {NAME_MAX} characters.")
    return clean


def username_from_email(email: str) -> str:
    """A username made from the part before the @, e.g. 'Priya.S@x.com' -> 'priya.s'."""
    local = email.split("@", 1)[0].lower()
    base = _USERNAME_CHARS.sub("", local).strip(".-_")[:40]
    return base if len(base) >= 3 else f"user-{base}" if base else "user"


def free_username(email: str, taken: Callable[[str], object | None]) -> str:
    """A username from the email, made unique with a number when `taken(name)` finds one."""
    base = username_from_email(email)
    candidate, n = base, 2
    while taken(candidate):
        candidate, n = f"{base}{n}", n + 1
    return candidate

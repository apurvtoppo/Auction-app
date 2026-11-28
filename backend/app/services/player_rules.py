"""Field rules shared by the import wizard and the Players section (SPEC.md section 5)."""

import re
from collections.abc import Iterable

from app.services.errors import ServiceError

NAME_MAX = 120
CATEGORY_MAX = 60
TIER_MAX = 30
ATTRIBUTE_MAX = 500
FORMULA_PREFIXES = ("=", "+", "-", "@")

_TRUE = {"yes", "y", "true", "1", "captain", "c", "x", "✓"}
_FALSE = {"no", "n", "false", "0", ""}
_POINTS_RE = re.compile(r"^\d{1,3}(,\d{3})+$|^\d+$")
_SPACES = re.compile(r"\s+")


def name_key(name: str) -> str:
    """Key used to spot duplicates: same name ignoring case and spaces."""
    return _SPACES.sub("", name).casefold()


def parse_points(text: str) -> int:
    """Parse base points: a whole number >= 0. Accepts '1,000' and '100.0'."""
    value = text.strip()
    if value.endswith(".0"):
        value = value[:-2]
    if value.startswith("-") and _POINTS_RE.match(value[1:]):
        raise ServiceError(f"Base points can't be negative ({text}).")
    if not _POINTS_RE.match(value):
        raise ServiceError(f"Base points must be a whole number, got '{text}'.")
    return int(value.replace(",", ""))


def parse_captain(text: str) -> bool:
    """Parse the captain column: yes/no, true/false, 1/0, y/n or blank."""
    value = text.strip().casefold()
    if value in _TRUE:
        return True
    if value in _FALSE:
        return False
    raise ServiceError(f"Captain must be yes or no, got '{text}'.")


def resolve_tier(tier: str, allowed: Iterable[str]) -> str:
    """Return the tier in the auction's own spelling, or raise if it is not one of them.

    When the auction has no tiers configured yet, any tier is accepted as typed.
    """
    value = tier.strip()
    allowed_list = list(allowed)
    if not value or not allowed_list:
        return value
    for known in allowed_list:
        if known.casefold() == value.casefold():
            return known
    raise ServiceError(f"Unknown tier '{tier}'. Use one of: {', '.join(allowed_list)}.")


def looks_like_formula(text: str) -> bool:
    """True if a cell would be read as a formula by Excel. Stored as plain text anyway."""
    return text.startswith(FORMULA_PREFIXES) and not _is_signed_number(text)


def _is_signed_number(text: str) -> bool:
    return bool(re.fullmatch(r"[+-]\d+(\.\d+)?", text))

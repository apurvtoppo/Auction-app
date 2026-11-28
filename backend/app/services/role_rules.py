"""Role combination rules (SPEC.md section 2)."""

from collections.abc import Iterable

from app.models.user import Role
from app.services.errors import RoleConflictError

FORBIDDEN_PAIRS: tuple[frozenset[Role], ...] = (frozenset({Role.AUCTIONEER, Role.BIDDER}),)


def normalise_roles(roles: Iterable[Role]) -> list[Role]:
    """Drop duplicates and return roles in a stable order."""
    unique = set(roles)
    return [r for r in Role if r in unique]


def validate_roles(roles: Iterable[Role]) -> list[Role]:
    """Return the normalised roles, or raise if the combination is not allowed.

    A user may hold several roles, but never both Auctioneer and Bidder.
    Admin may be combined with any role.
    """
    result = normalise_roles(roles)
    if not result:
        raise RoleConflictError("A user needs at least one role.")
    held = set(result)
    for pair in FORBIDDEN_PAIRS:
        if pair <= held:
            raise RoleConflictError("A user cannot be both Auctioneer and Bidder.")
    return result

"""Squad and tier limits (SPEC.md section 4.2). Pure functions, reused by the bidding engine.

Captains count towards squad size and tier limits (SPEC.md section 4.3).
"""

from collections.abc import Iterable, Mapping, Sequence

from app.models.auction import Lot


def tier_limit(tier: str, limits: Mapping[str, int]) -> int | None:
    """The per-team limit for `tier` (ignoring case), or None when the tier has no limit."""
    key = tier.strip().casefold()
    if not key:
        return None
    for name, limit in limits.items():
        if name.casefold() == key:
            return limit
    return None


def tier_counts(players: Iterable[Lot]) -> dict[str, int]:
    """How many players of each tier (case-insensitive key) a squad holds."""
    counts: dict[str, int] = {}
    for p in players:
        key = p.tier.strip().casefold()
        if key:
            counts[key] = counts.get(key, 0) + 1
    return counts


def squad_block_reason(
    team_name: str,
    squad: Sequence[Lot],
    player: Lot,
    max_players: int,
    limits: Mapping[str, int],
) -> str | None:
    """Why `player` can't join this squad, or None if it fits the squad and tier limits."""
    if len(squad) >= max_players:
        return f"{team_name} already has the maximum of {max_players} players."
    limit = tier_limit(player.tier, limits)
    if limit is not None:
        held = tier_counts(squad).get(player.tier.strip().casefold(), 0)
        if held >= limit:
            return f"{team_name} already has {held} tier {player.tier} players (limit {limit})."
    return None


def squad_limit_breaks(
    team_name: str, squad: Sequence[Lot], max_players: int, limits: Mapping[str, int]
) -> list[str]:
    """Ways an existing squad breaks new limits. Used when the admin changes the rules."""
    problems: list[str] = []
    if len(squad) > max_players:
        problems.append(f"{team_name} already has {len(squad)} players.")
    seen: set[str] = set()
    for p in squad:
        key = p.tier.strip().casefold()
        if not key or key in seen:
            continue
        seen.add(key)
        limit = tier_limit(p.tier, limits)
        held = tier_counts(squad)[key]
        if limit is not None and held > limit:
            problems.append(f"{team_name} already has {held} tier {p.tier} players.")
    return problems

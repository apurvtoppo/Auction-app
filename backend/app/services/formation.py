"""Football formations for the bidder's squad pitch (SPEC.md section 6, bidder PC screen).

A formation only guides bidders: it shows which positions a team still needs. It is never a
bidding rule. The side size follows the admin's minimum squad (7 means 7 a side) and the rest of the
maximum squad sits on the bench. Each team's bidder picks a formation for that size.
"""

# Formations offered for each side size (players on the pitch, goalkeeper included).
# Lines read from the back: DEF-MID-FWD; a four-line shape counts both middle lines as MID.
FORMATIONS_BY_SIDE: dict[int, list[str]] = {
    2: ["1"],
    3: ["1-1"],
    4: ["1-1-1", "2-1", "1-2"],
    5: ["2-1-1", "1-2-1", "1-1-2", "2-2"],
    6: ["2-2-1", "2-1-2", "1-2-2", "3-1-1"],
    7: ["2-3-1", "3-2-1", "2-2-2", "3-1-2"],
    8: ["3-3-1", "3-2-2", "2-3-2", "2-4-1"],
    9: ["3-3-2", "3-4-1", "4-3-1", "2-4-2"],
    10: ["4-3-2", "3-4-2", "4-4-1", "3-3-3"],
    11: ["4-3-3", "4-4-2", "4-2-3-1", "3-5-2", "3-4-3", "5-3-2"],
}
DEFAULT_FORMATION = "4-3-3"


def side_size(min_players: int, max_players: int) -> int:
    """Players on the pitch: the admin's minimum squad, from 2 up to 11 a side.

    With no minimum set, the maximum squad is used instead.
    """
    base = min_players if min_players >= 2 else max_players
    return max(2, min(base, 11))


def substitutes(min_players: int, max_players: int) -> int:
    """Bench places: the rest of the maximum squad after the side is picked."""
    return max(0, max_players - side_size(min_players, max_players))


def formations_for(min_players: int, max_players: int) -> list[str]:
    """The formations a team can pick for its side size, the default first."""
    return FORMATIONS_BY_SIDE[side_size(min_players, max_players)]


def resolve(formation: str | None, min_players: int, max_players: int) -> str:
    """The team's own pick if it fits the side size, otherwise that size's default."""
    options = formations_for(min_players, max_players)
    return formation if formation in options else options[0]


def shape(formation: str) -> dict[str, int]:
    """How many GK, DEF, MID and FWD places a formation has."""
    lines = [int(n) for n in formation.split("-")]
    if len(lines) == 1:
        return {"GK": 1, "DEF": 0, "MID": lines[0], "FWD": 0}
    if len(lines) == 2:
        return {"GK": 1, "DEF": lines[0], "MID": 0, "FWD": lines[1]}
    return {"GK": 1, "DEF": lines[0], "MID": sum(lines[1:-1]), "FWD": lines[-1]}


_ALIASES = {
    "GK": ("gk", "goalkeeper", "goal keeper", "keeper", "goalie"),
    "DEF": ("def", "defender", "defence", "defense", "cb", "lb", "rb", "centre back", "full back"),
    "MID": ("mid", "midfielder", "midfield", "cm", "dm", "am", "winger"),
    "FWD": ("fwd", "forward", "striker", "st", "cf", "attacker"),
}
_LOOKUP = {alias: code for code, aliases in _ALIASES.items() for alias in aliases}


def position_of(category: str) -> str | None:
    """GK, DEF, MID or FWD for a player's category (position), or None if it isn't one."""
    return _LOOKUP.get(" ".join(category.lower().replace("-", " ").split()))

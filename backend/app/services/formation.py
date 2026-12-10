"""Football formations for the bidder's squad pitch (SPEC.md section 6, bidder PC screen).

A formation only guides bidders: it shows which positions a team still needs. It is never a
bidding rule. Each team's bidder picks their own; "4-3-3" is the default.
"""

FORMATIONS: dict[str, dict[str, int]] = {
    "4-3-3": {"GK": 1, "DEF": 4, "MID": 3, "FWD": 3},
    "4-4-2": {"GK": 1, "DEF": 4, "MID": 4, "FWD": 2},
    "4-2-3-1": {"GK": 1, "DEF": 4, "MID": 5, "FWD": 1},
    "3-5-2": {"GK": 1, "DEF": 3, "MID": 5, "FWD": 2},
    "3-4-3": {"GK": 1, "DEF": 3, "MID": 4, "FWD": 3},
    "5-3-2": {"GK": 1, "DEF": 5, "MID": 3, "FWD": 2},
}
DEFAULT_FORMATION = "4-3-3"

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

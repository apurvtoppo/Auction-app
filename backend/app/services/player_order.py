"""The order players come up in the first round (set by the admin or the auctioneer).

Players can be grouped by tier or by category. Groups run in the order the admin or
auctioneer sets; any group not listed follows in the order it first appears, and players with
no tier/category come last. Inside each group, players come up in entry (list) order or in a
random order. The random order comes from a stored seed, so the preview and the real auction
always agree, and adding or removing one player doesn't reshuffle everyone else.
"""

import hashlib
from collections.abc import Sequence

from app.models.auction import Lot

GROUP_BY = ("none", "tier", "category")
WITHIN = ("entry", "random")
NO_GROUP = ""


def group_of(lot: Lot, group_by: str) -> str:
    if group_by == "tier":
        return lot.tier.strip()
    if group_by == "category":
        return lot.category.strip()
    return NO_GROUP


def group_names(lots: Sequence[Lot], group_by: str, chosen: Sequence[str]) -> list[str]:
    """Every group in play order: the chosen order first, then the rest as first seen.

    Names match ignoring case. The empty group (no tier/category) is always last.
    """
    present: dict[str, str] = {}
    for lot in sorted(lots, key=lambda x: (x.position, x.id)):
        name = group_of(lot, group_by)
        if name:
            present.setdefault(name.casefold(), name)
    ordered = [present.pop(c.casefold()) for c in chosen if c.casefold() in present]
    ordered += list(present.values())
    if any(not group_of(lot, group_by) for lot in lots) and group_by != "none":
        ordered.append(NO_GROUP)
    return ordered if group_by != "none" else [NO_GROUP]


def _shuffle_key(seed: int, lot: Lot) -> bytes:
    return hashlib.sha256(f"{seed}:{lot.id}".encode()).digest()


def order_lots(
    lots: Sequence[Lot], group_by: str, chosen: Sequence[str], within: str, seed: int
) -> list[tuple[str, list[Lot]]]:
    """Players split into groups, in the order they will come up."""
    groups = group_names(lots, group_by, chosen)
    buckets: dict[str, list[Lot]] = {g.casefold(): [] for g in groups}
    for lot in lots:
        buckets[group_of(lot, group_by).casefold()].append(lot)
    result = []
    for name in groups:
        members = buckets[name.casefold()]
        if within == "random":
            members.sort(key=lambda x: _shuffle_key(seed, x))
        else:
            members.sort(key=lambda x: (x.position, x.id))
        result.append((name, members))
    return result


def flat_order(
    lots: Sequence[Lot], group_by: str, chosen: Sequence[str], within: str, seed: int
) -> list[Lot]:
    return [
        lot for _, members in order_lots(lots, group_by, chosen, within, seed) for lot in members
    ]

"""The order players come up in the first round (set by the admin or the auctioneer).

Players can be grouped by tier or by category. Groups run in the order the admin or
auctioneer sets; any group not listed follows in the order it first appears, and players with
no tier/category come last. Inside each group, players come up in entry (list) order or in a
random order. The random order comes from a stored seed, so the preview and the real auction
always agree, and adding or removing one player doesn't reshuffle everyone else.

Since SPEC v1.8 the admin or auctioneer can also line up tier blocks that run first ("tier B,
5 players at random; then tier A, 10 hand-picked; ..."), and cap how many players come up in
the first round. See `plan_order`.
"""

import hashlib
from collections.abc import Sequence
from dataclasses import dataclass
from typing import Any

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


# ----- Tier blocks (SPEC 4.8, v1.8) -----

PICKS = ("random", "manual")


@dataclass(frozen=True)
class Block:
    """`count` players from `tier`, drawn at random or hand-picked (`player_ids`, in order)."""

    tier: str
    count: int
    pick: str
    player_ids: tuple[int, ...] = ()


@dataclass
class PlanEntry:
    lot: Lot
    group: str  # tier or category name ("" for none)
    block: int | None  # 1-based block number, or None for players after the blocks


def blocks_from_json(raw: Sequence[dict[str, Any]] | None) -> list[Block]:
    return [
        Block(
            tier=str(b.get("tier", "")),
            count=int(b.get("count", 0)),
            pick=str(b.get("pick", "random")),
            player_ids=tuple(int(i) for i in b.get("player_ids", [])),
        )
        for b in raw or []
    ]


def plan_order(
    lots: Sequence[Lot],
    blocks: Sequence[Block],
    group_by: str,
    chosen: Sequence[str],
    within: str,
    seed: int,
) -> list[PlanEntry]:
    """Every player in play order: the tier blocks first, then the rest (grouped as before).

    A hand-picked block takes its players in the order picked. A random block draws its count
    from the tier's players that no block has picked by hand and no earlier block has drawn,
    using the stored seed, so the same settings always give the same order. A block asks for
    at most what its tier still has.
    """
    by_id = {lot.id: lot for lot in lots}
    hand_picked = {i for b in blocks if b.pick == "manual" for i in b.player_ids if i in by_id}
    used: set[int] = set()
    plan: list[PlanEntry] = []
    for number, block in enumerate(blocks, start=1):
        if block.pick == "manual":
            members = [by_id[i] for i in block.player_ids if i in by_id and i not in used]
        else:
            tier = block.tier.strip().casefold()
            pool = [
                lot
                for lot in lots
                if lot.tier.strip().casefold() == tier
                and lot.id not in used
                and lot.id not in hand_picked
            ]
            pool.sort(key=lambda x: _shuffle_key(seed, x))
            members = pool[: max(0, block.count)]
        for lot in members:
            used.add(lot.id)
            plan.append(PlanEntry(lot, lot.tier.strip(), number))
    rest = [lot for lot in lots if lot.id not in used]
    for name, members in order_lots(rest, group_by, chosen, within, seed):
        plan.extend(PlanEntry(lot, name, None) for lot in members)
    return plan

"""The "Simulate bidders" bots (SPEC.md section 8), for testing an auction alone.

A bot plays a team that has no connected owner. On each turn it may make the next bid, and
the bid goes through `BiddingService.place_bot_bid`, which runs the very same checks as a
person's bid: auction live, bidding open, exact next amount, not already the highest bidder,
squad and tier limits, points left and the minimum-squad reserve.

What is random is only whether a bot wants to bid:
- each bot has a private price for each player, between 1x and 3.5x the base points (fixed
  per bot and player, so it doesn't change its mind every turn);
- a bot never bids above that price, nor above its team's legal maximum bid;
- some turns nobody bids, and during Going 1 / 2 bots hold back more, so the auctioneer can
  still sell.
"""

import random
from dataclasses import dataclass

from app.models.auction import Auction, Lot, Team
from app.services import auction_timer
from app.services.bidding_service import BiddingService

QUIET_TURN_CHANCE = 0.3  # a turn where no bot bids, even if one could
GOING_HOLD_BACK = 0.65  # extra chance to stay quiet during Going 1 / 2
PRICE_RANGE = (1.0, 3.5)  # a bot's private price, as a multiple of base points


@dataclass(frozen=True)
class BotChoice:
    team_id: int
    amount: int


def private_price(seed: int, lot: Lot, team: Team) -> int:
    """The most this bot would pay for this player. Fixed per (seed, player, team)."""
    rng = random.Random(f"{seed}:{lot.id}:{team.id}")
    low, high = PRICE_RANGE
    return max(lot.base_points, int(lot.base_points * rng.uniform(low, high)))


class BotBidder:
    """Decides which bot (if any) bids next. Every rule check is BiddingService's."""

    def __init__(self, bidding: BiddingService, rng: random.Random, seed: int) -> None:
        self.bidding = bidding
        self.rng = rng
        self.seed = seed

    def choose(self, auction: Auction, lot: Lot | None, teams: list[Team]) -> BotChoice | None:
        """Pick one bot team and its bid, or None for a quiet turn."""
        if lot is None or not teams:
            return None
        if self.rng.random() < QUIET_TURN_CHANCE:
            return None
        remaining = auction_timer.remaining_ms(auction, self.bidding.clock.now_ms())
        if auction_timer.going_call(remaining) is not None:
            if self.rng.random() < GOING_HOLD_BACK:
                return None
        keen: list[BotChoice] = []
        for team in teams:
            amount, limit, reason = self.bidding.team_eligibility(auction, team)
            if reason is not None or amount is None:
                continue
            if amount <= min(limit, private_price(self.seed, lot, team)):
                keen.append(BotChoice(team_id=team.id, amount=amount))
        return self.rng.choice(keen) if keen else None

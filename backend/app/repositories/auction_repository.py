"""All database access for auctions and their players (lots). No business rules here."""

from collections.abc import Iterable
from typing import Any

from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from app.models.appearance import StoredImage
from app.models.auction import Auction, Bid, Lot, LotStatus, Team


def _drop_pictures(db: Session, *queries: Any) -> None:
    """Delete the photos/logos the rows in `queries` point to, so none are left behind.

    Each query selects image ids; the caller's commit makes the deletion stick.
    """
    for query in queries:
        db.execute(delete(StoredImage).where(StoredImage.id.in_(query)))


class AuctionRepository:
    """Reads and writes `auctions`."""

    def __init__(self, db: Session) -> None:
        self.db = db

    def get(self, auction_id: int) -> Auction | None:
        return self.db.get(Auction, auction_id)

    def list_all(self) -> list[Auction]:
        return list(self.db.scalars(select(Auction).order_by(Auction.id)))

    def create(self, name: str, tier_limits: dict[str, int]) -> Auction:
        auction = Auction(name=name, tier_limits=tier_limits)
        self.db.add(auction)
        self.db.commit()
        self.db.refresh(auction)
        return auction

    def update(self, auction: Auction, fields: dict[str, Any]) -> Auction:
        for key, value in fields.items():
            setattr(auction, key, value)
        self.db.commit()
        self.db.refresh(auction)
        return auction

    def find_by_name(self, name: str) -> list[Auction]:
        return list(self.db.scalars(select(Auction).where(Auction.name == name)))

    def delete(self, auction: Auction) -> None:
        """Delete an auction; teams, players, bids and chat go with it (ON DELETE CASCADE)."""
        auction.current_lot_id = None
        self.db.flush()
        _drop_pictures(
            self.db,
            select(Lot.photo_image_id).where(Lot.auction_id == auction.id),
            select(Team.logo_image_id).where(Team.auction_id == auction.id),
        )
        self.db.delete(auction)
        self.db.commit()

    def set_all_team_budgets(
        self, auction: Auction, fields: dict[str, Any], points: int
    ) -> Auction:
        """Update the auction and every team's points in one transaction."""
        try:
            for key, value in fields.items():
                setattr(auction, key, value)
            for team in auction.teams:
                team.points_budget = points
            self.db.commit()
        except Exception:
            self.db.rollback()
            raise
        self.db.refresh(auction)
        return auction


class TeamRepository:
    """Reads and writes `teams`."""

    def __init__(self, db: Session) -> None:
        self.db = db

    def get(self, team_id: int) -> Team | None:
        return self.db.get(Team, team_id)

    def list_for_auction(self, auction_id: int) -> list[Team]:
        stmt = select(Team).where(Team.auction_id == auction_id).order_by(Team.id)
        return list(self.db.scalars(stmt))

    def list_owned_by(self, user_id: int) -> list[Team]:
        stmt = select(Team).where(Team.owner_user_id == user_id).order_by(Team.id)
        return list(self.db.scalars(stmt))

    def create(self, auction_id: int, fields: dict[str, Any]) -> Team:
        team = Team(auction_id=auction_id, **fields)
        self.db.add(team)
        self.db.commit()
        self.db.refresh(team)
        return team

    def update(self, team: Team, fields: dict[str, Any]) -> Team:
        for key, value in fields.items():
            setattr(team, key, value)
        self.db.commit()
        self.db.refresh(team)
        return team

    def delete(self, team: Team) -> None:
        """Delete a team and put its pre-assigned captains back in the pool."""
        try:
            stmt = select(Lot).where(Lot.sold_team_id == team.id)
            for lot in self.db.scalars(stmt):
                lot.sold_team_id = None
                lot.sold_points = None
                lot.status = LotStatus.AVAILABLE
            _drop_pictures(self.db, select(Team.logo_image_id).where(Team.id == team.id))
            self.db.delete(team)
            self.db.commit()
        except Exception:
            self.db.rollback()
            raise

    def drafted_players(self, team_id: int) -> list[Lot]:
        stmt = (
            select(Lot)
            .where(Lot.sold_team_id == team_id, Lot.status == LotStatus.SOLD)
            .order_by(Lot.position, Lot.id)
        )
        return list(self.db.scalars(stmt))


class LotRepository:
    """Reads and writes `lots` (players)."""

    def __init__(self, db: Session) -> None:
        self.db = db

    def get(self, lot_id: int) -> Lot | None:
        return self.db.get(Lot, lot_id)

    def list_for_auction(self, auction_id: int) -> list[Lot]:
        stmt = select(Lot).where(Lot.auction_id == auction_id).order_by(Lot.position, Lot.id)
        return list(self.db.scalars(stmt))

    def names_for_auction(self, auction_id: int) -> list[str]:
        return list(self.db.scalars(select(Lot.name).where(Lot.auction_id == auction_id)))

    def max_position(self, auction_id: int) -> int:
        stmt = select(func.max(Lot.position)).where(Lot.auction_id == auction_id)
        return int(self.db.scalar(stmt) or 0)

    def has_bids(self, lot_id: int) -> bool:
        stmt = select(func.count()).select_from(Bid).where(Bid.lot_id == lot_id)
        return bool(self.db.scalar(stmt))

    def create(self, auction_id: int, fields: dict[str, Any]) -> Lot:
        lot = Lot(auction_id=auction_id, **fields)
        self.db.add(lot)
        self.db.commit()
        self.db.refresh(lot)
        return lot

    def update(self, lot: Lot, fields: dict[str, Any]) -> Lot:
        for key, value in fields.items():
            setattr(lot, key, value)
        self.db.commit()
        self.db.refresh(lot)
        return lot

    def delete(self, lot: Lot) -> None:
        _drop_pictures(self.db, select(Lot.photo_image_id).where(Lot.id == lot.id))
        self.db.delete(lot)
        self.db.commit()

    def save_import(self, auction_id: int, rows: Iterable[dict[str, Any]], replace: bool) -> int:
        """Insert imported players in one transaction, optionally removing existing ones first."""
        try:
            if replace:
                _drop_pictures(
                    self.db, select(Lot.photo_image_id).where(Lot.auction_id == auction_id)
                )
                self.db.execute(delete(Lot).where(Lot.auction_id == auction_id))
            lots = [Lot(auction_id=auction_id, **row) for row in rows]
            self.db.add_all(lots)
            self.db.commit()
        except Exception:
            self.db.rollback()
            raise
        return len(lots)


class BidRepository:
    """Reads and writes `bids`, and saves live auction changes. No business rules here."""

    def __init__(self, db: Session) -> None:
        self.db = db

    def for_lot(self, lot_id: int) -> list[Bid]:
        """Every bid on one player, oldest first."""
        stmt = select(Bid).where(Bid.lot_id == lot_id).order_by(Bid.id)
        return list(self.db.scalars(stmt))

    def last_for_lot(self, lot_id: int) -> Bid | None:
        stmt = select(Bid).where(Bid.lot_id == lot_id).order_by(Bid.id.desc()).limit(1)
        return self.db.scalar(stmt)

    def add(self, bid: Bid) -> Bid:
        self.db.add(bid)
        return bid

    def delete(self, bid: Bid) -> None:
        self.db.delete(bid)

    def commit(self) -> None:
        """Save every pending change to the auction, its players and bids in one go."""
        try:
            self.db.commit()
        except Exception:
            self.db.rollback()
            raise

    def rollback(self) -> None:
        self.db.rollback()

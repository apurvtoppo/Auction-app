"""All database access for auctions and their players (lots). No business rules here."""

from collections.abc import Iterable
from typing import Any

from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from app.models.auction import Auction, Bid, Lot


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
        self.db.delete(lot)
        self.db.commit()

    def save_import(self, auction_id: int, rows: Iterable[dict[str, Any]], replace: bool) -> int:
        """Insert imported players in one transaction, optionally removing existing ones first."""
        try:
            if replace:
                self.db.execute(delete(Lot).where(Lot.auction_id == auction_id))
            lots = [Lot(auction_id=auction_id, **row) for row in rows]
            self.db.add_all(lots)
            self.db.commit()
        except Exception:
            self.db.rollback()
            raise
        return len(lots)

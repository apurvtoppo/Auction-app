"""All database access for stored pictures (player photos and team logos)."""

from collections.abc import Iterable

from sqlalchemy import delete
from sqlalchemy.orm import Session

from app.models.appearance import StoredImage
from app.services.image_service import ConvertedImage


class ImageRepository:
    def __init__(self, db: Session) -> None:
        self.db = db

    def get(self, image_id: int) -> StoredImage | None:
        return self.db.get(StoredImage, image_id)

    def add(self, image: ConvertedImage) -> StoredImage:
        row = StoredImage(
            content_type=image.content_type,
            width=image.width,
            height=image.height,
            data=image.data,
        )
        self.db.add(row)
        self.db.flush()
        return row

    def delete_ids(self, ids: Iterable[int | None]) -> None:
        """Queue deletion of these pictures; the caller's commit makes it stick."""
        wanted = [i for i in ids if i]
        if wanted:
            self.db.execute(delete(StoredImage).where(StoredImage.id.in_(wanted)))

    def commit(self) -> None:
        try:
            self.db.commit()
        except Exception:
            self.db.rollback()
            raise

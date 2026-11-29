"""All database access for app settings and uploaded background images."""

from sqlalchemy import func, select
from sqlalchemy.orm import Session, defer

from app.models.appearance import AppSetting, BackgroundImage


class AppearanceRepository:
    """Reads and writes `app_settings` and `background_images`."""

    def __init__(self, db: Session) -> None:
        self.db = db

    def get_setting(self, key: str) -> str | None:
        row = self.db.get(AppSetting, key)
        return row.value if row else None

    def set_setting(self, key: str, value: str) -> None:
        row = self.db.get(AppSetting, key)
        if row is None:
            self.db.add(AppSetting(key=key, value=value))
        else:
            row.value = value
        self.db.commit()

    def list_images(self) -> list[BackgroundImage]:
        """Uploaded images without their bytes, oldest first."""
        stmt = select(BackgroundImage).options(defer(BackgroundImage.data))
        return list(self.db.scalars(stmt.order_by(BackgroundImage.id)))

    def count_images(self) -> int:
        return int(self.db.scalar(select(func.count()).select_from(BackgroundImage)) or 0)

    def get_image(self, image_id: int) -> BackgroundImage | None:
        return self.db.get(BackgroundImage, image_id)

    def add_image(self, label: str, content_type: str, data: bytes) -> BackgroundImage:
        image = BackgroundImage(
            label=label, content_type=content_type, size_bytes=len(data), data=data
        )
        self.db.add(image)
        self.db.commit()
        self.db.refresh(image)
        return image

    def delete_image(self, image: BackgroundImage) -> None:
        self.db.delete(image)
        self.db.commit()

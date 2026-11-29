"""The app's background picture (football-themed by default).

The admin picks one of the built-in pictures, uploads their own, or switches the picture
off. Everyone sees the same choice: the login page, every role screen and the admin panel.
Built-in pictures ship with the frontend under /backgrounds/. Uploads are PNG, JPEG or WebP
only (checked by their first bytes, never by the filename), at most 3 MB each.
"""

from dataclasses import dataclass

from app.models.appearance import BackgroundImage
from app.repositories.appearance_repository import AppearanceRepository
from app.services.errors import (
    ConflictError,
    NotFoundError,
    PayloadTooLargeError,
    ServiceError,
    UnsupportedFileError,
)

SETTING_KEY = "background"
NO_BACKGROUND = "none"
MAX_IMAGE_BYTES = 3 * 1024 * 1024
MAX_UPLOADS = 12
API_IMAGE_PATH = "/api/v1/appearance/backgrounds/{id}/image"

# key -> label. The pictures themselves are frontend/public/backgrounds/<key>.svg.
BUILTIN_BACKGROUNDS: dict[str, str] = {
    "stadium-night": "Stadium at night",
    "pitch-stripes": "Pitch from above",
    "match-ball": "Match ball",
    "goal-net": "Goal net",
}
DEFAULT_BACKGROUND = "builtin:stadium-night"


@dataclass(frozen=True)
class Background:
    """One choice in the background picker."""

    key: str
    label: str
    url: str
    builtin: bool


def builtin_url(name: str) -> str:
    return f"/backgrounds/{name}.svg"


def sniff_image_type(data: bytes) -> str | None:
    """The image's real type from its first bytes, or None for anything else (SVG too)."""
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if data.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    if len(data) >= 12 and data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "image/webp"
    return None


class AppearanceService:
    """Choose, upload and remove background pictures."""

    def __init__(self, repo: AppearanceRepository) -> None:
        self.repo = repo

    def current(self) -> Background | None:
        """The active background, or None when the admin switched it off."""
        key = self.repo.get_setting(SETTING_KEY) or DEFAULT_BACKGROUND
        if key == NO_BACKGROUND:
            return None
        found = self._resolve(key)
        return found if found is not None else self._resolve(DEFAULT_BACKGROUND)

    def choices(self) -> list[Background]:
        """Built-in pictures first, then uploads, oldest first."""
        builtins = [self._builtin(name) for name in BUILTIN_BACKGROUNDS]
        return builtins + [self._uploaded(img) for img in self.repo.list_images()]

    def choose(self, key: str) -> Background | None:
        """Make `key` the active background ('none' switches it off)."""
        if key != NO_BACKGROUND and self._resolve(key) is None:
            raise NotFoundError("That background picture doesn't exist.")
        self.repo.set_setting(SETTING_KEY, key)
        return self.current()

    def upload(self, data: bytes, label: str, make_active: bool = True) -> Background:
        """Store an uploaded picture after checking its size and type."""
        if not data:
            raise ServiceError("The file is empty.")
        if len(data) > MAX_IMAGE_BYTES:
            raise PayloadTooLargeError("Pictures can be at most 3 MB.")
        content_type = sniff_image_type(data)
        if content_type is None:
            raise UnsupportedFileError("Please upload a PNG, JPEG or WebP picture.")
        if self.repo.count_images() >= MAX_UPLOADS:
            raise ConflictError(
                f"You can keep up to {MAX_UPLOADS} uploaded pictures. Delete one first."
            )
        clean_label = " ".join(label.split())[:80] or "My picture"
        image = self.repo.add_image(clean_label, content_type, data)
        background = self._uploaded(image)
        if make_active:
            self.repo.set_setting(SETTING_KEY, background.key)
        return background

    def delete(self, image_id: int) -> None:
        """Delete an upload. If it was active, the default picture comes back."""
        image = self.repo.get_image(image_id)
        if image is None:
            raise NotFoundError("That background picture doesn't exist.")
        if self.repo.get_setting(SETTING_KEY) == f"upload:{image_id}":
            self.repo.set_setting(SETTING_KEY, DEFAULT_BACKGROUND)
        self.repo.delete_image(image)

    def image(self, image_id: int) -> BackgroundImage:
        """An uploaded picture with its bytes, for serving."""
        image = self.repo.get_image(image_id)
        if image is None:
            raise NotFoundError("That background picture doesn't exist.")
        return image

    # ----- helpers -----

    def _resolve(self, key: str) -> Background | None:
        kind, _, name = key.partition(":")
        if kind == "builtin" and name in BUILTIN_BACKGROUNDS:
            return self._builtin(name)
        if kind == "upload" and name.isdigit():
            image = self.repo.get_image(int(name))
            return self._uploaded(image) if image else None
        return None

    @staticmethod
    def _builtin(name: str) -> Background:
        return Background(
            key=f"builtin:{name}",
            label=BUILTIN_BACKGROUNDS[name],
            url=builtin_url(name),
            builtin=True,
        )

    @staticmethod
    def _uploaded(image: BackgroundImage) -> Background:
        return Background(
            key=f"upload:{image.id}",
            label=image.label,
            url=API_IMAGE_PATH.format(id=image.id),
            builtin=False,
        )

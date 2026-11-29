"""The app's background picture (football-themed by default).

The admin picks one of the built-in pictures, uploads their own, or switches the picture
off. Everyone sees the same choice: the login page, every role screen and the admin panel.
Built-in pictures ship with the frontend under /backgrounds/. Uploads can be any picture
format at any size (see image_service): they are converted to WebP and shrunk on the way in.
"""

from dataclasses import dataclass

from app.models.appearance import BackgroundImage
from app.repositories.appearance_repository import AppearanceRepository
from app.services.errors import ConflictError, NotFoundError
from app.services.image_service import BACKGROUND_SIDE, convert_image

SETTING_KEY = "background"
NO_BACKGROUND = "none"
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
        """Convert an uploaded picture of any format and size, store it, and (by default) use it."""
        if self.repo.count_images() >= MAX_UPLOADS:
            raise ConflictError(
                f"You can keep up to {MAX_UPLOADS} uploaded pictures. Delete one first."
            )
        picture = convert_image(data, BACKGROUND_SIDE)
        clean_label = " ".join(label.split())[:80] or "My picture"
        image = self.repo.add_image(clean_label, picture.content_type, picture.data)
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

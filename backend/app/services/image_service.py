"""Turn any uploaded picture into a small, safe WebP (player photos, team logos, backgrounds).

People upload whatever their phone or computer has: JPEG, PNG, WebP, GIF, HEIC/HEIF from
iPhones, AVIF, BMP, TIFF, ICO and more, at any size. We decode it with Pillow (plus
pillow-heif for HEIC), turn it the right way up, shrink it to fit `max_side`, and save it as
WebP. Only the converted picture is stored, so a huge upload becomes a few hundred KB and
nothing from the original file (metadata, scripts, odd formats) reaches other people.
SVG drawings are turned into PNG by the browser before upload (see frontend/src/api/images.ts).
"""

import io
from dataclasses import dataclass

from PIL import Image, ImageOps, UnidentifiedImageError

from app.services.errors import PayloadTooLargeError, ServiceError, UnsupportedFileError

try:  # HEIC/HEIF (iPhone photos) and AVIF through libheif
    from pillow_heif import register_heif_opener

    register_heif_opener()
except ImportError:  # pragma: no cover - the dependency is in requirements.txt
    pass

# The upload itself: big enough for any phone or camera photo.
MAX_UPLOAD_BYTES = 50 * 1024 * 1024
# Decoded size guard against "decompression bombs" (a tiny file that expands to gigabytes).
Image.MAX_IMAGE_PIXELS = 200_000_000

PHOTO_SIDE = 1000
LOGO_SIDE = 512
BACKGROUND_SIDE = 2400


@dataclass(frozen=True)
class ConvertedImage:
    data: bytes
    content_type: str
    width: int
    height: int


def convert_image(data: bytes, max_side: int) -> ConvertedImage:
    """Decode any picture Pillow can read, fit it within `max_side`, and return WebP bytes."""
    if not data:
        raise ServiceError("The file is empty.")
    if len(data) > MAX_UPLOAD_BYTES:
        raise PayloadTooLargeError("That file is over 50 MB. Please pick a smaller one.")
    try:
        with Image.open(io.BytesIO(data)) as img:
            img.draft("RGB", (max_side * 2, max_side * 2))  # fast, low-memory JPEG decode
            img.seek(0)  # first frame of a GIF or animated WebP
            picture = ImageOps.exif_transpose(img)
            picture.load()
    except Image.DecompressionBombError as exc:
        raise PayloadTooLargeError("That picture has too many pixels to open.") from exc
    except (UnidentifiedImageError, OSError, ValueError, EOFError) as exc:
        raise UnsupportedFileError(
            "That file isn't a picture we can read. Try a photo, PNG, JPEG, HEIC or WebP."
        ) from exc
    has_alpha = picture.mode in ("RGBA", "LA", "PA") or "transparency" in picture.info
    picture = picture.convert("RGBA" if has_alpha else "RGB")
    picture.thumbnail((max_side, max_side), Image.Resampling.LANCZOS)
    out = io.BytesIO()
    picture.save(out, format="WEBP", quality=85, method=4)
    return ConvertedImage(out.getvalue(), "image/webp", picture.width, picture.height)

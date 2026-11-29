"""Real picture files made with Pillow, for upload tests."""

import io

from PIL import Image


def picture(fmt: str = "PNG", size: tuple[int, int] = (64, 40), mode: str = "RGB") -> bytes:
    """A small solid-colour picture saved in `fmt` (PNG, JPEG, GIF, WEBP, BMP, TIFF, HEIF...)."""
    img = Image.new(mode, size, (200, 30, 30) if mode == "RGB" else (200, 30, 30, 128))
    out = io.BytesIO()
    img.save(out, format=fmt)
    return out.getvalue()


def size_of(data: bytes) -> tuple[int, int]:
    with Image.open(io.BytesIO(data)) as img:
        return img.size

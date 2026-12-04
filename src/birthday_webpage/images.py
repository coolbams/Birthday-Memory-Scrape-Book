from __future__ import annotations

import re
from dataclasses import dataclass
from io import BytesIO
from pathlib import Path
from uuid import uuid4

from fastapi import UploadFile
from PIL import Image, ImageOps, UnidentifiedImageError

Image.MAX_IMAGE_PIXELS = 25_000_000

ALLOWED_FORMATS: dict[str, str] = {
    "JPEG": ".jpg",
    "PNG": ".png",
    "WEBP": ".webp",
}
MAX_PHOTO_DIMENSION = 1600
MAX_THUMB_DIMENSION = 600
CHUNK_SIZE_BYTES = 64 * 1024
SAFE_FILENAME_PATTERN = re.compile(r"^[0-9a-f]{32}\.(jpg|png|webp)$")


class UploadTooLargeError(ValueError):
    """Raised when an uploaded file exceeds the configured byte limit."""


class InvalidImageError(ValueError):
    """Raised when an uploaded file is empty, corrupt, or an unsupported format."""


@dataclass(frozen=True, slots=True)
class SavedImage:
    photo_filename: str
    thumbnail_filename: str


def is_safe_upload_filename(filename: str) -> bool:
    """Validate that a requested asset filename matches our server-generated UUID format."""
    return bool(SAFE_FILENAME_PATTERN.fullmatch(filename))


async def read_upload_limited(upload_file: UploadFile, max_bytes: int) -> bytes:
    """Read an uploaded file in chunks while enforcing a hard byte limit."""
    chunks: list[bytes] = []
    total = 0

    while True:
        chunk = await upload_file.read(CHUNK_SIZE_BYTES)
        if not chunk:
            break
        total += len(chunk)
        if total > max_bytes:
            raise UploadTooLargeError("Photograph exceeds the maximum upload size.")
        chunks.append(chunk)

    if total == 0:
        raise InvalidImageError("Uploaded photograph is empty.")

    return b"".join(chunks)


def _normalize_image_mode(img: Image.Image, target_format: str) -> Image.Image:
    if target_format == "JPEG":
        if img.mode in {"RGBA", "LA", "PA"} or (img.mode == "P" and "transparency" in img.info):
            rgba = img.convert("RGBA")
            background = Image.new("RGB", rgba.size, (255, 252, 247))
            background.paste(rgba, mask=rgba.split()[3])
            return background
        if img.mode != "RGB":
            return img.convert("RGB")
        return img

    if img.mode == "P":
        return img.convert("RGBA" if "transparency" in img.info else "RGB")
    if img.mode not in {"RGB", "RGBA", "L", "LA"}:
        return img.convert("RGBA")
    return img


def _save_variant(img: Image.Image, target_path: Path, fmt: str, max_dim: int) -> None:
    variant = img.copy()
    if max(variant.size) > max_dim:
        variant.thumbnail((max_dim, max_dim), Image.Resampling.LANCZOS)

    save_kwargs: dict[str, object] = {"format": fmt}
    if fmt in {"JPEG", "WEBP"}:
        save_kwargs["quality"] = 85
    if fmt in {"JPEG", "PNG"}:
        save_kwargs["optimize"] = True

    variant.save(target_path, **save_kwargs)


def process_and_save_image(raw_bytes: bytes, upload_dir: Path) -> SavedImage:
    """Validate, EXIF-orient, resize, strip metadata, and persist photo + thumbnail."""
    try:
        with Image.open(BytesIO(raw_bytes)) as probe:
            img_format = (probe.format or "").upper()
            if img_format not in ALLOWED_FORMATS:
                raise InvalidImageError("Use a JPEG, PNG, or WebP photograph.")
            probe.verify()
    except InvalidImageError:
        raise
    except (UnidentifiedImageError, Image.DecompressionBombError, OSError, ValueError) as exc:
        raise InvalidImageError("Uploaded file is not a valid photograph.") from exc

    try:
        with Image.open(BytesIO(raw_bytes)) as source:
            oriented = ImageOps.exif_transpose(source)
            normalized = _normalize_image_mode(oriented, img_format)
    except (UnidentifiedImageError, Image.DecompressionBombError, OSError, ValueError) as exc:
        raise InvalidImageError("Could not process uploaded photograph.") from exc

    ext = ALLOWED_FORMATS[img_format]
    filename = f"{uuid4().hex}{ext}"
    photos_dir = upload_dir / "photos"
    thumbs_dir = upload_dir / "thumbs"
    photos_dir.mkdir(parents=True, exist_ok=True)
    thumbs_dir.mkdir(parents=True, exist_ok=True)

    photo_target = photos_dir / filename
    thumb_target = thumbs_dir / filename

    try:
        _save_variant(normalized, photo_target, img_format, MAX_PHOTO_DIMENSION)
        _save_variant(normalized, thumb_target, img_format, MAX_THUMB_DIMENSION)
    except Exception:
        photo_target.unlink(missing_ok=True)
        thumb_target.unlink(missing_ok=True)
        raise

    return SavedImage(photo_filename=filename, thumbnail_filename=filename)


def delete_saved_image(upload_dir: Path, saved: SavedImage) -> None:
    """Remove saved photo and thumbnail files if a database write fails."""
    (upload_dir / "photos" / saved.photo_filename).unlink(missing_ok=True)
    (upload_dir / "thumbs" / saved.thumbnail_filename).unlink(missing_ok=True)

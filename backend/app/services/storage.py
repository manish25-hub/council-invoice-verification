"""File validation, SHA-256 hashing, and local storage utilities."""

import hashlib
import mimetypes
import uuid
from pathlib import Path
from typing import Tuple

from fastapi import HTTPException, status

from app.config import Settings

ALLOWED_MIME_TYPES = {
    "application/pdf": ".pdf",
    "image/png": ".png",
    "image/jpeg": ".jpg",
    "image/jpg": ".jpg",
    "image/webp": ".webp",
}

EXT_TO_MIME = {
    ".pdf": "application/pdf",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".webp": "image/webp",
}


def compute_sha256(data: bytes) -> str:
    """Compute hex-encoded SHA-256 digest for exact file deduplication."""
    return hashlib.sha256(data).hexdigest()


def normalize_mime_type(filename: str, content_type: str | None) -> str:
    """Resolve and validate supported PDF/image MIME types."""
    ext = Path(filename or "").suffix.lower()
    raw_mime = (content_type or "").split(";")[0].strip().lower()

    if raw_mime in ALLOWED_MIME_TYPES:
        return "image/jpeg" if raw_mime == "image/jpg" else raw_mime

    if ext in EXT_TO_MIME:
        return EXT_TO_MIME[ext]

    guessed, _ = mimetypes.guess_type(filename or "")
    if guessed and guessed in ALLOWED_MIME_TYPES:
        return "image/jpeg" if guessed == "image/jpg" else guessed

    raise HTTPException(
        status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
        detail=(
            f"Unsupported file type '{content_type or ext}'. "
            "Allowed formats: PDF, PNG, JPEG, WEBP."
        ),
    )


def validate_magic_bytes(data: bytes, mime_type: str) -> None:
    """Verify file header matches declared PDF/image type to reject spoofed uploads."""
    if mime_type == "application/pdf":
        if not data.startswith(b"%PDF"):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="File claims to be PDF but does not have a valid PDF header.",
            )
    elif mime_type == "image/png":
        if not data.startswith(b"\x89PNG\r\n\x1a\n"):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="File claims to be PNG but does not have a valid PNG header.",
            )
    elif mime_type == "image/jpeg":
        if not data.startswith(b"\xff\xd8\xff"):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="File claims to be JPEG but does not have a valid JPEG header.",
            )
    elif mime_type == "image/webp":
        if not (len(data) >= 12 and data[:4] == b"RIFF" and data[8:12] == b"WEBP"):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="File claims to be WEBP but does not have a valid WEBP header.",
            )


def save_uploaded_file(
    data: bytes,
    original_filename: str,
    mime_type: str,
    settings: Settings,
) -> Tuple[str, Path]:
    """Persist bytes safely under UPLOAD_DIR using a UUID filename."""
    ext = ALLOWED_MIME_TYPES.get(mime_type) or Path(original_filename).suffix.lower() or ".bin"
    stored_filename = f"{uuid.uuid4()}{ext}"
    dest = (settings.upload_path / stored_filename).resolve()

    # Prevent path traversal
    if settings.upload_path.resolve() not in dest.parents:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid storage destination path.",
        )

    dest.write_bytes(data)
    return stored_filename, dest


def delete_stored_file(stored_filename: str, settings: Settings) -> None:
    """Best-effort cleanup if downstream DB transaction or extraction fails."""
    path = (settings.upload_path / stored_filename).resolve()
    if settings.upload_path.resolve() in path.parents and path.exists():
        try:
            path.unlink()
        except OSError:
            pass

"""Upload validation (FR-DL-08, NFR-12) and safe file streaming (FR-DL-06)."""
import mimetypes
import os
import socket
import struct
import uuid
import zipfile

from django.conf import settings
from django.http import FileResponse
from django.utils.deconstruct import deconstructible
from rest_framework.exceptions import ValidationError

# Leading bytes ("magic numbers") that each allowed type must start with.
MAGIC = {
    "pdf": [b"%PDF"],
    "epub": [b"PK\x03\x04"],
    "docx": [b"PK\x03\x04"],
    "pptx": [b"PK\x03\x04"],
    "jpg": [b"\xff\xd8\xff"],
    "jpeg": [b"\xff\xd8\xff"],
    "png": [b"\x89PNG\r\n\x1a\n"],
    "webp": [b"RIFF"],
}


def _ext(name: str) -> str:
    return os.path.splitext(name or "")[1].lower().lstrip(".")


def validate_upload(f, allowed_exts, max_mb=None):
    max_mb = max_mb or settings.MAX_UPLOAD_MB
    ext = _ext(f.name)
    if ext not in allowed_exts:
        raise ValidationError({"file": [f"File type .{ext or '?'} is not allowed. Allowed: {', '.join(allowed_exts)}."]})
    if f.size > max_mb * 1024 * 1024:
        raise ValidationError({"file": [f"File is too large ({f.size // (1024 * 1024)} MB). Maximum is {max_mb} MB."]})
    if f.size == 0:
        raise ValidationError({"file": ["File is empty."]})
    head = f.read(16)
    f.seek(0)
    if ext in MAGIC and not any(head.startswith(m) for m in MAGIC[ext]):
        raise ValidationError({"file": [f"The file content does not look like a real .{ext} file."]})
    if ext in ("docx", "pptx", "epub"):
        try:
            with zipfile.ZipFile(f) as z:
                z.namelist()
        except zipfile.BadZipFile:
            raise ValidationError({"file": [f"The .{ext} file is corrupted."]})
        f.seek(0)
    if ext == "txt":
        try:
            f.read(64 * 1024).decode("utf-8")
        except UnicodeDecodeError:
            raise ValidationError({"file": ["Text files must be UTF-8."]})
        f.seek(0)
    scan_for_malware(f)
    return ext


def scan_for_malware(f):
    """Uses a ClamAV daemon if CLAMAV_HOST is configured; otherwise skipped (SRS: 'where facilities support it')."""
    if not settings.CLAMAV_HOST:
        return
    try:
        with socket.create_connection((settings.CLAMAV_HOST, settings.CLAMAV_PORT), timeout=30) as s:
            s.sendall(b"zINSTREAM\0")
            for chunk in iter(lambda: f.read(64 * 1024), b""):
                s.sendall(struct.pack("!L", len(chunk)) + chunk)
            s.sendall(struct.pack("!L", 0))
            result = s.recv(4096).decode(errors="ignore")
    except OSError:
        raise ValidationError({"file": ["Virus scanner is unavailable; upload refused. Try again later."]})
    finally:
        f.seek(0)
    if "FOUND" in result:
        raise ValidationError({"file": ["The file was flagged by the virus scanner and was rejected."]})


@deconstructible
class private_upload_path:
    """Random file names: the original name and storage path are never exposed."""

    def __init__(self, prefix):
        self.prefix = prefix

    def __call__(self, instance, filename):
        return f"{self.prefix}/{uuid.uuid4().hex}.{_ext(filename) or 'bin'}"

    def __eq__(self, other):
        return isinstance(other, private_upload_path) and other.prefix == self.prefix


def stream_file(field_file, download_name: str, as_attachment: bool):
    content_type = mimetypes.guess_type(download_name)[0] or "application/octet-stream"
    response = FileResponse(field_file.open("rb"), content_type=content_type, as_attachment=as_attachment, filename=download_name)
    response["Cache-Control"] = "private, no-store"
    response["X-Content-Type-Options"] = "nosniff"
    return response

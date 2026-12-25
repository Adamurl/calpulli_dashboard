"""Reusable vendor documents. Attaching a document copies its current bytes into the draft."""

import re
from base64 import b64decode, b64encode, urlsafe_b64encode
from datetime import UTC, datetime
from io import BytesIO
from pathlib import PurePosixPath
from typing import Annotated
from uuid import uuid4
from zipfile import BadZipFile, ZipFile

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel

from app.core.email_attachments import FILE_TYPES, MAX_ATTACHMENT_BYTES, Attachment
from app.core.security import require_staff_access
from app.integrations.supabase_storage import DocumentFolder, ObjectMissing, StorageUnavailable

router = APIRouter(
    prefix="/mny/vendor-documents", tags=["mny"], dependencies=[Depends(require_staff_access)]
)
OFFICE_PARTS = {
    ".docx": "word/document.xml",
    ".xlsx": "xl/workbook.xml",
    ".pptx": "ppt/presentation.xml",
}
COMPOUND_FILE = bytes.fromhex("D0CF11E0A1B11AE1")
PAGE_SIZE = 50


class Document(BaseModel):
    id: str
    name: str
    size: int
    created_at: datetime


class Page(BaseModel):
    items: list[Document]
    next_offset: int | None


def library(request: Request):
    settings = request.app.state.settings
    secret = settings.supabase_storage_key
    if not secret or not settings.supabase_url:
        raise HTTPException(503)
    folder = DocumentFolder(
        request.app.state.storage_client,
        str(settings.supabase_url),
        secret.get_secret_value(),
        folder="vendors",
    )
    try:
        folder.verify_private()
        yield folder
    except ObjectMissing:
        raise HTTPException(404) from None
    except StorageUnavailable:
        raise HTTPException(503) from None


Library = Annotated[DocumentFolder, Depends(library)]


def extension(name: str) -> str:
    return PurePosixPath(name).suffix.lower()


def filename(key: str) -> str | None:
    match = re.fullmatch(r"[0-9a-f]{32}-([A-Za-z0-9_-]{1,960})(\.[a-z]{3,4})", key)
    if not match or match[2] not in FILE_TYPES:
        return None
    encoded = match[1]
    try:
        raw = b64decode(encoded + "=" * (-len(encoded) % 4), altchars=b"-_", validate=True)
        name = raw.decode()
        if (
            urlsafe_b64encode(raw).decode().rstrip("=") == encoded
            and len(name) <= 180
            and name.isprintable()
            and extension(name) == match[2]
        ):
            return Attachment.allowed_file(name)
    except ValueError:
        pass
    return None


def valid_content(suffix: str, content: bytes) -> bool:
    if not 0 < len(content) <= MAX_ATTACHMENT_BYTES:
        return False
    if suffix == ".pdf":
        return content.startswith(b"%PDF-") and b"%%EOF" in content[-1024:]
    if suffix in (".txt", ".csv"):
        if content.startswith((b"%PDF-", b"PK\x03\x04", COMPOUND_FILE)):
            return False
        # Excel can export Unicode text with a UTF-16 byte order mark.
        if content.startswith((b"\xff\xfe", b"\xfe\xff")):
            try:
                content = content.decode("utf-16").encode()
            except UnicodeError:
                return False
        return bool(content) and not re.search(rb"[\x00-\x07\x0e-\x1f]", content)
    if suffix in (".jpg", ".jpeg"):
        return content.startswith(b"\xff\xd8\xff")
    if suffix == ".png":
        return content.startswith(b"\x89PNG\r\n\x1a\n")
    if suffix == ".gif":
        return content.startswith((b"GIF87a", b"GIF89a"))
    if suffix == ".webp":
        return content.startswith(b"RIFF") and content[8:12] == b"WEBP"
    if suffix == ".heic":
        if content[4:8] != b"ftyp":
            return False
        end = min(int.from_bytes(content[:4], "big"), len(content), 256)
        return any(
            content[i : i + 4] in (b"heic", b"heix", b"hevc", b"hevx")
            for i in range(8, end - 3, 4)
            if i != 12
        )
    if suffix in (".doc", ".xls", ".ppt"):
        return content.startswith(COMPOUND_FILE)
    if suffix in OFFICE_PARTS:
        # Password-protected Office documents use a compound container instead of a ZIP.
        if content.startswith(COMPOUND_FILE):
            return "EncryptedPackage".encode("utf-16-le") in content
        if not content.startswith(b"PK\x03\x04"):
            return False
        try:
            with ZipFile(BytesIO(content)) as package:
                package.getinfo("[Content_Types].xml")
                package.getinfo(OFFICE_PARTS[suffix])
                return True
        except (BadZipFile, KeyError, ValueError, NotImplementedError):
            return False
    return False


@router.get("")
def documents(folder: Library, offset: Annotated[int, Query(ge=0)] = 0) -> Page:
    rows = folder.list_objects(offset, PAGE_SIZE + 1)
    items = []
    for row in rows[:PAGE_SIZE]:
        if (
            not row.created_at
            or not row.metadata
            or not 0 < row.metadata.size <= MAX_ATTACHMENT_BYTES
        ):
            continue
        name = filename(row.name)
        if (
            name is None
            or row.metadata.mimetype.partition(";")[0].strip().lower()
            != FILE_TYPES[extension(name)]
        ):
            continue
        items.append(
            Document(id=row.name, name=name, size=row.metadata.size, created_at=row.created_at)
        )
    return Page(items=items, next_offset=offset + PAGE_SIZE if len(rows) > PAGE_SIZE else None)


@router.post("", status_code=201)
def upload_document(payload: Attachment, folder: Library) -> Document:
    if not payload.name.isprintable():
        raise HTTPException(422)
    try:
        content = b64decode(payload.content_base64, validate=True)
    except ValueError:
        raise HTTPException(422) from None
    if not valid_content(extension(payload.name), content):
        raise HTTPException(422)
    encoded = urlsafe_b64encode(payload.name.encode()).decode().rstrip("=")
    key = f"{uuid4().hex}-{encoded}{extension(payload.name)}"
    folder.upload(key, content, payload.content_type)
    return Document(id=key, name=payload.name, size=len(content), created_at=datetime.now(UTC))


@router.get("/{key}")
def attach_document(key: str, folder: Library) -> Attachment:
    name = filename(key)
    if name is None:
        raise HTTPException(404)
    content = folder.download(key, max_bytes=MAX_ATTACHMENT_BYTES)
    if not valid_content(extension(name), content):
        raise HTTPException(422)
    return Attachment(
        name=name,
        content_type=FILE_TYPES[extension(name)],
        content_base64=b64encode(content).decode(),
    )


@router.delete("/{key}", status_code=204)
def delete_document(key: str, folder: Library) -> None:
    if filename(key) is None:
        raise HTTPException(404)
    folder.remove(key)

from base64 import b64decode
from binascii import Error as Base64Error
from pathlib import PurePosixPath
from typing import Annotated

from pydantic import (
    AfterValidator,
    BaseModel,
    ConfigDict,
    Field,
    TypeAdapter,
    ValidationInfo,
    field_validator,
)

MAX_ATTACHMENT_BYTES = 2_500_000
MAX_ATTACHMENT_BASE64 = 4 * ((MAX_ATTACHMENT_BYTES + 2) // 3)
FILE_TYPES = {
    ".pdf": "application/pdf",
    ".doc": "application/msword",
    ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ".xls": "application/vnd.ms-excel",
    ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    ".ppt": "application/vnd.ms-powerpoint",
    ".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    ".txt": "text/plain",
    ".csv": "text/csv",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".gif": "image/gif",
    ".webp": "image/webp",
    ".heic": "image/heic",
}


class Attachment(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    name: str = Field(min_length=1, max_length=180)
    content_type: str = Field(max_length=128)
    content_base64: str = Field(min_length=4, max_length=MAX_ATTACHMENT_BASE64, repr=False)

    @field_validator("name")
    @classmethod
    def allowed_file(cls, value: str) -> str:
        if (
            any(ord(c) < 32 or ord(c) == 127 or c in "/\\" for c in value)
            or PurePosixPath(value).suffix.lower() not in FILE_TYPES
        ):
            raise ValueError("Unsupported attachment filename")
        return value

    @field_validator("content_type")
    @classmethod
    def media_type(cls, value: str, info: ValidationInfo) -> str:
        if name := info.data.get("name"):
            return FILE_TYPES[PurePosixPath(name).suffix.lower()]
        return value

    @property
    def size(self) -> int:
        return len(b64decode(self.content_base64, validate=True))


def bounded_files(value: list[Attachment]) -> list[Attachment]:
    if sum(len(file.content_base64) for file in value) > MAX_ATTACHMENT_BASE64 + 4 * len(value):
        raise ValueError("Attachment total exceeds 2.5 MB")
    total = 0
    for file in value:
        try:
            size = file.size
        except (ValueError, Base64Error) as error:
            raise ValueError("Invalid attachment encoding") from error
        if not size:
            raise ValueError("Empty attachment")
        total += size
    if total > MAX_ATTACHMENT_BYTES:
        raise ValueError("Attachment total exceeds 2.5 MB")
    return value


Attachments = Annotated[list[Attachment], Field(max_length=8), AfterValidator(bounded_files)]
parse_attachments = TypeAdapter(Attachments).validate_python

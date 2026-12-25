from datetime import datetime
from html import escape
from typing import Literal
from uuid import UUID

from markdown_it import MarkdownIt
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.core.email_address import valid_recipient
from app.core.email_attachments import MAX_ATTACHMENT_BYTES as MAX_ATTACHMENT_BYTES
from app.core.email_attachments import Attachments

MARKDOWN = MarkdownIt("commonmark", {"html": False, "breaks": True}).disable("image")


class EmailBody(BaseModel):
    model_config = ConfigDict(extra="forbid")

    body_text: str = Field(min_length=1, max_length=30_000)
    format: Literal["plain", "markdown"] = "plain"

    @field_validator("body_text")
    @classmethod
    def nonempty_body(cls, value: str) -> str:
        if not value.strip() or "\x00" in value:
            raise ValueError("Invalid email body")
        return value

    def html(self) -> str:
        if self.format == "markdown":
            return MARKDOWN.render(self.body_text)
        text = escape(self.body_text.replace("\r\n", "\n").replace("\r", "\n"))
        return '<div style="white-space: pre-wrap">' + text.replace("\n", "<br>") + "</div>"


class SendInput(EmailBody):
    request_id: UUID
    recipient: str = Field(max_length=320)
    subject: str = Field(max_length=998)
    attachments: Attachments = Field(default_factory=list)
    reply_to: str | None = Field(default=None, min_length=1, max_length=2048)

    @field_validator("recipient")
    @classmethod
    def email_address(cls, value: str) -> str:
        if not valid_recipient(value):
            raise ValueError("Invalid recipient")
        return value

    @field_validator("subject")
    @classmethod
    def subject_line(cls, value: str) -> str:
        if any(c in value for c in "\r\n\x00"):
            raise ValueError("Invalid email subject")
        return value

    @model_validator(mode="after")
    def subject_for_new_message(self) -> "SendInput":
        if self.reply_to is None and not self.subject.strip():
            raise ValueError("A new email requires a subject")
        return self


class MailboxMessage(BaseModel):
    id: str
    conversation_id: str
    subject: str
    sender: str
    recipients: list[str]
    at: datetime | None
    body_text: str
    has_attachments: bool
    reply_to: list[str] = Field(default_factory=list)

    @field_validator("at", mode="before")
    @classmethod
    def missing_date(cls, value: str | None) -> str | None:
        return value or None


class MailboxPage(BaseModel):
    messages: list[MailboxMessage]
    next_skip: int | None


class MailboxAttachment(BaseModel):
    id: str
    name: str
    size: int
    content_type: str


class SendReceipt(BaseModel):
    message_id: str
    conversation_id: str
    status: Literal["accepted"] = "accepted"

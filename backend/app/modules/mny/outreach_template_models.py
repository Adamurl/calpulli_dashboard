from datetime import datetime
from uuid import UUID, uuid4

from sqlalchemy import CheckConstraint, DateTime, Index, Text, func
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base


class OutreachTemplate(Base):
    __tablename__ = "mny_outreach_templates"
    __table_args__ = (
        CheckConstraint("revision >= 1", name="positive_revision"),
        Index("ix_mny_outreach_templates_updated_id", "updated_at", "id"),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    name: Mapped[str] = mapped_column(Text)
    audience: Mapped[str] = mapped_column(Text)
    subject: Mapped[str] = mapped_column(Text)
    body_html: Mapped[str] = mapped_column(Text)
    signature: Mapped[dict | None] = mapped_column(JSONB(none_as_null=True))
    attachments: Mapped[list[dict]] = mapped_column(JSONB, default=list, server_default="[]")
    fields: Mapped[list[str]] = mapped_column(JSONB)
    revision: Mapped[int] = mapped_column(default=1)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    created_by: Mapped[UUID]
    updated_by: Mapped[UUID]


class VendorEmailTemplate(Base):
    __tablename__ = "mny_vendor_email_templates"
    __table_args__ = (CheckConstraint("revision >= 1", name="positive_revision"),)

    key: Mapped[str] = mapped_column(Text, primary_key=True)
    subject: Mapped[str] = mapped_column(Text)
    body_html: Mapped[str] = mapped_column(Text)
    attachments: Mapped[list[dict]] = mapped_column(JSONB, default=list, server_default="[]")
    signature: Mapped[dict | None] = mapped_column(JSONB(none_as_null=True))
    revision: Mapped[int]
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    updated_by: Mapped[UUID]

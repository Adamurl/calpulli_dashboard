from datetime import datetime
from typing import Any
from uuid import UUID, uuid4

from sqlalchemy import (
    CheckConstraint,
    DateTime,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    Text,
    UniqueConstraint,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base


class OutreachJob(Base):
    __tablename__ = "mny_outreach_jobs"
    __table_args__ = (
        CheckConstraint("event_year BETWEEN 2001 AND 9999", name="year_range"),
        CheckConstraint(
            "(template_id IS NOT NULL AND letter_key IS NULL AND template_revision > 0) OR "
            "(template_id IS NULL AND letter_key IS NOT NULL AND template_revision >= 0 AND "
            "letter_key IN ('application_invitation', 'booth_reminder', 'returning_spot'))",
            name="template_source",
        ),
        CheckConstraint("intended_count BETWEEN 1 AND 100", name="recipient_count"),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    idempotency_key: Mapped[UUID] = mapped_column(unique=True)
    approval_fingerprint: Mapped[str]
    template_id: Mapped[UUID | None] = mapped_column(ForeignKey("mny_outreach_templates.id"))
    letter_key: Mapped[str | None] = mapped_column(Text)
    segment_id: Mapped[str | None] = mapped_column(Text)
    template_revision: Mapped[int]
    template_name: Mapped[str | None] = mapped_column(Text)
    event_year: Mapped[int]
    subject: Mapped[str]
    body_html: Mapped[str] = mapped_column(Text)
    signature: Mapped[dict | None] = mapped_column(JSONB(none_as_null=True))
    attachments: Mapped[list[dict]] = mapped_column(JSONB, default=list, server_default="[]")
    approved_by: Mapped[UUID]
    approved_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    intended_count: Mapped[int]


class OutreachDelivery(Base):
    __tablename__ = "mny_outreach_deliveries"
    __table_args__ = (
        UniqueConstraint(
            "event_year", "normalized_email", "campaign_key", name="uq_mny_outreach_campaign_email"
        ),
        CheckConstraint(
            "campaign_key IN ('application_invitation', 'booth_reminder', 'returning_spot')",
            name="campaign_allowed",
        ),
        CheckConstraint(
            "status IN ('queued', 'claimed', 'sent', 'failed', 'uncertain')", name="status_allowed"
        ),
        CheckConstraint("attempts BETWEEN 0 AND 3", name="attempts_range"),
        CheckConstraint("event_year BETWEEN 2001 AND 9999", name="year_range"),
        Index("ix_mny_outreach_deliveries_queue", "status", "next_attempt_at", "id"),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    job_id: Mapped[UUID] = mapped_column(ForeignKey("mny_outreach_jobs.id"), index=True)
    vendor_id: Mapped[UUID] = mapped_column(ForeignKey("mny_vendors.id"))
    event_year: Mapped[int]
    normalized_email: Mapped[str]
    campaign_key: Mapped[str] = mapped_column(
        Text, default="application_invitation", server_default="application_invitation"
    )
    review_hash: Mapped[str | None] = mapped_column(Text)
    status: Mapped[str]
    attempts: Mapped[int] = mapped_column(default=0)
    message_id: Mapped[str]
    provider_message_id: Mapped[str | None]
    subject: Mapped[str | None] = mapped_column(Text, deferred=True)
    body_text: Mapped[str | None] = mapped_column(Text, deferred=True)
    error_code: Mapped[str | None]
    claimed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    next_attempt_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class VendorEvent(Base):
    __tablename__ = "mny_vendor_events"
    __table_args__ = (
        ForeignKeyConstraint(
            ["event_year", "vendor_id"], ["mny_vendors.event_year", "mny_vendors.id"]
        ),
        CheckConstraint("actor_kind IN ('staff', 'worker', 'import')", name="actor_kind_allowed"),
        CheckConstraint(
            "(actor_kind = 'staff' AND actor_id IS NOT NULL) OR "
            "(actor_kind IN ('worker', 'import') AND actor_id IS NULL)",
            name="actor_attribution",
        ),
        CheckConstraint(
            "kind IN ('application_received', 'application_imported', 'stage_changed', "
            "'email_queued', 'email_sent', 'email_failed', 'email_uncertain', 'payment_changed', "
            "'booking_entitlement_changed', 'booking_invitation_issued', "
            "'booking_invitation_revoked')",
            name="kind_allowed",
        ),
        Index("ix_mny_vendor_events_timeline", "vendor_id", "event_year", "occurred_at", "id"),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    vendor_id: Mapped[UUID]
    event_year: Mapped[int]
    occurred_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    actor_id: Mapped[UUID | None]
    actor_kind: Mapped[str]
    kind: Mapped[str]
    details: Mapped[dict[str, Any]] = mapped_column(JSONB)
    dedupe_key: Mapped[str | None] = mapped_column(unique=True)

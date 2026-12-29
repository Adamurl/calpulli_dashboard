from datetime import datetime
from typing import Any
from uuid import UUID, uuid4

from sqlalchemy import CheckConstraint, DateTime, Index, UniqueConstraint
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base


class VendorApplication(Base):
    __tablename__ = "mny_vendors"
    __table_args__ = (
        UniqueConstraint("event_year", "source", "source_key"),
        UniqueConstraint("event_year", "id", name="uq_mny_vendors_event_year_id"),
        CheckConstraint("event_year BETWEEN 2000 AND 9999", name="year_range"),
        CheckConstraint("source IN ('form_csv', 'legacy_vendor')", name="source_allowed"),
        CheckConstraint("authorized_spots BETWEEN 0 AND 100", name="authorized_spots_range"),
        CheckConstraint(
            "(authorized_spots = 0 AND spots_authorized_at IS NULL "
            "AND spots_authorized_by IS NULL) OR "
            "(spots_authorized_at IS NOT NULL AND spots_authorized_by IS NOT NULL)",
            name="spot_authorization_audit",
        ),
        CheckConstraint(
            "authorized_depth_ft IS NULL OR "
            "(authorized_depth_ft IN (10, 20) AND authorized_spots BETWEEN 1 AND 3)",
            name="booth_depth",
        ),
        CheckConstraint("follower_count >= 0", name="nonnegative_followers"),
        Index("ix_mny_vendors_year_business", "event_year", "business_name", "id"),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    event_year: Mapped[int]
    source: Mapped[str]
    source_key: Mapped[str]
    business_name: Mapped[str | None]
    contact_name: Mapped[str | None]
    email: Mapped[str | None]
    phone: Mapped[str | None]
    category: Mapped[str | None]
    submitted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    follower_count: Mapped[int | None]
    follower_response: Mapped[str | None]
    responses: Mapped[dict[str, Any]] = mapped_column(JSONB)
    authorized_depth_ft: Mapped[int | None]
    authorized_spots: Mapped[int] = mapped_column(server_default="0")
    spots_authorized_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    spots_authorized_by: Mapped[UUID | None]

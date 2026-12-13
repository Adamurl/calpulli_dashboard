from datetime import datetime
from uuid import UUID

from sqlalchemy import CheckConstraint, DateTime, ForeignKeyConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base


class BookingEntitlement(Base):
    __tablename__ = "mny_booking_entitlements"
    __table_args__ = (
        ForeignKeyConstraint(
            ["event_year", "vendor_id"], ["mny_vendors.event_year", "mny_vendors.id"]
        ),
        CheckConstraint("quantity BETWEEN 0 AND 100", name="quantity_range"),
    )

    event_year: Mapped[int] = mapped_column(primary_key=True)
    vendor_id: Mapped[UUID] = mapped_column(primary_key=True)
    quantity: Mapped[int]
    paid_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    updated_by: Mapped[UUID]


class BookingAllocation(Base):
    __tablename__ = "mny_booking_allocations"
    __table_args__ = (
        ForeignKeyConstraint(["event_year", "spot_id"], ["mny_spots.event_year", "mny_spots.id"]),
        ForeignKeyConstraint(
            ["event_year", "vendor_id"],
            ["mny_booking_entitlements.event_year", "mny_booking_entitlements.vendor_id"],
        ),
        CheckConstraint("state IN ('held', 'confirmed')", name="state_allowed"),
        CheckConstraint(
            "(state = 'held' AND expires_at IS NOT NULL) OR "
            "(state = 'confirmed' AND expires_at IS NULL)",
            name="state_expiration",
        ),
    )

    event_year: Mapped[int] = mapped_column(primary_key=True)
    spot_id: Mapped[str] = mapped_column(primary_key=True)
    vendor_id: Mapped[UUID]
    state: Mapped[str]
    expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

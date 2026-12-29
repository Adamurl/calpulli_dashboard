from datetime import datetime
from uuid import UUID

from sqlalchemy import DateTime, ForeignKey, Index, String, Text, func
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base


class VendorSegment(Base):
    __tablename__ = "mny_vendor_segments"

    id: Mapped[str] = mapped_column(Text, primary_key=True)
    name: Mapped[str] = mapped_column(String(100))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

    __table_args__ = (Index("uq_mny_vendor_segments_name", func.lower(name), unique=True),)


class SegmentSelection(Base):
    """Staff selections include custom members and exclude automatic matches."""

    __tablename__ = "mny_segment_selections"

    segment_id: Mapped[str] = mapped_column(
        ForeignKey("mny_vendor_segments.id", ondelete="CASCADE"), primary_key=True
    )
    vendor_id: Mapped[UUID] = mapped_column(
        ForeignKey("mny_vendors.id", ondelete="CASCADE"), primary_key=True, index=True
    )

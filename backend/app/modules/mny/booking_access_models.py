from datetime import datetime
from uuid import UUID

from sqlalchemy import DateTime, ForeignKeyConstraint, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base


class BookingInvitation(Base):
    __tablename__ = "mny_booking_invitations"
    __table_args__ = (
        ForeignKeyConstraint(
            ["event_year", "vendor_id"], ["mny_vendors.event_year", "mny_vendors.id"]
        ),
        UniqueConstraint("token_hash"),
    )
    id: Mapped[UUID] = mapped_column(primary_key=True)
    event_year: Mapped[int]
    vendor_id: Mapped[UUID]
    email: Mapped[str] = mapped_column(String(320))
    token_hash: Mapped[str] = mapped_column(String(64))
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    delivery_status: Mapped[str]
    code_hash: Mapped[str | None] = mapped_column(String(64))
    code_expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    last_code_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    code_sends: Mapped[int] = mapped_column(default=0)
    code_attempts: Mapped[int] = mapped_column(default=0)
    session_hash: Mapped[str | None] = mapped_column(String(64), unique=True)
    session_expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    selection_expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

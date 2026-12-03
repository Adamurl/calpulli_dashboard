from datetime import datetime
from uuid import UUID

from sqlalchemy import DateTime, String, Text, Uuid
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base


class GmailOAuthState(Base):
    __tablename__ = "gmail_oauth_states"

    state_hash: Mapped[str] = mapped_column(String(64), primary_key=True)
    browser_hash: Mapped[str] = mapped_column(String(64))
    staff_id: Mapped[UUID] = mapped_column(Uuid)
    verifier_encrypted: Mapped[str] = mapped_column(Text)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), index=True)


class GmailConnection(Base):
    __tablename__ = "gmail_connections"

    mailbox: Mapped[str] = mapped_column(String(320), primary_key=True)
    refresh_token_encrypted: Mapped[str] = mapped_column(Text)
    connected_by: Mapped[UUID] = mapped_column(Uuid)
    connected_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))

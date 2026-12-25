from datetime import UTC, datetime
from typing import Annotated, Any, Literal
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, ConfigDict
from sqlalchemy import func, select
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.core.security import require_staff_access
from app.db.session import get_session
from app.modules.mny.models import VendorApplication
from app.modules.mny.outreach_job_models import VendorEvent
from app.modules.mny.sent_email import legacy_preview

events_router = APIRouter(
    prefix="/mny/vendors", tags=["mny"], dependencies=[Depends(require_staff_access)]
)


def add_vendor_event(
    session: Session,
    vendor: VendorApplication,
    kind: str,
    *,
    actor_id: UUID | None = None,
    actor_kind: str = "staff",
    details: dict[str, Any] | None = None,
    dedupe_key: str | None = None,
    occurred_at: datetime | None = None,
) -> VendorEvent:
    if dedupe_key:
        existing = session.scalar(select(VendorEvent).where(VendorEvent.dedupe_key == dedupe_key))
        if existing is not None:
            return existing
    event = VendorEvent(
        id=uuid4(),
        vendor_id=vendor.id,
        event_year=vendor.event_year,
        occurred_at=occurred_at or datetime.now(UTC),
        actor_id=actor_id,
        actor_kind=actor_kind,
        kind=kind,
        details=details or {},
        dedupe_key=dedupe_key,
    )
    session.add(event)
    return event


class VendorEventRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    vendor_id: UUID
    event_year: int
    occurred_at: datetime
    actor_id: UUID | None
    actor_kind: Literal["staff", "worker", "import"]
    kind: str
    details: dict[str, Any]


def _event_read(event: VendorEvent, vendor: VendorApplication) -> VendorEventRead:
    item = VendorEventRead.model_validate(event)
    text = item.details.get("body_text")
    if item.kind == "email_sent" and isinstance(text, str) and "preview" not in item.details:
        item.details["preview"] = legacy_preview(text, item.details.get("purpose"), vendor)
    return item


@events_router.get("/{vendor_id}/events")
def list_vendor_events(
    vendor_id: UUID,
    event_year: Annotated[int, Query(ge=2000, le=9999)],
    session: Annotated[Session, Depends(get_session)],
    limit: Annotated[int, Query(ge=1, le=100)] = 50,
    offset: Annotated[int, Query(ge=0, le=100000)] = 0,
):
    try:
        vendor = session.get(VendorApplication, vendor_id)
        if vendor is None or vendor.event_year != event_year:
            raise HTTPException(404, "Vendor not found")
        criteria = (
            VendorEvent.vendor_id == vendor_id,
            VendorEvent.event_year == event_year,
            VendorEvent.details["archived_at"].astext.is_(None),
        )
        total = session.scalar(select(func.count()).select_from(VendorEvent).where(*criteria))
        events = session.scalars(
            select(VendorEvent)
            .where(*criteria)
            .order_by(VendorEvent.occurred_at.desc(), VendorEvent.id.desc())
            .limit(limit)
            .offset(offset)
        ).all()
        return {
            "items": [_event_read(event, vendor) for event in events],
            "total": total or 0,
            "limit": limit,
            "offset": offset,
        }
    except SQLAlchemyError:
        raise HTTPException(503, "Database unavailable") from None

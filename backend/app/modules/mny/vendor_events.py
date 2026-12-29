from datetime import UTC, datetime
from typing import Annotated, Any, Literal
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, ConfigDict
from sqlalchemy import Integer, case, func, or_, select
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session, load_only

from app.core.security import require_staff_access
from app.db.session import get_session
from app.modules.mny.models import VendorApplication
from app.modules.mny.outreach_job_models import VendorEvent
from app.modules.mny.sent_email import legacy_preview
from app.modules.mny.vendor_branding import Signature

events_router = APIRouter(prefix="/mny", tags=["mny"], dependencies=[Depends(require_staff_access)])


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
    if item.kind == "email_sent" and isinstance(text, str) and item.details.get("preview") is None:
        item.details["preview"] = legacy_preview(text, item.details.get("purpose"), vendor)
    return item


@events_router.get("/vendors/{vendor_id}/events")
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


EmailCategory = Literal["outreach", "application", "spot_selection", "spot_confirmation", "other"]


class EmailPreview(BaseModel):
    body_html: str
    signature: Signature | None = None
    attachment_names: list[str] = []


class EmailSnapshot(BaseModel):
    subject: str = ""
    recipient: str = ""
    body_text: str
    preview: EmailPreview


class SentEmail(BaseModel):
    id: UUID
    vendor_id: UUID
    vendor_name: str
    event_year: int
    occurred_at: datetime
    category: EmailCategory
    details: EmailSnapshot


class SentEmailPage(BaseModel):
    items: list[SentEmail]
    total: int
    limit: int
    offset: int


@events_router.get("/emails")
def list_sent_emails(
    session: Annotated[Session, Depends(get_session)],
    q: Annotated[str | None, Query(max_length=200, pattern=r"^[^\x00]*$")] = None,
    category: EmailCategory | None = None,
    event_year: Annotated[int | None, Query(ge=2000, le=9999)] = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 25,
    offset: Annotated[int, Query(ge=0, le=100000)] = 0,
) -> SentEmailPage:
    details = VendorEvent.details
    campaign = details["campaign_year"].astext
    outreach = campaign.regexp_match(r"^[2-9][0-9]{3}$")
    year = case((outreach, campaign.cast(Integer)), else_=VendorEvent.event_year)
    purpose = details["purpose"].astext
    email_category = case(
        (outreach, "outreach"),
        (purpose == "approval", "application"),
        (purpose.in_(("spot_selection", "spot_confirmation")), purpose),
        else_="other",
    )
    query = (
        select(VendorEvent, VendorApplication, year, email_category)
        .join(VendorApplication, VendorApplication.id == VendorEvent.vendor_id)
        .where(
            VendorEvent.kind == "email_sent",
            VendorEvent.event_year != 9999,
            year != 9999,
            details["archived_at"].astext.is_(None),
            func.jsonb_typeof(details["body_text"]) == "string",
        )
    )
    if event_year is not None:
        query = query.where(year == event_year)
    if category is not None:
        query = query.where(email_category == category)
    if search := (q or "").strip():
        query = query.where(
            or_(
                VendorApplication.business_name.icontains(search, autoescape=True),
                details["subject"].astext.icontains(search, autoescape=True),
                details["recipient"].astext.icontains(search, autoescape=True),
            )
        )

    try:
        total = session.scalar(query.with_only_columns(func.count(), maintain_column_froms=True))
        rows = session.execute(
            query.order_by(VendorEvent.occurred_at.desc(), VendorEvent.id.desc())
            .options(
                load_only(
                    VendorApplication.business_name,
                    VendorApplication.contact_name,
                    VendorApplication.event_year,
                )
            )
            .limit(limit)
            .offset(offset)
        )
        items = [
            SentEmail(
                id=event.id,
                vendor_id=event.vendor_id,
                vendor_name=vendor.business_name or "Vendor",
                event_year=sent_year,
                occurred_at=event.occurred_at,
                category=sent_category,
                details=EmailSnapshot.model_validate(_event_read(event, vendor).details),
            )
            for event, vendor, sent_year, sent_category in rows
        ]
        return SentEmailPage(items=items, total=total or 0, limit=limit, offset=offset)
    except SQLAlchemyError:
        raise HTTPException(503, "Database unavailable") from None

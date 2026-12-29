from datetime import UTC, datetime, time, timedelta
from decimal import Decimal
from typing import Annotated, Any, Literal
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import (
    AfterValidator,
    BaseModel,
    ConfigDict,
    Field,
    StringConstraints,
    model_validator,
)
from sqlalchemy import Date, case, cast, delete, func, or_, select
from sqlalchemy.exc import OperationalError
from sqlalchemy.orm import Session

from app.core.reporting import MAX_REPORTING_DAYS, REPORTING_ZONE
from app.core.security import require_staff_access
from app.db.session import get_session
from app.modules.mny.booking import uses_footprint
from app.modules.mny.booking_access_models import BookingInvitation
from app.modules.mny.booking_models import BookingAllocation
from app.modules.mny.booth_payment import PaymentStatus, payment_status
from app.modules.mny.categories import VENDOR_CATEGORIES, validate_category
from app.modules.mny.legacy import LegacyVendorFacts, requested_spot_count
from app.modules.mny.models import VendorApplication
from app.modules.mny.outreach_job_models import VendorEvent
from app.modules.mny.spot_inventory import Spot, VendorSpot
from app.modules.mny.stage import VendorStage, historical_spot_assumption, vendor_stage
from app.modules.mny.vendor_events import add_vendor_event

router = APIRouter(
    prefix="/mny/vendors", tags=["mny"], dependencies=[Depends(require_staff_access)]
)
DbSession = Annotated[Session, Depends(get_session)]
EventYear = Annotated[int, Query(ge=2000, le=9999)]


def _assignment_labels(
    session: Session, year: int, vendor_ids: list[UUID] | None = None
) -> dict[UUID, list[str]]:
    query = (
        select(VendorSpot.vendor_id, Spot.label, Spot.id)
        .join(Spot, (Spot.event_year == VendorSpot.event_year) & (Spot.id == VendorSpot.spot_id))
        .where(VendorSpot.event_year == year)
        .order_by(func.length(Spot.label), Spot.label, Spot.id)
    )
    if vendor_ids is not None:
        if not vendor_ids:
            return {}
        query = query.where(VendorSpot.vendor_id.in_(vendor_ids))
    labels: dict[UUID, list[str]] = {}
    for vendor_id, label, spot_id in session.execute(query):
        labels.setdefault(vendor_id, []).append((label or "").strip() or spot_id)
    return labels


def _merge_labels(legacy: list[str] | None, current: list[str] | None) -> list[str] | None:
    if not current:
        return legacy
    labels = {label.casefold(): label for label in legacy or []}
    labels.update((label.casefold(), label) for label in current)
    return list(labels.values())


class VendorSummary(BaseModel):
    id: UUID
    event_year: int
    source: Literal["form_csv", "legacy_vendor"]
    business_name: str | None
    category: str | None
    submitted_at: datetime | None
    follower_count: int | None
    contact_name: str | None
    requested_spot_count: int | None
    assigned_spot_labels: list[str] | None
    booth_payment_status: PaymentStatus | None
    paid_before_deadline: bool | None
    stage: VendorStage

    @classmethod
    def from_record(
        cls, record: VendorApplication, stage: VendorStage, labels: list[str] | None = None
    ) -> "VendorSummary":
        facts = LegacyVendorFacts.from_snapshot(
            record.responses.get("legacy_vendor"), record.responses.get("linked_spots")
        )
        return cls(
            id=record.id,
            event_year=record.event_year,
            source=record.source,
            business_name=record.business_name,
            category=record.category,
            submitted_at=record.submitted_at,
            follower_count=record.follower_count,
            contact_name=record.contact_name,
            requested_spot_count=requested_spot_count(record.responses, facts.requested_spot_count),
            assigned_spot_labels=_merge_labels(facts.assigned_spot_labels, labels),
            booth_payment_status=payment_status(record) if uses_footprint(record) else None,
            paid_before_deadline=facts.paid_before_deadline,
            stage=stage,
        )


class VendorDetail(VendorSummary):
    email: str | None
    phone: str | None
    follower_response: str | None
    responses: dict[str, Any]
    previous_id: UUID | None
    next_id: UUID | None
    assumed_paid_in_full: bool
    approval_email_sent: bool


ProfileText = Annotated[str, StringConstraints(strip_whitespace=True, max_length=500)]
VendorCount = Annotated[int, Field(strict=True, ge=0, le=2147483647)]
VendorCategory = Annotated[ProfileText | None, AfterValidator(validate_category)]
BULK_PROFILE_FIELDS = ("business_name", "contact_name", "follower_count", "requested_spot_count")


class VendorPatch(BaseModel):
    model_config = ConfigDict(extra="forbid")

    business_name: ProfileText | None = None
    category: VendorCategory = None
    expected_category: str | None = None
    contact_name: ProfileText | None = None
    email: ProfileText | None = None
    phone: ProfileText | None = None
    requested_space: ProfileText | None = None
    website: ProfileText | None = None
    instagram: ProfileText | None = None
    facebook: ProfileText | None = None
    follower_count: VendorCount | None = None
    mailing_address: ProfileText | None = None
    payment_subtotal_cents: VendorCount | None = None
    payment_discount_cents: VendorCount | None = None
    payment_paid_cents: VendorCount | None = None
    staff_note: (
        Annotated[str, StringConstraints(strip_whitespace=True, max_length=10000)] | None
    ) = None


class VendorDecision(BaseModel):
    model_config = ConfigDict(extra="forbid")

    status: Literal["accepted", "declined", "hold"]
    expected_stage: VendorStage | None = None


class TestVendorReset(BaseModel):
    model_config = ConfigDict(extra="forbid")
    stage: Literal["applied", "accepted", "hold", "declined"]


class VendorBulkEditItem(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: UUID
    expected_stage: VendorStage
    expected_category: str | None
    stage: Literal["applied", "accepted", "declined", "hold"] | None = None
    category: VendorCategory = None
    business_name: ProfileText | None = None
    expected_business_name: str | None = None
    contact_name: ProfileText | None = None
    expected_contact_name: str | None = None
    follower_count: VendorCount | None = None
    expected_follower_count: VendorCount | None = None
    requested_spot_count: VendorCount | None = None
    expected_requested_spot_count: VendorCount | None = None

    @model_validator(mode="after")
    def validate_changes(self):
        if not self.model_fields_set.intersection({"stage", "category", *BULK_PROFILE_FIELDS}):
            raise ValueError("At least one change is required")
        if "stage" in self.model_fields_set and self.stage is None:
            raise ValueError("Stage cannot be null")
        for field in BULK_PROFILE_FIELDS:
            if (field in self.model_fields_set) != (f"expected_{field}" in self.model_fields_set):
                raise ValueError(f"{field} and expected_{field} must be supplied together")
        return self


class VendorBulkEdit(BaseModel):
    model_config = ConfigDict(extra="forbid")

    items: list[VendorBulkEditItem] = Field(min_length=1, max_length=100)

    @model_validator(mode="after")
    def unique_ids(self):
        if len({item.id for item in self.items}) != len(self.items):
            raise ValueError("Duplicate vendor IDs")
        return self


class VendorCommentCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    body: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=10000)]


class VendorComment(VendorCommentCreate):
    id: UUID
    created_at: datetime


class VendorList(BaseModel):
    items: list[VendorSummary]
    limit: int
    offset: int
    total: int


class VendorStatistics(BaseModel):
    total_vendors: int
    previous_vendors_as_of: int
    total_paid: float | None
    requested_spots: int | None
    assigned_spots: int | None


class VendorActivity(BaseModel):
    current: list[int]
    previous: list[int]


@router.get("")
def list_vendors(
    session: DbSession,
    event_year: EventYear,
    limit: Annotated[int, Query(ge=1, le=100)] = 50,
    offset: Annotated[int, Query(ge=0, le=2147483647)] = 0,
    q: Annotated[str, Query(max_length=200)] = "",
    stage: VendorStage | None = None,
    status: Literal["applied", "hold", "accepted", "paid", "spot_selected", "declined"]
    | None = None,
    sort: Literal["name", "received", "contact", "category", "stage"] = "name",
    direction: Literal["asc", "desc"] = "asc",
    ids: Annotated[list[UUID] | None, Query(max_length=100)] = None,
) -> VendorList:
    stage_value = vendor_stage()
    matching = select(VendorApplication, stage_value).where(
        VendorApplication.event_year == event_year
    )
    if ids is not None:
        matching = matching.where(VendorApplication.id.in_(ids))
    if stage is not None:
        matching = matching.where(stage_value == stage.value)
    milestone = status in ("accepted", "paid", "spot_selected")
    if status:
        matching = matching.where(stage_value == ("accepted" if milestone else status))
    if term := q.strip():
        matching = matching.where(
            or_(
                VendorApplication.business_name.icontains(term, autoescape=True),
                VendorApplication.contact_name.icontains(term, autoescape=True),
                VendorApplication.category.icontains(term, autoescape=True),
            )
        )
    order_column = {
        "name": VendorApplication.business_name,
        "received": VendorApplication.submitted_at,
        "contact": func.lower(func.nullif(func.btrim(VendorApplication.contact_name), "")),
        "category": func.lower(func.nullif(func.btrim(VendorApplication.category), "")),
        "stage": case(
            {
                value.value: index
                for index, value in enumerate(VendorStage)
                if value != VendorStage.UNKNOWN
            },
            value=stage_value,
        ),
    }[sort]
    order = order_column.asc() if direction == "asc" else order_column.desc()
    try:
        ordered = matching.order_by(order.nulls_last(), VendorApplication.id)
        if milestone:
            # Use the same payment and imported spot rules as the displayed summaries.
            candidates = session.execute(ordered).all()
            labels = _assignment_labels(
                session, event_year, [record.id for record, _ in candidates]
            )
            items = []
            for record, value in candidates:
                item = VendorSummary.from_record(record, VendorStage(value), labels.get(record.id))
                current = "accepted"
                if item.assigned_spot_labels:
                    current = "spot_selected"
                elif item.booth_payment_status == "paid":
                    current = "paid"
                if current == status:
                    items.append(item)
            return VendorList(
                items=items[offset : offset + limit], total=len(items), limit=limit, offset=offset
            )
        total = session.scalar(select(func.count()).select_from(matching.subquery()))
        records = session.execute(ordered.limit(limit).offset(offset)).all()
        labels = _assignment_labels(session, event_year, [record.id for record, _ in records])
    except OperationalError:
        raise HTTPException(503, "Database unavailable") from None
    return VendorList(
        items=[
            VendorSummary.from_record(record, VendorStage(value), labels.get(record.id))
            for record, value in records
        ],
        limit=limit,
        offset=offset,
        total=total or 0,
    )


@router.get("/categories")
def vendor_categories() -> list[str]:
    return sorted(VENDOR_CATEGORIES, key=VENDOR_CATEGORIES.__getitem__)


@router.post("/bulk-edit")
def bulk_edit_vendors(
    payload: VendorBulkEdit, request: Request, session: DbSession, event_year: EventYear
) -> dict[str, int]:
    try:
        with session.begin():
            ids = [item.id for item in payload.items]
            records = session.scalars(
                select(VendorApplication)
                .where(VendorApplication.event_year == event_year, VendorApplication.id.in_(ids))
                .order_by(VendorApplication.id)
                .with_for_update()
            ).all()
            if len(records) != len(ids):
                raise HTTPException(404, "A selected vendor was not found in this event year")
            by_id = {record.id: record for record in records}
            stages = dict(
                session.execute(
                    select(VendorApplication.id, vendor_stage()).where(
                        VendorApplication.id.in_(ids)
                    )
                ).all()
            )
            for item in payload.items:
                record = by_id[item.id]
                if (
                    stages[item.id] != item.expected_stage.value
                    or record.category != item.expected_category
                ):
                    raise HTTPException(
                        409, "A selected vendor changed. Refresh the list and try again."
                    )
                current = VendorSummary.from_record(record, VendorStage(stages[item.id]))
                for field in BULK_PROFILE_FIELDS:
                    if field in item.model_fields_set and getattr(current, field) != getattr(
                        item, f"expected_{field}"
                    ):
                        raise HTTPException(
                            409, "A selected vendor changed. Refresh the list and try again."
                        )
            for item in payload.items:
                record = by_id[item.id]
                if "category" in item.model_fields_set:
                    record.category = item.category or None
                for field in ("business_name", "contact_name", "follower_count"):
                    if field in item.model_fields_set:
                        value = getattr(item, field)
                        setattr(record, field, value if value != "" else None)
                if "requested_spot_count" in item.model_fields_set:
                    staff = record.responses.get("staff_details")
                    record.responses = {
                        **record.responses,
                        "staff_details": {
                            **(staff if isinstance(staff, dict) else {}),
                            "requested_spot_count": item.requested_spot_count,
                        },
                    }
                if item.stage is not None and item.stage != stages[item.id]:
                    add_vendor_event(
                        session,
                        record,
                        "stage_changed",
                        actor_id=request.state.user_id,
                        details={"before": stages[item.id], "after": item.stage},
                    )
                    record.responses = {
                        **record.responses,
                        "decision": {
                            "status": item.stage,
                            "created_at": datetime.now(UTC).isoformat(),
                        },
                    }
        return {"updated": len(records)}
    except OperationalError:
        raise HTTPException(503, "Database unavailable") from None


@router.get("/statistics")
def get_statistics(session: DbSession, event_year: EventYear) -> VendorStatistics:
    try:
        rows = session.execute(
            select(VendorApplication.id, VendorApplication.responses, vendor_stage()).where(
                VendorApplication.event_year == event_year
            )
        )
        total_vendors = 0
        total_paid: Decimal | None = None
        requested_spots: int | None = None
        assigned_spots: int | None = None
        labels = _assignment_labels(session, event_year)
        for vendor_id, responses, stage in rows:
            total_vendors += 1
            facts = LegacyVendorFacts.from_snapshot(
                responses.get("legacy_vendor"), responses.get("linked_spots")
            )
            staff = responses.get("staff_details")
            paid_cents = staff.get("payment_paid_cents") if isinstance(staff, dict) else None
            paid_amount = (
                Decimal(paid_cents) / 100 if type(paid_cents) is int else facts.amount_paid
            )
            if paid_amount is not None:
                total_paid = (total_paid or Decimal(0)) + paid_amount
            requested = requested_spot_count(responses, facts.requested_count)
            if stage == VendorStage.ACCEPTED and requested is not None:
                requested_spots = (requested_spots or 0) + requested
            assigned = _merge_labels(facts.assigned_spot_labels, labels.get(vendor_id))
            if assigned is not None:
                assigned_spots = (assigned_spots or 0) + len(assigned)
        today = datetime.now(REPORTING_ZONE).date()
        try:
            previous_date = today.replace(year=today.year - 1)
        except ValueError:
            previous_date = today.replace(year=today.year - 1, day=28)
        cutoff = datetime.combine(
            previous_date + timedelta(days=1), time.min, tzinfo=REPORTING_ZONE
        )
        previous_vendors_as_of = (
            session.scalar(
                select(func.count())
                .select_from(VendorApplication)
                .where(
                    VendorApplication.event_year == event_year - 1,
                    VendorApplication.submitted_at < cutoff,
                )
            )
            or 0
        )
    except OperationalError:
        raise HTTPException(503, "Database unavailable") from None
    return VendorStatistics(
        total_vendors=total_vendors,
        previous_vendors_as_of=previous_vendors_as_of,
        total_paid=float(total_paid) if total_paid is not None else None,
        requested_spots=requested_spots,
        assigned_spots=assigned_spots,
    )


@router.get("/activity")
def get_vendor_activity(
    session: DbSession,
    event_year: EventYear,
    days: Annotated[int, Query(ge=1, le=MAX_REPORTING_DAYS)] = 30,
    comparison: Literal["period", "year"] = "period",
) -> VendorActivity:
    today = datetime.now(REPORTING_ZONE).date()
    current_start = today - timedelta(days=days - 1)
    if comparison == "year":
        try:
            previous_end = today.replace(year=today.year - 1)
        except ValueError:
            previous_end = today.replace(year=today.year - 1, day=28)
    else:
        previous_end = current_start - timedelta(days=1)
    previous_start = previous_end - timedelta(days=days - 1)
    earliest = min(current_start, previous_start)
    start = datetime.combine(earliest, time.min, tzinfo=REPORTING_ZONE)
    end = datetime.combine(today + timedelta(days=1), time.min, tzinfo=REPORTING_ZONE)
    local_date = cast(func.timezone(REPORTING_ZONE.key, VendorApplication.submitted_at), Date)
    try:
        rows = session.execute(
            select(VendorApplication.event_year, local_date, func.count())
            .where(
                VendorApplication.event_year.in_((event_year, event_year - 1)),
                VendorApplication.submitted_at >= start,
                VendorApplication.submitted_at < end,
            )
            .group_by(VendorApplication.event_year, local_date)
        )
        current = [0] * days
        previous = [0] * days
        for row_year, submitted_date, count in rows:
            previous_year = event_year - 1 if comparison == "year" else event_year
            if row_year == previous_year and previous_start <= submitted_date <= previous_end:
                previous[(submitted_date - previous_start).days] = count
            elif row_year == event_year and current_start <= submitted_date <= today:
                current[(submitted_date - current_start).days] = count
    except OperationalError:
        raise HTTPException(503, "Database unavailable") from None
    return VendorActivity(current=current, previous=previous)


def vendor_record(
    vendor_id: UUID, session: Session, event_year: int, *, lock: bool = False
) -> VendorApplication:
    query = select(VendorApplication).where(
        VendorApplication.id == vendor_id, VendorApplication.event_year == event_year
    )
    record = session.scalar(query.with_for_update() if lock else query)
    if record is None:
        raise HTTPException(404)
    return record


def _approval_in_responses(responses: dict[str, Any]) -> bool:
    legacy = responses.get("legacy_vendor")
    if isinstance(legacy, dict):
        sent_at = legacy.get("acceptance_email_sent_at")
        if legacy.get("acceptance_email_sent") is True or (
            isinstance(sent_at, str) and sent_at.strip()
        ):
            return True
    sends = responses.get("individual_email_sends")
    return isinstance(sends, dict) and any(
        isinstance(send, dict)
        and send.get("purpose") == "approval"
        and send.get("status") == "sent"
        for send in sends.values()
    )


def vendor_detail(record: VendorApplication, session: Session) -> VendorDetail:
    order = (VendorApplication.business_name, VendorApplication.id)
    neighbors = (
        select(
            VendorApplication.id,
            func.lag(VendorApplication.id).over(order_by=order).label("previous_id"),
            func.lead(VendorApplication.id).over(order_by=order).label("next_id"),
        )
        .where(VendorApplication.event_year == record.event_year)
        .subquery()
    )
    approval_event = (
        select(VendorEvent.id)
        .where(
            VendorEvent.vendor_id == record.id,
            VendorEvent.event_year == record.event_year,
            VendorEvent.kind == "email_sent",
            VendorEvent.details["purpose"].astext == "approval",
            VendorEvent.details["archived_at"].astext.is_(None),
        )
        .exists()
    )
    previous_id, next_id, stage, assumed_paid, approval_sent = session.execute(
        select(
            neighbors.c.previous_id,
            neighbors.c.next_id,
            vendor_stage(),
            historical_spot_assumption(),
            approval_event,
        )
        .select_from(neighbors)
        .join(VendorApplication, VendorApplication.id == neighbors.c.id)
        .where(neighbors.c.id == record.id)
    ).one()
    labels = _assignment_labels(session, record.event_year, [record.id])
    summary = VendorSummary.from_record(
        record, VendorStage(stage), labels.get(record.id)
    ).model_dump()
    return VendorDetail(
        **summary,
        email=record.email,
        phone=record.phone,
        follower_response=record.follower_response,
        responses=record.responses,
        previous_id=previous_id,
        next_id=next_id,
        assumed_paid_in_full=bool(assumed_paid),
        approval_email_sent=approval_sent or _approval_in_responses(record.responses),
    )


@router.get("/{vendor_id}")
def get_vendor(vendor_id: UUID, session: DbSession, event_year: EventYear) -> VendorDetail:
    try:
        return vendor_detail(vendor_record(vendor_id, session, event_year), session)
    except OperationalError:
        raise HTTPException(503, "Database unavailable") from None


@router.patch("/{vendor_id}")
def update_vendor(
    vendor_id: UUID,
    payload: VendorPatch,
    request: Request,
    session: DbSession,
    event_year: EventYear,
) -> VendorDetail:
    try:
        with session.begin():
            record = vendor_record(vendor_id, session, event_year, lock=True)
            changes = payload.model_dump(exclude_unset=True)
            if "expected_category" in changes:
                if record.category != changes.pop("expected_category"):
                    raise HTTPException(
                        409, "Vendor type changed. Refresh the vendor and try again."
                    )
            for field in ("business_name", "category", "contact_name", "email", "phone"):
                if field in changes:
                    setattr(record, field, changes.pop(field) or None)
            if "follower_count" in changes:
                record.follower_count = changes.pop("follower_count")
            if changes:
                staff_details = record.responses.get("staff_details", {})
                previous_paid = (
                    staff_details.get("payment_paid_cents")
                    if isinstance(staff_details, dict)
                    else None
                )
                if (
                    "payment_paid_cents" in changes
                    and changes["payment_paid_cents"] != previous_paid
                ):
                    add_vendor_event(
                        session,
                        record,
                        "payment_changed",
                        actor_id=request.state.user_id,
                        details={
                            "before_cents": previous_paid,
                            "after_cents": changes["payment_paid_cents"],
                        },
                    )
                record.responses = {
                    **record.responses,
                    "staff_details": {
                        **(staff_details if isinstance(staff_details, dict) else {}),
                        **changes,
                    },
                }
            session.flush()
            return vendor_detail(record, session)
    except OperationalError:
        raise HTTPException(503, "Database unavailable") from None


@router.post("/{vendor_id}/test-reset")
def reset_test_vendor(
    vendor_id: UUID, payload: TestVendorReset, request: Request, session: DbSession
) -> VendorDetail:
    with session.begin():
        record = vendor_record(vendor_id, session, 9999, lock=True)
        if record.responses.get("test_fixture") is not True:
            raise HTTPException(404, "Test vendor not found")
        allocation = session.scalar(
            select(BookingAllocation.spot_id).where(
                BookingAllocation.event_year == 9999,
                BookingAllocation.vendor_id == vendor_id,
            )
        )
        if allocation is not None:
            raise HTTPException(409, "Clear existing spot assignments before resetting")
        assigned = session.scalar(
            select(VendorSpot.spot_id).where(
                VendorSpot.event_year == 9999, VendorSpot.vendor_id == vendor_id
            )
        )
        if assigned is not None:
            raise HTTPException(409, "Clear existing spot assignments before resetting")
        session.execute(delete(BookingInvitation).where(BookingInvitation.vendor_id == vendor_id))
        record.authorized_depth_ft = None
        record.authorized_spots = 0
        record.spots_authorized_at = None
        record.spots_authorized_by = None
        session.execute(delete(VendorEvent).where(VendorEvent.vendor_id == vendor_id))
        responses = dict(record.responses)
        responses.pop("individual_email_sends", None)
        responses.pop("comments", None)
        staff_details = dict(responses.get("staff_details") or {})
        for field in (
            "payment_paid_cents",
            "payment_subtotal_cents",
            "payment_discount_cents",
            "assumed_paid_in_full",
        ):
            staff_details.pop(field, None)
        responses["staff_details"] = staff_details
        responses["decision"] = {
            "status": payload.stage,
            "created_at": datetime.now(UTC).isoformat(),
        }
        record.responses = responses
        record.submitted_at = None
        add_vendor_event(
            session,
            record,
            "stage_changed",
            actor_id=request.state.user_id,
            details={"after": payload.stage, "reset": True},
        )
        session.flush()
        return vendor_detail(record, session)


@router.post("/{vendor_id}/decision")
def decide_vendor(
    vendor_id: UUID,
    payload: VendorDecision,
    request: Request,
    session: DbSession,
    event_year: EventYear,
) -> VendorDetail:
    try:
        with session.begin():
            record = vendor_record(vendor_id, session, event_year, lock=True)
            current = session.scalar(
                select(vendor_stage()).where(VendorApplication.id == record.id)
            )
            decision = record.responses.get("decision")
            if isinstance(decision, dict) and decision.get("status") == payload.status:
                return vendor_detail(record, session)
            if payload.expected_stage is not None and current != payload.expected_stage.value:
                raise HTTPException(
                    409, "Application status changed. Refresh the vendor and try again."
                )
            if payload.expected_stage is None and current != VendorStage.APPLIED.value:
                raise HTTPException(409, "This application is no longer awaiting a decision")
            record.responses = {
                **record.responses,
                "decision": {"status": payload.status, "created_at": datetime.now(UTC).isoformat()},
            }
            if current != payload.status:
                add_vendor_event(
                    session,
                    record,
                    "stage_changed",
                    actor_id=request.state.user_id,
                    details={"before": current, "after": payload.status},
                )
            session.flush()
            return vendor_detail(record, session)
    except OperationalError:
        raise HTTPException(503, "Database unavailable") from None


@router.post("/{vendor_id}/comments", status_code=201)
def add_vendor_comment(
    vendor_id: UUID, payload: VendorCommentCreate, session: DbSession, event_year: EventYear
) -> VendorComment:
    comment = VendorComment(id=uuid4(), body=payload.body, created_at=datetime.now(UTC))
    try:
        with session.begin():
            record = vendor_record(vendor_id, session, event_year, lock=True)
            record.responses = {
                **record.responses,
                "comments": [
                    *record.responses.get("comments", []),
                    comment.model_dump(mode="json"),
                ],
            }
    except OperationalError:
        raise HTTPException(503, "Database unavailable") from None
    return comment

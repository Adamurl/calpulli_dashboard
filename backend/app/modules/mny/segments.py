"""Staff-managed vendor lists. Automatic groups are evaluated on each read."""

from collections import Counter, defaultdict
from datetime import datetime
from typing import Annotated, Literal, get_args
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, ConfigDict, Field, StrictBool, StringConstraints
from sqlalchemy import and_, delete, func, or_, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.exc import IntegrityError, SQLAlchemyError
from sqlalchemy.orm import Session

from app.core.email_address import valid_recipient
from app.core.security import require_staff_access
from app.db.session import get_session
from app.modules.mny.booking import spot_neighbors
from app.modules.mny.booking_models import BookingAllocation
from app.modules.mny.booth_payment import paid_pair, payment_status, recorded_cents
from app.modules.mny.categories import imported_category
from app.modules.mny.legacy import LegacyVendorFacts
from app.modules.mny.models import VendorApplication
from app.modules.mny.outreach import candidates, normalized_email, read_records
from app.modules.mny.outreach_job_models import OutreachDelivery
from app.modules.mny.segment_models import SegmentSelection, VendorSegment
from app.modules.mny.spot_inventory import Spot, VendorSpot
from app.modules.mny.stage import VendorStage, vendor_stage

router = APIRouter(
    prefix="/mny/outreach", tags=["mny"], dependencies=[Depends(require_staff_access)]
)
Group = Literal["paid", "unpaid", "review"]
Audience = Literal["current", "invitation"]
SegmentId = Annotated[str, StringConstraints(pattern=r"^[a-z0-9-]{1,64}$")]
AUTOMATIC = get_args(Group) + ("apply",)
INVITATION_PREFIX = "invite-"
REVIEWED_INVITATION_PREFIX = "invite-reviewed-"
Database = Annotated[Session, Depends(get_session)]


class Member(BaseModel):
    id: UUID
    group: Group
    alerts: list[str]


class Contact(BaseModel):
    id: UUID
    name: str
    email: str
    year: Literal[2026, 2027]
    phone: str | None


class Segment(BaseModel):
    id: str
    name: str
    created_at: datetime
    automatic: bool
    member_ids: list[UUID]
    excluded_ids: list[UUID]


class Directory(BaseModel):
    contacts: list[Contact]
    segments: list[Segment]


class NewSegment(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: Annotated[
        str,
        StringConstraints(
            strip_whitespace=True, min_length=1, max_length=100, pattern=r"^[^\x00-\x1f\x7f]+$"
        ),
    ]
    member_ids: list[UUID] = Field(max_length=10000)


class Membership(BaseModel):
    model_config = ConfigDict(extra="forbid")
    included: StrictBool


class MembershipBatch(Membership):
    member_ids: list[UUID] = Field(min_length=1, max_length=10000)


def business_key(record: VendorApplication) -> str:
    return " ".join((record.business_name or "").casefold().split())


def build_segments(
    records: list[tuple[VendorApplication, str]],
    labels: dict[UUID, list[str]],
    available: dict[str, bool],
    *,
    clearance: dict[str, bool] | None = None,
    neighbors: dict[str, str] | None = None,
) -> list[Member]:
    def contiguous(numbers: list[str]) -> bool:
        return sum((neighbors or {}).get(n) not in numbers for n in numbers) == 1

    records = [(v, s) for v, s in records if v.responses.get("test_fixture") is not True]
    emails = Counter((v.event_year, normalized_email(v)) for v, _ in records)
    names = Counter((v.event_year, business_key(v)) for v, _ in records if business_key(v))
    past: dict[str, VendorApplication] = {}
    conflicting_assignments = set()
    for vendor, stage in records:
        if vendor.event_year == 2026 and stage == VendorStage.ACCEPTED:
            recorded = LegacyVendorFacts.from_snapshot(vendor.responses.get("legacy_vendor"), None)
            linked = LegacyVendorFacts.from_snapshot({}, vendor.responses.get("linked_spots"))
            sources = [
                labels.get(vendor.id, []),
                recorded.assigned_spot_labels or [],
                linked.assigned_spot_labels or [],
            ]
            if len({frozenset(source) for source in sources if source}) > 1:
                conflicting_assignments.add(vendor.id)
            labels[vendor.id] = list(dict.fromkeys(n for source in sources for n in source))
            if labels[vendor.id] and imported_category(vendor.category)[0] != "FOOD":
                past[normalized_email(vendor)] = vendor

    claimed = Counter(label for vendor in past.values() for label in labels[vendor.id])
    members = []
    for vendor, stage in records:
        email = normalized_email(vendor)
        name = business_key(vendor)
        year = vendor.event_year
        if year != 2027:
            continue
        category, hold = imported_category(vendor.category)
        if category == "FOOD" or hold:
            continue
        payment_without_acceptance = (
            recorded_cents(vendor) or 0
        ) > 0 and stage != VendorStage.ACCEPTED
        if stage != VendorStage.ACCEPTED and not payment_without_acceptance:
            continue
        status = payment_status(vendor)
        alerts = []
        historical = past.get(email)
        if (name and names[2026, name] and not historical) or (
            historical and business_key(historical) != name
        ):
            if status == "unpaid":
                historical = None
            else:
                alerts.append("Check the cross-year match. The business name or email changed.")
        previous = labels.get(historical.id, []) if historical else []
        assigned = labels.get(vendor.id, [])
        if historical and historical.id in conflicting_assignments:
            alerts.append("The 2026 spot records disagree. Verify the previous assignment.")
        if payment_without_acceptance:
            alerts.append("Payment recorded without acceptance. Check the application decision.")
        if not category:
            alerts.append("Verify the vendor category before outreach.")
        if not valid_recipient(email):
            alerts.append("Check the contact email.")
        if emails[year, email] > 1 or emails[2026, email] > 1 or (name and names[year, name] > 1):
            alerts.append("Multiple records share a business name or email. Check for duplicates.")
        group: Group = "review"
        count = vendor.authorized_spots or 0
        depth = vendor.authorized_depth_ft or 0
        if status == "partial":
            alerts.append("Partial payment. Resolve the balance before assigning a spot.")
        elif status == "review":
            alerts.append("Verify the payment and invoice total. A blank amount is unknown.")
        elif status == "unpaid":
            group = "unpaid"
            if count or assigned:
                alerts.append("Booth authorization or assignment exists without full payment.")
        else:
            group = "paid"
            if paid_pair(vendor):
                if count not in (0, 2) or depth not in (0, 10):
                    alerts.append("The $950 purchase requires two front spots and 10 ft depth.")
                count, depth = 2, 10
            if count not in (1, 2, 3) or depth not in (10, 20):
                alerts.append("Verify paid frontage and depth in the vendor record.")
            if assigned and len(assigned) != count:
                alerts.append("Finish or correct the assignment before confirming it.")
            elif assigned and (
                not contiguous(assigned)
                or any(n not in (clearance or {}) for n in assigned)
                or (depth == 20 and not all(clearance[n] for n in assigned))
            ):
                alerts.append("Check assignment adjacency and rear clearance before confirming.")
        if payment_without_acceptance:
            group = "review"
        if previous and not assigned and not alerts:
            if any(claimed[label] > 1 for label in previous):
                alerts.append("Last year’s spot was shared. Check all returning vendors first.")
            if count and count != len(previous):
                alerts.append("Frontage changed. Check adjacent space before promising a location.")
            if any(label not in available for label in previous):
                alerts.append("Last year’s spot is missing, held or unavailable. Review placement.")
            elif neighbors is not None and not contiguous(previous):
                alerts.append("Previous numbers cross a gap. Check the row before assigning.")
            elif depth == 20 and any(not available[label] for label in previous):
                alerts.append("Last year’s location cannot extend back. Review relocation.")
        members.append(Member(id=vendor.id, group=group, alerts=alerts))
    return members


def placement_review(
    session: Session,
) -> tuple[list[tuple[VendorApplication, str]], dict[UUID, list[str]], list[Member]]:
    records = [
        (vendor, stage)
        for vendor, stage in session.execute(
            select(VendorApplication, vendor_stage())
            .where(VendorApplication.event_year.in_((2026, 2027)))
            .order_by(VendorApplication.business_name, VendorApplication.id)
        )
    ]
    labels = defaultdict(list)
    available = {}
    clearance = {}
    numbers = {}
    neighbors = spot_neighbors(session, 2027)
    for spot, owner, allocation in session.execute(
        select(Spot, VendorSpot.vendor_id, BookingAllocation.vendor_id)
        .outerjoin(
            VendorSpot,
            and_(Spot.event_year == VendorSpot.event_year, Spot.id == VendorSpot.spot_id),
        )
        .outerjoin(
            BookingAllocation,
            and_(
                Spot.event_year == BookingAllocation.event_year,
                Spot.id == BookingAllocation.spot_id,
                or_(
                    BookingAllocation.state == "confirmed",
                    BookingAllocation.expires_at > func.clock_timestamp(),
                ),
            ),
        )
        .where(Spot.event_year.in_((2026, 2027)))
        .order_by(func.length(Spot.label), Spot.label, Spot.id)
    ):
        label = (spot.label or "").strip() or spot.id
        if spot.event_year == 2027 and spot.label and label.isascii() and label.isdecimal():
            numbers[spot.id] = label
            clearance[label] = spot.rear_extension_allowed
        if owner:
            labels[owner].append(label)
        elif spot.event_year == 2027 and not allocation and spot.status.lower() == "free":
            available[label] = spot.rear_extension_allowed
    members = build_segments(
        records,
        labels,
        available,
        clearance=clearance,
        neighbors={
            numbers[a]: numbers[b] for a, b in neighbors.items() if a in numbers and b in numbers
        },
    )
    return records, labels, members


def delivery_claims(
    session: Session, campaign: str, delivery_id: UUID | None
) -> tuple[set[UUID], set[str]]:
    rows = session.execute(
        select(OutreachDelivery.vendor_id, OutreachDelivery.normalized_email).where(
            OutreachDelivery.event_year == 2027,
            OutreachDelivery.campaign_key == campaign,
            OutreachDelivery.id != delivery_id,
        )
    ).all()
    return {row.vendor_id for row in rows}, {row.normalized_email for row in rows}


def invitation_candidates(
    session: Session, *, segment_id: str | None = None, delivery_id: UUID | None = None
) -> list[VendorApplication]:
    records = [
        v for v in read_records(session, 2027) if v.responses.get("test_fixture") is not True
    ]
    claimed_ids, claimed = delivery_claims(session, "application_invitation", delivery_id)
    prior = [v for v in records if v.event_year == 2026]
    stages = [VendorStage.ACCEPTED]
    if segment_id and segment_id.startswith(REVIEWED_INVITATION_PREFIX):
        # Only a reconciled import can identify the intended record behind a shared inbox.
        selected = set(
            session.scalars(
                select(SegmentSelection.vendor_id).where(SegmentSelection.segment_id == segment_id)
            )
        )
        prior = [v for v in prior if v.id in selected]
        stages.append(VendorStage.UNKNOWN)
    allowed = set(
        session.scalars(
            select(VendorApplication.id).where(
                VendorApplication.event_year == 2026, vendor_stage().in_(stages)
            )
        )
    )
    emails = Counter(normalized_email(v) for v in prior)
    by_email = {normalized_email(v): v for v in prior}
    names = Counter(business_key(v) for v in prior if business_key(v))
    names.update(business_key(v) for v in records if v.event_year == 2027 and business_key(v))
    results = []
    for candidate in candidates(records, 2027):
        vendor = by_email.get(candidate.email)
        if (
            vendor is None
            or vendor.id not in allowed
            or vendor.id in claimed_ids
            or candidate.id in claimed_ids
            or candidate.email in claimed
            or candidate.status != "ready"
        ):
            continue
        category, hold = imported_category(vendor.category)
        if (
            not category
            or category == "FOOD"
            or hold
            or emails[candidate.email] != 1
            or names[business_key(vendor)] > 1
        ):
            continue
        results.append(vendor)
    return results


def _audience(segment_id: str) -> Audience:
    if segment_id == "apply" or segment_id.startswith(INVITATION_PREFIX):
        return "invitation"
    return "current"


def _require_segment(session: Session, segment_id: str, audience: Audience) -> None:
    if _audience(segment_id) != audience or session.get(VendorSegment, segment_id) is None:
        raise HTTPException(404, "Segment not found")


def letter_members(
    session: Session,
    group: Literal["apply", "unpaid", "paid"],
    segment_id: str | None,
    eligible: set[UUID],
) -> set[UUID]:
    """A custom list can narrow the eligible group but never undo its exclusions."""
    if segment_id is not None:
        _require_segment(session, segment_id, _audience(group))
        if segment_id in AUTOMATIC and segment_id != group:
            raise HTTPException(409, "Segment does not match the selected letter")
    excluded = session.scalars(
        select(SegmentSelection.vendor_id).where(SegmentSelection.segment_id == group)
    )
    included = eligible.difference(excluded)
    if segment_id is None or segment_id == group:
        return included
    return included.intersection(
        session.scalars(
            select(SegmentSelection.vendor_id).where(SegmentSelection.segment_id == segment_id)
        )
    )


def _audience_records(
    session: Session, audience: Audience
) -> tuple[list[VendorApplication], dict[str, set[UUID]]]:
    if audience == "invitation":
        invites = invitation_candidates(session)
        return invites, {"apply": {v.id for v in invites}}
    records, _, members = placement_review(session)
    matches: dict[str, set[UUID]] = {key: set() for key in get_args(Group)}
    for member in members:
        matches[member.group].add(member.id)
        if member.alerts:
            matches["review"].add(member.id)
    return [
        v
        for v, _ in records
        if v.event_year == 2027 and v.responses.get("test_fixture") is not True
    ], matches


def _directory(session: Session, audience: Audience) -> Directory:
    records, matches = _audience_records(session, audience)
    selected = defaultdict(set)
    for entry in session.scalars(select(SegmentSelection)):
        selected[entry.segment_id].add(entry.vendor_id)
    if audience == "invitation":
        by_id = {v.id: v for v in records}
        for key in selected:
            if key.startswith(REVIEWED_INVITATION_PREFIX):
                reviewed = invitation_candidates(session, segment_id=key)
                matches[key] = {v.id for v in reviewed}
                by_id.update((v.id, v) for v in reviewed)
        records = list(by_id.values())
    contacts = [
        Contact(
            id=v.id,
            year=v.event_year,
            phone=v.phone,
            name=v.business_name or v.contact_name or v.email or "Unnamed vendor",
            email=normalized_email(v),
        )
        for v in records
    ]
    segments = []
    for segment in session.scalars(select(VendorSegment).order_by(VendorSegment.created_at.desc())):
        if _audience(segment.id) != audience:
            continue
        automatic = segment.id in AUTOMATIC
        choices = selected[segment.id]
        eligible = matches.get(segment.id, set())
        included = eligible - choices if automatic else choices
        if not automatic and audience == "invitation":
            included = choices & matches.get(segment.id, matches["apply"])
        excluded = eligible & choices if automatic else set()
        segments.append(
            Segment(
                id=segment.id,
                name=segment.name,
                created_at=segment.created_at,
                automatic=automatic,
                member_ids=[c.id for c in contacts if c.id in included],
                excluded_ids=[c.id for c in contacts if c.id in excluded],
            )
        )
    segments.sort(key=lambda s: AUTOMATIC.index(s.id) if s.automatic else len(AUTOMATIC))
    return Directory(contacts=contacts, segments=segments)


@router.get("/segments")
def list_segments(session: Database, audience: Audience = "current") -> Directory:
    try:
        return _directory(session, audience)
    except SQLAlchemyError:
        raise HTTPException(503, "Database unavailable") from None


def _validate_vendors(session: Session, ids: set[UUID], audience: Audience) -> None:
    if not ids:
        return
    if audience == "invitation":
        valid = {v.id for v in invitation_candidates(session)}
    else:
        vendors = session.scalars(
            select(VendorApplication).where(
                VendorApplication.id.in_(ids), VendorApplication.event_year == 2027
            )
        )
        valid = {v.id for v in vendors if v.responses.get("test_fixture") is not True}
    if not ids.issubset(valid):
        raise HTTPException(422, "Invalid vendor selection")


@router.post("/segments", status_code=201)
def create_segment(
    body: NewSegment, session: Database, audience: Audience = "current"
) -> dict[str, str]:
    segment_id = (INVITATION_PREFIX if audience == "invitation" else "") + str(uuid4())
    member_ids = set(body.member_ids)
    try:
        _validate_vendors(session, member_ids, audience)
        session.add(VendorSegment(id=segment_id, name=body.name))
        session.flush()
        session.add_all(SegmentSelection(segment_id=segment_id, vendor_id=v) for v in member_ids)
        session.commit()
    except IntegrityError:
        session.rollback()
        raise HTTPException(409, "Segment conflict") from None
    except SQLAlchemyError:
        session.rollback()
        raise HTTPException(503, "Database unavailable") from None
    return {"id": segment_id}


@router.put("/segments/{segment_id}/members/{vendor_id}", status_code=204)
def set_membership(
    segment_id: SegmentId,
    vendor_id: UUID,
    body: Membership,
    session: Database,
    audience: Audience = "current",
) -> Response:
    return set_memberships(
        segment_id,
        MembershipBatch(included=body.included, member_ids=[vendor_id]),
        session,
        audience,
    )


@router.put("/segments/{segment_id}/members", status_code=204)
def set_memberships(
    segment_id: SegmentId, body: MembershipBatch, session: Database, audience: Audience = "current"
) -> Response:
    ids = set(body.member_ids)
    try:
        _require_segment(session, segment_id, audience)
        automatic = segment_id in AUTOMATIC
        if automatic:
            _, matches = _audience_records(session, audience)
            if not ids.issubset(matches[segment_id]):
                raise HTTPException(409, "Vendor no longer matches this segment")
        elif body.included or not segment_id.startswith(REVIEWED_INVITATION_PREFIX):
            _validate_vendors(session, ids, audience)
        if body.included != automatic:
            session.execute(
                insert(SegmentSelection).on_conflict_do_nothing(),
                [{"segment_id": segment_id, "vendor_id": vendor_id} for vendor_id in sorted(ids)],
            )
        else:
            session.execute(
                delete(SegmentSelection).where(
                    SegmentSelection.segment_id == segment_id,
                    SegmentSelection.vendor_id.in_(ids),
                )
            )
        session.commit()
    except IntegrityError:
        session.rollback()
        raise HTTPException(409, "Segment conflict") from None
    except SQLAlchemyError:
        session.rollback()
        raise HTTPException(503, "Database unavailable") from None
    return Response(status_code=204, headers={"Cache-Control": "private, no-store"})

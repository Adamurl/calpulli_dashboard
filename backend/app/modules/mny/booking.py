"""Transactional booth entitlement and allocation operations.

Callers own the transaction and must commit or roll it back after every operation.
"""

from datetime import datetime, timedelta
from uuid import UUID

from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from app.modules.mny.booking_models import BookingAllocation, BookingEntitlement
from app.modules.mny.spot_inventory import Spot, VendorSpot


class BookingError(Exception):
    def __init__(self, code: str):
        self.code = code
        super().__init__(code)


def _now(session: Session):
    return session.scalar(select(func.clock_timestamp()))


def _entitlement(session: Session, event_year: int, vendor_id: UUID) -> BookingEntitlement:
    entitlement = session.scalar(
        select(BookingEntitlement)
        .where(
            BookingEntitlement.event_year == event_year,
            BookingEntitlement.vendor_id == vendor_id,
        )
        .with_for_update()
    )
    if entitlement is None or entitlement.quantity == 0:
        raise BookingError("not_authorized")
    return entitlement


def set_entitlement(
    session: Session, event_year: int, vendor_id: UUID, quantity: int, actor_id: UUID
) -> BookingEntitlement:
    if not 0 <= quantity <= 100:
        raise BookingError("invalid_quantity")
    # Lock the vendor even when no entitlement exists, so simultaneous creations serialize.
    from app.modules.mny.models import VendorApplication

    vendor = session.scalar(
        select(VendorApplication)
        .where(VendorApplication.event_year == event_year, VendorApplication.id == vendor_id)
        .with_for_update()
    )
    if vendor is None:
        raise BookingError("vendor_not_found")
    entitlement = session.scalar(
        select(BookingEntitlement)
        .where(
            BookingEntitlement.event_year == event_year, BookingEntitlement.vendor_id == vendor_id
        )
        .with_for_update()
    )
    confirmed = (
        session.scalar(
            select(func.count())
            .select_from(VendorSpot)
            .where(VendorSpot.event_year == event_year, VendorSpot.vendor_id == vendor_id)
        )
        or 0
    )
    if quantity < confirmed:
        raise BookingError("quantity_below_assignments")
    if entitlement is not None and entitlement.quantity == quantity:
        return entitlement
    now = _now(session)
    previous_quantity = entitlement.quantity if entitlement is not None else None
    if entitlement is None:
        entitlement = BookingEntitlement(
            event_year=event_year,
            vendor_id=vendor_id,
            quantity=quantity,
            paid_at=now,
            updated_by=actor_id,
        )
        session.add(entitlement)
    else:
        entitlement.quantity = quantity
        entitlement.paid_at = now
        entitlement.updated_by = actor_id
        session.execute(
            delete(BookingAllocation).where(
                BookingAllocation.event_year == event_year,
                BookingAllocation.vendor_id == vendor_id,
                BookingAllocation.state == "held",
            )
        )
    from app.modules.mny.vendor_events import add_vendor_event

    add_vendor_event(
        session,
        vendor,
        "booking_entitlement_changed",
        actor_id=actor_id,
        details={"previous_quantity": previous_quantity, "quantity": quantity},
    )
    session.flush()
    return entitlement


def _locked_spots(session: Session, event_year: int, spot_ids: list[str]) -> list[Spot]:
    if not spot_ids or len(spot_ids) > 100 or len(set(spot_ids)) != len(spot_ids):
        raise BookingError("invalid_spots")
    spots = list(
        session.scalars(
            select(Spot)
            .where(Spot.event_year == event_year, Spot.id.in_(spot_ids))
            .order_by(Spot.id)
            .with_for_update()
        )
    )
    if len(spots) != len(spot_ids):
        raise BookingError("spot_unavailable")
    return spots


def hold_spots(
    session: Session,
    event_year: int,
    vendor_id: UUID,
    spot_ids: list[str],
    *,
    deadline: datetime | None = None,
):
    entitlement = _entitlement(session, event_year, vendor_id)
    spots = _locked_spots(session, event_year, spot_ids)
    now = _now(session)
    if deadline is not None and now >= deadline:
        raise BookingError("selection_expired")
    assigned = (
        session.scalar(
            select(func.count())
            .select_from(VendorSpot)
            .where(VendorSpot.event_year == event_year, VendorSpot.vendor_id == vendor_id)
        )
        or 0
    )
    held = (
        session.scalar(
            select(func.count())
            .select_from(BookingAllocation)
            .where(
                BookingAllocation.event_year == event_year,
                BookingAllocation.vendor_id == vendor_id,
                BookingAllocation.state == "held",
                BookingAllocation.expires_at > now,
                BookingAllocation.spot_id.not_in(spot_ids),
            )
        )
        or 0
    )
    if assigned + held + len(spots) > entitlement.quantity:
        raise BookingError("quantity_exceeded")
    existing_assignments = set(
        session.scalars(
            select(VendorSpot.spot_id).where(
                VendorSpot.event_year == event_year, VendorSpot.spot_id.in_(spot_ids)
            )
        )
    )
    allocations = {
        a.spot_id: a
        for a in session.scalars(
            select(BookingAllocation)
            .where(
                BookingAllocation.event_year == event_year, BookingAllocation.spot_id.in_(spot_ids)
            )
            .with_for_update()
        )
    }
    for spot in spots:
        allocation = allocations.get(spot.id)
        if (
            spot.status.lower() != "free"
            or spot.id in existing_assignments
            or (
                allocation
                and (
                    allocation.state == "confirmed"
                    or (allocation.expires_at > now and allocation.vendor_id != vendor_id)
                )
            )
        ):
            raise BookingError("spot_unavailable")
    existing_expirations = [
        a.expires_at
        for a in allocations.values()
        if a.vendor_id == vendor_id and a.state == "held" and a.expires_at > now
    ]
    expires_at = min(existing_expirations, default=now + timedelta(minutes=5))
    if deadline is not None:
        expires_at = min(expires_at, deadline)
    for spot in spots:
        allocation = allocations.get(spot.id)
        if allocation is None:
            session.add(
                BookingAllocation(
                    event_year=event_year,
                    spot_id=spot.id,
                    vendor_id=vendor_id,
                    state="held",
                    expires_at=expires_at,
                )
            )
        else:
            allocation.vendor_id = vendor_id
            allocation.state = "held"
            allocation.expires_at = expires_at
    session.flush()
    return expires_at


def confirm_spots(
    session: Session,
    event_year: int,
    vendor_id: UUID,
    spot_ids: list[str],
    *,
    deadline: datetime | None = None,
) -> None:
    entitlement = _entitlement(session, event_year, vendor_id)
    spots = _locked_spots(session, event_year, spot_ids)
    now = _now(session)
    if deadline is not None and now >= deadline:
        raise BookingError("selection_expired")
    allocations = list(
        session.scalars(
            select(BookingAllocation)
            .where(
                BookingAllocation.event_year == event_year, BookingAllocation.spot_id.in_(spot_ids)
            )
            .with_for_update()
        )
    )
    if len(allocations) != len(spot_ids) or any(
        a.vendor_id != vendor_id or (a.state == "held" and a.expires_at <= now) for a in allocations
    ):
        raise BookingError("hold_expired")
    assignments = list(
        session.scalars(
            select(VendorSpot).where(
                VendorSpot.event_year == event_year, VendorSpot.spot_id.in_(spot_ids)
            )
        )
    )
    new_allocations = [a for a in allocations if a.state == "held"]
    new_ids = {a.spot_id for a in new_allocations}
    if any(s.status.lower() != "free" for s in spots if s.id in new_ids) or any(
        a.spot_id in new_ids or a.vendor_id != vendor_id for a in assignments
    ):
        raise BookingError("spot_unavailable")
    existing_ids = {a.spot_id for a in assignments if a.vendor_id == vendor_id}
    if any(a.spot_id not in existing_ids for a in allocations if a.state == "confirmed"):
        raise BookingError("spot_unavailable")
    count = (
        session.scalar(
            select(func.count())
            .select_from(VendorSpot)
            .where(VendorSpot.event_year == event_year, VendorSpot.vendor_id == vendor_id)
        )
        or 0
    )
    if count + len(new_allocations) > entitlement.quantity:
        raise BookingError("quantity_exceeded")
    for allocation in new_allocations:
        allocation.state = "confirmed"
        allocation.expires_at = None
    session.flush()
    for allocation in new_allocations:
        session.add(
            VendorSpot(event_year=event_year, spot_id=allocation.spot_id, vendor_id=vendor_id)
        )
    session.flush()


def availability(session: Session, event_year: int, vendor_id: UUID) -> list[dict]:
    _entitlement(session, event_year, vendor_id)
    now = _now(session)
    assignment_rows = list(
        session.execute(
            select(VendorSpot.spot_id, VendorSpot.vendor_id).where(
                VendorSpot.event_year == event_year
            )
        )
    )
    assignments = {spot_id for spot_id, _ in assignment_rows}
    own_assignments = {spot_id for spot_id, owner in assignment_rows if owner == vendor_id}
    allocations = {
        a.spot_id: a
        for a in session.scalars(
            select(BookingAllocation).where(BookingAllocation.event_year == event_year)
        )
    }
    result = []
    for spot in session.scalars(
        select(Spot).where(Spot.event_year == event_year).order_by(Spot.label, Spot.id)
    ):
        allocation = allocations.get(spot.id)
        held = allocation and allocation.state == "held" and allocation.expires_at > now
        state = (
            "unavailable"
            if spot.status.lower() != "free"
            or spot.id in assignments
            or (allocation and allocation.state == "confirmed")
            else "held"
            if held
            else "available"
        )
        if spot.id in own_assignments:
            state = "your_reservation"
        elif state == "held" and allocation.vendor_id == vendor_id:
            state = "your_hold"
        result.append(
            {
                "id": spot.id,
                "label": spot.label,
                "state": state,
                "expires_at": allocation.expires_at if state == "your_hold" else None,
            }
        )
    return result

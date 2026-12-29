"""Transactional booth entitlement and allocation operations.

Callers own the transaction and must commit or roll it back after every operation.
"""

import re
from datetime import datetime, timedelta
from math import hypot
from uuid import UUID

from sqlalchemy import delete, func, select, update
from sqlalchemy.orm import Session

from app.modules.mny.booking_access_models import BookingInvitation
from app.modules.mny.booking_models import BookingAllocation
from app.modules.mny.booth_payment import paid_pair, payment_status
from app.modules.mny.categories import imported_category
from app.modules.mny.models import VendorApplication
from app.modules.mny.spot_inventory import Spot, SpotPosition, VendorSpot


class BookingError(Exception):
    def __init__(self, code: str):
        self.code = code
        super().__init__(code)


def _now(session: Session):
    return session.scalar(select(func.clock_timestamp()))


def _authorized_count(session: Session, event_year: int, vendor_id: UUID) -> int:
    count = session.scalar(
        select(VendorApplication.authorized_spots)
        .where(VendorApplication.event_year == event_year, VendorApplication.id == vendor_id)
        .with_for_update()
    )
    if not count:
        raise BookingError("not_authorized")
    return count


def assigned_count(session: Session, event_year: int, vendor_id: UUID) -> int:
    return (
        session.scalar(
            select(func.count())
            .select_from(VendorSpot)
            .where(VendorSpot.event_year == event_year, VendorSpot.vendor_id == vendor_id)
        )
        or 0
    )


def revoke_invitations(session: Session, event_year: int, vendor_id: UUID) -> int:
    result = session.execute(
        update(BookingInvitation)
        .where(
            BookingInvitation.vendor_id == vendor_id,
            BookingInvitation.event_year == event_year,
            BookingInvitation.revoked_at.is_(None),
        )
        .values(revoked_at=func.clock_timestamp())
    )
    return result.rowcount


def uses_footprint(vendor: VendorApplication) -> bool:
    return vendor.event_year == 2027 and imported_category(vendor.category)[0] != "FOOD"


def require_footprint(vendor: VendorApplication, quantity: int, depth: int | None) -> None:
    if not uses_footprint(vendor):
        return
    if payment_status(vendor) != "paid":
        raise BookingError("payment_review_required")
    if quantity not in (1, 2, 3) or depth not in (10, 20):
        raise BookingError("footprint_required")
    if paid_pair(vendor) and (quantity, depth) != (2, 10):
        raise BookingError("paid_frontage_mismatch")


def check_fit(vendor: VendorApplication, spots: list[Spot]) -> None:
    if not uses_footprint(vendor):
        return
    require_footprint(vendor, vendor.authorized_spots, vendor.authorized_depth_ft)
    if any(not re.fullmatch(r"[1-9][0-9]{0,2}", s.label or "") for s in spots):
        raise BookingError("spot_unavailable")
    if vendor.authorized_depth_ft == 20 and any(not s.rear_extension_allowed for s in spots):
        raise BookingError("rear_unavailable")


def set_entitlement(
    session: Session,
    event_year: int,
    vendor_id: UUID,
    quantity: int,
    actor_id: UUID,
    *,
    depth_ft: int | None = None,
) -> None:
    if not 0 <= quantity <= 100:
        raise BookingError("invalid_quantity")
    vendor = session.scalar(
        select(VendorApplication)
        .where(VendorApplication.event_year == event_year, VendorApplication.id == vendor_id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    if vendor is None:
        raise BookingError("vendor_not_found")
    confirmed = assigned_count(session, event_year, vendor_id)
    if quantity < confirmed:
        raise BookingError("quantity_below_assignments")
    if not quantity or not uses_footprint(vendor):
        depth_ft = None
    else:
        require_footprint(vendor, quantity, depth_ft)
    previous_depth = vendor.authorized_depth_ft
    if confirmed and uses_footprint(vendor) and depth_ft == 20:
        assigned = _assigned_ids(session, event_year, vendor_id)
        if any(
            not spot.rear_extension_allowed
            for spot in _locked_spots(session, event_year, sorted(assigned))
        ):
            raise BookingError("rear_unavailable")
    previous_quantity = vendor.authorized_spots if vendor.spots_authorized_at else None
    if previous_quantity == quantity and previous_depth == depth_ft:
        return
    if confirmed or uses_footprint(vendor):
        revoke_invitations(session, event_year, vendor_id)
    vendor.authorized_depth_ft = depth_ft
    vendor.authorized_spots = quantity
    vendor.spots_authorized_at = _now(session)
    vendor.spots_authorized_by = actor_id
    if previous_quantity is not None:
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
        details={
            "previous_quantity": previous_quantity,
            "quantity": quantity,
            "depth_ft": depth_ft,
        },
    )
    session.flush()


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


def spot_neighbors(session: Session, event_year: int) -> dict[str, str]:
    """Link consecutive labels within the same uninterrupted booth row."""
    numbered: dict[tuple[str, int], str | None] = {}
    positions = {}
    for spot_id, label, position in session.execute(
        select(Spot.id, Spot.label, SpotPosition)
        .outerjoin(
            SpotPosition,
            (SpotPosition.event_year == Spot.event_year) & (SpotPosition.spot_id == Spot.id),
        )
        .where(Spot.event_year == event_year)
    ):
        name = (label or spot_id).strip().lower()
        if event_year == 9999:
            name = name.removeprefix("test ").removeprefix("test:")
        match = re.fullmatch(r"([^0-9]*)([0-9]{1,9})", name)
        if not match:
            continue
        key = (match[1], int(match[2]))
        numbered[key] = None if key in numbered else spot_id
        positions[spot_id] = position

    neighbors = {}
    for (prefix, number), first in numbered.items():
        second = numbered.get((prefix, number + 1))
        if not first or not second:
            continue
        if event_year == 2027 and not prefix and number in PARK_ROW_ENDS:
            continue
        a, b = positions[first], positions[second]
        if a and b:
            # The park map spaces booths up to 1.42 widths apart, with aisles over 1.5.
            if hypot(a.left - b.left, a.top - b.top) > 1.5 * max(a.width, b.width):
                continue
        elif a or b:
            continue
        elif event_year == 9999 and not prefix and number in PARK_ROW_ENDS:
            continue
        neighbors[first] = second
    return neighbors


# Consecutive markers across these 2027 aisles are not side by side.
PARK_ROW_ENDS = {
    11,
    15,
    22,
    42,
    46,
    72,
    88,
    95,
    98,
    101,
    104,
    107,
    110,
    113,
    120,
    127,
    134,
    141,
    148,
    155,
    162,
    169,
    173,
    176,
}


def _require_adjacent(session: Session, event_year: int, ids: set[str]) -> None:
    if len(ids) < 2:
        return
    neighbors = spot_neighbors(session, event_year)
    # Each consecutive run has exactly one spot without a successor in the set.
    if sum(neighbors.get(key) not in ids for key in ids) != 1:
        raise BookingError("spots_not_adjacent")


def _assigned_ids(session: Session, event_year: int, vendor_id: UUID) -> set[str]:
    return set(
        session.scalars(
            select(VendorSpot.spot_id).where(
                VendorSpot.event_year == event_year, VendorSpot.vendor_id == vendor_id
            )
        )
    )


def hold_spots(
    session: Session,
    event_year: int,
    vendor_id: UUID,
    spot_ids: list[str],
    *,
    deadline: datetime | None = None,
):
    authorized_count = _authorized_count(session, event_year, vendor_id)
    spots = _locked_spots(session, event_year, spot_ids)
    vendor = session.get(VendorApplication, vendor_id)
    check_fit(vendor, spots)
    now = _now(session)
    if deadline is not None and now >= deadline:
        raise BookingError("selection_expired")
    assigned = _assigned_ids(session, event_year, vendor_id)
    held = set(
        session.scalars(
            select(BookingAllocation.spot_id).where(
                BookingAllocation.event_year == event_year,
                BookingAllocation.vendor_id == vendor_id,
                BookingAllocation.state == "held",
                BookingAllocation.expires_at > now,
                BookingAllocation.spot_id.not_in(spot_ids),
            )
        )
    )
    if len(assigned) + len(held) + len(spots) > authorized_count:
        raise BookingError("quantity_exceeded")
    if uses_footprint(vendor) and (held or len(assigned) + len(spots) != authorized_count):
        raise BookingError("full_frontage_required")
    _require_adjacent(session, event_year, assigned | held | set(spot_ids))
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
    authorized_count = _authorized_count(session, event_year, vendor_id)
    spots = _locked_spots(session, event_year, spot_ids)
    vendor = session.get(VendorApplication, vendor_id)
    check_fit(vendor, spots)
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
    assigned = _assigned_ids(session, event_year, vendor_id)
    if len(assigned) + len(new_allocations) > authorized_count:
        raise BookingError("quantity_exceeded")
    if new_ids and uses_footprint(vendor) and len(assigned | new_ids) != authorized_count:
        raise BookingError("full_frontage_required")
    if new_ids:
        _require_adjacent(session, event_year, assigned | new_ids)
    for allocation in new_allocations:
        allocation.state = "confirmed"
        allocation.expires_at = None
    session.flush()
    for allocation in new_allocations:
        session.add(
            VendorSpot(event_year=event_year, spot_id=allocation.spot_id, vendor_id=vendor_id)
        )
    session.flush()


def availability(session: Session, event_year: int, vendor_id: UUID | None) -> list[dict]:
    if vendor_id is not None:
        _authorized_count(session, event_year, vendor_id)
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
                "reserved": spot.id in assignments
                or bool(allocation and allocation.state == "confirmed")
                or spot.status.lower() in ("paid", "reserved"),
                "rear_extension_allowed": spot.rear_extension_allowed,
                "expires_at": allocation.expires_at if state == "your_hold" else None,
            }
        )
    return result

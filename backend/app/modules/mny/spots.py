from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, ConfigDict
from sqlalchemy import and_, delete, func, select
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.core.security import require_staff_access
from app.db.session import get_session
from app.modules.mny.booking import (
    BookingError,
    assigned_count,
    check_fit,
    revoke_invitations,
    uses_footprint,
)
from app.modules.mny.booking_models import BookingAllocation
from app.modules.mny.legacy import LegacyVendorFacts
from app.modules.mny.models import VendorApplication
from app.modules.mny.spot_inventory import (
    Spot,
    SpotFields,
    SpotInventory,
    SpotMap,
    SpotPosition,
    VendorSpot,
)
from app.modules.mny.stage import VendorStage, vendor_stage

router = APIRouter(prefix="/mny/spots", tags=["mny"], dependencies=[Depends(require_staff_access)])


class SpotVendor(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    business_name: str | None
    category: str | None


class SpotRead(SpotFields):
    rear_extension_allowed: bool = False
    vendors: list[SpotVendor]


class SpotList(BaseModel):
    event_year: int
    inventory_available: bool
    spots: list[SpotRead]


@router.get("", response_model_exclude_unset=True)
def list_spots(
    session: Annotated[Session, Depends(get_session)],
    event_year: Annotated[int, Query(ge=2000, le=9999)],
) -> SpotList:
    try:
        rows = session.execute(
            select(
                Spot,
                VendorApplication.id,
                VendorApplication.business_name,
                VendorApplication.category,
            )
            .outerjoin(
                VendorSpot,
                and_(VendorSpot.event_year == Spot.event_year, VendorSpot.spot_id == Spot.id),
            )
            .outerjoin(
                VendorApplication,
                and_(
                    VendorApplication.event_year == VendorSpot.event_year,
                    VendorApplication.id == VendorSpot.vendor_id,
                ),
            )
            .where(Spot.event_year == event_year)
            .order_by(Spot.label, Spot.id, VendorApplication.source_key, VendorApplication.id)
        ).all()
        available = (
            bool(rows)
            or session.scalar(
                select(SpotInventory.event_year).where(SpotInventory.event_year == event_year)
            )
            is not None
        )
        historical_vendors = (
            session.scalars(
                select(VendorApplication).where(VendorApplication.event_year == 2026)
            ).all()
            if event_year == 2026
            else []
        )
    except SQLAlchemyError:
        raise HTTPException(503, "Database unavailable") from None

    spots: dict[str, SpotRead] = {}
    for spot, vendor_id, business_name, category in rows:
        if spot.id not in spots:
            spots[spot.id] = SpotRead(
                id=spot.id,
                label=spot.label,
                status=spot.status,
                price=spot.price,
                **(
                    {"rear_extension_allowed": spot.rear_extension_allowed}
                    if event_year == 2027
                    else {}
                ),
                vendors=[],
            )
        if vendor_id is not None:
            spots[spot.id].vendors.append(
                SpotVendor(id=vendor_id, business_name=business_name, category=category)
            )
    by_label = {spot.label.strip().lower(): spot for spot in spots.values() if spot.label}
    for vendor in historical_vendors:
        facts = LegacyVendorFacts.from_snapshot(
            vendor.responses.get("legacy_vendor"), vendor.responses.get("linked_spots")
        )
        for label in facts.assigned_spot_labels or []:
            key = label.strip().lower()
            spot = by_label.get(key)
            if spot is None:
                spot = SpotRead(
                    id=f"historical:{key}", label=label, status="reserved", price=None, vendors=[]
                )
                spots[spot.id] = spot
                by_label[key] = spot
            if all(existing.id != vendor.id for existing in spot.vendors):
                spot.vendors.append(
                    SpotVendor(
                        id=vendor.id, business_name=vendor.business_name, category=vendor.category
                    )
                )
    available = available or bool(spots)
    return SpotList(
        event_year=event_year, inventory_available=available, spots=list(spots.values())
    )


@router.get("/layout")
def spot_layout(
    session: Annotated[Session, Depends(get_session)],
    event_year: Annotated[int, Query(ge=2000, le=9999)],
):
    try:
        layout = session.get(SpotMap, event_year)
        source_year = event_year
        if layout is None and event_year == 2027:
            layout = session.get(SpotMap, 2026)
            source_year = 2026
        if layout is None:
            return {"event_year": event_year, "map": None, "positions": []}
        positions = session.execute(
            select(SpotPosition, Spot.label)
            .join(
                Spot,
                and_(Spot.event_year == SpotPosition.event_year, Spot.id == SpotPosition.spot_id),
            )
            .where(SpotPosition.event_year == source_year)
            .order_by(SpotPosition.spot_id)
        ).all()
        return {
            "event_year": event_year,
            "source_year": source_year,
            "map": {key: getattr(layout, key) for key in ("left", "top", "width", "height")},
            "positions": [
                {
                    "id": p.spot_id if source_year == event_year else f"legacy:{label}",
                    "label": label,
                    **{
                        key: getattr(p, key)
                        for key in ("left", "top", "width", "height", "rotation")
                    },
                }
                for p, label in positions
            ],
        }
    except SQLAlchemyError:
        raise HTTPException(503, "Database unavailable") from None


class AssignmentInput(BaseModel):
    vendor_id: UUID


@router.put("/{spot_id}/assignment")
def assign_spot(
    spot_id: str,
    payload: AssignmentInput,
    session: Annotated[Session, Depends(get_session)],
    event_year: Annotated[int, Query(ge=2000, le=9999)],
):
    try:
        vendor = session.scalar(
            select(VendorApplication)
            .where(
                VendorApplication.event_year == event_year,
                VendorApplication.id == payload.vendor_id,
            )
            .with_for_update()
        )
        if vendor is None:
            raise HTTPException(404, "Vendor not found")
        spot = session.scalar(
            select(Spot).where(Spot.event_year == event_year, Spot.id == spot_id).with_for_update()
        )
        if spot is None:
            raise HTTPException(404, "Spot not found")
        existing = session.scalars(
            select(VendorSpot).where(
                VendorSpot.event_year == event_year, VendorSpot.spot_id == spot_id
            )
        ).all()
        if existing:
            if len(existing) == 1 and existing[0].vendor_id == payload.vendor_id:
                return {"status": "assigned"}
            raise HTTPException(409, "Spot already assigned")
        if uses_footprint(vendor):
            stage = session.scalar(select(vendor_stage()).where(VendorApplication.id == vendor.id))
            if stage != VendorStage.ACCEPTED:
                raise HTTPException(409, "Acceptance required")
            try:
                check_fit(vendor, [spot])
            except BookingError as exc:
                raise HTTPException(409, exc.code) from None
            if vendor.authorized_spots != 1 or assigned_count(session, event_year, vendor.id):
                raise HTTPException(409, "Assign the entire booth from Authorized spots")
        allocation = session.get(BookingAllocation, (event_year, spot_id))
        now = session.scalar(select(func.clock_timestamp()))
        if spot.status.lower() != "free" or (
            allocation and (allocation.state == "confirmed" or allocation.expires_at > now)
        ):
            raise HTTPException(409, "Spot unavailable")
        revoke_invitations(session, event_year, payload.vendor_id)
        session.execute(
            delete(BookingAllocation).where(
                BookingAllocation.event_year == event_year,
                BookingAllocation.vendor_id == payload.vendor_id,
                BookingAllocation.state == "held",
            )
        )
        session.add(VendorSpot(event_year=event_year, spot_id=spot_id, vendor_id=payload.vendor_id))
        session.commit()
        return {"status": "assigned"}
    except SQLAlchemyError:
        session.rollback()
        raise HTTPException(503, "Database unavailable") from None

"""Anonymous, numbered inventory only. Internal IDs never appear in public responses."""

import re
from collections import Counter

from fastapi import APIRouter, HTTPException, Request, Response
from sqlalchemy import select
from sqlalchemy.exc import SQLAlchemyError

from app.modules.mny.booking import availability, spot_neighbors
from app.modules.mny.spot_inventory import SpotMap, SpotPosition

router = APIRouter(prefix="/mny/booking", tags=["vendor booking"])


def map_geometry(session, year: int):
    layout = session.get(SpotMap, year)
    box = ("left", "top", "width", "height")
    bounds = {k: getattr(layout, k) for k in box} if layout else None
    positions = {
        p.spot_id: {k: getattr(p, k) for k in (*box, "rotation")}
        for p in session.scalars(select(SpotPosition).where(SpotPosition.event_year == year))
    }
    return bounds, positions


@router.get("/public-map")
def public_map(request: Request, response: Response):
    response.headers["Cache-Control"] = "no-store"
    year = 2027
    try:
        with request.app.state.session_factory() as session:
            rows = availability(session, year, None)
            neighbors = spot_neighbors(session, year)
            bounds, positions = map_geometry(session, year)
    except SQLAlchemyError:
        raise HTTPException(503, "Map unavailable") from None
    labels = {
        row["id"]: row["label"]
        for row in rows
        if re.fullmatch(r"[1-9][0-9]{0,2}", row["label"] or "")
    }
    if any(n > 1 for n in Counter(labels.values()).values()):
        raise HTTPException(503, "Map unavailable")
    spots = [
        {
            "id": row["label"],
            "label": row["label"],
            "status": "reserved" if row["reserved"] else row["state"],
            "rear_extension_allowed": row["rear_extension_allowed"],
            "position": positions.get(row["id"]),
            "next_spot_id": labels.get(neighbors.get(row["id"])),
        }
        for row in rows
        if row["id"] in labels
    ]
    return {
        "event_year": year,
        "bounds": bounds,
        "spots": sorted(spots, key=lambda s: int(s["id"])),
    }

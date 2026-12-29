"""Install the reviewed legacy layout and initialize the 2027 spot inventory."""

import json
from pathlib import Path

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.db.session import build_engine
from app.modules.mny.spot_inventory import Spot, SpotMap, SpotPosition

LAYOUT = Path(__file__).parent / "data" / "mny_legacy_layout.json"


def backfill(session: Session) -> int:
    positions = json.loads(LAYOUT.read_text())
    labels = [item["label"].strip().lower() for item in positions]
    if len(labels) != len(set(labels)) or not labels:
        raise ValueError("Layout labels must be unique and nonempty")
    spots = session.scalars(select(Spot).where(Spot.event_year == 2026).with_for_update()).all()
    by_label = {}
    for spot in spots:
        label = spot.label.strip().lower() if spot.label else ""
        if label in by_label:
            raise ValueError("2026 inventory contains duplicate labels")
        if label:
            by_label[label] = spot
    if set(labels) != set(by_label):
        raise ValueError("2026 inventory does not match the reviewed map")
    if session.scalar(select(Spot.id).where(Spot.event_year == 2027).limit(1)) is not None:
        raise ValueError("2027 inventory already exists; no changes made")
    if (
        session.scalar(
            select(SpotMap.event_year).where(SpotMap.event_year.in_([2026, 2027])).limit(1)
        )
        is not None
    ):
        raise ValueError("A map already exists for 2026 or 2027; no changes made")
    for year in (2026, 2027):
        session.add(SpotMap(event_year=year, left=-141, top=-156, width=2282, height=1712))
    session.flush()
    for label in labels:
        source = by_label[label]
        session.add(
            Spot(
                event_year=2027,
                id=source.id,
                label=source.label,
                status="free",
                price=None,
                rear_extension_allowed=label.isdecimal()
                and int(label)
                in (
                    *range(1, 12),
                    *range(23, 47),
                    *range(49, 96),
                    *range(102, 114),
                    *range(174, 177),
                ),
            )
        )
    session.flush()
    for item, label in zip(positions, labels, strict=True):
        for year in (2026, 2027):
            session.add(
                SpotPosition(
                    event_year=year,
                    spot_id=by_label[label].id,
                    left=item["left"],
                    top=item["top"],
                    width=item["width"],
                    height=item["height"],
                    rotation=item.get("rotateDeg", 0),
                )
            )
    session.flush()
    return len(labels)


def main() -> None:
    engine = build_engine(Settings())
    try:
        with Session(engine) as session, session.begin():
            count = backfill(session)
        print(f"Saved {count} spot positions for each year and initialized 2027 inventory.")
    finally:
        engine.dispose()


if __name__ == "__main__":
    main()

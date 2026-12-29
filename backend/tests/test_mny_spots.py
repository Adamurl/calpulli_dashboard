import json
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select, text

from app.core.config import Settings
from app.db.session import get_session
from app.imports.mny_map_backfill import LAYOUT, backfill
from app.imports.mny_vendors import apply_import, read_archive, read_spot_inventory
from app.main import create_app
from app.modules.mny.models import VendorApplication
from app.modules.mny.spot_inventory import Spot, SpotMap, SpotPosition, VendorSpot
from tests.conftest import UNAVAILABLE_URL
from tests.test_presentations_database import pg_session as pg_session  # noqa: F401

API = "/api/v1/mny/spots"


@pytest.mark.integration
def test_map_backfill_preserves_2026_and_creates_free_2027_inventory(pg_session):
    layout = json.loads(LAYOUT.read_text())
    for item in layout:
        pg_session.add(
            Spot(
                event_year=2026, id=item["label"], label=item["label"], status="reserved", price=10
            )
        )
    pg_session.flush()
    assert backfill(pg_session) == len(layout)
    assert pg_session.get(Spot, (2026, layout[0]["label"])).status == "reserved"
    assert pg_session.get(Spot, (2027, layout[0]["label"])).status == "free"
    for number in (*range(43, 49), *range(102, 114)):
        spot = pg_session.get(Spot, (2027, str(number)))
        assert spot.status == "free" and not spot.rear_extension_allowed
    for number in (38, 39, 42, 49):
        assert pg_session.get(Spot, (2027, str(number))).rear_extension_allowed
    assert pg_session.get(SpotPosition, (2026, layout[0]["label"])).left == layout[0]["left"]
    assert pg_session.get(SpotPosition, (2027, layout[0]["label"])).left == layout[0]["left"]
    with pytest.raises(ValueError, match="already exists"):
        backfill(pg_session)


@pytest.mark.integration
def test_map_positions_are_isolated_by_year(pg_session):
    for year, left in ((2026, 10.0), (2027, 30.0)):
        pg_session.add(Spot(event_year=year, id="1", label="1", status="free", price=None))
        pg_session.add(SpotMap(event_year=year, left=0, top=0, width=100, height=100))
        pg_session.flush()
        pg_session.add(
            SpotPosition(
                event_year=year, spot_id="1", left=left, top=5, width=10, height=10, rotation=0
            )
        )
    pg_session.flush()
    pg_session.get(SpotPosition, (2027, "1")).left = 50
    pg_session.flush()
    pg_session.expire_all()
    assert pg_session.get(SpotPosition, (2026, "1")).left == 10
    assert pg_session.get(SpotPosition, (2027, "1")).left == 50


def test_spot_inventory_requires_staff(staff_auth):
    app = create_app(
        Settings(
            _env_file=None,
            database_url=UNAVAILABLE_URL,
            **staff_auth("spot-test-token"),
        )
    )
    with TestClient(app) as client:
        assert client.get(API, params={"event_year": 2026}).status_code == 401
        assert (
            client.put(
                f"{API}/1/assignment?event_year=2027", json={"vendor_id": str(uuid4())}
            ).status_code
            == 401
        )


@pytest.mark.integration
def test_staff_assignment_and_year_scoped_layout(pg_session, database_url, staff_auth):
    vendor_id = uuid4()
    other_id = uuid4()
    pg_session.add_all(
        [
            VendorApplication(
                id=vendor_id,
                event_year=2027,
                source="form_csv",
                source_key=str(vendor_id),
                category="FOOD",
                responses={"decision": {"status": "accepted"}},
            ),
            VendorApplication(
                id=other_id,
                event_year=2027,
                source="form_csv",
                source_key=str(other_id),
                responses={},
            ),
            Spot(event_year=2027, id="1", label="1", status="free", price=None),
            Spot(event_year=2027, id="s2", label="2", status="free", price=None),
            SpotMap(event_year=2027, left=0, top=0, width=100, height=100),
        ]
    )
    pg_session.flush()
    pg_session.add(
        SpotPosition(event_year=2027, spot_id="1", left=20, top=10, width=5, height=5, rotation=0)
    )
    pg_session.commit()
    app = create_app(
        Settings(
            _env_file=None,
            app_env="test",
            database_url=database_url,
            **staff_auth("spot-test-token"),
        )
    )
    app.dependency_overrides[get_session] = lambda: pg_session
    headers = {"Authorization": "Bearer spot-test-token"}
    with TestClient(app) as client:
        layout = client.get(f"{API}/layout?event_year=2027", headers=headers).json()
        assert layout["positions"][0]["left"] == 20
        assert client.get(f"{API}/layout?event_year=2026", headers=headers).json()["map"] is None
        url = f"{API}/1/assignment?event_year=2027"
        assert (
            client.put(url, headers=headers, json={"vendor_id": str(vendor_id)}).status_code == 200
        )
        assert (
            client.put(url, headers=headers, json={"vendor_id": str(vendor_id)}).status_code == 200
        )
        assert (
            client.put(
                f"{API}/s2/assignment?event_year=2027",
                headers=headers,
                json={"vendor_id": str(vendor_id)},
            ).status_code
            == 200
        )
        vendors = "/api/v1/mny/vendors"
        page = client.get(
            f"{vendors}?event_year=2027&stage=accepted&limit=1", headers=headers
        ).json()
        assert page["total"] == 1
        assert page["items"][0]["assigned_spot_labels"] == ["1", "2"]
        detail = client.get(f"{vendors}/{vendor_id}?event_year=2027", headers=headers).json()
        assert detail["assigned_spot_labels"] == ["1", "2"]
        stats = client.get(f"{vendors}/statistics?event_year=2027", headers=headers).json()
        assert stats["assigned_spots"] == 2
        assert (
            client.put(url, headers=headers, json={"vendor_id": str(other_id)}).status_code == 409
        )


@pytest.mark.integration
def test_spot_inventory_backfill_preserves_free_booths_and_vendor_links(
    pg_session, database_url: str, staff_auth
):
    pg_session.execute(
        text("""
        CREATE TABLE public.vendors (id int PRIMARY KEY, business_name text, vendor_type text);
        CREATE TABLE public.spots (id int PRIMARY KEY, label text, status text, price numeric);
        CREATE TABLE public.vendor_spots (vendor_id int, spot_id int);
        INSERT INTO public.vendors VALUES (1, 'Test Food', 'FOOD'), (2, 'Test Art', 'CRAFT');
        INSERT INTO public.spots VALUES
            (44, 'f14', 'reserved', 70.50), (45, '7', NULL, NULL), (46, NULL, NULL, NULL);
        INSERT INTO public.vendor_spots VALUES (1, 44), (2, 44);
    """)
    )
    records = read_archive(pg_session.connection())
    spots = read_spot_inventory(pg_session.connection())
    pg_session.commit()

    assert apply_import(pg_session, records) == 2
    assert apply_import(pg_session, records, legacy_spots=spots) == 0
    assert apply_import(pg_session, records, legacy_spots=[]) == 0

    vendor_ids = {
        name: str(vendor_id)
        for name, vendor_id in pg_session.execute(
            select(VendorApplication.business_name, VendorApplication.id).where(
                VendorApplication.event_year == 2026
            )
        )
    }
    for table in ("mny_spots", "mny_vendor_spots"):
        assert pg_session.scalar(
            text("SELECT relrowsecurity FROM pg_class WHERE oid = to_regclass(:name)"),
            {"name": table},
        )

    app = create_app(
        Settings(
            _env_file=None,
            app_env="test",
            database_url=database_url,
            **staff_auth("spot-test-token"),
        )
    )
    app.dependency_overrides[get_session] = lambda: pg_session
    headers = {"Authorization": "Bearer spot-test-token"}
    with TestClient(app) as client:
        response = client.get(API, params={"event_year": 2026}, headers=headers)
        assert response.status_code == 200
        assert response.json() == {
            "event_year": 2026,
            "inventory_available": True,
            "spots": [
                {"id": "45", "label": "7", "status": "free", "price": None, "vendors": []},
                {
                    "id": "44",
                    "label": "f14",
                    "status": "reserved",
                    "price": 70.50,
                    "vendors": [
                        {
                            "id": vendor_ids["Test Food"],
                            "business_name": "Test Food",
                            "category": "FOOD",
                        },
                        {
                            "id": vendor_ids["Test Art"],
                            "business_name": "Test Art",
                            "category": "ARTS_CRAFTS",
                        },
                    ],
                },
                {"id": "46", "label": None, "status": "free", "price": None, "vendors": []},
            ],
        }
        response = client.get(API, params={"event_year": 2027}, headers=headers)
        assert response.status_code == 200
        assert response.json() == {"event_year": 2027, "inventory_available": False, "spots": []}


@pytest.mark.integration
def test_2027_layout_uses_2026_until_its_own_is_saved(pg_session, database_url, staff_auth):
    pg_session.add(Spot(event_year=2026, id="old", label="A", status="free", price=None))
    pg_session.add(SpotMap(event_year=2026, left=0, top=0, width=100, height=100))
    pg_session.flush()
    pg_session.add(
        SpotPosition(event_year=2026, spot_id="old", left=12, top=10, width=5, height=5, rotation=0)
    )
    pg_session.commit()
    app = create_app(
        Settings(
            _env_file=None,
            app_env="test",
            database_url=database_url,
            **staff_auth("spot-test-token"),
        )
    )
    app.dependency_overrides[get_session] = lambda: pg_session
    headers = {"Authorization": "Bearer spot-test-token"}
    with TestClient(app) as client:
        layout = client.get(f"{API}/layout?event_year=2027", headers=headers).json()
        assert layout["event_year"] == 2027
        assert layout["source_year"] == 2026
        assert layout["positions"][0]["id"] == "legacy:A"
        assert layout["positions"][0]["left"] == 12
        pg_session.add(SpotMap(event_year=2027, left=0, top=0, width=200, height=200))
        pg_session.commit()
        layout = client.get(f"{API}/layout?event_year=2027", headers=headers).json()
        assert layout["source_year"] == 2027
        assert layout["map"]["width"] == 200
        assert layout["positions"] == []


@pytest.mark.integration
def test_2026_historical_spot_labels_show_vendor_and_assumed_completion(
    pg_session, database_url, staff_auth
):
    vendor_id = uuid4()
    pg_session.add(
        VendorApplication(
            id=vendor_id,
            event_year=2026,
            source="legacy_vendor",
            source_key="archive",
            business_name="Historical vendor",
            responses={"legacy_vendor": {"spot_numbers": ["A1"]}},
        )
    )
    pg_session.commit()
    app = create_app(
        Settings(
            _env_file=None,
            app_env="test",
            database_url=database_url,
            **staff_auth("spot-test-token"),
        )
    )
    app.dependency_overrides[get_session] = lambda: pg_session
    headers = {"Authorization": "Bearer spot-test-token"}
    with TestClient(app) as client:
        spots = client.get(f"{API}?event_year=2026", headers=headers).json()["spots"]
        assert spots[0]["label"] == "A1"
        assert spots[0]["vendors"][0]["id"] == str(vendor_id)
        vendor = client.get(
            f"/api/v1/mny/vendors/{vendor_id}?event_year=2026", headers=headers
        ).json()
        assert vendor["stage"] == "accepted"
        assert vendor["assumed_paid_in_full"] is True
        pg_session.add(Spot(event_year=2026, id="spot1", label="A1", status="free"))
        pg_session.flush()
        pg_session.add(VendorSpot(event_year=2026, spot_id="spot1", vendor_id=vendor_id))
        pg_session.commit()
        stats = client.get("/api/v1/mny/vendors/statistics?event_year=2026", headers=headers)
        assert stats.json()["assigned_spots"] == 1

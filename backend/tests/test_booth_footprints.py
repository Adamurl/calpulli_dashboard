from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import sessionmaker

from app.core.config import Settings
from app.main import create_app
from app.modules.mny.booking import (
    BookingError,
    availability,
    confirm_spots,
    hold_spots,
    set_entitlement,
)
from app.modules.mny.models import VendorApplication
from app.modules.mny.spot_inventory import Spot
from tests.conftest import STAFF_ID
from tests.test_presentations_database import pg_session as pg_session  # noqa: F401

pytestmark = pytest.mark.integration
BASE = "/api/v1/mny/booking"


@pytest.fixture
def booth(pg_session, database_url, staff_auth):
    vendor = VendorApplication(
        id=uuid4(),
        event_year=2027,
        category="ARTS_CRAFTS",
        source="form_csv",
        source_key=str(uuid4()),
        business_name="Private name",
        email="private@example.org",
        responses={
            "decision": {"status": "accepted"},
            "staff_details": {"payment_paid_cents": 95000, "payment_subtotal_cents": 95000},
        },
    )
    pg_session.add(vendor)
    for label in ("10", "11", "12", "13", "f4"):
        pg_session.add(
            Spot(
                event_year=2027,
                id="secret" + label,
                label=label,
                status="free",
                rear_extension_allowed=label in {"10", "11"},
            )
        )
    pg_session.commit()
    app = create_app(
        Settings(
            _env_file=None,
            database_url=database_url,
            app_env="test",
            booking_public_origin="https://example.org",
            email_test_mode=False,
            gmail_sender_email="vendors@aztecadancers.com",
            booking_code_secret="fake-secret-only-for-this-isolated-test",
            **staff_auth("staff"),
        )
    )
    with TestClient(app) as client:
        app.state.session_factory = sessionmaker(
            bind=pg_session.connection(),
            join_transaction_mode="create_savepoint",
            expire_on_commit=False,
        )
        yield vendor, client


def test_manual_assignment_and_public_privacy(booth):
    vendor, client = booth
    url = f"{BASE}/staff/{vendor.id}?event_year=2027"
    auth = {"Authorization": "Bearer staff"}
    payload = {"paid": True, "quantity": 2, "depth_ft": 10}
    assert client.get(url, headers=auth).json()["paid_pair"]
    assert client.put(url, json=payload).status_code == 401
    for delta in (
        {"quantity": 1, "depth_ft": 20},
        {"assign_labels": ["11", "12"]},
        {"assign_labels": ["10", "10"]},
        {"assign_labels": ["12"]},
    ):
        assert client.put(url, headers=auth, json=payload | delta).status_code == 409
        assert client.get(url, headers=auth).json()["quantity"] == 0
    result = client.put(url, headers=auth, json=payload | {"assign_labels": ["12", "13"]})
    assert result.status_code == 200
    assert result.json()["assigned_count"] == 2
    response = client.get(f"{BASE}/public-map")
    assert response.headers["cache-control"] == "no-store"
    for private in ("secret", "Private name", "private@", str(vendor.id), "f4", "expires_at"):
        assert private not in response.text
    spots = response.json()["spots"]
    assert [s["id"] for s in spots] == ["10", "11", "12", "13"]
    assert spots[1]["next_spot_id"] is None
    assert spots[2]["next_spot_id"] == "13"
    assert not spots[2]["rear_extension_allowed"]
    fields = {"id", "label", "rear_extension_allowed", "position", "next_spot_id"}
    assert all(set(spot) == fields for spot in spots)


def test_recheck_payment_rear_and_full_group(booth, pg_session):
    vendor, client = booth
    vendor.responses = {
        "decision": {"status": "accepted"},
        "staff_details": {"payment_paid_cents": 10000, "payment_subtotal_cents": 70000},
    }
    pg_session.flush()
    with pytest.raises(BookingError, match="payment_review_required"):
        set_entitlement(pg_session, 2027, vendor.id, 2, STAFF_ID, depth_ft=20)
    vendor.responses = {
        "decision": {"status": "accepted"},
        "staff_details": {"payment_paid_cents": 70000, "payment_subtotal_cents": 70000},
    }
    pg_session.flush()
    set_entitlement(pg_session, 2027, vendor.id, 2, STAFF_ID, depth_ft=20)
    with pytest.raises(BookingError, match="rear_unavailable"):
        hold_spots(pg_session, 2027, vendor.id, ["secret12", "secret13"])
    with pytest.raises(BookingError, match="full_frontage_required"):
        hold_spots(pg_session, 2027, vendor.id, ["secret10"])
    ids = ["secret10", "secret11"]
    layout = client.get(f"{BASE}/public-map").json()
    assert layout["spots"][0]["rear_extension_allowed"]
    hold_spots(pg_session, 2027, vendor.id, ids)
    assert availability(pg_session, 2027, vendor.id)[0]["state"] == "your_hold"
    assert client.get(f"{BASE}/public-map").json() == layout
    pg_session.get(Spot, (2027, ids[0])).rear_extension_allowed = False
    pg_session.flush()
    with pytest.raises(BookingError, match="rear_unavailable"):
        confirm_spots(pg_session, 2027, vendor.id, ids)
    pg_session.get(Spot, (2027, ids[0])).rear_extension_allowed = True
    pg_session.flush()
    confirm_spots(pg_session, 2027, vendor.id, ids)
    assert availability(pg_session, 2027, vendor.id)[0]["state"] == "your_reservation"
    assert client.get(f"{BASE}/public-map").json() == layout


def test_zero_invoice_allows_one_deep_spot_only_with_clearance(booth, pg_session):
    vendor, client = booth
    vendor.responses = {
        "decision": {"status": "accepted"},
        "booth_size_requested": "10 x 20",
        "staff_details": {"payment_paid_cents": 0, "payment_subtotal_cents": 0},
    }
    pg_session.flush()
    set_entitlement(pg_session, 2027, vendor.id, 1, STAFF_ID, depth_ft=20)
    state = client.get(
        f"{BASE}/staff/{vendor.id}?event_year=2027", headers={"Authorization": "Bearer staff"}
    ).json()
    assert state["payment_verified"] and state["quantity"] == 1 and state["depth_ft"] == 20
    with pytest.raises(BookingError, match="rear_unavailable"):
        hold_spots(pg_session, 2027, vendor.id, ["secret12"])
    hold_spots(pg_session, 2027, vendor.id, ["secret10"])
    confirm_spots(pg_session, 2027, vendor.id, ["secret10"])


def test_wave_invitation_requires_current_layout_and_staff_confirmation(booth):
    vendor, client = booth
    delivered = []

    class FakeGmail:
        provider_name = "gmail"

        def send_email(self, message):
            delivered.append(message)

    client.app.state.gmail_provider = FakeGmail()
    path = f"{BASE}/staff/{vendor.id}"
    auth = {"Authorization": "Bearer staff"}
    params = {"event_year": 2027}
    assert (
        client.put(
            path, params=params, headers=auth, json={"paid": True, "quantity": 2, "depth_ft": 10}
        ).status_code
        == 200
    )
    invite = {"request_id": str(uuid4()), "expected_quantity": 2, "expected_depth_ft": 10}
    for change in ({}, {"wave_confirmed": True, "expected_quantity": 1}):
        assert (
            client.post(
                path + "/invite", params=params, headers=auth, json=invite | change
            ).status_code
            == 409
        )
    assert not delivered
    result = client.post(
        path + "/invite", params=params, headers=auth, json=invite | {"wave_confirmed": True}
    )
    assert result.status_code == 200
    assert len(delivered) == 1
    assert "20 feet of frontage facing the public aisle" in delivered[0].body_text
    assert "2 numbered spots side by side" in delivered[0].body_text

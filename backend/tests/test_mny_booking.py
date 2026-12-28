import os
import re
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta
from pathlib import Path
from threading import Barrier
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, delete, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.main import create_app
from app.modules.mny.booking import BookingError, confirm_spots, hold_spots, set_entitlement
from app.modules.mny.booking_access import digest
from app.modules.mny.booking_access_models import BookingInvitation
from app.modules.mny.booking_models import BookingAllocation
from app.modules.mny.models import VendorApplication
from app.modules.mny.outreach_job_models import VendorEvent
from app.modules.mny.spot_inventory import Spot, VendorSpot
from tests.conftest import UNAVAILABLE_URL

API = "/api/v1/mny/booking"


def test_missing_booking_configuration_blocks_invite_before_delivery(staff_auth):
    app = create_app(
        Settings(_env_file=None, database_url=UNAVAILABLE_URL, **staff_auth("staff-token"))
    )
    with TestClient(app) as client:
        response = client.post(
            f"{API}/staff/{uuid4()}/invite?event_year=2027",
            headers={"Authorization": "Bearer staff-token"},
            json={"request_id": str(uuid4())},
        )
    assert response.status_code == 503
    assert response.json()["error"]["code"] == "booking_not_configured"


@pytest.mark.parametrize("method,suffix", [("get", ""), ("put", ""), ("post", "/invite")])
def test_booking_staff_actions_reject_anonymous(staff_auth, method, suffix):
    app = create_app(
        Settings(_env_file=None, database_url=UNAVAILABLE_URL, **staff_auth("staff-token"))
    )
    with TestClient(app) as client:
        response = getattr(client, method)(
            f"{API}/staff/{uuid4()}{suffix}?event_year=2027",
            **({"json": {"quantity": 1, "paid": True}} if method == "put" else {}),
        )
    assert response.status_code in (401, 403)


@pytest.mark.parametrize(
    "method,suffix",
    [("get", "/spots"), ("post", "/start"), ("post", "/hold"), ("post", "/confirm")],
)
def test_booking_vendor_actions_reject_anonymous(client, method, suffix):
    response = getattr(client, method)(
        f"{API}{suffix}", **({"json": {"spot_ids": ["1"]}} if method == "post" else {})
    )
    assert response.status_code in (401, 403)


@pytest.fixture
def booking_data(database_url):
    env = os.environ.copy()
    env.update(DATABASE_URL=database_url, APP_ENV="test")
    subprocess.run(
        [sys.executable, "-m", "alembic", "upgrade", "head"],
        cwd=Path(__file__).resolve().parents[1],
        env=env,
        check=True,
        capture_output=True,
    )
    engine = create_engine(database_url)
    year = 9751
    ids = [uuid4(), uuid4()]
    spots = [str(uuid4()) for _ in range(3)]
    actor = uuid4()
    with Session(engine) as session, session.begin():
        for vendor_id in ids:
            session.add(
                VendorApplication(
                    id=vendor_id,
                    event_year=year,
                    source="form_csv",
                    source_key=str(vendor_id),
                    business_name="Fictional Vendor",
                    email="vendor@example.org",
                    responses={"decision": {"status": "accepted"}},
                )
            )
        for spot_id in spots:
            session.add(Spot(event_year=year, id=spot_id, label=spot_id, status="free", price=None))
        session.flush()
        for vendor_id in ids:
            set_entitlement(session, year, vendor_id, 1, actor)
    try:
        yield engine, year, ids, spots
    finally:
        with Session(engine) as session, session.begin():
            session.execute(delete(BookingInvitation).where(BookingInvitation.vendor_id.in_(ids)))
            session.execute(delete(VendorSpot).where(VendorSpot.vendor_id.in_(ids)))
            session.execute(delete(BookingAllocation).where(BookingAllocation.vendor_id.in_(ids)))
            session.execute(delete(VendorEvent).where(VendorEvent.vendor_id.in_(ids)))
            session.execute(delete(Spot).where(Spot.event_year == year, Spot.id.in_(spots)))
            session.execute(delete(VendorApplication).where(VendorApplication.id.in_(ids)))
        engine.dispose()


@pytest.mark.integration
def test_simultaneous_vendors_cannot_hold_same_spot(booking_data):
    engine, year, ids, spots = booking_data
    barrier = Barrier(2)

    def claim(vendor_id):
        with Session(engine) as session:
            barrier.wait(timeout=10)
            try:
                hold_spots(session, year, vendor_id, [spots[0]])
                session.commit()
                return "held"
            except BookingError as exc:
                session.rollback()
                return exc.code

    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(claim, ids))
    assert sorted(results) == ["held", "spot_unavailable"]
    with Session(engine) as session:
        assert (
            len(
                list(
                    session.scalars(
                        select(BookingAllocation).where(
                            BookingAllocation.event_year == year,
                            BookingAllocation.spot_id == spots[0],
                        )
                    )
                )
            )
            == 1
        )


@pytest.mark.integration
def test_expired_hold_cannot_confirm_and_can_be_reclaimed(booking_data):
    engine, year, ids, spots = booking_data
    with Session(engine) as session:
        expires = hold_spots(session, year, ids[0], [spots[0]])
        assert (
            timedelta(minutes=4, seconds=55) < expires - datetime.now(UTC) <= timedelta(minutes=5)
        )
        session.commit()
        allocation = session.get(BookingAllocation, (year, spots[0]))
        allocation.expires_at = datetime.now(UTC) - timedelta(seconds=1)
        session.commit()
        with pytest.raises(BookingError, match="hold_expired"):
            confirm_spots(session, year, ids[0], [spots[0]])
        session.rollback()
        hold_spots(session, year, ids[1], [spots[0]])
        confirm_spots(session, year, ids[1], [spots[0]])
        session.commit()
        assert session.get(VendorSpot, (year, spots[0], ids[1])) is not None


@pytest.mark.integration
def test_quantity_and_existing_assignments_are_enforced(booking_data):
    engine, year, ids, spots = booking_data
    with Session(engine) as session:
        with pytest.raises(BookingError, match="quantity_exceeded"):
            hold_spots(session, year, ids[0], spots[:2])
        session.rollback()
        session.add(VendorSpot(event_year=year, spot_id=spots[0], vendor_id=ids[1]))
        session.commit()
        with pytest.raises(BookingError, match="spot_unavailable"):
            hold_spots(session, year, ids[0], [spots[0]])
        session.rollback()
        hold_spots(session, year, ids[0], [spots[1]])
        confirm_spots(session, year, ids[0], [spots[1]])
        session.commit()
        with pytest.raises(BookingError, match="quantity_exceeded"):
            hold_spots(session, year, ids[0], [spots[2]])


@pytest.mark.integration
def test_hold_retries_do_not_extend_expiry_and_confirmation_is_idempotent(booking_data):
    engine, year, ids, spots = booking_data
    with Session(engine) as session:
        expiry = hold_spots(session, year, ids[0], [spots[0]])
        session.commit()
        assert hold_spots(session, year, ids[0], [spots[0]]) == expiry
        session.commit()
        confirm_spots(session, year, ids[0], [spots[0]])
        session.commit()
        confirm_spots(session, year, ids[0], [spots[0]])
        session.commit()
        assert (
            len(
                list(
                    session.scalars(
                        select(VendorSpot).where(
                            VendorSpot.event_year == year, VendorSpot.spot_id == spots[0]
                        )
                    )
                )
            )
            == 1
        )


@pytest.mark.integration
def test_unchanged_entitlement_preserves_hold_and_audit(booking_data):
    engine, year, ids, spots = booking_data
    with Session(engine) as session:
        expiry = hold_spots(session, year, ids[0], [spots[0]])
        session.commit()
        vendor = session.get(VendorApplication, ids[0])
        original_authorized_at, original_actor = (
            vendor.spots_authorized_at,
            vendor.spots_authorized_by,
        )
        audit_ids = set(
            session.scalars(select(VendorEvent.id).where(VendorEvent.vendor_id == ids[0]))
        )
        set_entitlement(session, year, ids[0], 1, uuid4())
        session.commit()
        vendor = session.get(VendorApplication, ids[0])
        assert (vendor.spots_authorized_at, vendor.spots_authorized_by) == (
            original_authorized_at,
            original_actor,
        )
        assert session.get(BookingAllocation, (year, spots[0])).expires_at == expiry
        assert (
            set(session.scalars(select(VendorEvent.id).where(VendorEvent.vendor_id == ids[0])))
            == audit_ids
        )


@pytest.mark.integration
def test_existing_assignment_writer_cannot_override_hold(booking_data):
    engine, year, ids, spots = booking_data
    with Session(engine) as session:
        hold_spots(session, year, ids[0], [spots[0]])
        session.commit()
        session.add(VendorSpot(event_year=year, spot_id=spots[0], vendor_id=ids[0]))
        with pytest.raises(IntegrityError):
            session.commit()
        session.rollback()
        session.add(VendorSpot(event_year=year, spot_id=spots[0], vendor_id=ids[1]))
        with pytest.raises(IntegrityError):
            session.commit()
        session.rollback()


@pytest.mark.integration
def test_spot_marked_unavailable_cannot_be_confirmed(booking_data):
    engine, year, ids, spots = booking_data
    with Session(engine) as session:
        hold_spots(session, year, ids[0], [spots[0]])
        session.commit()
        session.get(Spot, (year, spots[0])).status = "closed"
        session.commit()
        with pytest.raises(BookingError, match="spot_unavailable"):
            confirm_spots(session, year, ids[0], [spots[0]])


@pytest.mark.integration
def test_email_code_expiry_and_revoked_session(booking_data, database_url, monkeypatch):
    engine, year, ids, spots = booking_data
    invitation_id = uuid4()
    token = "fictional-token-" + uuid4().hex
    with Session(engine) as session, session.begin():
        session.add(
            BookingInvitation(
                id=invitation_id,
                event_year=year,
                vendor_id=ids[0],
                email="vendor@example.org",
                token_hash=digest(token),
                expires_at=datetime.now(UTC) + timedelta(days=1),
                delivery_status="sent",
                code_sends=0,
                code_attempts=0,
            )
        )

    messages = []

    class FakeProvider:
        def send_email(self, message):
            messages.append(message)

    monkeypatch.setattr(
        "app.modules.mny.booking_access.ready_code_provider", lambda request: FakeProvider()
    )
    app = create_app(
        Settings(
            _env_file=None,
            database_url=database_url,
            app_env="test",
            email_test_mode=False,
            booking_code_secret="fictional-secret-that-is-at-least-32-characters",
        )
    )
    with TestClient(app) as client:
        invitation = client.post(f"{API}/invitation", json={"token": token})
        assert invitation.status_code == 200
        assert invitation.json() == {"masked_email": "v***@example.org"}
        assert invitation.headers["cache-control"] == "no-store"
        assert client.post(f"{API}/code", json={"token": token}).status_code == 200
        assert client.post(f"{API}/code", json={"token": token}).status_code == 429
        code = re.search(r"\b\d{6}\b", messages[-1].body_text).group()
        wrong = "000000" if code != "000000" else "111111"
        assert client.post(f"{API}/verify", json={"token": token, "code": wrong}).status_code == 401
        with Session(engine) as session, session.begin():
            invitation = session.get(BookingInvitation, invitation_id)
            invitation.code_expires_at = datetime.now(UTC) - timedelta(seconds=1)
        assert client.post(f"{API}/verify", json={"token": token, "code": code}).status_code == 401
        with Session(engine) as session, session.begin():
            invitation = session.get(BookingInvitation, invitation_id)
            invitation.last_code_at = datetime.now(UTC) - timedelta(minutes=2)
        assert client.post(f"{API}/code", json={"token": token}).status_code == 200
        code = re.search(r"\b\d{6}\b", messages[-1].body_text).group()
        response = client.post(f"{API}/verify", json={"token": token, "code": code})
        assert response.status_code == 200
        headers = {"Authorization": f"Bearer {response.json()['session_token']}"}
        assert client.get(f"{API}/spots", headers=headers).status_code == 200
        assert client.post(f"{API}/start", headers=headers).status_code == 200
        payload = {"spot_ids": [spots[0]]}
        assert client.post(f"{API}/hold", headers=headers, json=payload).status_code == 200
        with Session(engine) as session, session.begin():
            session.get(BookingInvitation, invitation_id).last_code_at = datetime.now(
                UTC
            ) - timedelta(minutes=2)
        assert client.post(f"{API}/code", json={"token": token}).status_code == 200
        code = re.search(r"\b\d{6}\b", messages[-1].body_text).group()
        verified = client.post(f"{API}/verify", json={"token": token, "code": code})
        assert verified.status_code == 200
        assert client.post(f"{API}/confirm", headers=headers, json=payload).status_code == 401
        headers = {"Authorization": f"Bearer {verified.json()['session_token']}"}
        assert client.get(f"{API}/spots", headers=headers).json()["selection_expires_at"] is None
        with Session(engine) as session:
            assert session.get(BookingAllocation, (year, spots[0])) is None
        with Session(engine) as session, session.begin():
            session.get(BookingInvitation, invitation_id).revoked_at = datetime.now(UTC)
        assert client.get(f"{API}/spots", headers=headers).status_code == 401
        assert client.post(f"{API}/verify", json={"token": token, "code": code}).status_code == 401


@pytest.mark.integration
def test_changed_vendor_email_invalidates_invitation(booking_data, database_url):
    engine, year, ids, _ = booking_data
    token = "fictional-token-" + uuid4().hex
    with Session(engine) as session, session.begin():
        session.add(
            BookingInvitation(
                id=uuid4(),
                event_year=year,
                vendor_id=ids[0],
                email="vendor@example.org",
                token_hash=digest(token),
                expires_at=datetime.now(UTC) + timedelta(days=1),
                delivery_status="sent",
                code_sends=0,
                code_attempts=0,
            )
        )
        session.get(VendorApplication, ids[0]).email = "new@example.org"
    app = create_app(Settings(_env_file=None, database_url=database_url, app_env="test"))
    with TestClient(app) as client:
        response = client.post(f"{API}/invitation", json={"token": token})
    assert response.status_code == 401


@pytest.mark.integration
def test_email_code_attempts_are_limited(booking_data, database_url, monkeypatch):
    engine, year, ids, _ = booking_data
    token = "fictional-token-" + uuid4().hex
    with Session(engine) as session, session.begin():
        session.add(
            BookingInvitation(
                id=uuid4(),
                event_year=year,
                vendor_id=ids[0],
                email="vendor@example.org",
                token_hash=digest(token),
                expires_at=datetime.now(UTC) + timedelta(days=1),
                delivery_status="sent",
                code_sends=0,
                code_attempts=0,
            )
        )
    messages = []

    class FakeProvider:
        def send_email(self, message):
            messages.append(message)

    monkeypatch.setattr(
        "app.modules.mny.booking_access.ready_code_provider", lambda request: FakeProvider()
    )
    app = create_app(
        Settings(
            _env_file=None,
            database_url=database_url,
            app_env="test",
            email_test_mode=False,
            booking_code_secret="fictional-secret-that-is-at-least-32-characters",
        )
    )
    with TestClient(app) as client:
        assert client.post(f"{API}/code", json={"token": token}).status_code == 200
        code = re.search(r"\b\d{6}\b", messages[-1].body_text).group()
        wrong = "000000" if code != "000000" else "111111"
        for _ in range(10):
            assert (
                client.post(f"{API}/verify", json={"token": token, "code": wrong}).status_code
                == 401
            )
        assert client.post(f"{API}/verify", json={"token": token, "code": code}).status_code == 429


@pytest.mark.integration
def test_staff_invites_vendor_who_verifies_and_books(
    booking_data, database_url, monkeypatch, staff_auth
):
    engine, year, ids, spots = booking_data
    messages = []

    codes = []

    class FakeGmail:
        provider_name = "gmail"

        def send_email(self, message):
            messages.append(message)

    class FakeProvider:
        def send_email(self, message):
            codes.append(message)

    monkeypatch.setattr(
        "app.modules.mny.booking_access.ready_code_provider", lambda request: FakeProvider()
    )
    app = create_app(
        Settings(
            _env_file=None,
            database_url=database_url,
            app_env="test",
            email_test_mode=False,
            gmail_sender_email="vendors@aztecadancers.com",
            booking_code_secret="fictional-secret-that-is-at-least-32-characters",
            booking_public_origin="https://vendors.example.org",
            **staff_auth("staff-token"),
        )
    )
    with TestClient(app) as client:
        app.state.gmail_provider = FakeGmail()
        staff_headers = {"Authorization": "Bearer staff-token"}
        staff_url = f"{API}/staff/{ids[0]}"
        assert (
            client.put(
                staff_url,
                params={"event_year": year},
                headers=staff_headers,
                json={"paid": True, "quantity": 1},
            ).status_code
            == 200
        )
        request_id = str(uuid4())
        response = client.post(
            staff_url + "/invite",
            params={"event_year": year},
            headers=staff_headers,
            json={"request_id": request_id},
        )
        assert response.status_code == 200
        assert response.json()["status"] == "sent"
        assert len(messages) == 1
        token = re.search(r"/vendor-spots#([^\s]+)", messages[-1].body_text).group(1)
        with Session(engine) as session:
            event = session.scalar(
                select(VendorEvent).where(
                    VendorEvent.vendor_id == ids[0], VendorEvent.kind == "email_sent"
                )
            )
            assert event is not None
            assert "[Private selection link omitted]" in event.details["body_text"]
            assert token not in str(event.details)
            assert event.details["preview"]["signature"]["logo"] is True
            assert "[Private selection link omitted]" in event.details["preview"]["body_html"]
        assert (
            client.post(
                staff_url + "/invite",
                params={"event_year": year},
                headers=staff_headers,
                json={"request_id": request_id},
            ).status_code
            == 200
        )
        assert len(messages) == 1
        assert client.post(f"{API}/code", json={"token": token}).status_code == 200
        assert len(messages) == len(codes) == 1
        code = re.search(r"\b\d{6}\b", codes[0].body_text).group()
        verified = client.post(f"{API}/verify", json={"token": token, "code": code})
        assert verified.status_code == 200
        headers = {"Authorization": f"Bearer {verified.json()['session_token']}"}
        before = client.get(f"{API}/spots", headers=headers)
        assert before.status_code == 200
        assert before.json()["selection_expires_at"] is None
        assert before.json()["server_now"]
        for action in ("hold", "confirm"):
            assert (
                client.post(
                    f"{API}/{action}", headers=headers, json={"spot_ids": [spots[0]]}
                ).status_code
                != 200
            )
        started = client.post(f"{API}/start", headers=headers, json={})
        assert started.status_code == 200
        start_data = started.json()
        expires = datetime.fromisoformat(start_data["selection_expires_at"].replace("Z", "+00:00"))
        now = datetime.fromisoformat(start_data["server_now"].replace("Z", "+00:00"))
        assert timedelta(minutes=9, seconds=59) <= expires - now <= timedelta(minutes=10)
        repeated = client.post(f"{API}/start", headers=headers, json={})
        assert repeated.status_code == 200
        assert repeated.json()["selection_expires_at"] == start_data["selection_expires_at"]
        current = client.get(f"{API}/spots", headers=headers)
        assert current.json()["selection_expires_at"] == start_data["selection_expires_at"]
        assert current.json()["server_now"]
        assert (
            client.post(f"{API}/hold", headers=headers, json={"spot_ids": [spots[0]]}).status_code
            == 200
        )
        assert (
            client.post(
                f"{API}/confirm", headers=headers, json={"spot_ids": [spots[0]]}
            ).status_code
            == 200
        )
        assert client.post(f"{API}/invitation", json={"token": token}).status_code == 401
        assert client.post(f"{API}/code", json={"token": token}).status_code == 401
        assert client.post(f"{API}/verify", json={"token": token, "code": code}).status_code == 401
        assert (
            client.post(
                staff_url + "/invite",
                params={"event_year": year},
                headers=staff_headers,
                json={"request_id": str(uuid4())},
            ).status_code
            == 409
        )
        listed = client.get(
            "/api/v1/mny/vendors",
            headers=staff_headers,
            params={"event_year": year, "stage": "accepted", "ids": str(ids[0])},
        ).json()
        assert listed["items"][0]["assigned_spot_labels"] == [spots[0]]
        assert len(messages) == 2 and len(codes) == 1
        assert "Confirmation #" in messages[1].body_text
        with Session(engine) as session:
            assert session.get(VendorSpot, (year, spots[0], ids[0])) is not None


@pytest.mark.integration
def test_test_mode_cannot_send_for_a_real_event(
    booking_data, database_url, monkeypatch, staff_auth
):
    engine, year, ids, _ = booking_data
    token = "fictional-token-" + uuid4().hex
    invitation_id = uuid4()
    with Session(engine) as session, session.begin():
        session.add(
            BookingInvitation(
                id=invitation_id,
                event_year=year,
                vendor_id=ids[0],
                email="vendor@example.org",
                token_hash=digest(token),
                expires_at=datetime.now(UTC) + timedelta(days=1),
                delivery_status="sent",
                code_sends=0,
                code_attempts=0,
            )
        )

    class FakeProvider:
        provider_name = "gmail"

        def send_email(self, message):
            pytest.fail("Test-mode request must not send for a real event")

    monkeypatch.setattr(
        "app.modules.mny.booking_access.ready_code_provider", lambda request: FakeProvider()
    )
    app = create_app(
        Settings(
            _env_file=None,
            database_url=database_url,
            app_env="test",
            email_test_mode=True,
            gmail_sender_email="vendors@aztecadancers.com",
            resend_booking_test_recipient="vendor@example.org",
            booking_code_secret="fictional-secret-that-is-at-least-32-characters",
            booking_public_origin="https://vendors.example.org",
            **staff_auth("staff-token"),
        )
    )
    with TestClient(app) as client:
        app.state.gmail_provider = FakeProvider()
        assert client.post(f"{API}/code", json={"token": token}).status_code == 403
        assert (
            client.post(
                f"{API}/staff/{ids[0]}/invite",
                params={"event_year": year},
                headers={"Authorization": "Bearer staff-token"},
                json={"request_id": str(uuid4())},
            ).status_code
            == 403
        )
    with Session(engine) as session:
        invitation = session.get(BookingInvitation, invitation_id)
        assert invitation.code_sends == 0
        assert invitation.code_hash is None
        assert invitation.revoked_at is None


@pytest.mark.integration
def test_test_mode_sends_only_to_configured_test_vendor(
    booking_data, database_url, monkeypatch, staff_auth
):
    engine, _, _, _ = booking_data
    ids = [uuid4(), uuid4()]
    other_token = "fictional-token-" + uuid4().hex
    other_invitation = uuid4()
    spot_id = f"TEST:{uuid4()}"
    captured = []

    class FakeProvider:
        provider_name = "gmail"

        def send_email(self, message):
            captured.append(message)

    monkeypatch.setattr(
        "app.modules.mny.booking_access.ready_code_provider", lambda request: FakeProvider()
    )
    with Session(engine) as session, session.begin():
        session.add(Spot(event_year=9999, id=spot_id, label="1", status="free"))
        for vendor_id, email in zip(ids, ["test@example.org", "other@example.org"], strict=True):
            session.add(
                VendorApplication(
                    id=vendor_id,
                    event_year=9999,
                    source="form_csv",
                    source_key=str(vendor_id),
                    business_name="Test vendor",
                    email=email,
                    responses={"test_fixture": True, "decision": {"status": "accepted"}},
                )
            )
        session.flush()
        for vendor_id in ids:
            set_entitlement(session, 9999, vendor_id, 1, uuid4())
        session.add(
            BookingInvitation(
                id=other_invitation,
                event_year=9999,
                vendor_id=ids[1],
                email="other@example.org",
                token_hash=digest(other_token),
                expires_at=datetime.now(UTC) + timedelta(days=1),
                delivery_status="sent",
                code_sends=0,
                code_attempts=0,
            )
        )

    try:
        app = create_app(
            Settings(
                _env_file=None,
                database_url=database_url,
                app_env="test",
                email_test_mode=True,
                gmail_sender_email="vendors@aztecadancers.com",
                email_test_recipient="test@example.org",
                resend_booking_test_recipient="test@example.org",
                booking_code_secret="fictional-secret-that-is-at-least-32-characters",
                booking_public_origin="https://vendors.example.org",
                **staff_auth("staff-token"),
            )
        )
        with TestClient(app) as client:
            app.state.gmail_provider = FakeProvider()
            for vendor_id, expected in zip(ids, [200, 403], strict=True):
                response = client.post(
                    f"{API}/staff/{vendor_id}/invite",
                    params={"event_year": 9999},
                    headers={"Authorization": "Bearer staff-token"},
                    json={"request_id": str(uuid4())},
                )
                assert response.status_code == expected
            assert len(captured) == 1
            assert captured[0].recipient_email == "test@example.org"
            assert captured[0].subject.startswith("[TEST]")
            assert client.post(f"{API}/code", json={"token": other_token}).status_code == 403
            assert len(captured) == 1
            token = re.search(r"/vendor-spots#([^\s]+)", captured[0].body_text).group(1)
            assert client.post(f"{API}/code", json={"token": token}).status_code == 200
            assert len(captured) == 2
            assert captured[1].recipient_email == "test@example.org"
            assert captured[1].subject.startswith("[TEST]")
            code = re.search(r"\b\d{6}\b", captured[1].body_text).group()
            verified = client.post(f"{API}/verify", json={"token": token, "code": code})
            headers = {"Authorization": f"Bearer {verified.json()['session_token']}"}
            assert client.post(f"{API}/start", headers=headers).status_code == 200
            assert client.get(f"{API}/spots", headers=headers).json()["confirmation_number"] is None
            payload = {"spot_ids": [spot_id]}
            assert client.post(f"{API}/hold", headers=headers, json=payload).status_code == 200
            first = client.post(f"{API}/confirm", headers=headers, json=payload)
            assert first.status_code == 200
            number = first.json()["confirmation_number"]
            assert re.fullmatch(r"[A-Z2-7]{8}", number)
            retry = client.post(f"{API}/confirm", headers=headers, json=payload)
            assert retry.json()["confirmation_number"] == number
            assert len(captured) == 3
            assert captured[2].recipient_email == "test@example.org"
            assert captured[2].subject == "[TEST] Mexica New Year | Vendor reservation confirmed"
            assert "the test workspace" in captured[2].body_text
            assert "Spot numbers 1" in captured[2].body_text
            assert f"Confirmation # {number}" in captured[2].body_text
            reopened = client.get(f"{API}/spots", headers=headers).json()
            assert reopened["confirmation_number"] == number
            rows = reopened["spots"]
            assert next(row for row in rows if row["id"] == spot_id)["status"] == "mine_reserved"
            with Session(engine) as session:
                assert session.get(VendorSpot, (9999, spot_id, ids[0])) is not None
                assert session.get(VendorSpot, (9999, spot_id, ids[1])) is None
    finally:
        with Session(engine) as session, session.begin():
            session.execute(delete(VendorSpot).where(VendorSpot.vendor_id.in_(ids)))
            session.execute(delete(BookingAllocation).where(BookingAllocation.vendor_id.in_(ids)))
            session.execute(delete(Spot).where(Spot.event_year == 9999, Spot.id == spot_id))
            session.execute(delete(BookingInvitation).where(BookingInvitation.vendor_id.in_(ids)))
            session.execute(delete(VendorEvent).where(VendorEvent.vendor_id.in_(ids)))
            session.execute(delete(VendorApplication).where(VendorApplication.id.in_(ids)))


@pytest.mark.integration
def test_private_selection_deadline_and_ownership(booking_data, database_url):
    engine, year, ids, spots = booking_data
    tokens = [uuid4().hex, uuid4().hex]
    end = datetime.now(UTC) + timedelta(minutes=1)
    with Session(engine) as session, session.begin():
        for vendor_id, token in zip(ids, tokens, strict=True):
            session.add(
                BookingInvitation(
                    id=uuid4(),
                    event_year=year,
                    vendor_id=vendor_id,
                    email="vendor@example.org",
                    token_hash=digest(uuid4().hex),
                    expires_at=end + timedelta(days=1),
                    session_hash=digest(token),
                    session_expires_at=end + timedelta(minutes=5),
                    selection_expires_at=end,
                    delivery_status="sent",
                )
            )
    app = create_app(Settings(_env_file=None, database_url=database_url, app_env="test"))
    owner, other = [{"Authorization": f"Bearer {token}"} for token in tokens]
    body = {"spot_ids": [spots[0]]}
    with TestClient(app) as client:
        hold = client.post(f"{API}/hold", headers=owner, json=body)
        assert datetime.fromisoformat(hold.json()["hold_expires_at"]) == end
        rows = client.get(f"{API}/spots", headers=other).json()["spots"]
        held = next(row for row in rows if row["id"] == spots[0])
        assert held["status"] == "held" and held["hold_expires_at"] is None
        assert str(ids[0]) not in str(rows)
        assert client.post(f"{API}/confirm", headers=other, json=body).status_code == 409
        with Session(engine) as session, session.begin():
            invitation = session.scalar(
                select(BookingInvitation).where(BookingInvitation.vendor_id == ids[0])
            )
            invitation.selection_expires_at = datetime.now(UTC) - timedelta(seconds=1)
        for action in ("start", "hold", "confirm"):
            assert client.post(f"{API}/{action}", headers=owner, json=body).status_code == 401
        assert client.get(f"{API}/spots", headers=owner).status_code == 401
        with Session(engine) as session:
            assert session.scalar(select(VendorSpot).where(VendorSpot.spot_id == spots[0])) is None


@pytest.mark.integration
def test_vendor_picks_must_stay_together_across_holds_and_confirmations(booking_data):
    engine, year, ids, spots = booking_data
    with Session(engine) as session:
        vendor_id = ids[0]
        set_entitlement(session, year, vendor_id, 3, uuid4())
        for number, spot_id in enumerate(spots, start=1):
            session.get(Spot, (year, spot_id)).label = str(number)
        session.flush()
        with pytest.raises(BookingError, match="spots_not_adjacent"):
            hold_spots(session, year, vendor_id, spots[::2])
        hold_spots(session, year, vendor_id, spots[:1])
        with pytest.raises(BookingError, match="spots_not_adjacent"):
            hold_spots(session, year, vendor_id, spots[2:])
        hold_spots(session, year, vendor_id, spots[::-1])
        with pytest.raises(BookingError, match="spots_not_adjacent"):
            confirm_spots(session, year, vendor_id, spots[::2])
        confirm_spots(session, year, vendor_id, spots[:1])
        with pytest.raises(BookingError, match="spots_not_adjacent"):
            confirm_spots(session, year, vendor_id, spots[2:])
        confirm_spots(session, year, vendor_id, spots[1:])


@pytest.mark.integration
def test_consecutive_numbers_across_a_map_gap_are_separate(booking_data):
    from app.modules.mny.spot_inventory import SpotMap, SpotPosition

    engine, year, ids, spots = booking_data
    with Session(engine) as session:
        set_entitlement(session, year, ids[0], 2, uuid4())
        session.add(SpotMap(event_year=year, left=0, top=0, width=100, height=100))
        session.flush()
        for number, (spot_id, left) in enumerate(zip(spots, [0, 20, 76], strict=True), start=10):
            session.get(Spot, (year, spot_id)).label = str(number)
            session.add(
                SpotPosition(
                    event_year=year,
                    spot_id=spot_id,
                    left=left,
                    top=0,
                    width=17,
                    height=17,
                    rotation=0,
                )
            )
        session.flush()
        with pytest.raises(BookingError, match="spots_not_adjacent"):
            hold_spots(session, year, ids[0], spots[1:])
        hold_spots(session, year, ids[0], spots[:2])


@pytest.mark.integration
def test_spot_authorization_stays_with_application_and_year(booking_data):
    engine, year, ids, spots = booking_data
    actor = uuid4()
    with Session(engine) as session, session.begin():
        with pytest.raises(BookingError, match="vendor_not_found"):
            set_entitlement(session, year + 1, ids[0], 2, actor)
        set_entitlement(session, year, ids[0], 2, actor)
        session.expire_all()
        vendor = session.get(VendorApplication, ids[0])
        assert vendor.authorized_spots == 2
        assert vendor.spots_authorized_by == actor
        assert vendor.spots_authorized_at is not None
        hold_spots(session, year, ids[0], [spots[0]])
        set_entitlement(session, year, ids[0], 0, actor)
        assert session.get(BookingAllocation, (year, spots[0])) is None
        with pytest.raises(BookingError, match="not_authorized"):
            hold_spots(session, year, ids[0], [spots[0]])


@pytest.mark.integration
def test_completed_link_stays_inactive_after_adding_capacity(
    booking_data, database_url, staff_auth
):
    engine, year, ids, spots = booking_data
    token = "previously-issued-" + uuid4().hex
    with Session(engine) as session, session.begin():
        session.add(
            BookingInvitation(
                id=uuid4(),
                event_year=year,
                vendor_id=ids[0],
                email="vendor@example.org",
                token_hash=digest(token),
                expires_at=datetime.now(UTC) + timedelta(days=1),
                delivery_status="sent",
            )
        )
        session.add(VendorSpot(event_year=year, spot_id=spots[0], vendor_id=ids[0]))
    app = create_app(
        Settings(
            _env_file=None, app_env="test", database_url=database_url, **staff_auth("staff-token")
        )
    )
    with TestClient(app) as client:
        assert client.post(f"{API}/invitation", json={"token": token}).status_code == 401
        with Session(engine) as session, session.begin():
            set_entitlement(session, year, ids[0], 2, uuid4())
        assert client.post(f"{API}/invitation", json={"token": token}).status_code == 401


@pytest.mark.integration
def test_staff_assignment_closes_link_session_and_releases_hold(
    booking_data, database_url, staff_auth
):
    engine, year, ids, spots = booking_data
    token, access = uuid4().hex, uuid4().hex
    with Session(engine) as session, session.begin():
        set_entitlement(session, year, ids[0], 2, uuid4())
        session.add(
            BookingInvitation(
                id=uuid4(),
                event_year=year,
                vendor_id=ids[0],
                email="vendor@example.org",
                token_hash=digest(token),
                expires_at=datetime.now(UTC) + timedelta(days=1),
                session_hash=digest(access),
                session_expires_at=datetime.now(UTC) + timedelta(minutes=10),
                delivery_status="sent",
            )
        )
        hold_spots(session, year, ids[0], [spots[0]])
    app = create_app(
        Settings(
            _env_file=None, app_env="test", database_url=database_url, **staff_auth("staff-token")
        )
    )
    headers = {"Authorization": f"Bearer {access}"}
    with TestClient(app) as client:
        assert client.post(f"{API}/invitation", json={"token": token}).status_code == 200
        assert client.get(f"{API}/spots", headers=headers).status_code == 200
        result = client.put(
            f"/api/v1/mny/spots/{spots[1]}/assignment?event_year={year}",
            headers={"Authorization": "Bearer staff-token"},
            json={"vendor_id": str(ids[0])},
        )
        assert result.status_code == 200
        assert client.post(f"{API}/invitation", json={"token": token}).status_code == 401
        assert client.get(f"{API}/spots", headers=headers).status_code == 401
    with Session(engine) as session:
        assert session.get(BookingAllocation, (year, spots[0])) is None

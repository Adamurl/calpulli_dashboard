from datetime import UTC, datetime
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError

from app.core.config import Settings
from app.db.session import get_session
from app.main import create_app
from app.modules.mny.booking import BookingError, confirm_spots, hold_spots, set_entitlement
from app.modules.mny.models import VendorApplication
from app.modules.mny.outreach import candidates
from app.modules.mny.outreach_job_models import VendorEvent
from app.modules.mny.outreach_jobs import JobApproval
from app.modules.mny.router import get_statistics
from app.modules.mny.spot_inventory import Spot
from tests.test_mny_vendors import request_session
from tests.test_presentations_database import pg_session as pg_session  # noqa: F401


def vendor(year, *, test=False):
    return VendorApplication(
        id=uuid4(),
        event_year=year,
        source="form_csv",
        source_key=str(uuid4()),
        business_name="Fictional test vendor" if test else "Fictional vendor",
        email="fictional@example.org",
        responses={"test_fixture": True} if test else {},
    )


@pytest.mark.integration
def test_test_workspace_is_separate_and_cannot_use_real_spots(pg_session):
    real = vendor(2027)
    demo = vendor(9999, test=True)
    real_spot = Spot(event_year=2027, id="real", label="Real", status="free", price=None)
    demo_spot = Spot(event_year=9999, id="TEST:1", label="Test 1", status="free", price=None)
    pg_session.add_all([real, demo, real_spot, demo_spot])
    pg_session.flush()
    set_entitlement(pg_session, 9999, demo.id, 1, uuid4())
    before = get_statistics(pg_session, 2027).total_vendors
    assert get_statistics(pg_session, 9999).total_vendors == 1
    with pytest.raises(BookingError, match="spot_unavailable"):
        hold_spots(pg_session, 9999, demo.id, ["real"])
    hold_spots(pg_session, 9999, demo.id, ["TEST:1"])
    confirm_spots(pg_session, 9999, demo.id, ["TEST:1"])
    assert get_statistics(pg_session, 2027).total_vendors == before
    assert pg_session.scalar(select(Spot.status).where(Spot.id == "real")) == "free"
    assert candidates([real, demo], 9999) == []


@pytest.mark.integration
@pytest.mark.parametrize(
    "item",
    [vendor(9999), vendor(2027, test=True), Spot(event_year=9999, id="real", status="free")],
)
def test_database_rejects_misclassified_test_records(pg_session, item):
    with pytest.raises(IntegrityError), pg_session.begin_nested():
        pg_session.add(item)
        pg_session.flush()


def test_test_year_rejects_bulk_outreach():
    with pytest.raises(ValueError):
        JobApproval(
            template_id=uuid4(),
            revision=1,
            event_year=9999,
            vendor_ids=[uuid4()],
            approved=True,
            idempotency_key=uuid4(),
        )


@pytest.mark.integration
def test_only_test_vendor_history_can_be_reset(pg_session, database_url, staff_auth):
    demo = vendor(9999, test=True)
    real = vendor(2027)
    demo_id, real_id = demo.id, real.id
    demo.responses = {
        "test_fixture": True,
        "decision": {"status": "accepted"},
        "individual_email_sends": {"old": {"status": "sent"}},
    }
    pg_session.add_all([demo, real])
    pg_session.flush()
    set_entitlement(pg_session, 9999, demo.id, 1, uuid4())
    pg_session.add(
        VendorEvent(
            id=uuid4(),
            vendor_id=demo.id,
            event_year=9999,
            occurred_at=datetime.now(UTC),
            actor_kind="import",
            kind="application_received",
            details={},
        )
    )
    pg_session.commit()
    app = create_app(
        Settings(_env_file=None, database_url=database_url, **staff_auth("vendor-test-token"))
    )
    app.dependency_overrides[get_session] = request_session(pg_session)
    headers = {"Authorization": "Bearer vendor-test-token"}
    with TestClient(app) as client:
        assert (
            client.post(
                f"/api/v1/mny/vendors/{real_id}/test-reset",
                headers=headers,
                json={"stage": "accepted"},
            ).status_code
            == 404
        )
        response = client.post(
            f"/api/v1/mny/vendors/{demo_id}/test-reset", headers=headers, json={"stage": "hold"}
        )
    assert response.status_code == 200
    assert response.json()["stage"] == "hold"
    pg_session.refresh(demo)
    assert demo.authorized_spots == 0
    assert demo.spots_authorized_at is None
    assert demo.spots_authorized_by is None
    assert "individual_email_sends" not in response.json()["responses"]
    events = pg_session.scalars(select(VendorEvent).where(VendorEvent.vendor_id == demo_id)).all()
    assert len(events) == 1
    assert events[0].details["reset"] is True


@pytest.mark.integration
def test_booking_demo_is_repeatable_and_does_not_redirect_mail(pg_session):
    from app.imports.booking_demo import prepare

    prepare(pg_session, "test@example.org")
    pg_session.flush()
    prepare(pg_session, "test@example.org")
    pg_session.flush()
    with pytest.raises(SystemExit, match="does not match"):
        prepare(pg_session, "other@example.org")
    demo = pg_session.scalars(
        select(VendorApplication).where(VendorApplication.event_year == 9999)
    ).one()
    assert demo.email == "test@example.org"
    assert demo.responses["test_fixture"] is True
    spots = pg_session.scalars(select(Spot).where(Spot.event_year == 9999)).all()
    assert len(spots) == 24
    assert all(spot.id == f"TEST:{spot.label}" for spot in spots)

from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from app.core.config import Settings
from app.db.session import get_session
from app.main import create_app
from app.modules.mny.booking_email import render_booking_invitation
from app.modules.mny.models import VendorApplication
from app.modules.mny.outreach_job_models import VendorEvent
from app.modules.mny.vendor_events import add_vendor_event
from tests.conftest import STAFF_ID, UNAVAILABLE_URL
from tests.test_presentations_database import pg_session as pg_session  # noqa: F401

HEADERS = {"Authorization": "Bearer staff-token"}


@pytest.fixture
def event_client(pg_session, staff_auth):
    app = create_app(
        Settings(
            _env_file=None,
            database_url=UNAVAILABLE_URL,
            app_env="test",
            **staff_auth("staff-token"),
        )
    )

    def session_override():
        yield pg_session

    app.dependency_overrides[get_session] = session_override
    with TestClient(app) as client:
        yield client


def seed(session):
    vendor = VendorApplication(
        id=uuid4(),
        event_year=2027,
        source="form_csv",
        source_key=str(uuid4()),
        business_name="Fictional business",
        category=None,
        responses={},
    )
    session.add(vendor)
    session.commit()
    return vendor


@pytest.mark.integration
def test_single_stage_transition_attributed_exactly_once_without_profile_noise(
    pg_session, event_client
):
    vendor = seed(pg_session)
    route = f"/api/v1/mny/vendors/{vendor.id}"
    response = event_client.post(
        route + "/decision?event_year=2027",
        headers=HEADERS,
        json={"status": "accepted", "expected_stage": "applied"},
    )
    assert response.status_code == 200
    repeated = event_client.post(
        route + "/decision?event_year=2027",
        headers=HEADERS,
        json={"status": "accepted", "expected_stage": "applied"},
    )
    assert repeated.status_code == 200
    corrected = event_client.patch(
        route + "?event_year=2027", headers=HEADERS, json={"business_name": "Corrected business"}
    )
    assert corrected.status_code == 200
    events = pg_session.scalars(select(VendorEvent).where(VendorEvent.vendor_id == vendor.id)).all()
    assert len(events) == 1
    assert events[0].kind == "stage_changed"
    assert events[0].actor_id == STAFF_ID
    assert events[0].actor_kind == "staff"
    assert events[0].details == {"before": "applied", "after": "accepted"}


@pytest.mark.integration
def test_bulk_stage_events_share_transaction_and_idempotent_actions_produce_no_duplicates(
    pg_session, event_client
):
    first, second = seed(pg_session), seed(pg_session)
    payload = {
        "items": [
            {
                "id": str(vendor.id),
                "expected_stage": "applied",
                "expected_category": None,
                "stage": "hold",
            }
            for vendor in (first, second)
        ]
    }
    result = event_client.post(
        "/api/v1/mny/vendors/bulk-edit?event_year=2027", headers=HEADERS, json=payload
    )
    assert result.status_code == 200
    for item in payload["items"]:
        item["expected_stage"] = "hold"
    repeated = event_client.post(
        "/api/v1/mny/vendors/bulk-edit?event_year=2027", headers=HEADERS, json=payload
    )
    assert repeated.status_code == 200
    events = pg_session.scalars(
        select(VendorEvent).where(VendorEvent.vendor_id.in_([first.id, second.id]))
    ).all()
    assert len(events) == 2
    assert all(event.actor_id == STAFF_ID for event in events)
    pg_session.rollback()
    payload["items"][0].update(expected_stage="hold", stage="accepted")
    payload["items"][1].update(expected_stage="applied", stage="accepted")
    conflict = event_client.post(
        "/api/v1/mny/vendors/bulk-edit?event_year=2027", headers=HEADERS, json=payload
    )
    assert conflict.status_code == 409
    events = pg_session.scalars(
        select(VendorEvent).where(VendorEvent.vendor_id.in_([first.id, second.id]))
    ).all()
    assert len(events) == 2


@pytest.mark.integration
def test_payments_record_only_real_changes_and_event_api_is_private_paginated(
    pg_session, event_client
):
    vendor = seed(pg_session)
    route = f"/api/v1/mny/vendors/{vendor.id}"
    for payment in [5000, 5000, 0]:
        result = event_client.patch(
            route + "?event_year=2027", headers=HEADERS, json={"payment_paid_cents": payment}
        )
        assert result.status_code == 200
    response = event_client.get(route + "/events?event_year=2027&limit=1", headers=HEADERS)
    assert response.status_code == 200
    page = response.json()
    assert page["total"] == 2
    assert page["limit"] == 1
    assert page["items"][0]["kind"] == "payment_changed"
    assert page["items"][0]["details"] == {"before_cents": 5000, "after_cents": 0}
    assert page["items"][0]["actor_id"] == str(STAFF_ID)
    assert event_client.get(route + "/events?event_year=2027").status_code == 401
    assert event_client.get(route + "/events?event_year=2026", headers=HEADERS).status_code == 404


@pytest.mark.integration
def test_imported_application_event_has_explicit_actor_and_dedupes(pg_session):
    vendor = seed(pg_session)
    for _ in range(2):
        add_vendor_event(
            pg_session,
            vendor,
            "application_imported",
            actor_kind="import",
            details={"source": "form_csv"},
            dedupe_key=f"application:{vendor.id}",
        )
        pg_session.flush()
    events = pg_session.scalars(select(VendorEvent).where(VendorEvent.vendor_id == vendor.id)).all()
    assert len(events) == 1
    assert events[0].actor_id is None
    assert events[0].actor_kind == "import"


@pytest.mark.integration
def test_history_restores_known_signature_and_excludes_archived_attempts(pg_session, event_client):
    vendor = seed(pg_session)
    _, body = render_booking_invitation(vendor.contact_name, "[Private selection link omitted]")
    for kind in ("email_failed", "booking_invitation_issued"):
        add_vendor_event(
            pg_session,
            vendor,
            kind,
            actor_id=STAFF_ID,
            details={"archived_at": "2026-12-25T00:00:00Z"},
        )
    add_vendor_event(
        pg_session,
        vendor,
        "email_sent",
        actor_id=STAFF_ID,
        details={
            "purpose": "spot_selection",
            "body_text": body.text,
        },
    )
    add_vendor_event(
        pg_session,
        vendor,
        "email_sent",
        actor_id=STAFF_ID,
        details={"body_text": "<script>bad</script>"},
    )
    pg_session.commit()
    page = event_client.get(
        f"/api/v1/mny/vendors/{vendor.id}/events?event_year=2027", headers=HEADERS
    ).json()
    assert page["total"] == len(page["items"]) == 2
    custom, selection = [item["details"]["preview"] for item in page["items"]]
    assert custom["signature"] is None and "&lt;script&gt;" in custom["body_html"]
    assert selection["signature"]["logo"] is True
    assert "<ol>" in selection["body_html"]
    assert "Calpulli Tonalehqueh" not in selection["body_html"]


EMAILS = "/api/v1/mny/emails"


def test_sent_emails_require_staff_and_validate_filters(staff_auth):
    auth = staff_auth("staff-token")
    settings = Settings(_env_file=None, database_url=UNAVAILABLE_URL, app_env="test", **auth)
    with TestClient(create_app(settings)) as client:
        assert client.get(EMAILS).status_code == 401
        for params in (
            {"category": "unknown"},
            {"event_year": 1999},
            {"q": "x" * 201},
            {"limit": 101},
            {"offset": -1},
        ):
            assert client.get(EMAILS, headers=HEADERS, params=params).status_code == 422
        assert client.get(EMAILS, headers=HEADERS).status_code == 503
    with TestClient(create_app(settings.model_copy(update={"staff_user_ids": []}))) as client:
        assert client.get(EMAILS, headers=HEADERS).status_code == 403


@pytest.mark.integration
def test_sent_email_history_uses_campaign_year_and_safe_snapshots(pg_session, event_client):
    vendor = seed(pg_session)
    test_vendor = seed(pg_session)
    test_vendor.event_year = 9999
    test_vendor.responses = {"test_fixture": True}
    pg_session.flush()
    snapshot = {
        "subject": "Invitation 50%_Off",
        "recipient": "old@example.org",
        "body_text": "Welcome",
        "preview": {
            "body_html": "<p>Welcome</p>",
            "attachment_names": ["flyer.pdf"],
            "signature": None,
            "attachments": ["private data"],
        },
        "provider_message_id": "private",
    }
    for target, kind, details in (
        (test_vendor, "email_sent", snapshot),
        (vendor, "email_sent", {**snapshot, "campaign_year": 9999}),
        (vendor, "email_sent", {**snapshot, "archived_at": "2026-12-25T00:00:00Z"}),
        (vendor, "email_failed", snapshot),
        (vendor, "email_sent", {"purpose": "individual"}),
    ):
        add_vendor_event(pg_session, target, kind, actor_id=STAFF_ID, details=details)
    for purpose in ("approval", "spot_selection", "spot_confirmation", "individual"):
        add_vendor_event(
            pg_session,
            vendor,
            "email_sent",
            actor_id=STAFF_ID,
            details={"purpose": purpose, "body_text": "<legacy>"},
        )
    outreach = add_vendor_event(
        pg_session,
        vendor,
        "email_sent",
        actor_kind="worker",
        details={**snapshot, "campaign_year": 2028},
    )
    pg_session.commit()

    def get(**params):
        response = event_client.get(EMAILS, headers=HEADERS, params=params)
        assert response.status_code == 200
        assert response.headers["cache-control"] == "private, no-store"
        return response.json()

    page = get(q="fICTIONAL business")
    assert (page["total"], page["limit"], page["offset"]) == (5, 25, 0)
    assert [item["category"] for item in page["items"]] == [
        "outreach",
        "other",
        "spot_confirmation",
        "spot_selection",
        "application",
    ]
    sent = page["items"][0]
    assert sent == {
        "id": str(outreach.id),
        "vendor_id": str(vendor.id),
        "vendor_name": vendor.business_name,
        "occurred_at": outreach.occurred_at.isoformat().replace("+00:00", "Z"),
        "event_year": 2028,
        "category": "outreach",
        "details": {
            "subject": "Invitation 50%_Off",
            "recipient": "old@example.org",
            "body_text": "Welcome",
            "preview": {
                "body_html": "<p>Welcome</p>",
                "attachment_names": ["flyer.pdf"],
                "signature": None,
            },
        },
    }
    assert get(q="OLD@EXAMPLE")["items"] == [sent]
    assert get(q="%_oFF")["items"] == [sent]
    assert get(q="50%Off")["total"] == 0
    assert get(category="outreach", event_year=2027)["total"] == 0
    assert get(category="outreach", event_year=2028)["items"] == [sent]
    assert get(category="application")["items"] == [page["items"][-1]]
    assert get(event_year=2027, limit=1, offset=1) == {
        "total": 4,
        "limit": 1,
        "offset": 1,
        "items": [page["items"][2]],
    }
    assert page["items"][-1]["details"]["preview"]["body_html"] == "<p>&lt;legacy&gt;</p>"


@pytest.mark.integration
def test_vendor_detail_recognizes_only_active_sent_approvals_for_this_application(
    pg_session, event_client
):
    vendor, other = seed(pg_session), seed(pg_session)
    route = f"/api/v1/mny/vendors/{vendor.id}?event_year=2027"
    vendor.responses = {"decision": {"status": "accepted"}}
    approval = {"purpose": "approval"}
    for target, kind, details in (
        (other, "email_sent", approval),
        (vendor, "email_sent", {**approval, "archived_at": "2026-12-25T00:00:00Z"}),
        (vendor, "email_sent", {"purpose": "individual"}),
        (vendor, "email_failed", approval),
        (vendor, "email_uncertain", approval),
    ):
        add_vendor_event(pg_session, target, kind, actor_kind="import", details=details)
    pg_session.commit()
    before = event_client.get(route, headers=HEADERS).json()
    assert before["stage"] == "accepted"
    assert before["approval_email_sent"] is False

    add_vendor_event(pg_session, vendor, "email_sent", actor_kind="import", details=approval)
    pg_session.commit()
    after = event_client.get(route, headers=HEADERS).json()
    assert after["approval_email_sent"] is True
    assert after["responses"] == before["responses"]


@pytest.mark.integration
@pytest.mark.parametrize(
    ("legacy", "sends", "expected"),
    [
        ({"acceptance_email_sent": True}, {}, True),
        ({"acceptance_email_sent_at": "2026-12-25T00:00:00Z"}, {}, True),
        ({}, {"first": {"purpose": "approval", "status": "sent"}}, True),
        (
            {"acceptance_email_sent": False, "acceptance_email_sent_at": " "},
            {
                "first": {"purpose": "approval", "status": "uncertain"},
                "second": {"purpose": "individual", "status": "sent"},
            },
            False,
        ),
    ],
)
def test_vendor_detail_preserves_approval_history_in_responses(
    pg_session, event_client, legacy, sends, expected
):
    vendor = seed(pg_session)
    vendor.responses = {"legacy_vendor": legacy, "individual_email_sends": sends}
    pg_session.commit()
    response = event_client.get(f"/api/v1/mny/vendors/{vendor.id}?event_year=2027", headers=HEADERS)
    assert response.json()["approval_email_sent"] is expected

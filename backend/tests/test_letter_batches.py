from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import sessionmaker

from app.integrations.supabase_auth import AuthenticatedUser
from app.modules.mny.booking_email import PAYMENT_GUIDE
from app.modules.mny.segment_models import SegmentSelection, VendorSegment
from app.modules.mny.spot_inventory import Spot
from app.modules.mny.vendor_letters import APPLICATION
from tests.test_mny_outreach import GMAIL_CONFIG, HEADERS, outreach_app
from tests.test_outreach_jobs import Provider
from tests.test_presentations_database import pg_session as pg_session  # noqa: F401
from tests.test_vendor_letters import ORIGIN, ROOT, SEGMENTS, applicant

pytestmark = pytest.mark.integration
JOBS = "/api/v1/mny/outreach/jobs"
REMINDER = f"{ROOT}/booth_reminder"
INVITATION = f"{ROOT}/application_invitation"
RETURNING = f"{ROOT}/returning_spot"


@pytest.fixture
def batch_client(pg_session, staff_auth):
    app = outreach_app(staff_auth, **GMAIL_CONFIG, booking_public_origin=ORIGIN)
    with TestClient(app, headers=HEADERS) as client:
        app.state.session_factory = sessionmaker(
            bind=pg_session.connection(), join_transaction_mode="create_savepoint"
        )
        app.state.email_provider = Provider()
        yield client


def preview(client, path, segment):
    response = client.get(f"{path}/bulk-preview", params={"segment_id": segment})
    assert response.status_code == 200, response.text
    data = response.json()
    approval = {
        "segment_id": segment,
        "revision": data["revision"],
        "fingerprint": data["fingerprint"],
        "idempotency_key": str(uuid4()),
        "approved": True,
    }
    return data, approval


def queue(client, path, approval):
    response = client.post(f"{path}/bulk-send", json=approval)
    assert response.is_success, response.text
    return response.json()


def test_reviewed_invitation_uses_selected_history_and_rechecks_applications(
    batch_client, pg_session
):
    client = batch_client
    shared = applicant("shared", 2026)
    other = applicant("other", 2026)
    other.email = shared.email
    unknown = applicant("uncertain", 2026)
    unknown.source = "legacy_vendor"
    unknown.responses = {}
    both = applicant("both", 2026)
    duplicate = applicant("second", 2026)
    duplicate.email = both.email
    food = applicant("food", 2026)
    food.category = "FOOD"
    held = applicant("held", 2026)
    held.responses["decision"]["status"] = "hold"
    applied = applicant("applied", 2026)
    current = applicant("applied")
    current.email = "updated@example.org"
    ordinary = applicant("regular", 2026)
    selected = [shared, unknown, food, held, applied, both, duplicate]
    key = f"invite-reviewed-{uuid4()}"
    pg_session.add_all(
        [*selected, other, ordinary, current, VendorSegment(id=key, name="Reviewed")]
    )
    pg_session.flush()
    pg_session.add_all(SegmentSelection(segment_id=key, vendor_id=v.id) for v in selected)
    pg_session.flush()

    def audience(segment):
        return {row["id"] for row in preview(client, INVITATION, segment)[0]["recipients"]}

    assert audience("apply") == {str(ordinary.id), str(food.id)}
    assert audience(key) == {str(shared.id), str(unknown.id), str(food.id)}
    directory = client.get(SEGMENTS, params={"audience": "invitation"}).json()
    saved = next(s for s in directory["segments"] if s["id"] == key)
    assert set(saved["member_ids"]) == audience(key)
    path = f"{SEGMENTS}/{key}/members/{unknown.id}?audience=invitation"
    assert client.put(path, json={"included": False}).status_code == 204
    assert audience(key) == {str(shared.id), str(food.id)}
    assert client.put(path, json={"included": True}).status_code == 422

    _, approval = preview(client, INVITATION, key)
    job = queue(client, INVITATION, approval)
    pg_session.add_all([applicant("shared"), applicant("food")])
    pg_session.flush()
    assert client.post(f"{JOBS}/{job['id']}/process").is_success
    assert not client.app.state.email_provider.messages


def test_reminders_use_approved_current_contacts_after_yearly_changes(batch_client, pg_session):
    prior = applicant("weaver", 2026)
    prior.responses["legacy_vendor"] = {"spot_numbers": ["23"]}
    renamed = applicant("weaver", paid=0)
    renamed.business_name = "New Studio"
    moved = applicant("potter", paid=0)
    moved.email = "new@example.org"
    food = applicant("bakery", 2026)
    food.category = "FOOD"
    reclassified = applicant("bakery", paid=0)
    invalid = applicant("invalid", paid=0)
    invalid.email = "invalid"
    pg_session.add_all(
        [
            prior,
            renamed,
            applicant("potter", 2026),
            moved,
            food,
            reclassified,
            invalid,
            applicant("duplicate", paid=0),
            applicant("duplicate", paid=0),
        ]
    )
    pg_session.flush()

    review, _ = preview(batch_client, REMINDER, "unpaid")
    assert {(r["id"], r["email"]) for r in review["recipients"]} == {
        (str(v.id), v.email) for v in (renamed, moved, reclassified)
    }


def test_named_letters_keep_distinct_claims_and_deliver_reviewed_files(batch_client, pg_session):
    client = batch_client
    messages = client.app.state.email_provider.messages
    past = applicant("weaver", 2026)
    past.responses["legacy_vendor"] = {"spot_numbers": ["23", "24"]}
    pg_session.add_all(
        [past, *(Spot(event_year=2027, id=n, label=n, status="free") for n in ("23", "24"))]
    )
    pg_session.flush()

    def deliver(path, segment, vendor, files):
        review, payload = preview(client, path, segment)
        assert review["can_send"] is True
        assert review["attachment_names"] == [file.name for file in files]
        (recipient,) = review["recipients"]
        assert recipient["id"] == str(vendor.id)
        assert recipient["email"] == vendor.email
        job = queue(client, path, payload)
        assert job["intended_count"] == 1
        job_url = f"{JOBS}/{job['id']}"
        assert client.post(job_url + "/process").json()["pending"] is False
        message = messages[-1]
        assert message.subject == recipient["subject"]
        assert message.recipient_email == vendor.email
        assert message.attachments == files
        history = client.get(job_url + "/history").json()
        assert history["job"]["status"] == "complete"
        assert history["items"][0]["body_text"] == message.body_text
        return message

    invitation = deliver(INVITATION, "apply", past, ())
    assert invitation.body_html.count("href=") == 1 and APPLICATION in invitation.body_html
    current = applicant("weaver", paid=0)
    pg_session.add(current)
    pg_session.flush()
    reminder = deliver(REMINDER, "unpaid", current, (PAYMENT_GUIDE,))
    assert "Check attached PDF for instructions how to pay." in reminder.body_text
    assert "aztecadancers@gmail.com" not in reminder.body_text
    assert ORIGIN + "/vendor-map" in reminder.body_text
    pg_session.refresh(current)
    current.responses = {
        **current.responses,
        "staff_details": {"payment_paid_cents": 95000, "payment_subtotal_cents": 95000},
    }
    pg_session.flush()
    preference = deliver(RETURNING, "paid", current, ())
    assert "$" not in preference.body_text and "#23, #24" in preference.body_text
    assert ORIGIN + "/vendor-map" in preference.body_text and "?spots=" not in preference.body_text
    assert len(messages) == 3
    assert client.get(JOBS).json()["totals"]["sent"] == 3


def test_confirmation_is_idempotent_and_reserves_recipients_against_single_sends(
    batch_client, pg_session
):
    client = batch_client
    messages = client.app.state.email_provider.messages
    vendors = [applicant(name, paid=0) for name in ("clay", "textiles")]
    pg_session.add_all(vendors)
    pg_session.flush()
    review, payload = preview(client, REMINDER, "unpaid")
    assert {r["email"] for r in review["recipients"]} == {v.email for v in vendors}
    first = review["recipients"][0]
    individual = {
        "request_id": str(uuid4()),
        "recipient": first["email"],
        "template_key": "booth_reminder",
        "segment_id": "unpaid",
        "template_revision": review["revision"],
        "subject": first["subject"],
        "body_html": first["body_html"],
    }
    assert (
        client.post(REMINDER + "/bulk-send", json=payload | {"approved": False}).status_code == 422
    )
    job = queue(client, REMINDER, payload)
    assert queue(client, REMINDER, payload)["id"] == job["id"]
    duplicate = payload | {"idempotency_key": str(uuid4())}
    assert client.post(REMINDER + "/bulk-send", json=duplicate).status_code == 409
    single = f"/api/v1/mny/vendors/{first['id']}/email?event_year=2027"
    assert client.post(single, json=individual).status_code == 409
    assert not messages
    job_url = f"{JOBS}/{job['id']}"
    for count in (1, 2):
        result = client.post(job_url + "/process").json()
        assert result["processed"] and result["pending"] == (count < 2)
        assert len(messages) == count
        progress = client.get(job_url + "/history").json()["job"]["counts"]
        assert progress["sent"] == count and progress["queued"] == 2 - count
    assert not client.post(job_url + "/process").json()["processed"]
    assert client.post(single, json=individual | {"request_id": str(uuid4())}).status_code == 409
    assert len(messages) == 2
    assert {m.recipient_email for m in messages} == {v.email for v in vendors}
    vendors[0].email = "corrected@example.org"
    pg_session.flush()
    assert preview(client, REMINDER, "unpaid")[0]["recipients"] == []


def test_changed_review_and_new_payment_prevent_delivery(batch_client, pg_session):
    client = batch_client
    vendor = applicant("pottery", paid=0)
    pg_session.add(vendor)
    pg_session.flush()
    _, stale = preview(client, REMINDER, "unpaid")
    vendor.email = "changed@example.org"
    pg_session.flush()
    assert client.post(REMINDER + "/bulk-send", json=stale).status_code == 409
    review, approval = preview(client, REMINDER, "unpaid")
    assert review["recipients"][0]["email"] == vendor.email
    job = queue(client, REMINDER, approval)
    pg_session.refresh(vendor)
    vendor.responses = {
        **vendor.responses,
        "staff_details": {"payment_paid_cents": 95000, "payment_subtotal_cents": 95000},
    }
    pg_session.flush()
    job_url = f"{JOBS}/{job['id']}"
    assert client.post(job_url + "/process").is_success
    (item,) = client.get(job_url + "/history").json()["items"]
    assert item["status"] == "failed" and item["attempts"] == 0
    assert not client.app.state.email_provider.messages


def test_process_uses_only_the_requested_job_and_its_approved_revision(batch_client, pg_session):
    client = batch_client
    pg_session.add_all([applicant("new", paid=0), applicant("prior", 2026)])
    pg_session.flush()
    _, reminder = preview(client, REMINDER, "unpaid")
    waiting = queue(client, REMINDER, reminder)
    _, stale = preview(client, INVITATION, "apply")
    update = {
        "subject": "Invitation for {event_year}",
        "body_html": "<p>Hello {vendor_name}</p><p>{application_link}</p>",
        "revision": stale["revision"],
    }
    assert client.put(INVITATION, json=update).is_success
    assert client.post(INVITATION + "/bulk-send", json=stale).status_code == 409
    _, approval = preview(client, INVITATION, "apply")
    approved = queue(client, INVITATION, approval)
    update.update(subject="Changed after review", revision=approval["revision"])
    assert client.put(INVITATION, json=update).is_success
    assert client.post(f"{JOBS}/{approved['id']}/process").is_success
    (message,) = client.app.state.email_provider.messages
    assert message.recipient_email == "prior@example.org"
    assert message.subject == "Invitation for 2027"
    assert "Hello prior" in message.body_text
    assert client.get(f"{JOBS}/{waiting['id']}/history").json()["job"]["counts"]["queued"] == 1


def test_bulk_uses_selected_segment_and_rechecks_membership(batch_client, pg_session):
    client = batch_client
    selected, other = applicant("artist", paid=0), applicant("other", paid=0)
    pg_session.add_all([selected, other])
    pg_session.flush()
    segment = client.post(
        SEGMENTS, json={"name": "Artists", "member_ids": [str(selected.id)]}
    ).json()["id"]
    review, approval = preview(client, REMINDER, segment)
    assert [r["id"] for r in review["recipients"]] == [str(selected.id)]
    job = queue(client, REMINDER, approval)
    exclude = f"{SEGMENTS}/unpaid/members/{selected.id}"
    assert client.put(exclude, json={"included": False}).status_code == 204
    assert client.post(f"{JOBS}/{job['id']}/process").is_success
    assert client.get(JOBS).json()["totals"]["failed"] == 1
    assert not client.app.state.email_provider.messages


def test_bulk_requires_live_delivery_and_the_approving_staff_member(
    batch_client, pg_session, monkeypatch
):
    client = batch_client
    pg_session.add(applicant("invited", 2026))
    pg_session.flush()
    settings = client.app.state.settings
    settings.email_test_mode = True
    review, payload = preview(client, INVITATION, "apply")
    assert not review["can_send"]
    assert client.post(INVITATION + "/bulk-send", json=payload).status_code == 503
    settings.email_test_mode = False
    _, payload = preview(client, INVITATION, "apply")
    job = queue(client, INVITATION, payload)
    process = f"{JOBS}/{job['id']}/process"
    client.headers.clear()
    assert client.get(INVITATION + "/bulk-preview?segment_id=apply").status_code == 401
    assert client.post(INVITATION + "/bulk-send", json=payload).status_code == 401
    assert client.post(process).status_code == 401
    other = uuid4()
    settings.staff_user_ids = frozenset({other})
    monkeypatch.setattr(
        "app.core.security.verify_user", lambda *args, **kwargs: AuthenticatedUser(id=other)
    )
    assert client.post(process, headers=HEADERS).status_code in (403, 404)
    for suffix in ("", "/items", "/history"):
        assert client.get(f"{JOBS}/{job['id']}{suffix}", headers=HEADERS).status_code == 404
    assert not client.app.state.email_provider.messages


def test_full_invitation_list_sends_one_personalized_message_per_address(batch_client, pg_session):
    client = batch_client
    vendors = [applicant(f"studio{i}", 2026) for i in range(78)]
    pg_session.add_all(vendors)
    pg_session.flush()
    review, approval = preview(client, INVITATION, "apply")
    assert len(review["recipients"]) == len(vendors)
    job = queue(client, INVITATION, approval)
    assert not client.app.state.email_provider.messages
    target = f"{JOBS}/{job['id']}"
    for remaining in reversed(range(len(vendors))):
        result = client.post(target + "/process").json()
        assert result == {"pending": remaining > 0, "processed": True}
    messages = client.app.state.email_provider.messages
    assert len(messages) == len(vendors)
    expected = {row["email"]: row["body_html"] for row in review["recipients"]}
    assert {m.recipient_email for m in messages} == expected.keys()
    for message in messages:
        assert expected[message.recipient_email] in message.body_html
        assert not message.attachments
    assert client.get(target + "/history").json()["job"]["counts"]["sent"] == len(vendors)

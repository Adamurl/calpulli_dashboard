from base64 import b64decode
from pathlib import Path
from types import SimpleNamespace
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import sessionmaker

from app.db.session import get_session
from app.modules.mny.booking_email import DEFAULTS, GUIDE, PAYMENT_GUIDE
from app.modules.mny.spot_inventory import Spot
from app.modules.mny.vendor_letters import (
    APPLICATION,
    LETTERS,
    LetterDetails,
    recipients,
    render_letter,
)
from tests.test_mny_outreach import GMAIL_CONFIG, HEADERS, outreach_app, vendor
from tests.test_presentations_database import pg_session as pg_session  # noqa: F401

ROOT = "/api/v1/mny/vendor-templates"
SEGMENTS = "/api/v1/mny/outreach/segments"
ORIGIN = "https://events.example.org"


def test_outreach_names_are_independent_of_priority():
    assert [DEFAULTS[key].name for key in LETTERS] == [
        "Booth payment reminder",
        "Invitation to apply",
        "Returning vendor spot preference",
    ]


@pytest.mark.parametrize(("numbers", "label"), [(("23",), "#23"), (("23", "24"), "#23, #24")])
def test_returning_vendor_reply_options(numbers, label):
    template = DEFAULTS["returning_spot"]
    assert "booth_layout" not in template.fields
    subject, body = render_letter(template, LetterDetails("Alex", "Studio", numbers), ORIGIN)
    assert "#" not in subject and "2027" in subject
    assert "amount_paid" not in template.fields and "$" not in body
    spots = "Your 2026 spots</strong><br>" + label
    link = f'<a href="{ORIGIN}/vendor-map">Vendor Map</a>'
    assert body.index("Thank you for your payment") < body.index(spots) < body.index(link)
    assert body.index(link) < body.index("KEEP MY LOCATION")
    assert "more spots than last year" in body and "email you directly" in body
    assert "<strong>KEEP MY LOCATION</strong>" in body
    assert "<strong>CHOOSE A DIFFERENT SPOT</strong>" in body
    assert "all returning vendors have decided" in body
    assert "ft deep" not in body and "booth_layout" not in body


def test_letters_match_attachments_to_audience_and_samples_are_staff_only(staff_auth):
    root = Path(__file__).parents[2]
    guide = root / "frontend/public/vendor-guide-2027.pdf"
    payment = root / "backend/app/modules/mny/vendor-payment-guide-2027.pdf"
    assert b64decode(GUIDE.content_base64) == guide.read_bytes()
    assert b64decode(PAYMENT_GUIDE.content_base64) == payment.read_bytes()
    assert GUIDE.content_base64 != PAYMENT_GUIDE.content_base64
    with TestClient(outreach_app(staff_auth)) as client:
        for key in LETTERS:
            template = DEFAULTS[key]
            expected = {
                "application_invitation": [],
                "booth_reminder": [PAYMENT_GUIDE],
                "returning_spot": [],
            }[key]
            assert template.attachments == expected
            path = f"{ROOT}/{key}/sample"
            payload = template.model_dump(include={"subject", "body_html"})
            assert client.post(path, json=payload).status_code == 401
            assert client.get(f"{ROOT}/{key}/recipients").status_code == 401
            result = client.post(path, json=payload, headers=HEADERS).json()
            assert "{" not in result["body_html"]
            body = result["body_html"]
            assert ("Vendor Guide" in body) == (GUIDE in expected)
            assert ("attached PDF" in body) == (PAYMENT_GUIDE in expected)
            assert ("attached" in body.lower()) == bool(expected)
            if key == "application_invitation":
                assert "first-come, first-served" in body and "December 31, 2026" in body
                assert "have the option to keep their 2026 booth location" in body
                assert "change its orientation" in body
                assert body.endswith(
                    "<strong>Tlazocamati</strong> (thank you) for being part of our community.</p>"
                )
                assert body.count("href=") == 1
            assert ".pdf" not in body.lower()
            if key != "application_invitation":
                assert body.count(">Vendor Map</a>") == 1
                assert body.count("href=") == 1
            if key == "booth_reminder":
                assert '<a href="/vendor-map">Vendor Map</a>' in body
                assert body.count("Early pricing ends December 31, 2026.") == 1
                assert "pay in full by the deadline" in body
                assert "have the benefit to keep their 2026 booth location" in body
                assert "cannot extend backwards." in body and "<strong>RED</strong>" in body
                assert body.count("href=") == 1
                assert "for instructions how to pay" in body
                assert "Zelle" not in body and "James" not in body
                assert "<strong>Tlazocamati</strong> (thank you)," in body
            assert "2027" in result["subject"]
            assert "?spots=" not in body
            assert (APPLICATION in result["body_html"]) == (key == "application_invitation")
            payload["body_html"] += "<script>bad()</script>"
            assert client.post(path, json=payload, headers=HEADERS).status_code == 422


def applicant(name, year=2027, paid=None):
    record = vendor(year=year, email=f"{name}@example.org", category="ARTS_CRAFTS")
    record.business_name = name
    record.responses = {
        "decision": {"status": "accepted"},
        "staff_details": {"payment_paid_cents": paid, "payment_subtotal_cents": 95000},
    }
    return record


@pytest.mark.integration
def test_invitation_suppressed_after_application_and_payment_reminders_require_zero(pg_session):
    old = applicant("returning", 2026)
    food = applicant("food", 2026)
    food.category = "FOOD"
    partial = applicant("partial", paid=100)
    unknown = applicant("unknown")
    unpaid = applicant("unpaid", paid=0)
    complimentary = applicant("complimentary", paid=0)
    complimentary.responses["staff_details"]["payment_subtotal_cents"] = 0
    pg_session.add_all([old, food, partial, unknown, unpaid, complimentary])
    pg_session.flush()
    assert {v.id for v, _ in recipients(pg_session, "application_invitation")} == {old.id, food.id}
    assert [v for v, _ in recipients(pg_session, "booth_reminder")] == [unpaid]
    current = applicant("returning")
    current.email = "changed@example.org"
    current.responses = {}
    pg_session.add(current)
    pg_session.flush()
    assert [v for v, _ in recipients(pg_session, "application_invitation")] == [food]


@pytest.mark.integration
def test_reminder_segment_narrows_eligible_recipients(pg_session, staff_auth):
    selected = applicant("selected", paid=0)
    other = applicant("other", paid=0)
    paid = applicant("paid", paid=95000)
    pg_session.add_all([selected, other, paid])
    pg_session.flush()
    app = outreach_app(staff_auth, booking_public_origin=ORIGIN)
    app.dependency_overrides[get_session] = lambda: pg_session
    with TestClient(app, headers=HEADERS) as client:
        members = [str(selected.id), str(paid.id)]
        segment = client.post(SEGMENTS, json={"name": "Subset", "member_ids": members}).json()
        params = {"segment_id": segment["id"]}
        path = ROOT + "/booth_reminder"
        url = path + "/recipients"
        assert len(client.get(url, params={"segment_id": "unpaid"}).json()) == 2
        assert [v["id"] for v in client.get(url, params=params).json()] == [str(selected.id)]
        for invalid, status in [("paid", 409), ("apply", 404), ("unknown", 404), ("", 422)]:
            assert client.get(url, params={"segment_id": invalid}).status_code == status
        for ineligible in [paid, other]:
            draft = params | {"vendor_id": ineligible.id, "event_year": 2027}
            assert client.get(path + "/draft", params=draft).status_code == 409
        membership = f"{SEGMENTS}/unpaid/members/{selected.id}"
        assert client.put(membership, json={"included": False}).status_code == 204
        assert client.get(url, params=params).json() == []


@pytest.mark.integration
def test_paid_location_rechecked_before_delivery_without_attachments(pg_session, staff_auth):
    past = applicant("studio", 2026)
    past.responses["legacy_vendor"] = {"spot_numbers": ["24", "23"]}
    current = applicant("studio", paid=95000)
    current.contact_name = "Ana <Example>"
    spots = [Spot(event_year=2027, id=n, label=n, status="free") for n in ("23", "24")]
    pg_session.add_all([past, current, *spots])
    pg_session.flush()
    app = outreach_app(staff_auth, **GMAIL_CONFIG, booking_public_origin=ORIGIN)
    app.dependency_overrides[get_session] = lambda: pg_session
    captured = []
    with TestClient(app, headers=HEADERS) as client:
        app.state.session_factory = sessionmaker(
            bind=pg_session.connection(), join_transaction_mode="create_savepoint"
        )
        app.state.email_provider = SimpleNamespace(
            provider_name="gmail", send_email=captured.append
        )
        path = ROOT + "/returning_spot"
        params = {"vendor_id": current.id, "event_year": 2027, "segment_id": "paid"}
        assert client.get(path + "/recipients").json()[0]["id"] == str(current.id)
        result = client.get(path + "/draft", params=params).json()
        assert result["attachment_names"] == []
        body = result["body_html"]
        assert "Ana &lt;Example&gt;" in body and "$" not in body
        assert "#" not in result["subject"]
        assert "#23, #24" in body and "?spots=" not in body
        assert "selection_link" not in body
        send = f"/api/v1/mny/vendors/{current.id}/email?event_year=2027"
        data = {
            "request_id": str(uuid4()),
            "recipient": current.email,
            "template_key": "returning_spot",
            "segment_id": "paid",
            "template_revision": result["revision"],
            "subject": result["subject"],
            "body_html": body,
        }
        assert (
            client.post(send, json=data | {"body_html": body.replace("#24", "#55")}).status_code
            == 409
        )
        spots[0].status = "reserved"
        pg_session.flush()
        assert client.post(send, json=data).status_code == 409
        assert not captured
        spots[0].status = "free"
        pg_session.flush()
        assert client.post(send, json=data).json() == {"status": "sent"}
        assert client.post(send, json=data | {"request_id": str(uuid4())}).status_code == 409
        (message,) = captured
        assert not message.attachments
        assert "Vendor Guide" not in message.body_text and "Booth Pricing" not in message.body_text
        assert ".pdf" not in message.body_text.lower()
        assert ORIGIN + "/vendor-map" in message.body_text and "?spots=" not in message.body_text


@pytest.mark.integration
def test_historical_claim_and_disagreeing_spots_are_held_for_review(pg_session):
    old = applicant("alias", 2026)
    earlier = applicant("alias", 2025)
    earlier.responses = {"outreach": {"2027": {"status": "delivery_unknown"}}}
    past = applicant("conflict", 2026)
    past.responses.update(
        {
            "legacy_vendor": {"spot_numbers": ["23"]},
            "linked_spots": [{"spot": {"label": "24"}}],
        }
    )
    paid = applicant("conflict", paid=95000)
    spots = [Spot(event_year=2027, id=n, label=n, status="free") for n in ("23", "24")]
    pg_session.add_all([old, earlier, past, paid, *spots])
    pg_session.flush()
    assert not recipients(pg_session, "application_invitation")
    assert not recipients(pg_session, "returning_spot")


@pytest.mark.integration
def test_invitation_directory_is_isolated_and_exclusions_apply_to_custom_lists(
    pg_session, staff_auth
):
    old = applicant("former", 2026)
    old.category = "FOOD"
    current = applicant("current")
    held = applicant("held", 2026)
    held.category = "FOOD HOLD"
    pg_session.add_all([old, current, held])
    pg_session.flush()
    app = outreach_app(staff_auth, booking_public_origin=ORIGIN)
    app.dependency_overrides[get_session] = lambda: pg_session
    with TestClient(app, headers=HEADERS) as client:
        invitations = SEGMENTS + "?audience=invitation"
        directory = client.get(invitations).json()
        assert [(c["year"], c["id"]) for c in directory["contacts"]] == [(2026, str(old.id))]
        assert [s["id"] for s in directory["segments"]] == ["apply"]
        for invalid in [current, held]:
            payload = {"name": "Invalid", "member_ids": [str(invalid.id)]}
            assert client.post(invitations, json=payload).status_code == 422
        payload = {"name": "Past applicants", "member_ids": [str(old.id)]}
        key = client.post(invitations, json=payload).json()["id"]
        assert key.startswith("invite-")
        assert {s["id"] for s in client.get(SEGMENTS).json()["segments"]}.isdisjoint({"apply", key})
        for segment in ["apply", key]:
            path = f"{SEGMENTS}/{segment}/members/{old.id}"
            assert client.put(path, json={"included": False}).status_code == 404
        path = f"{SEGMENTS}/apply/members/{old.id}?audience=invitation"
        assert client.put(path, json={"included": False}).status_code == 204
        excluded = client.get(invitations).json()["segments"][0]
        assert excluded["member_ids"] == [] and excluded["excluded_ids"] == [str(old.id)]
        url = ROOT + "/application_invitation/recipients"
        assert client.get(url, params={"segment_id": "unpaid"}).status_code == 404
        for params in [{}, {"segment_id": key}, {"segment_id": "apply"}]:
            assert client.get(url, params=params).json() == []
        assert client.put(path, json={"included": True}).status_code == 204
        assert client.get(url, params={"segment_id": key}).json()[0]["id"] == str(old.id)


@pytest.mark.integration
def test_invitation_rechecks_new_applications_and_records_delivery(pg_session, staff_auth):
    old = applicant("weaver", 2026)
    pg_session.add(old)
    pg_session.flush()
    app = outreach_app(staff_auth, **GMAIL_CONFIG, booking_public_origin=ORIGIN)
    app.dependency_overrides[get_session] = lambda: pg_session
    captured = []
    with TestClient(app, headers=HEADERS) as client:
        app.state.session_factory = sessionmaker(
            bind=pg_session.connection(), join_transaction_mode="create_savepoint"
        )
        app.state.email_provider = SimpleNamespace(
            provider_name="gmail", send_email=captured.append
        )
        path = ROOT + "/application_invitation"
        members = [str(old.id)]
        audience = {"audience": "invitation"}
        segment = client.post(
            SEGMENTS, params=audience, json={"name": "Artists", "member_ids": members}
        ).json()["id"]
        params = {"vendor_id": old.id, "event_year": 2026, "segment_id": segment}
        draft = client.get(path + "/draft", params=params).json()
        assert draft["attachment_names"] == []
        assert "2027" in draft["subject"] and APPLICATION in draft["body_html"]
        send = f"/api/v1/mny/vendors/{old.id}/email?event_year=2026"
        payload = {
            "request_id": str(uuid4()),
            "recipient": old.email,
            "template_key": "application_invitation",
            "segment_id": segment,
            "template_revision": draft["revision"],
            "subject": draft["subject"],
            "body_html": draft["body_html"],
        }
        membership = f"{SEGMENTS}/{segment}/members"
        change = {"member_ids": members, "included": False}
        assert client.put(membership, params=audience, json=change).status_code == 204
        assert client.get(path + "/draft", params=params).status_code == 409
        assert client.post(send, json=payload).status_code == 409
        assert not captured
        change["included"] = True
        assert client.put(membership, params=audience, json=change).status_code == 204
        applied = applicant("weaver")
        pg_session.add(applied)
        pg_session.flush()
        assert client.post(send, json=payload).status_code == 409
        assert not captured
        pg_session.delete(applied)
        pg_session.flush()
        assert client.post(send, json=payload).json() == {"status": "sent"}
        assert len(captured) == 1
        assert not captured[0].attachments
        assert captured[0].body_html.count("href=") == 1
        assert APPLICATION in captured[0].body_html
        assert client.get(path + "/recipients").json() == []
        pg_session.refresh(old)
        assert old.responses["outreach"]["2027"]["status"] == "sent"
        assert (
            old.responses["individual_email_sends"][payload["request_id"]]["segment_id"] == segment
        )


@pytest.mark.integration
def test_paid_vendor_can_receive_only_a_reviewed_single_segment_test(pg_session, staff_auth):
    paid = applicant("paid", paid=95000)
    other = applicant("other", paid=0)
    pg_session.add_all([paid, other])
    pg_session.flush()
    app = outreach_app(staff_auth, **GMAIL_CONFIG, booking_public_origin=ORIGIN)
    app.dependency_overrides[get_session] = lambda: pg_session
    captured = []
    with TestClient(app, headers=HEADERS) as client:
        app.state.email_provider = SimpleNamespace(
            provider_name="gmail", send_email=captured.append
        )
        path = ROOT + "/booth_reminder"
        segment = client.post(SEGMENTS, json={"name": "Test", "member_ids": [str(paid.id)]}).json()[
            "id"
        ]
        params = {"segment_id": segment}
        assert not client.get(path + "/recipients", params=params).json()
        assert client.get(path + "/test-preview", params={"segment_id": "paid"}).status_code == 409
        review = client.get(path + "/test-preview", params=params).json()
        assert review["can_test"] and review["email"] == paid.email
        payload = params | {"fingerprint": review["fingerprint"]}
        assert not captured
        assert (
            client.post(path + "/test", json=payload | {"recipient": other.email}).status_code
            == 422
        )
        assert client.post(path + "/test", json=payload).status_code == 200
        assert len(captured) == 1
        message = captured[0]
        assert message.subject == "[TEST] " + review["subject"]
        assert message.recipient_email == paid.email
        assert message.attachments == (PAYMENT_GUIDE,)
        assert ORIGIN + "/vendor-map" in message.body_html
        paid.email = "changed@example.org"
        pg_session.flush()
        assert client.post(path + "/test", json=payload).status_code == 409
        assert (
            client.put(
                f"{SEGMENTS}/{segment}/members/{other.id}", json={"included": True}
            ).status_code
            == 204
        )
        assert client.get(path + "/test-preview", params=params).status_code == 409
        assert client.post(path + "/test", json=payload).status_code == 409
        assert len(captured) == 1

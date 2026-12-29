from types import SimpleNamespace
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import sessionmaker

from app.db.session import get_session
from app.integrations.gmail import ProviderError
from app.modules.mny.booking import set_entitlement
from app.modules.mny.booking_email import (
    DEFAULTS,
    read_template,
    render_booking_invitation,
    validate_edit,
)
from tests.test_mny_outreach import GMAIL_CONFIG, HEADERS, outreach_app, vendor
from tests.test_presentations_database import pg_session as pg_session  # noqa: F401

API = "/api/v1/mny/vendor-templates"
PDF = {"name": "instructions.pdf", "content_type": "application/pdf", "content_base64": "JVBERi0x"}


def test_template_defaults_and_required_fields():
    assert set(DEFAULTS) == {
        "booth_reminder",
        "application_invitation",
        "returning_spot",
        "approval",
        "declined",
        "individual",
        "payment",
        "selection",
        "verification",
        "receipt",
    }
    assert "greeting" not in DEFAULTS["selection"].fields
    assert "Hello {contact_name}," in DEFAULTS["selection"].body_html
    for key, template in DEFAULTS.items():
        validate_edit(key, template)
        for field in template.required:
            for replacement in ("", f"{{{field}}}{{{field}}}"):
                with pytest.raises(ValueError):
                    validate_edit(
                        key,
                        template.model_copy(
                            update={
                                "body_html": template.body_html.replace(
                                    "{" + field + "}", replacement
                                )
                            }
                        ),
                    )


@pytest.mark.integration
def test_saved_vendor_templates_require_staff_and_render_current_revision(pg_session, staff_auth):
    app = outreach_app(staff_auth)
    app.dependency_overrides[get_session] = lambda: pg_session
    record = vendor(email=f"{uuid4()}@example.org")
    record.contact_name = "Example <Staff>"
    pg_session.add(record)
    pg_session.flush()
    with TestClient(app) as client:
        assert client.get(API).status_code == 401
        templates = client.get(API, headers=HEADERS).json()
        assert {item["key"] for item in templates} == set(DEFAULTS)
        assert client.get(API + "/hold", headers=HEADERS).status_code == 422
        path = API + "/selection"
        payload = {
            "revision": 0,
            "subject": "Choose a space",
            "body_html": "<p>{contact_name}</p><p>{selection_link}</p>",
            "signature": {"name": "Team", "logo": False},
        }
        assert client.put(path, json=payload).status_code == 401
        for invalid in (
            "<img src=x>{selection_link}",
            "{bad}{selection_link}",
            "{selection_link}{selection_link}",
        ):
            assert (
                client.put(path, headers=HEADERS, json=payload | {"body_html": invalid}).status_code
                == 422
            )
        result = client.put(path, headers=HEADERS, json=payload)
        assert result.status_code == 200
        assert result.json()["revision"] == 1
        assert client.put(path, headers=HEADERS, json=payload).status_code == 409
        assert (
            client.put(path, headers=HEADERS, json=payload | {"revision": 1}).json()
            == result.json()
        )
        template = read_template(pg_session, "selection")
        subject, body = render_booking_invitation(
            record.contact_name, "https://example.org/#mock", template=template
        )
        assert subject == "Choose a space"
        assert "Example &lt;Staff&gt;" in body.html
        assert "https://example.org/#mock" in body.text
        assert body.text.endswith("Team") and body.logo is None
        letter = payload | {
            "subject": "Update {event_year}",
            "body_html": "<p>Hi {contact_name}</p>",
        }
        assert client.put(API + "/individual", headers=HEADERS, json=letter).status_code == 200
        preview = client.get(
            API + "/individual/draft",
            params={"vendor_id": record.id, "event_year": record.event_year},
            headers=HEADERS,
        ).json()
        assert preview["body_html"] == "<p>Hi Example &lt;Staff&gt;</p>"
        assert preview["subject"] == "Update 2026"
        assert preview["signature"]["name"] == "Team"


@pytest.mark.integration
def test_invitation_uses_reviewed_template(pg_session, staff_auth):
    app = outreach_app(
        staff_auth,
        booking_public_origin="https://vendors.example.org",
        booking_code_secret="a" * 32,
        email_test_mode=True,
        resend_booking_test_recipient="test@example.org",
        gmail_sender_email="vendors@aztecadancers.com",
        email_test_recipient="test@example.org",
    )
    record = vendor(year=9999, email="test@example.org")
    record.source = "form_csv"
    record.responses = {"test_fixture": True, "decision": {"status": "accepted"}}
    pg_session.add(record)
    pg_session.flush()
    set_entitlement(pg_session, 9999, record.id, 1, uuid4())
    pg_session.flush()
    factory = sessionmaker(bind=pg_session.connection(), join_transaction_mode="create_savepoint")
    captured = []
    with TestClient(app, headers=HEADERS) as client:
        app.state.gmail_provider = SimpleNamespace(
            provider_name="gmail", send_email=captured.append
        )
        app.state.session_factory = factory
        edit = {
            "revision": 0,
            "subject": "Reserve a space",
            "body_html": "<p>Reserve here {selection_link}</p>",
            "signature": {"name": "Example team", "logo": False},
            "attachments": [PDF],
        }
        assert client.put(API + "/selection", json=edit).status_code == 200
        path = f"/api/v1/mny/booking/staff/{record.id}"
        preview = client.get(path + "?event_year=9999").json()["preview"]
        assert preview["subject"] == edit["subject"]
        assert preview["attachments"] == [PDF]
        assert preview["attachment_names"] == [PDF["name"]]
        assert preview["attachment_bytes"] == 6
        assert "[Private selection link]" in preview["body_html"]
        invite = path + "/invite?event_year=9999"
        request = {"request_id": str(uuid4()), "template_revision": 0}
        app.state.settings.gmail_sender_email = "other@example.org"
        assert client.post(invite, json=request).status_code == 503
        app.state.settings.gmail_sender_email = "vendors@aztecadancers.com"
        assert client.post(invite, json=request).status_code == 409
        assert not captured
        request["template_revision"] = preview["revision"]
        app.state.settings.email_test_recipient = "other@example.org"
        assert client.post(invite, json=request).status_code == 403
        assert not captured
        app.state.settings.email_test_recipient = "test@example.org"
        assert client.post(invite, json=request).json() == {"status": "sent"}
        (message,) = captured
        assert message.subject == "[TEST] Reserve a space"
        assert [item.model_dump() for item in message.attachments] == [PDF]
        assert "Reserve here" in message.body_text
        assert "https://vendors.example.org/vendor-spots#" in message.body_text
        assert message.body_text.endswith("Example team")

        override = {
            "subject": "Your invitation",
            "body_html": "<p>Pick a spot {selection_link}</p>",
            "signature": None,
            "attachments": [PDF | {"name": "map.pdf"}],
        }
        request["request_id"] = str(uuid4())
        for invalid in (
            "Missing link",
            "{selection_link}{selection_link}",
            "<img>{selection_link}",
        ):
            request["edit"] = override | {"body_html": invalid}
            assert client.post(invite, json=request).status_code == 422
        assert len(captured) == 1
        request["edit"] = override
        assert client.post(invite, json=request).json() == {"status": "sent"}
        edited = captured[-1]
        assert edited.subject == "[TEST] Your invitation"
        assert "Pick a spot https://vendors.example.org/vendor-spots#" in edited.body_text
        assert "Example team" not in edited.body_text
        assert [file.name for file in edited.attachments] == ["map.pdf"]
        assert client.get(path + "?event_year=9999").json()["preview"] == preview

        def reject(message):
            raise ProviderError("gmail_permission_denied", "private detail", False)

        app.state.gmail_provider.send_email = reject
        request["request_id"] = str(uuid4())
        assert client.post(invite, json=request).json() == {
            "status": "failed",
            "error_code": "gmail_permission_denied",
        }


@pytest.mark.integration
def test_approval_files_are_reviewed_bounded_and_sent_once(pg_session, staff_auth):
    app = outreach_app(staff_auth, **GMAIL_CONFIG)
    record = vendor(email="staff@example.org")
    record.source = "form_csv"
    record.responses = {"decision": {"status": "accepted"}}
    pg_session.add(record)
    pg_session.flush()
    factory = sessionmaker(bind=pg_session.connection(), join_transaction_mode="create_savepoint")
    captured = []
    path = API + "/approval"
    edit = {"subject": "Accepted", "body_html": "<p>Hello!</p>", "attachments": [PDF]}
    with TestClient(app) as client:
        app.state.session_factory = factory
        app.state.email_provider = SimpleNamespace(
            provider_name="gmail", send_email=captured.append
        )
        assert client.get(path).status_code == 401
        client.headers.update(HEADERS)
        for bad in ({"name": "../file.pdf"}, {"name": "virus.exe"}, {"content_base64": "????"}):
            invalid = edit | {"attachments": [PDF | bad]}
            assert client.put(path, json=invalid).status_code == 422
        saved = client.put(path, json=edit).json()
        assert saved["revision"] == 1
        assert client.get(path).json()["attachments"] == [PDF]
        assert all("attachments" not in item for item in client.get(API).json())
        draft = client.get(
            path + "/draft", params={"vendor_id": record.id, "event_year": 2026}
        ).json()
        assert draft["attachment_names"] == [PDF["name"]]
        assert "attachments" not in draft
        send = f"/api/v1/mny/vendors/{record.id}/email?event_year=2026"
        payload = {
            "request_id": str(uuid4()),
            "recipient": record.email,
            "purpose": "approval",
            "subject": draft["subject"],
            "body_html": draft["body_html"],
        }
        assert client.post(send, json=payload).status_code == 409
        payload["template_revision"] = draft["revision"]
        assert client.post(send, json=payload | {"attachments": [PDF] * 8}).status_code == 422
        assert not captured
        extra = PDF | {"name": "event.pdf"}
        assert client.post(send, json=payload | {"attachments": [extra]}).json() == {
            "status": "sent"
        }
        assert client.post(send, json=payload).status_code == 409
        (message,) = captured
        assert [item.model_dump() for item in message.attachments] == [PDF, extra]
        removed = client.put(path, json=edit | {"revision": 1, "attachments": []}).json()
        assert removed["attachments"] == [] and removed["revision"] == 2
        history = client.get(f"/api/v1/mny/vendors/{record.id}/events?event_year=2026").json()
        preview = history["items"][0]["details"]["preview"]
        assert preview == {
            "body_html": draft["body_html"],
            "signature": draft["signature"],
            "attachment_names": [PDF["name"], extra["name"]],
        }


@pytest.mark.integration
def test_payment_confirmation_requires_settlement_at_preview_and_send(pg_session, staff_auth):
    app = outreach_app(staff_auth, **GMAIL_CONFIG)
    record = vendor(year=2027, email="paid@example.org", category="ARTS_CRAFTS")
    record.source = "form_csv"
    record.responses = {"decision": {"status": "accepted"}}
    pg_session.add(record)
    pg_session.flush()
    app.dependency_overrides[get_session] = lambda: pg_session
    path = API + "/payment/draft"
    params = {"vendor_id": record.id, "event_year": 2027}
    captured = []
    with TestClient(app, headers=HEADERS) as client:
        app.state.session_factory = sessionmaker(
            bind=pg_session.connection(), join_transaction_mode="create_savepoint"
        )
        app.state.email_provider = SimpleNamespace(
            provider_name="gmail", send_email=captured.append
        )
        assert client.get(path, params=params).status_code == 409
        record.responses = {
            **record.responses,
            "staff_details": {"payment_paid_cents": 50000, "payment_subtotal_cents": 50000},
        }
        pg_session.flush()
        draft = client.get(path, params=params).json()
        assert draft["subject"] == "Payment confirmed for Mexica New Year 2027"
        assert "December 31" in draft["body_html"] and "another email" in draft["body_html"]
        assert "deadline in that email" in draft["body_html"]
        assert "selection_link" not in draft["body_html"]
        record.responses = {"decision": {"status": "accepted"}}
        pg_session.flush()
        response = client.post(
            f"/api/v1/mny/vendors/{record.id}/email?event_year=2027",
            json={
                "request_id": str(uuid4()),
                "recipient": record.email,
                "template_key": "payment",
                "subject": draft["subject"],
                "body_html": draft["body_html"],
            },
        )
        assert response.status_code == 409
        assert not captured

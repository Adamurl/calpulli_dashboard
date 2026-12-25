from uuid import uuid4

import pytest
from fastapi.testclient import TestClient

from app.core.config import Settings
from app.integrations.gmail import ProviderError, SendResult
from app.main import create_app
from app.modules.mny.models import VendorApplication
from app.modules.mny.outreach import candidates
from tests.conftest import UNAVAILABLE_URL

API = "/api/v1/mny/outreach"
HEADERS = {"Authorization": "Bearer staff-token"}
PDF = {
    "name": "packet.pdf",
    "content_type": "application/pdf",
    "content_base64": "JVBERi0xLjQKJSVFT0YK",
}
GMAIL_CONFIG = {
    "email_provider": "gmail",
    "email_test_mode": False,
    "google_client_id": "fictional-client",
    "google_client_secret": "fictional-secret",
    "google_refresh_token": "fictional-refresh",
    "gmail_sender_email": "sender@example.org",
}


def vendor(year=2026, email="old@example.org", **values):
    return VendorApplication(
        id=uuid4(),
        event_year=year,
        source="legacy_vendor",
        source_key=str(uuid4()),
        email=email,
        business_name="Returning vendor",
        contact_name="Vendor contact",
        responses={},
        **values,
    )


def outreach_app(staff_auth, **settings):
    app = create_app(
        Settings(
            _env_file=None,
            database_url=UNAVAILABLE_URL,
            app_env="test",
            **staff_auth("staff-token"),
            **settings,
        )
    )
    return app


def test_candidates_exclude_current_applicants_and_invalid_addresses_and_deduplicate():
    newest = vendor(email=" Duplicate@Example.org ")
    records = [
        vendor(email="ALREADY@example.org"),
        vendor(year=2027, email="already@example.org"),
        vendor(email=None),
        vendor(email="invalid"),
        vendor(year=2025, email="duplicate@example.org"),
        newest,
        vendor(year=2028, email="future@example.org"),
    ]
    result = candidates(records, 2027)
    assert len(result) == 1
    assert result[0].id == newest.id
    assert result[0].email == "duplicate@example.org"
    assert result[0].previous_event_year == 2026
    assert result[0].status == "ready"


def test_previous_delivery_blocks_equivalent_historical_contact():
    previous = vendor(year=2025)
    previous.responses = {"outreach": {"2027": {"status": "sent"}}}
    result = candidates([vendor(), previous], 2027)
    assert result[0].status == "sent"


@pytest.mark.parametrize("path", ["", "/test", "/send"])
def test_outreach_requires_staff(staff_auth, path):
    app = outreach_app(staff_auth)
    with TestClient(app) as client:
        response = (
            client.get(API + "?event_year=2027") if not path else client.post(API + path, json={})
        )
    assert response.status_code == 401


def test_test_mode_restricts_recipient_and_never_claims_customer_delivery(staff_auth):
    app = outreach_app(staff_auth, email_test_recipient="review@example.org")
    with TestClient(app) as client:
        provider = app.state.email_provider
        response = client.post(
            API + "/test",
            headers=HEADERS,
            json={"subject": "Invitation", "body_text": "Please apply again."},
        )
        assert response.status_code == 200
        assert response.json() == {"status": "mock", "recipient": "review@example.org"}
        assert len(provider.messages) == 1
        assert provider.messages[0].recipient_email == "review@example.org"
        rejected = client.post(
            API + "/test",
            headers=HEADERS,
            json={
                "subject": "Invitation",
                "body_text": "Please apply again.",
                "recipient": "customer@example.org",
            },
        )
        assert rejected.status_code == 409
        assert len(provider.messages) == 1


@pytest.mark.parametrize("subject", [" ", "Hello\r\nBcc: another@example.org"])
def test_subject_rejects_blank_and_header_injection(staff_auth, subject):
    app = outreach_app(staff_auth, email_test_recipient="review@example.org")
    with TestClient(app) as client:
        response = client.post(
            API + "/test", headers=HEADERS, json={"subject": subject, "body_text": "Message"}
        )
        assert response.status_code == 422


def test_retired_synchronous_route_cannot_send_vendor_invitation(staff_auth):
    app = outreach_app(staff_auth)
    with TestClient(app) as client:
        response = client.post(
            API + "/send",
            headers=HEADERS,
            json={
                "event_year": 2027,
                "vendor_id": str(uuid4()),
                "approved": True,
                "subject": "Invitation",
                "body_text": "Please apply again.",
            },
        )
        assert response.status_code == 410
        assert not app.state.email_provider.messages


@pytest.mark.parametrize(
    "missing", ["google_client_id", "google_refresh_token", "gmail_sender_email"]
)
def test_retired_route_does_not_claim_delivery_with_incomplete_configuration(staff_auth, missing):
    config = {**GMAIL_CONFIG, missing: None}
    app = outreach_app(staff_auth, **config)
    delivery = Delivery()
    with TestClient(app) as client:
        app.state.email_provider = delivery
        response = client.post(
            API + "/send",
            headers=HEADERS,
            json={
                "event_year": 2027,
                "vendor_id": str(uuid4()),
                "approved": True,
                "subject": "Invitation",
                "body_text": "Please apply again.",
            },
        )
    assert response.status_code == 410
    assert not delivery.sent


def test_retired_route_never_uses_oauth_connection(staff_auth):
    app = outreach_app(staff_auth, **GMAIL_CONFIG)
    delivery = Delivery()

    def unavailable():
        raise ProviderError("gmail_not_connected", "Connect Gmail first", False)

    delivery.refresh_token_supplier = unavailable
    with TestClient(app) as client:
        app.state.email_provider = delivery
        response = client.post(
            API + "/send",
            headers=HEADERS,
            json={
                "event_year": 2027,
                "vendor_id": str(uuid4()),
                "approved": True,
                "subject": "Invitation",
                "body_text": "Please apply again.",
            },
        )
    assert response.status_code == 410
    assert not delivery.sent


class Delivery:
    provider_name = "gmail"

    def __init__(self, *, error=None):
        self.sent = []
        self.error = error

    def send_email(self, message):
        self.sent.append(message)
        if self.error:
            raise self.error
        return SendResult("provider-message", "provider-thread")


@pytest.mark.parametrize("default_recipient", [None, "review@example.org"])
def test_staff_can_choose_test_recipient_in_live_mode(staff_auth, default_recipient):
    app = outreach_app(staff_auth, email_test_recipient=default_recipient, **GMAIL_CONFIG)
    delivery = Delivery()
    with TestClient(app) as client:
        app.state.email_provider = delivery
        response = client.post(
            API + "/test",
            headers=HEADERS,
            json={
                "subject": "Preview",
                "body_text": "Hello preview",
                "recipient": "chosen@example.org",
            },
        )
    assert response.status_code == 200
    assert response.json()["recipient"] == "chosen@example.org"
    assert len(delivery.sent) == 1
    assert delivery.sent[0].recipient_email == "chosen@example.org"
    assert delivery.sent[0].subject == "[TEST] Preview"


@pytest.mark.parametrize(
    "recipient", ["bad", "", "a@example.org\r\nBcc: b@example.org", "a@example.org,b@example.org"]
)
def test_custom_test_recipient_validation(staff_auth, recipient):
    app = outreach_app(staff_auth, email_test_recipient="review@example.org")
    with TestClient(app) as client:
        response = client.post(
            API + "/test",
            headers=HEADERS,
            json={"subject": "Preview", "body_text": "Hello", "recipient": recipient},
        )
        assert response.status_code == 422
        assert not app.state.email_provider.messages


def test_test_email_preserves_supported_formatting(staff_auth):
    app = outreach_app(staff_auth, email_test_recipient="review@example.org")
    html = "<div>Hello <strong>Avery &amp; friends</strong></div><ol><li><u>First</u></li></ol>"
    with TestClient(app) as client:
        response = client.post(
            API + "/test",
            headers=HEADERS,
            json={
                "subject": "Preview",
                "body_text": "Hello Avery & friends\n1. First",
                "body_html": html,
            },
        )
        assert response.status_code == 200
        assert app.state.email_provider.messages[0].body_html == html


def test_test_email_uses_plain_text_from_the_same_markup(staff_auth):
    app = outreach_app(staff_auth, email_test_recipient="review@example.org")
    with TestClient(app) as client:
        response = client.post(
            API + "/test",
            headers=HEADERS,
            json={
                "subject": "Preview",
                "body_text": "Different untrusted fallback",
                "body_html": "<p>Hello</p><ol><li>First</li><li>Second</li></ol>",
            },
        )
        assert response.status_code == 200
        assert app.state.email_provider.messages[0].body_text == "Hello\n\n1. First\n2. Second"


@pytest.mark.parametrize("field", ["subject", "body_text", "body_html"])
def test_test_email_rejects_unresolved_variables_without_provider_call(staff_auth, field):
    app = outreach_app(staff_auth, email_test_recipient="review@example.org")
    payload = {"subject": "Preview", "body_text": "Hello", "body_html": "<p>Hello</p>"}
    payload[field] = "<p>{contact_name}</p>" if field == "body_html" else "{contact_name}"
    with TestClient(app) as client:
        response = client.post(API + "/test", headers=HEADERS, json=payload)
        assert response.status_code == 422
        assert not app.state.email_provider.messages


@pytest.mark.parametrize(
    "html",
    [
        '<img src="https://example.org/tracker">',
        "<script>alert(1)</script>",
        '<strong onclick="alert(1)">Hello</strong>',
        '<a href="javascript:alert(1)">Link</a>',
        '<div style="color:red">Hello</div>',
    ],
)
def test_test_email_rejects_non_editor_html(staff_auth, html):
    app = outreach_app(staff_auth, email_test_recipient="review@example.org")
    with TestClient(app) as client:
        response = client.post(
            API + "/test",
            headers=HEADERS,
            json={"subject": "Preview", "body_text": "Hello", "body_html": html},
        )
        assert response.status_code == 422
        assert not app.state.email_provider.messages


def test_outreach_test_includes_signature_and_attachment_after_validation(staff_auth):
    app = outreach_app(staff_auth, email_test_recipient="review@example.org")
    payload = {
        "subject": "Invitation",
        "body_text": "A < B",
        "signature": {"name": "Team & Friends"},
        "attachments": [PDF],
    }
    with TestClient(app) as client:
        invalid = payload | {"attachments": [PDF | {"content_base64": "!!!!"}]}
        assert client.post(API + "/test", headers=HEADERS, json=invalid).status_code == 422
        assert not app.state.email_provider.messages
        assert client.post(API + "/test", headers=HEADERS, json=payload).status_code == 200
        message = app.state.email_provider.messages[0]
        assert "Team & Friends" in message.body_text
        assert "A &lt; B" in message.body_html
        assert "Team &amp; Friends" in message.body_html
        assert message.inline_logo is not None
        assert [item.model_dump() for item in message.attachments] == [PDF]

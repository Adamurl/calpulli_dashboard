import base64
import json
from email import policy
from email.parser import BytesParser

import pytest
from cryptography.fernet import Fernet
from fastapi.testclient import TestClient

from app.core.config import Settings
from app.integrations.gmail import HttpResult, OutgoingEmail, ProviderError, UrllibTransport
from app.main import create_app
from app.modules.mny.outreach_worker import live_provider_ready
from tests.conftest import STAFF_ID

OUTREACH = "/api/v1/mny/outreach"
GMAIL = "/api/gmail/test-send"
HEADERS = {"Authorization": "Bearer staff-token"}
PAYLOAD = {
    "recipient": "chosen@example.org",
    "subject": "Preview",
    "body_text": "Hello",
    "body_html": "<p>Hello <strong>friend</strong></p>",
}


def production_app(staff_auth, **overrides):
    return create_app(
        Settings(
            **{
                "_env_file": None,
                "database_url": "postgresql+psycopg://test:fictional@127.0.0.1:1/calpulli_test",
                "app_env": "production",
                **staff_auth("staff-token"),
                "gmail_admin_user_ids": [STAFF_ID],
                "email_provider": "gmail",
                "email_test_mode": True,
                "email_allow_custom_test_recipients": True,
                "email_test_recipient": "default@example.org",
                "google_client_id": "fictional-client",
                "google_client_secret": "fictional-secret",
                "google_refresh_token": "fictional-refresh",
                "gmail_sender_email": "sender@example.org",
                **overrides,
            }
        )
    )


@pytest.fixture
def gmail_transport(monkeypatch):
    messages = []

    def post(self, url, *, headers, data):
        if "oauth2" in url:
            return HttpResult(200, b'{"access_token":"fictional-access"}')
        payload = json.loads(data)
        messages.append(
            BytesParser(policy=policy.default).parsebytes(base64.urlsafe_b64decode(payload["raw"]))
        )
        return HttpResult(200, b'{"id":"provider-id","threadId":"provider-thread"}')

    monkeypatch.setattr(UrllibTransport, "post", post)
    return messages


@pytest.mark.parametrize("path", [OUTREACH + "/test", GMAIL])
def test_production_custom_tests_do_not_enable_bulk_or_redirect_chosen_recipient(
    staff_auth, gmail_transport, path
):
    app = production_app(staff_auth)
    with TestClient(app) as client:
        response = client.get(OUTREACH + "/capabilities", headers=HEADERS)
        assert response.status_code == 200
        assert "no-store" in response.headers["cache-control"]
        assert response.json()["can_test"] is True
        assert response.json()["can_choose_test_recipient"] is True
        assert response.json()["can_send"] is False
        assert not live_provider_ready(app.state.settings, app.state.email_provider)
        sent = client.post(path, headers=HEADERS, json=PAYLOAD)
        assert sent.status_code == 200
        assert sent.json()["status"] == "test_sent"
        assert sent.json()["recipient"] == PAYLOAD["recipient"]
        assert len(gmail_transport) == 1
        assert gmail_transport[0]["To"].addresses[0].addr_spec == PAYLOAD["recipient"]
        assert gmail_transport[0]["Subject"] == "[TEST] Preview"
        assert gmail_transport[0].get_body(preferencelist=("plain",)).get_content().strip() == (
            "Hello friend"
        )
        assert app.state.settings.email_test_mode is True
        app.state.email_provider.send_email(
            OutgoingEmail(
                recipient_email="actual-vendor@example.org",
                recipient_name="Vendor",
                subject="Regular workflow",
                body_text="Message",
                body_html=None,
                message_id="<normal@example.org>",
            )
        )
        assert gmail_transport[1]["To"].addresses[0].addr_spec == "default@example.org"
        assert gmail_transport[1]["X-Calpulli-Original-Recipient"] == "actual-vendor@example.org"


@pytest.mark.parametrize("path", [OUTREACH + "/test", GMAIL])
def test_custom_test_needs_no_default_recipient(staff_auth, gmail_transport, path):
    app = production_app(staff_auth, email_test_recipient=None)
    with TestClient(app) as client:
        assert client.get(OUTREACH + "/capabilities", headers=HEADERS).json()["can_test"] is True
        response = client.post(path, headers=HEADERS, json=PAYLOAD)
    assert response.status_code == 200
    assert gmail_transport[0]["To"].addresses[0].addr_spec == PAYLOAD["recipient"]


@pytest.mark.parametrize("path,code", [(OUTREACH + "/test", 409), (GMAIL, 403)])
def test_custom_test_opt_in_off_keeps_restriction(staff_auth, gmail_transport, path, code):
    app = production_app(staff_auth, email_allow_custom_test_recipients=False)
    with TestClient(app) as client:
        assert client.post(path, headers=HEADERS, json=PAYLOAD).status_code == code
    assert not gmail_transport


def test_mock_custom_test_reports_simulation_and_keeps_normal_redirect(staff_auth):
    app = production_app(staff_auth, email_provider="mock")
    with TestClient(app) as client:
        response = client.post(OUTREACH + "/test", headers=HEADERS, json=PAYLOAD)
        assert response.json() == {"status": "mock", "recipient": PAYLOAD["recipient"]}
        assert app.state.email_test_provider.messages[0].recipient_email == PAYLOAD["recipient"]
        assert not app.state.email_provider.messages


@pytest.mark.parametrize("path", [OUTREACH + "/test", GMAIL])
@pytest.mark.parametrize(
    "field,value",
    [
        ("recipient", "bad"),
        ("recipient", "one@example.org,two@example.org"),
        ("recipient", "one@example.org\r\nBcc: two@example.org"),
        ("subject", "Hello\r\nBcc: two@example.org"),
        ("subject", " "),
        ("body_text", " "),
        ("body_html", '<img src="https://example.org/tracker">'),
        ("body_html", "<script>bad()</script>"),
    ],
)
def test_invalid_test_content_cannot_reach_provider(
    staff_auth, gmail_transport, path, field, value
):
    app = production_app(staff_auth)
    with TestClient(app) as client:
        response = client.post(path, headers=HEADERS, json={**PAYLOAD, field: value})
    assert response.status_code == 422
    assert not gmail_transport


@pytest.mark.parametrize("path", [OUTREACH + "/test", GMAIL, OUTREACH + "/capabilities"])
def test_test_operations_require_allowlisted_staff(staff_auth, gmail_transport, path):
    app = production_app(staff_auth)
    with TestClient(app) as client:

        def call(headers):
            if path.endswith("capabilities"):
                return client.get(path, headers=headers)
            return client.post(path, headers=headers, json=PAYLOAD)

        assert call({}).status_code == 401
        app.state.settings.staff_user_ids = frozenset()
        assert call(HEADERS).status_code == 403
    assert not gmail_transport


def test_gmail_test_requires_admin_in_addition_to_staff(staff_auth, gmail_transport):
    app = production_app(staff_auth, gmail_admin_user_ids=[])
    with TestClient(app) as client:
        assert client.post(GMAIL, headers=HEADERS, json=PAYLOAD).status_code == 403
    assert not gmail_transport


@pytest.mark.parametrize("path", [OUTREACH + "/test", GMAIL])
@pytest.mark.parametrize("failure", ["rejected", "uncertain"])
def test_provider_failures_never_report_sent_or_leak_content(
    staff_auth, monkeypatch, caplog, path, failure
):
    calls = []

    def post(self, url, *, headers, data):
        if "oauth2" in url:
            return HttpResult(200, b'{"access_token":"fictional-access"}')
        calls.append(url)
        if failure == "uncertain":
            raise TimeoutError("private provider response")
        return HttpResult(403, b"private provider response")

    monkeypatch.setattr(UrllibTransport, "post", post)
    app = production_app(staff_auth)
    with TestClient(app) as client:
        response = client.post(path, headers=HEADERS, json=PAYLOAD)
    assert response.status_code == 503
    assert len(calls) == 1
    for private in [
        PAYLOAD["recipient"],
        PAYLOAD["body_text"],
        "fictional-secret",
        "private provider",
    ]:
        assert private not in response.text
        assert private not in caplog.text


@pytest.mark.parametrize(
    "missing", ["google_refresh_token", "google_client_id", "gmail_sender_email"]
)
def test_capabilities_fail_closed_for_missing_configuration(staff_auth, missing):
    app = production_app(staff_auth, **{missing: None})
    with TestClient(app) as client:
        response = client.get(OUTREACH + "/capabilities", headers=HEADERS)
        assert response.status_code == 200
        assert response.json()["can_test"] is False
        assert response.json()["can_send"] is False
        assert client.post(OUTREACH + "/test", headers=HEADERS, json=PAYLOAD).status_code == 503


def test_encrypted_credentials_are_used_without_legacy_fallback(staff_auth, monkeypatch):
    calls = []

    def stored(config, factory):
        calls.append(True)
        raise ProviderError("gmail_not_connected", "Connect Gmail first", False)

    monkeypatch.setattr("app.main.stored_refresh_token", stored)
    app = production_app(staff_auth, gmail_token_encryption_key=Fernet.generate_key().decode())
    with TestClient(app) as client:
        response = client.get(OUTREACH + "/capabilities", headers=HEADERS)
        assert response.json()["can_test"] is False
        assert client.post(GMAIL, headers=HEADERS, json=PAYLOAD).status_code == 503
    assert calls


def test_test_environment_cannot_send_live_even_with_custom_test_flag(staff_auth, gmail_transport):
    app = production_app(staff_auth, app_env="test")
    with TestClient(app) as client:
        for path in [OUTREACH + "/test", GMAIL]:
            response = client.post(path, headers=HEADERS, json=PAYLOAD)
            assert response.status_code == 200
            assert response.json()["status"] == "mock"
            assert response.json()["recipient"] == PAYLOAD["recipient"]
    assert not gmail_transport


def test_custom_test_uses_encrypted_connection_when_available(
    staff_auth, monkeypatch, gmail_transport
):
    calls = []

    def stored(config, factory):
        calls.append(True)
        return "encrypted-connection-refresh"

    monkeypatch.setattr("app.main.stored_refresh_token", stored)
    app = production_app(
        staff_auth,
        google_refresh_token=None,
        gmail_token_encryption_key=Fernet.generate_key().decode(),
    )
    with TestClient(app) as client:
        assert client.get(OUTREACH + "/capabilities", headers=HEADERS).json()["can_test"] is True
        response = client.post(GMAIL, headers=HEADERS, json=PAYLOAD)
        assert response.status_code == 200
        assert response.json()["status"] == "test_sent"
    assert calls
    assert gmail_transport[0]["To"].addresses[0].addr_spec == PAYLOAD["recipient"]

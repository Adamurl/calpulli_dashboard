import json
from base64 import b64decode
from dataclasses import replace
from types import SimpleNamespace

import httpx
import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient

from app.core.config import Settings
from app.core.email_attachments import Attachment
from app.integrations.gmail import OutgoingEmail, ProviderError
from app.integrations.resend import ResendVerificationProvider
from app.main import create_app
from app.modules.mny.booking_access import authorize_booking_delivery, ready_code_provider
from app.modules.mny.vendor_branding import LOGO
from tests.conftest import UNAVAILABLE_URL


def message():
    return OutgoingEmail(
        recipient_email="vendor@example.org",
        recipient_name="Vendor",
        subject="Verification code",
        body_text="Your code is 123456",
        body_html=None,
        message_id="<test@example.org>",
    )


def test_resend_sends_only_to_the_requested_recipient(monkeypatch):
    seen = []

    def handler(request):
        seen.append(request)
        return httpx.Response(200, json={"id": "sent-id"})

    real_client = httpx.Client
    monkeypatch.setattr(
        "app.integrations.resend.httpx.Client",
        lambda **kwargs: real_client(transport=httpx.MockTransport(handler), **kwargs),
    )
    ResendVerificationProvider("test-secret", "no-reply@vendors.example.org").send_email(message())
    request = seen[0]
    assert str(request.url) == "https://api.resend.com/emails"
    assert request.headers["authorization"] == "Bearer test-secret"
    assert request.headers["Idempotency-Key"] == "<test@example.org>"
    payload = json.loads(request.content)
    assert payload["to"] == ["vendor@example.org"]
    assert payload["from"] == "Calpulli Vendor Team <no-reply@vendors.example.org>"
    assert payload["text"] == "Your code is 123456"
    assert "attachments" not in payload
    html = f'<img src="cid:{LOGO.content_id}">'
    pdf = Attachment(name="map.pdf", content_type="application/pdf", content_base64="JVBERi0x")
    branded = replace(message(), body_html=html, inline_logo=LOGO, attachments=(pdf,))
    ResendVerificationProvider("test-secret", "no-reply@vendors.example.org").send_email(branded)
    payload = json.loads(seen[1].content)
    assert payload["html"] == html
    attachment, document = payload["attachments"]
    assert document == {
        "filename": "map.pdf",
        "content": "JVBERi0x",
        "content_type": "application/pdf",
    }
    assert attachment["content_id"] == LOGO.content_id
    assert b64decode(attachment["content"]) == LOGO.data


def test_verification_codes_use_resend_without_a_gmail_provider():
    settings = Settings(
        _env_file=None,
        database_url=UNAVAILABLE_URL,
        email_test_mode=False,
        resend_api_key="example-key",
        resend_verification_sender="no-reply@vendors.example.org",
    )
    request = SimpleNamespace(app=SimpleNamespace(state=SimpleNamespace(settings=settings)))

    assert isinstance(ready_code_provider(request), ResendVerificationProvider)


@pytest.mark.parametrize(
    "test_recipient, year, destination, allowed",
    [
        ("test@example.org", 9999, "TEST@example.org", True),
        ("test@example.org", 9999, "other@example.org", False),
        ("test@example.org", 2027, "test@example.org", False),
        (None, 9999, "test@example.org", False),
        ("not-an-email", 9999, "not-an-email", False),
    ],
)
def test_booking_test_delivery_is_limited_to_configured_recipient_and_test_year(
    test_recipient, year, destination, allowed
):
    settings = Settings(
        _env_file=None,
        database_url=UNAVAILABLE_URL,
        email_test_mode=True,
        resend_booking_test_recipient=test_recipient,
    )
    request = SimpleNamespace(app=SimpleNamespace(state=SimpleNamespace(settings=settings)))
    if allowed:
        assert authorize_booking_delivery(request, year, destination) is True
    else:
        with pytest.raises(HTTPException) as exc:
            authorize_booking_delivery(request, year, destination)
        assert exc.value.status_code == 403


def test_test_workspace_requires_explicit_recipient_even_when_live_delivery_is_enabled():
    settings = Settings(
        _env_file=None,
        database_url=UNAVAILABLE_URL,
        email_test_mode=False,
        resend_booking_test_recipient="test@example.org",
    )
    request = SimpleNamespace(app=SimpleNamespace(state=SimpleNamespace(settings=settings)))

    assert authorize_booking_delivery(request, 9999, "test@example.org") is True
    with pytest.raises(HTTPException) as exc:
        authorize_booking_delivery(request, 9999, "other@example.org")
    assert exc.value.status_code == 403


@pytest.mark.parametrize("status,unknown", [(401, False), (429, False), (500, True)])
def test_resend_failures_are_safe(monkeypatch, status, unknown):
    real_client = httpx.Client
    monkeypatch.setattr(
        "app.integrations.resend.httpx.Client",
        lambda **kwargs: real_client(
            transport=httpx.MockTransport(lambda request: httpx.Response(status)), **kwargs
        ),
    )
    with pytest.raises(ProviderError) as exc:
        ResendVerificationProvider("test-secret", "no-reply@vendors.example.org").send_email(
            message()
        )
    assert exc.value.delivery_unknown is unknown
    assert "test-secret" not in str(exc.value)


@pytest.mark.parametrize(
    "test_mode,key,sender",
    [
        (True, "example-key", "no-reply@vendors.example.org"),
        (False, None, "no-reply@vendors.example.org"),
        (False, "example-key", None),
    ],
)
def test_code_sending_disabled_when_configuration_is_missing(test_mode, key, sender):
    app = create_app(
        Settings(
            _env_file=None,
            database_url=UNAVAILABLE_URL,
            email_test_mode=test_mode,
            resend_api_key=key,
            resend_verification_sender=sender,
        )
    )
    with TestClient(app) as client:
        response = client.post("/api/v1/mny/booking/code", json={"token": "x" * 32})
    assert response.status_code == 503


@pytest.mark.parametrize(
    "status,detail,code",
    [
        (400, "API key is invalid", "resend_auth"),
        (403, "The example.org domain is not verified.", "resend_sender"),
        (403, "Access denied", "resend_forbidden"),
        (422, "Invalid field", "resend_request"),
        (429, "Limit", "resend_limit"),
        (503, "Unavailable", "resend_server"),
    ],
)
def test_resend_reports_only_safe_categories(monkeypatch, caplog, status, detail, code):
    real_client = httpx.Client

    def handler(request):
        return httpx.Response(
            status, json={"name": "private-value", "message": detail + " private-value"}
        )

    monkeypatch.setattr(
        "app.integrations.resend.httpx.Client",
        lambda **kwargs: real_client(transport=httpx.MockTransport(handler), **kwargs),
    )
    with pytest.raises(ProviderError) as exc:
        ResendVerificationProvider("test-secret", "no-reply@vendors.example.org").send_email(
            message()
        )
    assert exc.value.code == code
    assert exc.value.delivery_unknown == (status >= 500)
    record = caplog.records[-1]
    assert (record.status_code, record.error_code) == (status, code)
    assert "private-value" not in str(vars(record))
    assert "test-secret" not in str(vars(record))

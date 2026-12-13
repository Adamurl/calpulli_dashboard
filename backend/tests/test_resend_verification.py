import json

import httpx
import pytest
from fastapi.testclient import TestClient

from app.core.config import Settings
from app.integrations.gmail import OutgoingEmail, ProviderError
from app.integrations.resend import ResendVerificationProvider
from app.main import create_app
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
    payload = json.loads(request.content)
    assert payload["to"] == ["vendor@example.org"]
    assert payload["from"] == "Calpulli Vendor Team <no-reply@vendors.example.org>"
    assert payload["text"] == "Your code is 123456"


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

from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from app.core.config import Settings
from app.integrations.gmail import ProviderError
from app.main import create_app
from app.modules.mny.outreach_job_models import VendorEvent
from tests.test_outreach_jobs import HEADERS, Provider  # noqa: F401
from tests.test_outreach_jobs import job_setup as job_setup
from tests.test_presentations_database import pg_session as pg_session  # noqa: F401


@pytest.mark.integration
@pytest.mark.parametrize(
    "failure,expected",
    [
        (None, "sent"),
        (ProviderError("rejected", "Rejected", False), "failed"),
        (ProviderError("unknown", "Unknown", True, delivery_unknown=True), "uncertain"),
    ],
)
def test_individual_send_records_result_and_does_not_repeat(
    job_setup, staff_auth, failure, expected
):
    factory, settings, seed = job_setup
    vendor, _, _ = seed()
    app = create_app(
        Settings(_env_file=None, **(settings.model_dump() | staff_auth("staff-token")))
    )
    provider = Provider([failure] if failure else [])
    with TestClient(app) as client:
        app.state.email_provider = provider
        path = f"/api/v1/mny/vendors/{vendor.id}/email?event_year=2026"
        payload = {
            "request_id": str(uuid4()),
            "recipient": vendor.email,
            "subject": "Hello",
            "body_html": "<p>Hello <strong>vendor</strong></p>",
        }
        assert client.post(path, json=payload).status_code == 401
        response = client.post(path, headers=HEADERS, json=payload)
        assert response.status_code == 200
        assert response.json() == {"status": expected}
        assert client.post(path, headers=HEADERS, json=payload).json() == {"status": expected}
        assert (
            client.post(path, headers=HEADERS, json={**payload, "subject": "Changed"}).status_code
            == 409
        )
        assert len(provider.messages) == 1
        assert "<p>Hello <strong>vendor</strong></p>" in provider.messages[0].body_html
        assert "Adriana Villa" not in provider.messages[0].body_text
        assert "vendors@aztecadancers.com" in provider.messages[0].body_text
        assert (
            client.post(
                path,
                headers=HEADERS,
                json={**payload, "template_key": "individual", "template_revision": 1},
            ).status_code
            == 409
        )
        assert (
            client.post(
                path, headers=HEADERS, json={**payload, "signature": {"website": "javascript:bad"}}
            ).status_code
            == 422
        )
        assert provider.messages[0].inline_logo
        if expected == "uncertain":
            assert (
                client.post(
                    path, headers=HEADERS, json={**payload, "request_id": str(uuid4())}
                ).status_code
                == 409
            )
    with factory() as session:
        events = session.scalars(
            select(VendorEvent).where(VendorEvent.vendor_id == vendor.id)
        ).all()
        matching = [
            event
            for event in events
            if event.dedupe_key == f"individual-email:{payload['request_id']}"
        ]
        assert len(matching) == 1
        assert matching[0].kind == f"email_{expected}"
        assert matching[0].details["purpose"] == "individual"
        if expected == "sent":
            assert matching[0].details["subject"] == "Hello"
            assert matching[0].details["body_text"] == provider.messages[0].body_text
            assert matching[0].details["recipient"] == vendor.email


@pytest.mark.integration
def test_changed_recipient_never_sends(job_setup, staff_auth):
    _, settings, seed = job_setup
    vendor, _, _ = seed()
    app = create_app(
        Settings(_env_file=None, **(settings.model_dump() | staff_auth("staff-token")))
    )
    provider = Provider()
    with TestClient(app) as client:
        app.state.email_provider = provider
        response = client.post(
            f"/api/v1/mny/vendors/{vendor.id}/email?event_year=2026",
            headers=HEADERS,
            json={
                "request_id": str(uuid4()),
                "recipient": "changed@example.org",
                "subject": "Hello",
                "body_html": "<p>Hello</p>",
            },
        )
        assert response.status_code == 409
        assert provider.messages == []


@pytest.mark.integration
def test_test_mode_blocks_real_vendor_send(job_setup, staff_auth):
    _, settings, seed = job_setup
    vendor, _, _ = seed()
    config = settings.model_dump() | staff_auth("staff-token") | {"email_test_mode": True}
    app = create_app(Settings(_env_file=None, **config))
    provider = Provider()
    with TestClient(app) as client:
        app.state.email_provider = provider
        response = client.post(
            f"/api/v1/mny/vendors/{vendor.id}/email?event_year=2026",
            headers=HEADERS,
            json={
                "request_id": str(uuid4()),
                "recipient": vendor.email,
                "subject": "Hello",
                "body_html": "<p>Hello</p>",
            },
        )
        assert response.status_code == 503
        assert provider.messages == []


@pytest.mark.integration
def test_individual_link_and_signature_override_are_message_specific(job_setup, staff_auth):
    _, settings, seed = job_setup
    vendor, _, _ = seed()
    app = create_app(
        Settings(_env_file=None, **(settings.model_dump() | staff_auth("staff-token")))
    )
    provider = Provider()
    with TestClient(app) as client:
        app.state.email_provider = provider
        path = f"/api/v1/mny/vendors/{vendor.id}/email?event_year=2026"
        payload = {
            "request_id": str(uuid4()),
            "recipient": vendor.email,
            "subject": "Details",
            "body_html": '<p>See <a href="https://example.org/guide">our guide</a></p>',
            "signature": {"logo": False, "name": "Event team"},
        }
        assert client.post(path, headers=HEADERS, json=payload).json() == {"status": "sent"}
        message = provider.messages[0]
        assert payload["body_html"] in message.body_html
        assert "https://example.org/guide" in message.body_text
        assert "Event team" in message.body_text
        assert not message.inline_logo
        payload["signature"] = None
        assert client.post(path, headers=HEADERS, json=payload).status_code == 409
        payload["request_id"] = str(uuid4())
        assert client.post(path, headers=HEADERS, json=payload).status_code == 200
        assert "vendors@aztecadancers.com" not in provider.messages[1].body_text
        assert not provider.messages[1].inline_logo
        del payload["signature"]
        payload["request_id"] = str(uuid4())
        assert client.post(path, headers=HEADERS, json=payload).status_code == 200
        assert "vendors@aztecadancers.com" in provider.messages[2].body_text
        payload.update(purpose="approval", signature=None, request_id=str(uuid4()))
        assert client.post(path, headers=HEADERS, json=payload).status_code == 422
        assert len(provider.messages) == 3

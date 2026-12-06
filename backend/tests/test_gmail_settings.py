import pytest
from cryptography.fernet import Fernet
from fastapi.testclient import TestClient
from sqlalchemy.exc import SQLAlchemyError

from app.core.config import Settings
from app.db.session import get_session
from app.main import create_app
from tests.conftest import STAFF_ID, UNAVAILABLE_URL

HEADERS = {"Authorization": "Bearer staff-token"}
STATUS = "/api/gmail/status"


def settings_app(staff_auth, **overrides):
    config = Settings(
        **{
            "_env_file": None,
            "database_url": UNAVAILABLE_URL,
            "app_env": "test",
            **staff_auth("staff-token"),
            "gmail_admin_user_ids": [STAFF_ID],
            **overrides,
        }
    )
    return create_app(config)


def ready_settings():
    return {
        "google_client_id": "fictional-client",
        "google_client_secret": "fictional-secret",
        "google_redirect_uri": "https://example.org/api/gmail/callback",
        "gmail_token_encryption_key": Fernet.generate_key().decode(),
        "gmail_sender_email": "sender@example.org",
    }


class ConnectionSession:
    def __init__(self, connected=False, error=False):
        self.connected = connected
        self.error = error

    def get(self, model, mailbox):
        assert mailbox == "sender@example.org"
        if self.error:
            raise SQLAlchemyError("private database details")
        return object() if self.connected else None


def test_setup_status_is_safe_without_database_or_secret_values(staff_auth):
    app = settings_app(staff_auth)
    with TestClient(app) as client:
        response = client.get(STATUS, headers=HEADERS)
    assert response.status_code == 200
    assert response.headers["cache-control"] == "no-store"
    assert response.json() == {
        "connected": False,
        "mailbox": None,
        "can_connect": False,
        "missing_settings": [
            "GOOGLE_CLIENT_ID",
            "GOOGLE_CLIENT_SECRET",
            "GOOGLE_REDIRECT_URI",
            "GMAIL_TOKEN_ENCRYPTION_KEY",
            "GMAIL_SENDER_EMAIL",
        ],
        "email_provider": "mock",
        "test_mode": True,
        "custom_test_recipients": False,
    }


@pytest.mark.parametrize("connected", [True, False])
def test_status_exposes_connection_and_delivery_policy_not_credentials(staff_auth, connected):
    app = settings_app(
        staff_auth,
        **ready_settings(),
        email_provider="gmail",
        email_allow_custom_test_recipients=True,
    )
    app.dependency_overrides[get_session] = lambda: ConnectionSession(connected)
    with TestClient(app) as client:
        response = client.get(STATUS, headers=HEADERS)
    assert response.status_code == 200
    body = response.json()
    assert body["can_connect"] is True
    assert body["connected"] is connected
    assert body["mailbox"] == "sender@example.org"
    assert body["test_mode"] is True
    assert body["custom_test_recipients"] is True
    assert body["missing_settings"] == []
    assert "fictional-client" not in response.text
    assert "fictional-secret" not in response.text


def test_connection_status_database_failure_is_safe(staff_auth):
    app = settings_app(staff_auth, **ready_settings())
    app.dependency_overrides[get_session] = lambda: ConnectionSession(error=True)
    with TestClient(app) as client:
        response = client.get(STATUS, headers=HEADERS)
    assert response.status_code == 503
    assert "private" not in response.text


def test_status_requires_staff_and_gmail_administrator(staff_auth):
    app = settings_app(staff_auth)
    with TestClient(app) as client:
        assert client.get(STATUS).status_code == 401
        app.state.settings.gmail_admin_user_ids = frozenset()
        assert client.get(STATUS, headers=HEADERS).status_code == 403
        app.state.settings.staff_user_ids = frozenset()
        assert client.get(STATUS, headers=HEADERS).status_code == 403


@pytest.mark.parametrize(
    "path,destination",
    [
        ("/api/gmail/connected", "/settings?gmail=connected"),
        ("/api/gmail/connection-failed", "/settings?gmail=failed"),
    ],
)
def test_oauth_return_pages_redirect_to_settings_without_query_values(
    staff_auth, path, destination
):
    app = settings_app(staff_auth)
    with TestClient(app) as client:
        response = client.get(
            path + "?code=private-code&state=private-state", follow_redirects=False
        )
    assert response.status_code == 303
    assert response.headers["location"] == destination
    assert response.headers["cache-control"] == "no-store"
    assert response.headers["referrer-policy"] == "no-referrer"
    assert "private" not in response.headers["location"]

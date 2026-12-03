import os
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta
from urllib.parse import parse_qs, urlsplit

import httpx
import pytest
from cryptography.fernet import Fernet
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, delete, select
from sqlalchemy.orm import sessionmaker

from app.core.config import Settings
from app.integrations.gmail import (
    GMAIL_SEND_SCOPE,
    GmailProvider,
    HttpResult,
    OutgoingEmail,
    ProviderError,
)
from app.main import create_app
from app.modules.gmail.models import GmailConnection, GmailOAuthState
from app.modules.gmail.oauth import USERINFO_URL, OAuthError, consume, stored_refresh_token
from tests.conftest import STAFF_ID, UNAVAILABLE_URL


@pytest.fixture
def oauth_app(database_url, staff_auth):
    subprocess.run(
        [sys.executable, "-m", "alembic", "upgrade", "head"],
        env={**os.environ, "DATABASE_URL": database_url},
        check=True,
        capture_output=True,
    )
    config = Settings(
        _env_file=None,
        database_url=database_url,
        app_env="test",
        **staff_auth("staff-token"),
        gmail_admin_user_ids=[STAFF_ID],
        google_client_id="fictional-client",
        google_client_secret="fictional-secret",
        google_redirect_uri="http://localhost:8000/api/gmail/callback",
        gmail_token_encryption_key=Fernet.generate_key().decode(),
        gmail_sender_email="vendors@example.org",
        email_test_recipient="reviewer@example.org",
    )
    app = create_app(config)
    engine = create_engine(database_url)
    with engine.begin() as connection:
        connection.execute(delete(GmailOAuthState))
        connection.execute(delete(GmailConnection))
    yield app
    with engine.begin() as connection:
        connection.execute(delete(GmailOAuthState))
        connection.execute(delete(GmailConnection))
    engine.dispose()


def start(client):
    response = client.post("/api/gmail/connect", headers={"Authorization": "Bearer staff-token"})
    assert response.status_code == 200
    assert response.headers["cache-control"] == "no-store"
    assert "HttpOnly" in response.headers["set-cookie"]
    query = parse_qs(urlsplit(response.json()["authorization_url"]).query)
    assert query["access_type"] == ["offline"]
    assert query["code_challenge_method"] == ["S256"]
    assert set(query["scope"][0].split()) == {GMAIL_SEND_SCOPE, "openid", "email"}
    return query["state"][0]


def google_client(*, email="vendors@example.org", verified=True, tokens=None, calls=None):
    def handler(request):
        if calls is not None:
            calls.append(request)
        if str(request.url) == USERINFO_URL:
            return httpx.Response(
                200, json={"sub": "account-1", "email": email, "email_verified": verified}
            )
        form = parse_qs(request.content.decode())
        assert form["grant_type"] == ["authorization_code"]
        assert form["code_verifier"][0]
        return httpx.Response(
            200,
            json=tokens
            if tokens is not None
            else {
                "access_token": "fictional-access",
                "refresh_token": "fictional-refresh",
                "token_type": "Bearer",
                "scope": GMAIL_SEND_SCOPE,
            },
        )

    return httpx.Client(transport=httpx.MockTransport(handler))


@pytest.mark.integration
def test_connect_callback_encrypts_token_and_prevents_replay(oauth_app):
    with TestClient(oauth_app) as client, google_client() as google:
        oauth_app.state.gmail_oauth_client = google
        state = start(client)
        browser = client.cookies.get("calpulli_gmail_oauth")
        with oauth_app.state.session_factory() as session:
            attempt = session.scalar(select(GmailOAuthState))
            assert state not in attempt.state_hash
            assert browser not in attempt.browser_hash
        response = client.get(
            "/api/gmail/callback",
            params={"state": state, "code": "fictional-code"},
            follow_redirects=False,
        )
        assert response.status_code == 303
        assert response.headers["location"] == "/api/gmail/connected"
        assert "fictional" not in response.text
        assert "no-referrer" == response.headers["referrer-policy"]
        with oauth_app.state.session_factory() as session:
            row = session.get(GmailConnection, "vendors@example.org")
            assert "fictional-refresh" not in row.refresh_token_encrypted
        assert (
            stored_refresh_token(oauth_app.state.settings, oauth_app.state.session_factory)
            == "fictional-refresh"
        )
        client.cookies.set("calpulli_gmail_oauth", browser)
        replay = client.get(
            "/api/gmail/callback",
            params={"state": state, "code": "fictional-code"},
            follow_redirects=False,
        )
        assert replay.headers["location"] == "/api/gmail/connection-failed"


@pytest.mark.integration
@pytest.mark.parametrize("kind", ["missing_cookie", "expired", "revoked_admin", "denied"])
def test_callback_rejects_invalid_attempt_without_google(oauth_app, kind):
    calls = []
    with TestClient(oauth_app) as client, google_client(calls=calls) as google:
        oauth_app.state.gmail_oauth_client = google
        state = start(client)
        if kind == "missing_cookie":
            client.cookies.clear()
        elif kind == "expired":
            with oauth_app.state.session_factory() as session:
                attempt = session.scalar(select(GmailOAuthState))
                attempt.expires_at = datetime.now(UTC) - timedelta(seconds=1)
                session.commit()
        elif kind == "revoked_admin":
            oauth_app.state.settings.gmail_admin_user_ids = frozenset()
        params = {"state": state, "code": "fictional-code"}
        if kind == "denied":
            params["error"] = "access_denied"
        response = client.get("/api/gmail/callback", params=params, follow_redirects=False)
        assert response.headers["location"] == "/api/gmail/connection-failed"
        assert calls == []


@pytest.mark.integration
@pytest.mark.parametrize(
    "google_args",
    [
        {"email": "other@example.org"},
        {"verified": "true"},
        {"tokens": {"access_token": "x", "token_type": "Bearer", "scope": GMAIL_SEND_SCOPE}},
        {
            "tokens": {
                "access_token": "x",
                "refresh_token": "x",
                "token_type": "Bearer",
                "scope": "openid",
            }
        },
        {"tokens": []},
        {"tokens": {"scope": 123}},
        {"email": 123},
    ],
)
def test_invalid_google_response_preserves_previous_connection(oauth_app, google_args):
    with TestClient(oauth_app) as client, google_client() as good:
        oauth_app.state.gmail_oauth_client = good
        state = start(client)
        client.get("/api/gmail/callback", params={"state": state, "code": "first"})
        state = start(client)
        with google_client(**google_args) as bad:
            oauth_app.state.gmail_oauth_client = bad
            response = client.get(
                "/api/gmail/callback",
                params={"state": state, "code": "second"},
                follow_redirects=False,
            )
        assert response.headers["location"] == "/api/gmail/connection-failed"
        assert (
            stored_refresh_token(oauth_app.state.settings, oauth_app.state.session_factory)
            == "fictional-refresh"
        )


@pytest.mark.integration
def test_concurrent_state_consumption_only_succeeds_once(oauth_app):
    with TestClient(oauth_app) as client:
        state = start(client)
        browser = client.cookies.get("calpulli_gmail_oauth")

        def claim(_):
            with oauth_app.state.session_factory() as session:
                try:
                    consume(session, oauth_app.state.settings, state, browser)
                    return True
                except OAuthError:
                    return False

        with ThreadPoolExecutor(max_workers=2) as workers:
            assert sorted(workers.map(claim, range(2))) == [False, True]


@pytest.mark.integration
def test_admin_access_and_controlled_test_send(oauth_app):
    with TestClient(oauth_app) as client:
        assert client.post("/api/gmail/connect").status_code == 401
        headers = {"Authorization": "Bearer staff-token"}
        oauth_app.state.settings.gmail_admin_user_ids = frozenset()
        assert client.post("/api/gmail/connect", headers=headers).status_code == 403
        oauth_app.state.settings.gmail_admin_user_ids = frozenset([STAFF_ID])
        payload = {
            "recipient": "reviewer@example.org",
            "subject": "Vendor confirmation",
            "body_text": "Test",
            "body_html": "<p>Test</p>",
        }
        response = client.post("/api/gmail/test-send", headers=headers, json=payload)
        assert response.status_code == 200
        assert response.json()["message_id"].startswith("mock-")
        assert (
            client.post(
                "/api/gmail/test-send", headers=headers, json={**payload, "unexpected": True}
            ).status_code
            == 422
        )
        payload["recipient"] = "other@example.org"
        assert client.post("/api/gmail/test-send", headers=headers, json=payload).status_code == 403
        payload["recipient"] = "reviewer@example.org"
        oauth_app.state.settings.email_test_mode = False
        assert client.post("/api/gmail/test-send", headers=headers, json=payload).status_code == 403


def test_stored_credentials_fail_safely_if_database_unavailable():
    config = Settings(_env_file=None, database_url=UNAVAILABLE_URL)
    engine = create_engine(UNAVAILABLE_URL)
    try:
        with pytest.raises(ProviderError, match="Connect the Gmail mailbox first"):
            stored_refresh_token(config, sessionmaker(bind=engine))
    finally:
        engine.dispose()


@pytest.mark.integration
def test_gmail_provider_sends_using_encrypted_database_credential(oauth_app):
    with TestClient(oauth_app) as client, google_client() as google:
        oauth_app.state.gmail_oauth_client = google
        state = start(client)
        client.get("/api/gmail/callback", params={"state": state, "code": "code"})
        config = oauth_app.state.settings.model_copy(update={"app_env": "development"})
        calls = []

        class Transport:
            def post(self, url, *, headers, data):
                calls.append((url, headers, data))
                if "oauth2" in url:
                    assert parse_qs(data.decode())["refresh_token"] == ["fictional-refresh"]
                    return HttpResult(200, b'{"access_token":"fake-access"}')
                assert headers["Authorization"] == "Bearer fake-access"
                return HttpResult(200, b'{"id":"gmail-id","threadId":"gmail-thread"}')

        provider = GmailProvider(
            config,
            Transport(),
            refresh_token_supplier=lambda: stored_refresh_token(
                config, oauth_app.state.session_factory
            ),
        )
        result = provider.send_email(
            OutgoingEmail(
                recipient_email="reviewer@example.org",
                recipient_name="Reviewer",
                subject="Test",
                body_text="Confirmation",
                body_html="<p>Confirmation</p>",
                message_id="<test@example.org>",
            )
        )
        assert result.message_id == "gmail-id"
        assert len(calls) == 2
        with oauth_app.state.session_factory() as session:
            connection = session.get(GmailConnection, "vendors@example.org")
            connection.refresh_token_encrypted = "corrupted"
            session.commit()
        # Even a configured legacy token must not hide a corrupt database credential.
        config.google_refresh_token = "legacy"
        with pytest.raises(ProviderError, match="Connect the Gmail mailbox first"):
            provider.send_email(
                OutgoingEmail(
                    recipient_email="reviewer@example.org",
                    recipient_name="Reviewer",
                    subject="Test",
                    body_text="Confirmation",
                    body_html=None,
                    message_id="<again@example.org>",
                )
            )
        assert len(calls) == 2


def test_blank_optional_oauth_settings_keep_disabled_setup_valid():
    config = Settings(
        _env_file=None,
        database_url=UNAVAILABLE_URL,
        google_redirect_uri="",
        gmail_token_encryption_key="",
    )
    assert config.google_redirect_uri is None
    assert config.gmail_token_encryption_key is None

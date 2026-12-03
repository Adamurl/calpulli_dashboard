"""Google authorization boundary and encrypted mailbox credentials."""

import base64
from datetime import UTC, datetime, timedelta
from hashlib import sha256
from secrets import token_urlsafe
from urllib.parse import urlencode
from uuid import UUID

import httpx
from cryptography.fernet import Fernet, InvalidToken
from sqlalchemy import delete
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.core.email_address import valid_recipient
from app.integrations.gmail import GMAIL_SEND_SCOPE, TOKEN_URL, ProviderError
from app.modules.gmail.models import GmailConnection, GmailOAuthState

AUTHORIZE_URL = "https://accounts.google.com/o/oauth2/v2/auth"
USERINFO_URL = "https://openidconnect.googleapis.com/v1/userinfo"
SCOPES = f"{GMAIL_SEND_SCOPE} openid email"
STATE_TTL = 600


class OAuthError(Exception):
    pass


def cipher(settings: Settings) -> Fernet:
    if settings.gmail_token_encryption_key is None:
        raise OAuthError
    return Fernet(settings.gmail_token_encryption_key.get_secret_value().encode("ascii"))


def require_configuration(settings: Settings) -> None:
    if not (
        settings.google_client_id
        and settings.google_client_secret
        and settings.google_redirect_uri
        and settings.gmail_token_encryption_key
        and valid_recipient(settings.gmail_sender_email)
    ):
        raise OAuthError


def digest(value: str) -> str:
    return sha256(value.encode()).hexdigest()


def begin(session: Session, settings: Settings, staff_id: UUID) -> tuple[str, str]:
    require_configuration(settings)
    state, browser, verifier = (token_urlsafe(32) for _ in range(3))
    now = datetime.now(UTC)
    session.execute(delete(GmailOAuthState).where(GmailOAuthState.expires_at <= now))
    session.add(
        GmailOAuthState(
            state_hash=digest(state),
            browser_hash=digest(browser),
            staff_id=staff_id,
            verifier_encrypted=cipher(settings).encrypt(verifier.encode()).decode(),
            expires_at=now + timedelta(seconds=STATE_TTL),
        )
    )
    session.commit()
    challenge = base64.urlsafe_b64encode(sha256(verifier.encode()).digest()).decode().rstrip("=")
    return AUTHORIZE_URL + "?" + urlencode(
        {
            "client_id": settings.google_client_id,
            "redirect_uri": settings.google_redirect_uri,
            "response_type": "code",
            "scope": SCOPES,
            "access_type": "offline",
            "prompt": "consent",
            "login_hint": settings.gmail_sender_email,
            "state": state,
            "code_challenge": challenge,
            "code_challenge_method": "S256",
        }
    ), browser


def consume(session: Session, settings: Settings, state: str, browser: str) -> GmailOAuthState:
    attempt = session.scalar(
        delete(GmailOAuthState)
        .where(
            GmailOAuthState.state_hash == digest(state),
            GmailOAuthState.browser_hash == digest(browser),
            GmailOAuthState.expires_at > datetime.now(UTC),
        )
        .returning(GmailOAuthState)
    )
    session.commit()
    if (
        attempt is None
        or attempt.staff_id not in settings.staff_user_ids
        or attempt.staff_id not in settings.gmail_admin_user_ids
    ):
        raise OAuthError
    return attempt


def complete(
    session: Session, settings: Settings, client: httpx.Client, attempt: GmailOAuthState, code: str
) -> None:
    require_configuration(settings)
    try:
        verifier = cipher(settings).decrypt(attempt.verifier_encrypted.encode()).decode()
        response = client.post(
            TOKEN_URL,
            data={
                "client_id": settings.google_client_id,
                "client_secret": settings.google_client_secret.get_secret_value(),
                "redirect_uri": settings.google_redirect_uri,
                "grant_type": "authorization_code",
                "code": code,
                "code_verifier": verifier,
            },
        )
        response.raise_for_status()
        tokens = response.json()
        access = tokens["access_token"]
        refresh = tokens["refresh_token"]
        if (
            not isinstance(access, str)
            or not access
            or any(c in access for c in "\r\n\x00")
            or not isinstance(refresh, str)
            or not refresh
            or tokens.get("token_type", "").lower() != "bearer"
            or GMAIL_SEND_SCOPE not in tokens.get("scope", "").split()
        ):
            raise OAuthError
        identity_response = client.get(USERINFO_URL, headers={"Authorization": f"Bearer {access}"})
        identity_response.raise_for_status()
        identity = identity_response.json()
        if (
            identity.get("email_verified") is not True
            or not isinstance(identity.get("sub"), str)
            or not identity["sub"]
            or identity.get("email", "").casefold() != settings.gmail_sender_email.casefold()
        ):
            raise OAuthError
    except (httpx.HTTPError, ValueError, KeyError, TypeError, AttributeError, InvalidToken):
        raise OAuthError from None
    session.execute(
        insert(GmailConnection)
        .values(
            mailbox=settings.gmail_sender_email.casefold(),
            refresh_token_encrypted=cipher(settings).encrypt(refresh.encode()).decode(),
            connected_by=attempt.staff_id,
            connected_at=datetime.now(UTC),
        )
        .on_conflict_do_update(
            index_elements=["mailbox"],
            set_={
                "refresh_token_encrypted": cipher(settings).encrypt(refresh.encode()).decode(),
                "connected_by": attempt.staff_id,
                "connected_at": datetime.now(UTC),
            },
        )
    )
    session.commit()


def stored_refresh_token(settings: Settings, session_factory) -> str:
    try:
        with session_factory() as session:
            connection = session.get(
                GmailConnection, (settings.gmail_sender_email or "").casefold()
            )
            if connection is None:
                raise OAuthError
            return cipher(settings).decrypt(connection.refresh_token_encrypted.encode()).decode()
    except (OAuthError, InvalidToken, ValueError, SQLAlchemyError):
        raise ProviderError(
            "gmail_not_connected", "Connect the Gmail mailbox first", False
        ) from None

from typing import Annotated
from urllib.parse import urlsplit
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from pydantic import Field
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session
from starlette.responses import PlainTextResponse, RedirectResponse

from app.core.security import require_staff_access
from app.db.session import get_session
from app.integrations.gmail import OutgoingEmail, ProviderError
from app.integrations.supabase_auth import AuthenticatedUser
from app.modules.gmail.models import GmailConnection
from app.modules.gmail.oauth import STATE_TTL, OAuthError, begin, complete, consume
from app.modules.mny.outreach import OutreachTest

router = APIRouter(prefix="/api/gmail", tags=["gmail"])
Db = Annotated[Session, Depends(get_session)]
COOKIE = "calpulli_gmail_oauth"
SAFE_HEADERS = {"Cache-Control": "no-store", "Referrer-Policy": "no-referrer"}


def require_gmail_admin(
    request: Request, staff: Annotated[AuthenticatedUser, Depends(require_staff_access)]
) -> AuthenticatedUser:
    if staff.id not in request.app.state.settings.gmail_admin_user_ids:
        raise HTTPException(403)
    return staff


Admin = Annotated[AuthenticatedUser, Depends(require_gmail_admin)]


@router.post("/connect")
def connect(request: Request, response: Response, session: Db, admin: Admin):
    config = request.app.state.settings
    try:
        url, browser = begin(session, config, admin.id)
    except (OAuthError, SQLAlchemyError):
        raise HTTPException(503) from None
    response.headers.update(SAFE_HEADERS)
    response.set_cookie(
        COOKIE,
        browser,
        max_age=STATE_TTL,
        httponly=True,
        secure=urlsplit(config.google_redirect_uri).scheme == "https",
        samesite="lax",
        path="/api/gmail/callback",
    )
    return {"authorization_url": url}


@router.get("/status")
def status(request: Request, session: Db, admin: Admin):
    mailbox = request.app.state.settings.gmail_sender_email
    connection = session.get(GmailConnection, (mailbox or "").casefold())
    return {"connected": connection is not None, "mailbox": mailbox}


@router.get("/callback")
def callback(
    request: Request,
    session: Db,
    state: Annotated[str, Query(min_length=1, max_length=256)] = "",
    code: Annotated[str | None, Query(max_length=8192)] = None,
    error: Annotated[str | None, Query(max_length=256)] = None,
):
    config = request.app.state.settings
    browser = request.cookies.get(COOKIE, "")
    succeeded = False
    try:
        if not state or not browser:
            raise OAuthError
        attempt = consume(session, config, state, browser)
        if error is not None or not code:
            raise OAuthError
        complete(session, config, request.app.state.gmail_oauth_client, attempt, code)
        succeeded = True
    except (OAuthError, SQLAlchemyError):
        pass
    # Strip authorization codes from the address bar before rendering any content.
    response = RedirectResponse(
        "/api/gmail/connected" if succeeded else "/api/gmail/connection-failed",
        status_code=303,
        headers=SAFE_HEADERS,
    )
    response.delete_cookie(COOKIE, path="/api/gmail/callback")
    return response


@router.get("/connected", include_in_schema=False)
def connected():
    return PlainTextResponse("Gmail connected. You can close this tab.", headers=SAFE_HEADERS)


@router.get("/connection-failed", include_in_schema=False)
def failed():
    return PlainTextResponse(
        "Gmail connection failed. Start Connect Gmail again with the configured mailbox.",
        status_code=400,
        headers=SAFE_HEADERS,
    )


class TestEmail(OutreachTest):
    recipient: str = Field(min_length=1, max_length=320)


@router.post("/test-send")
def test_send(payload: TestEmail, request: Request, admin: Admin):
    config = request.app.state.settings
    if not config.email_allow_custom_test_recipients and (
        not config.email_test_mode
        or not config.email_test_recipient
        or payload.recipient.casefold() != config.email_test_recipient.casefold()
    ):
        raise HTTPException(403)
    try:
        result = request.app.state.gmail_provider.send_email(
            OutgoingEmail(
                recipient_email=payload.recipient,
                recipient_name="Email test recipient",
                subject=f"[TEST] {payload.subject}",
                body_text=payload.body_text,
                body_html=payload.body_html,
                message_id=f"<{uuid4().hex}@calpulli.invalid>",
            )
        )
    except ProviderError:
        raise HTTPException(503) from None
    return {
        "status": "mock"
        if getattr(request.app.state.gmail_provider, "provider_name", None) == "mock"
        else "test_sent",
        "recipient": payload.recipient
        if config.email_allow_custom_test_recipients
        else config.email_test_recipient,
        "message_id": result.message_id,
        "thread_id": result.thread_id,
    }

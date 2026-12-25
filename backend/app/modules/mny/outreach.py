import re
from dataclasses import replace
from datetime import UTC, datetime
from html import escape
from typing import Annotated, Literal
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator
from sqlalchemy import select
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.core.email_address import valid_recipient
from app.core.email_attachments import Attachments
from app.core.security import require_staff_access
from app.db.session import get_session
from app.integrations.gmail import EmailProvider, OutgoingEmail, ProviderError
from app.modules.mny.email_preview import test_email_markup
from app.modules.mny.models import VendorApplication
from app.modules.mny.outreach_rendering import plain_text
from app.modules.mny.vendor_branding import Signature, vendor_body

router = APIRouter(
    prefix="/mny/outreach", tags=["mny"], dependencies=[Depends(require_staff_access)]
)
Db = Annotated[Session, Depends(get_session)]
EventYear = Annotated[int, Query(ge=2001, le=9998)]
DeliveryStatus = Literal["ready", "sending", "sent", "failed", "delivery_unknown"]


class OutreachCandidate(BaseModel):
    id: UUID
    business_name: str | None
    contact_name: str | None
    email: str
    previous_event_year: int
    status: DeliveryStatus


class OutreachContent(BaseModel):
    model_config = ConfigDict(extra="forbid")

    subject: str = Field(min_length=1, max_length=500)
    body_text: str = Field(min_length=1, max_length=30000)

    @field_validator("subject", "body_text")
    @classmethod
    def nonblank(cls, value: str) -> str:
        if not value.strip() or "\x00" in value:
            raise ValueError("Message content is required")
        return value.strip()

    @field_validator("subject")
    @classmethod
    def single_line(cls, value: str) -> str:
        if "\r" in value or "\n" in value:
            raise ValueError("Subject must be a single line")
        return value


class OutreachTest(OutreachContent):
    body_html: str | None = Field(default=None, max_length=60000)

    @field_validator("body_html")
    @classmethod
    def editor_markup(cls, value: str | None) -> str | None:
        return test_email_markup(value) if value is not None else None

    recipient: str | None = Field(default=None, max_length=320)

    @field_validator("recipient")
    @classmethod
    def valid_test_recipient(cls, value: str | None) -> str | None:
        if value is None:
            return None
        if not valid_recipient(value):
            raise ValueError("A valid test email address is required")
        return value

    @model_validator(mode="after")
    def rendered_message(self) -> "OutreachTest":
        if any(
            re.search(r"\{[a-z_]+\}", value)
            for value in (self.subject, self.body_text, self.body_html or "")
        ):
            raise ValueError("Resolve template variables before sending a test")
        if self.body_html is not None:
            self.body_text = plain_text(self.body_html)
            if not self.body_text or len(self.body_text) > 30000:
                raise ValueError("Rendered message exceeds the delivery size limit")
        return self


class OutreachOptions(BaseModel):
    signature: Signature | None = None
    attachments: Attachments = Field(default_factory=list)

    def apply(self, message: OutgoingEmail) -> OutgoingEmail:
        if self.signature is None:
            return replace(message, attachments=tuple(self.attachments))
        markup = message.body_html or escape(message.body_text).replace("\n", "<br>")
        body = vendor_body(message.body_text, markup, self.signature)
        return replace(
            message,
            body_text=body.text,
            body_html=body.html,
            inline_logo=body.logo,
            attachments=tuple(self.attachments),
        )


class VendorOutreachTest(OutreachTest, OutreachOptions):
    pass


def normalized_email(record: VendorApplication) -> str:
    return (record.email or "").strip().casefold()


def delivery_status(record: VendorApplication, event_year: int) -> DeliveryStatus:
    stored = record.responses.get("outreach", {}).get(str(event_year), {})
    status = stored.get("status")
    if status in {"sending", "sent", "failed", "delivery_unknown"}:
        return status
    return "ready"


def candidates(records: list[VendorApplication], event_year: int) -> list[OutreachCandidate]:
    if event_year == 9999:
        return []
    records = [record for record in records if record.responses.get("test_fixture") is not True]
    applied = {normalized_email(record) for record in records if record.event_year == event_year}
    historical = sorted(
        (record for record in records if record.event_year < event_year),
        key=lambda record: (-record.event_year, str(record.id)),
    )
    by_email: dict[str, OutreachCandidate] = {}
    for record in historical:
        email = normalized_email(record)
        if email in applied or not valid_recipient(email):
            continue
        status = delivery_status(record, event_year)
        if email not in by_email:
            by_email[email] = OutreachCandidate(
                id=record.id,
                business_name=record.business_name,
                contact_name=record.contact_name,
                email=email,
                previous_event_year=record.event_year,
                status=status,
            )
        elif status != "ready":
            by_email[email].status = status
    return sorted(
        by_email.values(), key=lambda item: ((item.business_name or "").casefold(), item.email)
    )


def test_provider(request: Request) -> EmailProvider:
    if request.app.state.settings.email_allow_custom_test_recipients:
        return request.app.state.email_test_provider
    return request.app.state.email_provider


def _gmail_ready(request: Request, provider: EmailProvider) -> bool:
    config = request.app.state.settings
    ready = config.email_provider == "gmail" and getattr(provider, "provider_name", None) == "gmail"
    ready = ready and bool(
        config.google_client_id
        and config.google_client_id.strip()
        and config.google_client_secret
        and config.google_client_secret.get_secret_value().strip()
        and valid_recipient(config.gmail_sender_email)
    )
    if ready:
        supplier = getattr(provider, "refresh_token_supplier", None)
        try:
            ready = (
                bool(supplier())
                if callable(supplier)
                else bool(
                    config.google_refresh_token
                    and config.google_refresh_token.get_secret_value().strip()
                )
            )
        except (ProviderError, SQLAlchemyError):
            ready = False
    return ready


def capabilities(request: Request) -> dict[str, object]:
    config = request.app.state.settings
    provider = request.app.state.email_provider
    preview_provider = test_provider(request)
    ready = _gmail_ready(request, provider)
    test_ready = ready if preview_provider is provider else _gmail_ready(request, preview_provider)
    mock = getattr(preview_provider, "provider_name", None) == "mock"
    can_choose = config.email_allow_custom_test_recipients or not config.email_test_mode
    return {
        "delivery_mode": "Mock delivery"
        if mock
        else "Test delivery"
        if test_ready and config.email_test_mode
        else "Live Gmail delivery"
        if test_ready
        else "Unavailable",
        "can_send": ready and not config.email_test_mode,
        "can_test": (test_ready or mock)
        and (can_choose or valid_recipient(config.email_test_recipient)),
        "test_recipient": config.email_test_recipient,
        "can_choose_test_recipient": can_choose,
    }


@router.get("/capabilities")
def read_capabilities(request: Request, response: Response):
    response.headers["Cache-Control"] = "no-store"
    return capabilities(request)


def read_records(session: Session, event_year: int) -> list[VendorApplication]:
    statement = (
        select(VendorApplication)
        .where(VendorApplication.event_year <= event_year)
        .order_by(VendorApplication.id)
        .execution_options(populate_existing=True)
    )
    return list(session.scalars(statement))


def remember(record: VendorApplication, event_year: int, status: str, **details: str) -> None:
    campaign = dict(record.responses.get("outreach", {}))
    campaign[str(event_year)] = {
        **campaign.get(str(event_year), {}),
        "status": status,
        "updated_at": datetime.now(UTC).isoformat(),
        **details,
    }
    record.responses = {**record.responses, "outreach": campaign}


@router.get("")
def list_outreach(event_year: EventYear, request: Request, session: Db):
    try:
        items = candidates(read_records(session, event_year), event_year)
    except SQLAlchemyError:
        raise HTTPException(503, "Database unavailable") from None
    return {
        "event_year": event_year,
        "candidates": items,
        "total": len(items),
        "capabilities": capabilities(request),
    }


@router.post("/test")
def send_test(payload: VendorOutreachTest, request: Request):
    available = capabilities(request)
    if not available["can_test"]:
        raise HTTPException(503)
    configured = request.app.state.settings.email_test_recipient
    recipient = payload.recipient or configured
    if not valid_recipient(recipient):
        raise HTTPException(422, "A valid test email address is required")
    if not available["can_choose_test_recipient"] and recipient != configured:
        raise HTTPException(409, "Test mode restricts delivery to the configured test address")
    try:
        message = OutgoingEmail(
            recipient_email=recipient,
            recipient_name="Email test recipient",
            subject=f"[TEST] {payload.subject}",
            body_text=payload.body_text,
            body_html=payload.body_html,
            message_id=f"<{uuid4()}@calpulli.invalid>",
        )
        test_provider(request).send_email(payload.apply(message))
    except ProviderError:
        raise HTTPException(503) from None
    return {
        "status": "mock" if available["delivery_mode"] == "Mock delivery" else "test_sent",
        "recipient": recipient,
    }


@router.post("/send")
def send_invitation():
    raise HTTPException(410, "Use approved durable outreach jobs")

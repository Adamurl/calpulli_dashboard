"""Staff-approved single-vendor email delivery."""

import hashlib
import json
from datetime import UTC, datetime
from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy import select
from sqlalchemy.exc import SQLAlchemyError

from app.core.email_address import valid_recipient
from app.core.security import require_staff_access
from app.integrations.gmail import OutgoingEmail, ProviderError
from app.modules.mny.models import VendorApplication
from app.modules.mny.outreach_rendering import canonical_markup, plain_text
from app.modules.mny.outreach_worker import live_provider_ready
from app.modules.mny.stage import VendorStage, vendor_stage
from app.modules.mny.vendor_events import add_vendor_event

router = APIRouter(
    prefix="/mny/vendors", tags=["mny"], dependencies=[Depends(require_staff_access)]
)


class VendorEmailSend(BaseModel):
    model_config = ConfigDict(extra="forbid")
    request_id: UUID
    purpose: Literal["approval", "individual"] = "individual"
    recipient: str = Field(min_length=3, max_length=320)
    subject: str = Field(min_length=1, max_length=500)
    body_html: str = Field(min_length=1, max_length=60000)

    @field_validator("recipient")
    @classmethod
    def valid_email(cls, value: str) -> str:
        if not valid_recipient(value):
            raise ValueError("Invalid recipient")
        return value.strip().casefold()

    @field_validator("subject")
    @classmethod
    def valid_subject(cls, value: str) -> str:
        if not value.strip() or any(c in value for c in "\r\n\x00"):
            raise ValueError("Subject must be a nonblank single line")
        return value.strip()

    @field_validator("body_html")
    @classmethod
    def valid_body(cls, value: str) -> str:
        body = canonical_markup(value)
        if not plain_text(body) or len(plain_text(body)) > 30000:
            raise ValueError("Message body is required")
        return body


@router.post("/{vendor_id}/email")
def send_vendor_email(
    vendor_id: UUID,
    payload: VendorEmailSend,
    request: Request,
    event_year: Annotated[int, Query(ge=2000, le=9999)],
) -> dict[str, Literal["sent", "failed", "uncertain"]]:
    provider = request.app.state.email_provider
    if not live_provider_ready(request.app.state.settings, provider):
        raise HTTPException(503, "Live Gmail delivery is unavailable")
    factory = request.app.state.session_factory
    key = str(payload.request_id)
    fingerprint = hashlib.sha256(
        json.dumps(
            {
                "recipient": payload.recipient,
                "subject": payload.subject,
                "body_html": payload.body_html,
                "purpose": payload.purpose,
            },
            sort_keys=True,
        ).encode()
    ).hexdigest()
    message_id = f"<{payload.request_id.hex}@calpulli.invalid>"
    try:
        with factory() as session, session.begin():
            vendor = session.scalar(
                select(VendorApplication)
                .where(
                    VendorApplication.id == vendor_id,
                    VendorApplication.event_year == event_year,
                )
                .with_for_update()
            )
            if vendor is None:
                raise HTTPException(404)
            if (
                payload.purpose == "approval"
                and session.scalar(select(vendor_stage()).where(VendorApplication.id == vendor_id))
                != VendorStage.ACCEPTED
            ):
                raise HTTPException(409, "Application must be accepted before approval email")
            if (vendor.email or "").strip().casefold() != payload.recipient:
                raise HTTPException(409, "Vendor email changed; refresh before sending")
            entries = dict(vendor.responses.get("individual_email_sends") or {})
            existing = entries.get(key)
            if existing:
                if existing.get("fingerprint") != fingerprint:
                    raise HTTPException(409, "Request ID belongs to another email")
                return {
                    "status": existing["status"] if existing["status"] != "sending" else "uncertain"
                }
            if any(item.get("status") in {"sending", "uncertain"} for item in entries.values()):
                raise HTTPException(409, "A previous email needs review before sending again")
            entries[key] = {
                "status": "sending",
                "fingerprint": fingerprint,
                "actor_id": str(request.state.user_id),
                "purpose": payload.purpose,
                "message_id": message_id,
                "created_at": datetime.now(UTC).isoformat(),
            }
            vendor.responses = {**vendor.responses, "individual_email_sends": entries}
            recipient_name = vendor.contact_name or ""
    except SQLAlchemyError:
        raise HTTPException(503, "Database unavailable") from None
    status: Literal["sent", "failed", "uncertain"] = "uncertain"
    try:
        provider.send_email(
            OutgoingEmail(
                recipient_email=payload.recipient,
                recipient_name=recipient_name,
                subject=payload.subject,
                body_text=plain_text(payload.body_html),
                body_html=payload.body_html,
                message_id=message_id,
            )
        )
        status = "sent"
    except ProviderError as error:
        status = "uncertain" if error.delivery_unknown else "failed"
    except Exception:
        status = "uncertain"
    try:
        with factory() as session, session.begin():
            vendor = session.scalar(
                select(VendorApplication)
                .where(
                    VendorApplication.id == vendor_id, VendorApplication.event_year == event_year
                )
                .with_for_update()
            )
            if vendor is None:
                return {"status": "uncertain"}
            entries = dict(vendor.responses.get("individual_email_sends") or {})
            if key not in entries:
                return {"status": "uncertain"}
            entries[key] = {
                **entries[key],
                "status": status,
                "updated_at": datetime.now(UTC).isoformat(),
            }
            vendor.responses = {**vendor.responses, "individual_email_sends": entries}
            add_vendor_event(
                session,
                vendor,
                {"sent": "email_sent", "failed": "email_failed", "uncertain": "email_uncertain"}[
                    status
                ],
                actor_id=request.state.user_id,
                details={
                    "purpose": payload.purpose,
                    **(
                        {
                            "subject": payload.subject,
                            "body_text": plain_text(payload.body_html),
                            "recipient": payload.recipient,
                        }
                        if status == "sent"
                        else {}
                    ),
                },
                dedupe_key=f"individual-email:{payload.request_id}",
            )
    except SQLAlchemyError:
        return {"status": "uncertain"}
    return {"status": status}

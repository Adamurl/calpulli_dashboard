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
from app.core.email_attachments import Attachments, parse_attachments
from app.core.security import require_staff_access
from app.integrations.gmail import OutgoingEmail, ProviderError
from app.modules.mny.booking_access import origin
from app.modules.mny.booking_email import LetterKey, read_template
from app.modules.mny.models import VendorApplication
from app.modules.mny.outreach import remember
from app.modules.mny.outreach_jobs import campaign_lock
from app.modules.mny.outreach_rendering import canonical_markup, plain_text
from app.modules.mny.outreach_worker import live_provider_ready
from app.modules.mny.segments import SegmentId
from app.modules.mny.sent_email import sent_preview
from app.modules.mny.stage import VendorStage, vendor_stage
from app.modules.mny.vendor_branding import Signature, vendor_body
from app.modules.mny.vendor_events import add_vendor_event
from app.modules.mny.vendor_letters import LETTERS, recipient_letter
from app.modules.mny.vendor_templates import require_pending_placement

router = APIRouter(
    prefix="/mny/vendors", tags=["mny"], dependencies=[Depends(require_staff_access)]
)


class VendorEmailSend(BaseModel):
    model_config = ConfigDict(extra="forbid")
    request_id: UUID
    attachments: Attachments = Field(default_factory=list)
    signature: Signature | None = None
    template_key: LetterKey | Literal["individual", "approval", "declined", "payment"] | None = None
    template_revision: int | None = Field(default=None, ge=0)
    segment_id: SegmentId | None = None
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
    template_key = payload.template_key or payload.purpose
    if payload.segment_id is not None and template_key not in LETTERS:
        raise HTTPException(422, "This template does not support segments")
    if (template_key == "approval") != (payload.purpose == "approval"):
        raise HTTPException(422, "Approval requires the approval template")
    override_signature = "signature" in payload.model_fields_set
    if override_signature and payload.purpose == "approval":
        raise HTTPException(422, "Approval emails use the saved template signature")
    factory = request.app.state.session_factory
    key = str(payload.request_id)
    fingerprint = hashlib.sha256(
        json.dumps(
            {
                "recipient": payload.recipient,
                "subject": payload.subject,
                "body_html": payload.body_html,
                "purpose": payload.purpose,
                **({"segment_id": payload.segment_id} if payload.segment_id is not None else {}),
                **(payload.model_dump(include={"signature"}) if override_signature else {}),
                **(
                    {"attachments": [item.model_dump() for item in payload.attachments]}
                    if payload.attachments
                    else {}
                ),
                **(
                    {"template": template_key, "revision": payload.template_revision}
                    if payload.template_key or payload.template_revision is not None
                    else {}
                ),
            },
            sort_keys=True,
        ).encode()
    ).hexdigest()
    message_id = f"<{payload.request_id.hex}@calpulli.invalid>"
    try:
        with factory() as session, session.begin():
            if template_key == "application_invitation":
                campaign_lock(session, 2027, payload.recipient)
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
            if template_key == "payment":
                require_pending_placement(session, vendor)
            template = read_template(session, template_key)
            if (
                payload.template_revision is not None or template.attachments
            ) and payload.template_revision != template.revision:
                raise HTTPException(409, "Template changed. Reopen the draft before sending.")
            if template_key in LETTERS:
                expected = recipient_letter(
                    session, template, vendor, origin(request), payload.segment_id
                )
                if (payload.subject, payload.body_html) != (
                    expected[0],
                    canonical_markup(expected[1]),
                ):
                    raise HTTPException(409, "Vendor details changed. Review the latest draft.")
            try:
                attachments = parse_attachments(template.attachments + payload.attachments)
            except ValueError:
                raise HTTPException(422, "Use up to 8 attachments totaling 2.5 MB") from None
            signature = payload.signature if override_signature else template.signature
            body = vendor_body(plain_text(payload.body_html), payload.body_html, signature)
            entries[key] = {
                "status": "sending",
                "fingerprint": fingerprint,
                "actor_id": str(request.state.user_id),
                "purpose": payload.purpose,
                **({"segment_id": payload.segment_id} if payload.segment_id is not None else {}),
                "message_id": message_id,
                **({"template_key": template_key} if template_key in LETTERS else {}),
                "created_at": datetime.now(UTC).isoformat(),
            }
            vendor.responses = {**vendor.responses, "individual_email_sends": entries}
            if template_key == "application_invitation":
                remember(vendor, 2027, "sending", message_id=message_id)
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
                body_text=body.text,
                body_html=body.html,
                inline_logo=body.logo,
                attachments=tuple(attachments),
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
            if template_key == "application_invitation":
                remember(vendor, 2027, "delivery_unknown" if status == "uncertain" else status)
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
                            "body_text": body.text,
                            "preview": sent_preview(payload.body_html, signature, attachments),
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

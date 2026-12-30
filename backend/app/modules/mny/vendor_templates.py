"""Staff-only vendor workflow template editing and draft rendering."""

from datetime import UTC, datetime
from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError, SQLAlchemyError
from sqlalchemy.orm import Session, defer

from app.core.email_address import valid_recipient
from app.core.security import require_staff_access
from app.db.session import get_session
from app.modules.mny.booking import assigned_count, uses_footprint
from app.modules.mny.booking_access import origin
from app.modules.mny.booking_email import (
    DEFAULTS,
    LetterKey,
    Template,
    TemplateEdit,
    TemplateKey,
    attachment_summary,
    contact_label,
    draft,
    read_template,
    template_content,
    validate_edit,
)
from app.modules.mny.booth_payment import payment_status
from app.modules.mny.models import VendorApplication
from app.modules.mny.outreach import VendorOutreachTest, capabilities, normalized_email, send_test
from app.modules.mny.outreach_rendering import plain_text
from app.modules.mny.outreach_template_models import VendorEmailTemplate
from app.modules.mny.segment_models import SegmentSelection
from app.modules.mny.segments import AUTOMATIC, INVITATION_PREFIX, SegmentId
from app.modules.mny.stage import VendorStage, vendor_stage
from app.modules.mny.vendor_letters import (
    LETTERS,
    SAMPLE,
    LetterDetails,
    digest,
    preview_recipient,
    recipient_letter,
    recipients,
    render_letter,
)

router = APIRouter(
    prefix="/mny/vendor-templates", tags=["mny"], dependencies=[Depends(require_staff_access)]
)
Db = Annotated[Session, Depends(get_session)]


@router.get("", response_model_exclude={"__all__": {"attachments"}})
def list_vendor_templates(session: Db) -> list[Template]:
    try:
        query = select(VendorEmailTemplate).options(defer(VendorEmailTemplate.attachments))
        records = {row.key: row for row in session.scalars(query)}
        return [
            template_content(key, records.get(key), include_attachments=False) for key in DEFAULTS
        ]
    except SQLAlchemyError:
        raise HTTPException(503, "Vendor templates unavailable") from None


@router.get("/{key}")
def get_vendor_template(key: TemplateKey, session: Db) -> Template:
    try:
        return read_template(session, key)
    except SQLAlchemyError:
        raise HTTPException(503, "Vendor templates unavailable") from None


@router.put("/{key}")
def save_vendor_template(
    key: TemplateKey, payload: TemplateEdit, request: Request, session: Db
) -> Template:
    try:
        body = validate_edit(key, payload)
        row = session.get(VendorEmailTemplate, key, with_for_update=True, populate_existing=True)
        current = template_content(key, row)
        if current.revision != payload.revision:
            raise HTTPException(409, "Template changed. Reload before saving.")
        attachments = (
            payload.attachments
            if "attachments" in payload.model_fields_set
            else current.attachments
        )
        if (current.subject, current.body_html, current.signature, current.attachments) == (
            payload.subject,
            body,
            payload.signature,
            attachments,
        ):
            session.commit()
            return current
        if row is None:
            row = VendorEmailTemplate(key=key)
            session.add(row)
        row.revision = payload.revision + 1
        row.subject = payload.subject
        row.body_html = body
        row.signature = payload.signature.model_dump() if payload.signature else None
        row.attachments = [file.model_dump() for file in attachments]
        row.updated_at = datetime.now(UTC)
        row.updated_by = request.state.user_id
        session.flush()
        result = template_content(key, row)
        session.commit()
        return result
    except HTTPException:
        session.rollback()
        raise
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from None
    except IntegrityError:
        session.rollback()
        raise HTTPException(409, "Template changed. Reload before saving.") from None
    except SQLAlchemyError:
        session.rollback()
        raise HTTPException(503, "Unable to save vendor template") from None


def require_pending_placement(session: Session, vendor: VendorApplication) -> None:
    if (
        not uses_footprint(vendor)
        or payment_status(vendor) != "paid"
        or session.scalar(select(vendor_stage()).where(VendorApplication.id == vendor.id))
        != VendorStage.ACCEPTED
        or assigned_count(session, vendor.event_year, vendor.id)
    ):
        raise HTTPException(409, "Check acceptance, full payment and spot assignment first")


@router.post("/{key}/sample")
def sample_letter(key: LetterKey, payload: TemplateEdit):
    try:
        template = DEFAULTS[key].model_copy(
            update={
                "subject": payload.subject,
                "body_html": validate_edit(key, payload),
            }
        )
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from None
    subject, html = render_letter(template, SAMPLE, "")
    return {"subject": subject, "body_html": html}


@router.get("/{key}/recipients")
def letter_recipients(key: LetterKey, session: Db, segment_id: SegmentId | None = None):
    try:
        return [
            {
                "id": v.id,
                "email": normalized_email(v),
                "name": v.business_name or v.contact_name or v.email,
                "year": v.event_year,
            }
            for v, _ in recipients(session, key, segment_id)
        ]
    except SQLAlchemyError:
        raise HTTPException(503, "Unable to load eligible vendors") from None


@router.get("/{key}/draft")
def vendor_draft(
    key: LetterKey | Literal["approval", "declined", "individual", "payment"],
    request: Request,
    vendor_id: UUID,
    event_year: int,
    session: Db,
    segment_id: SegmentId | None = None,
):
    if segment_id is not None and key not in LETTERS:
        raise HTTPException(422, "This template does not support segments")
    try:
        vendor = session.scalar(
            select(VendorApplication).where(
                VendorApplication.id == vendor_id, VendorApplication.event_year == event_year
            )
        )
        if vendor is None:
            raise HTTPException(404, "Vendor not found")
        if key == "payment":
            require_pending_placement(session, vendor)
        template = read_template(session, key)
        if key in LETTERS:
            subject, html = recipient_letter(session, template, vendor, origin(request), segment_id)
        else:
            subject, html = draft(
                template,
                {
                    "contact_name": contact_label(vendor.contact_name),
                    "vendor_name": (vendor.business_name or "").strip() or "your business",
                    "event_year": str(vendor.event_year),
                },
            )
        return {
            "subject": subject,
            "body_html": html,
            "signature": template.signature,
            "revision": template.revision,
            **attachment_summary(template),
        }
    except SQLAlchemyError:
        raise HTTPException(503, "Unable to load vendor draft") from None


class ReminderTestApproval(BaseModel):
    model_config = ConfigDict(extra="forbid")
    segment_id: SegmentId
    fingerprint: str = Field(pattern=r"^[a-f0-9]{64}$")


def _reminder_test(session: Session, request: Request, segment_id: str):
    if segment_id in AUTOMATIC or segment_id.startswith(INVITATION_PREFIX):
        raise HTTPException(409, "Choose a custom segment with one vendor")
    try:
        members = list(
            session.scalars(
                select(SegmentSelection.vendor_id)
                .where(SegmentSelection.segment_id == segment_id)
                .limit(2)
            )
        )
        vendor = session.get(VendorApplication, members[0]) if len(members) == 1 else None
        if (
            not vendor
            or vendor.event_year != 2027
            or vendor.responses.get("test_fixture")
            or not valid_recipient(normalized_email(vendor))
        ):
            raise HTTPException(409, "Choose one 2027 vendor with a valid email")
        template = read_template(session, "booth_reminder")
        details = LetterDetails(vendor.contact_name or "", vendor.business_name or "")
        preview = preview_recipient(template, vendor, details, origin(request))
        fingerprint = digest([segment_id, template.model_dump(mode="json"), preview.model_dump()])
        return template, preview, fingerprint
    except SQLAlchemyError:
        raise HTTPException(503, "Unable to check the test recipient") from None


@router.get("/booth_reminder/test-preview")
def reminder_test_preview(segment_id: SegmentId, request: Request, response: Response, session: Db):
    response.headers["Cache-Control"] = "no-store"
    template, preview, fingerprint = _reminder_test(session, request, segment_id)
    options = capabilities(request)
    return {
        **preview.model_dump(),
        "revision": template.revision,
        "fingerprint": fingerprint,
        "can_test": options["can_test"]
        and (options["can_choose_test_recipient"] or options["test_recipient"] == preview.email),
    }


@router.post("/booth_reminder/test")
def send_reminder_test(payload: ReminderTestApproval, request: Request, session: Db):
    template, preview, fingerprint = _reminder_test(session, request, payload.segment_id)
    if fingerprint != payload.fingerprint:
        raise HTTPException(409, "Recipient or message changed. Preview the test again.")
    try:
        message = VendorOutreachTest(
            recipient=preview.email,
            subject=preview.subject,
            body_html=preview.body_html,
            body_text=plain_text(preview.body_html),
            signature=template.signature,
            attachments=template.attachments,
        )
    except ValueError:
        raise HTTPException(422, "Check the saved reminder and recipient") from None
    session.rollback()
    return send_test(message, request)

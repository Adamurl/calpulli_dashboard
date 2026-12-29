"""Staff-only vendor workflow template editing and draft rendering."""

from datetime import UTC, datetime
from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError, SQLAlchemyError
from sqlalchemy.orm import Session, defer

from app.core.security import require_staff_access
from app.db.session import get_session
from app.modules.mny.booking import assigned_count, uses_footprint
from app.modules.mny.booking_email import (
    DEFAULTS,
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
from app.modules.mny.outreach_template_models import VendorEmailTemplate
from app.modules.mny.stage import VendorStage, vendor_stage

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


@router.get("/{key}/draft")
def vendor_draft(
    key: Literal["approval", "declined", "individual", "payment"],
    vendor_id: UUID,
    event_year: int,
    session: Db,
):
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

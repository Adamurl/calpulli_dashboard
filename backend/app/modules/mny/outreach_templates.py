from datetime import UTC, datetime
from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator
from sqlalchemy import func, select
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session, defer

from app.core.email_attachments import Attachments
from app.core.security import require_staff_access
from app.db.session import get_session
from app.modules.mny.models import VendorApplication
from app.modules.mny.outreach import VendorOutreachTest, send_test
from app.modules.mny.outreach_rendering import render_template, validate_template
from app.modules.mny.outreach_template_models import OutreachTemplate
from app.modules.mny.vendor_branding import Signature

router = APIRouter(
    prefix="/mny/outreach", tags=["mny"], dependencies=[Depends(require_staff_access)]
)
Db = Annotated[Session, Depends(get_session)]
TemplateField = Literal[
    "contact_name", "vendor_name", "recipient_email", "money_owed", "spot_assignment"
]


class TemplateFields(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    name: str = Field(min_length=1, max_length=200)
    audience: str = Field(min_length=1, max_length=200)
    subject: str = Field(min_length=1, max_length=500)
    body_html: str = Field(min_length=1, max_length=60000)
    fields: list[TemplateField] = Field(max_length=5)
    signature: Signature | None = None

    @field_validator("subject", mode="before")
    @classmethod
    def subject_without_headers(cls, value: object) -> object:
        if isinstance(value, str) and any(character in value for character in "\r\n\x00"):
            raise ValueError("Subject must be a single line")
        return value

    @field_validator("name", "audience")
    @classmethod
    def no_control_characters(cls, value: str) -> str:
        if any(ord(character) < 32 for character in value):
            raise ValueError("Template labels must not contain control characters")
        return value

    @field_validator("fields")
    @classmethod
    def unique_fields(cls, value: list[TemplateField]) -> list[TemplateField]:
        if len(value) != len(set(value)):
            raise ValueError("Template fields must be unique")
        return value

    @model_validator(mode="after")
    def canonical_body(self) -> "TemplateFields":
        self.body_html = validate_template(self.subject, self.body_html)
        return self


class TemplateContent(TemplateFields):
    attachments: Attachments = Field(default_factory=list)


class TemplateUpdate(TemplateContent):
    revision: int = Field(strict=True, ge=1)


class TemplateSummary(TemplateFields):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    revision: int
    created_at: datetime
    updated_at: datetime
    created_by: UUID
    updated_by: UUID

    @field_validator("created_at", "updated_at")
    @classmethod
    def utc_timestamp(cls, value: datetime) -> datetime:
        return value.astimezone(UTC)


class TemplateRead(TemplateSummary):
    attachments: Attachments


class TemplatePage(BaseModel):
    items: list[TemplateSummary]
    total: int
    limit: int
    offset: int


class RenderRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    subject: str = Field(min_length=1, max_length=500)
    body_html: str = Field(min_length=1, max_length=60000)
    fields: list[TemplateField] = Field(max_length=5)
    vendor_id: UUID
    event_year: int = Field(ge=2001, le=9999)


class SavedTemplateTest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    revision: int = Field(strict=True, ge=1)
    vendor_id: UUID
    event_year: int = Field(ge=2001, le=9999)
    recipient: str | None = Field(default=None, max_length=320)


def _template(session: Session, template_id: UUID, *, lock: bool = False) -> OutreachTemplate:
    statement = select(OutreachTemplate).where(OutreachTemplate.id == template_id)
    if lock:
        statement = statement.with_for_update().execution_options(populate_existing=True)
    record = session.scalar(statement)
    if record is None:
        raise HTTPException(404, "Template not found")
    return record


def _vendor(session: Session, vendor_id: UUID, event_year: int) -> VendorApplication:
    record = session.get(VendorApplication, vendor_id)
    if record is None or record.event_year > event_year:
        raise HTTPException(404, "Vendor not found")
    return record


@router.get("/templates", response_model=TemplatePage)
def list_templates(
    session: Db,
    limit: Annotated[int, Query(ge=1, le=100)] = 50,
    offset: Annotated[int, Query(ge=0, le=1000000)] = 0,
):
    try:
        items = list(
            session.scalars(
                select(OutreachTemplate)
                .options(defer(OutreachTemplate.attachments))
                .order_by(OutreachTemplate.updated_at.desc(), OutreachTemplate.id)
                .limit(limit)
                .offset(offset)
            )
        )
        total = session.scalar(select(func.count()).select_from(OutreachTemplate)) or 0
        return TemplatePage(
            items=[TemplateSummary.model_validate(item) for item in items],
            total=total,
            limit=limit,
            offset=offset,
        )
    except SQLAlchemyError:
        raise HTTPException(503, "Database unavailable") from None


@router.post("/templates", response_model=TemplateRead, status_code=201)
def create_template(payload: TemplateContent, request: Request, session: Db):
    actor = request.state.user_id
    record = OutreachTemplate(**payload.model_dump(), created_by=actor, updated_by=actor)
    try:
        session.add(record)
        session.flush()
        result = TemplateRead.model_validate(record)
        session.commit()
        return result
    except SQLAlchemyError:
        session.rollback()
        raise HTTPException(503, "Database unavailable") from None


@router.get("/templates/{template_id}", response_model=TemplateRead)
def get_template(template_id: UUID, session: Db):
    try:
        return TemplateRead.model_validate(_template(session, template_id))
    except SQLAlchemyError:
        raise HTTPException(503, "Database unavailable") from None


@router.put("/templates/{template_id}", response_model=TemplateRead)
def update_template(template_id: UUID, payload: TemplateUpdate, request: Request, session: Db):
    try:
        record = _template(session, template_id, lock=True)
        if record.revision != payload.revision:
            raise HTTPException(409, "Template changed. Reload the saved template before retrying")
        changed = payload.model_dump(include=payload.model_fields_set - {"revision"})
        if any(getattr(record, name) != value for name, value in changed.items()):
            for name, value in changed.items():
                setattr(record, name, value)
            record.revision += 1
            record.updated_by = request.state.user_id
            record.updated_at = datetime.now(UTC)
            session.flush()
        result = TemplateRead.model_validate(record)
        session.commit()
        return result
    except HTTPException:
        session.rollback()
        raise
    except SQLAlchemyError:
        session.rollback()
        raise HTTPException(503, "Database unavailable") from None


@router.post("/render")
def render_draft(payload: RenderRequest, session: Db):
    try:
        return render_template(
            payload.subject,
            payload.body_html,
            _vendor(session, payload.vendor_id, payload.event_year),
            session=session,
            event_year=payload.event_year,
        )
    except ValueError:
        raise HTTPException(
            422, "Template has invalid or unavailable variables or formatting"
        ) from None
    except SQLAlchemyError:
        raise HTTPException(503, "Database unavailable") from None


@router.post("/templates/{template_id}/test")
def test_saved_template(
    template_id: UUID, payload: SavedTemplateTest, request: Request, session: Db
):
    try:
        template = _template(session, template_id)
        if template.revision != payload.revision:
            raise HTTPException(409, "Template changed. Reload the saved template before retrying")
        rendered = render_template(
            template.subject,
            template.body_html,
            _vendor(session, payload.vendor_id, payload.event_year),
            session=session,
            event_year=payload.event_year,
        )
        test = VendorOutreachTest(
            subject=rendered.subject,
            body_html=rendered.body_html,
            body_text=rendered.body_text,
            recipient=payload.recipient,
            signature=template.signature,
            attachments=template.attachments,
        )
        session.rollback()
        return send_test(test, request)
    except ValueError:
        raise HTTPException(
            422, "Template has invalid or unavailable variables or formatting"
        ) from None
    except SQLAlchemyError:
        raise HTTPException(503, "Database unavailable") from None

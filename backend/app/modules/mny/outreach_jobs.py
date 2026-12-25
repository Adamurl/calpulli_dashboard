import hashlib
import json
from datetime import UTC, datetime
from typing import Annotated, Literal
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError, SQLAlchemyError
from sqlalchemy.orm import Session, defer

from app.core.security import require_staff_access
from app.db.session import get_session
from app.modules.mny.outreach import candidates, capabilities, read_records
from app.modules.mny.outreach_job_models import OutreachDelivery, OutreachJob
from app.modules.mny.outreach_rendering import render_template
from app.modules.mny.outreach_template_models import OutreachTemplate
from app.modules.mny.vendor_events import add_vendor_event

jobs_router = APIRouter(
    prefix="/mny/outreach/jobs", tags=["mny"], dependencies=[Depends(require_staff_access)]
)
Db = Annotated[Session, Depends(get_session)]
DeliveryState = Literal["queued", "claimed", "sent", "failed", "uncertain"]


class JobApproval(BaseModel):
    model_config = ConfigDict(extra="forbid")

    template_id: UUID
    revision: int = Field(ge=1)
    event_year: int = Field(ge=2001, le=9998)
    vendor_ids: list[UUID] = Field(min_length=1, max_length=100)
    approved: Literal[True]
    idempotency_key: UUID

    @field_validator("vendor_ids")
    @classmethod
    def unique_vendors(cls, value: list[UUID]) -> list[UUID]:
        if len(value) != len(set(value)):
            raise ValueError("Select each vendor once")
        return value


class JobRead(BaseModel):
    id: UUID
    template_id: UUID
    template_revision: int
    event_year: int
    approved_by: UUID
    approved_at: datetime
    intended_count: int
    counts: dict[DeliveryState, int]
    status: Literal["queued", "running", "complete", "needs_attention"]


class DeliveryRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    vendor_id: UUID
    status: DeliveryState
    attempts: int
    error_code: str | None
    updated_at: datetime


def advisory_lock(session: Session, identity: str) -> None:
    digest = hashlib.sha256(identity.encode()).digest()
    lock_key = int.from_bytes(digest[:8], byteorder="big", signed=True)
    session.execute(select(func.pg_advisory_xact_lock(lock_key)))


def campaign_lock(session: Session, event_year: int, email: str) -> None:
    advisory_lock(session, f"mny-outreach:{event_year}:{email}")


def job_read(session: Session, job: OutreachJob) -> JobRead:
    counts: dict[DeliveryState, int] = {
        "queued": 0,
        "claimed": 0,
        "sent": 0,
        "failed": 0,
        "uncertain": 0,
    }
    for state, count in session.execute(
        select(OutreachDelivery.status, func.count())
        .where(OutreachDelivery.job_id == job.id)
        .group_by(OutreachDelivery.status)
    ):
        counts[state] = count
    status = "complete"
    if counts["failed"] or counts["uncertain"]:
        status = "needs_attention"
    elif counts["claimed"]:
        status = "running"
    elif counts["queued"]:
        status = "queued"
    return JobRead(
        id=job.id,
        template_id=job.template_id,
        template_revision=job.template_revision,
        event_year=job.event_year,
        approved_by=job.approved_by,
        approved_at=job.approved_at,
        intended_count=job.intended_count,
        counts=counts,
        status=status,
    )


def approve_job(session: Session, payload: JobApproval, actor_id: UUID) -> OutreachJob:
    fingerprint = hashlib.sha256(
        json.dumps(
            {
                "template_id": str(payload.template_id),
                "revision": payload.revision,
                "event_year": payload.event_year,
                "vendor_ids": sorted(str(value) for value in payload.vendor_ids),
                "actor": str(actor_id),
            },
            sort_keys=True,
        ).encode()
    ).hexdigest()
    advisory_lock(session, f"mny-outreach-approval:{payload.idempotency_key}")
    existing = session.scalar(
        select(OutreachJob).where(OutreachJob.idempotency_key == payload.idempotency_key)
    )
    if existing is not None:
        if existing.approval_fingerprint != fingerprint:
            raise HTTPException(409, "This approval key belongs to a different selection")
        return existing
    template = session.scalar(
        select(OutreachTemplate).where(OutreachTemplate.id == payload.template_id).with_for_update()
    )
    if template is None:
        raise HTTPException(404, "Template not found")
    if template.revision != payload.revision:
        raise HTTPException(409, "The template changed. Review its latest revision")
    records = read_records(session, payload.event_year)
    ready = {
        item.id: item for item in candidates(records, payload.event_year) if item.status == "ready"
    }
    if any(vendor_id not in ready for vendor_id in payload.vendor_ids):
        raise HTTPException(409, "The vendor selection changed. Review eligible recipients")
    emails = sorted(ready[vendor_id].email for vendor_id in payload.vendor_ids)
    for email in emails:
        campaign_lock(session, payload.event_year, email)
    records = read_records(session, payload.event_year)
    ready = {
        item.id: item for item in candidates(records, payload.event_year) if item.status == "ready"
    }
    if any(vendor_id not in ready for vendor_id in payload.vendor_ids):
        raise HTTPException(409, "The vendor selection changed. Review eligible recipients")
    if sorted(ready[vendor_id].email for vendor_id in payload.vendor_ids) != emails:
        raise HTTPException(409, "The vendor selection changed. Review eligible recipients")
    claimed = session.scalar(
        select(OutreachDelivery.id)
        .where(
            OutreachDelivery.event_year == payload.event_year,
            OutreachDelivery.normalized_email.in_(emails),
        )
        .limit(1)
    )
    if claimed is not None:
        raise HTTPException(409, "A selected recipient already has a delivery claim")
    by_id = {record.id: record for record in records}
    for vendor_id in payload.vendor_ids:
        try:
            render_template(
                template.subject,
                template.body_html,
                by_id[vendor_id],
                session=session,
                event_year=payload.event_year,
            )
        except ValueError:
            raise HTTPException(
                422, "Template cannot be rendered for all selected vendors"
            ) from None
    now = datetime.now(UTC)
    job = OutreachJob(
        id=uuid4(),
        idempotency_key=payload.idempotency_key,
        approval_fingerprint=fingerprint,
        template_id=template.id,
        template_revision=template.revision,
        event_year=payload.event_year,
        subject=template.subject,
        body_html=template.body_html,
        signature=template.signature,
        attachments=template.attachments,
        approved_by=actor_id,
        approved_at=now,
        intended_count=len(payload.vendor_ids),
    )
    session.add(job)
    session.flush()
    for vendor_id in payload.vendor_ids:
        item = OutreachDelivery(
            id=uuid4(),
            job_id=job.id,
            vendor_id=vendor_id,
            event_year=payload.event_year,
            normalized_email=ready[vendor_id].email,
            status="queued",
            attempts=0,
            message_id=f"<{uuid4()}@calpulli.invalid>",
            next_attempt_at=now,
            updated_at=now,
        )
        session.add(item)
        add_vendor_event(
            session,
            by_id[vendor_id],
            "email_queued",
            actor_id=actor_id,
            details={
                "job_id": str(job.id),
                "template_id": str(template.id),
                "template_revision": template.revision,
                "campaign_year": payload.event_year,
                "delivery_id": str(item.id),
            },
            dedupe_key=f"delivery:{item.id}:queued",
        )
    session.flush()
    return job


@jobs_router.post("", status_code=201)
def create_job(payload: JobApproval, request: Request, session: Db) -> JobRead:
    try:
        with session.begin():
            if not capabilities(request)["can_send"]:
                raise HTTPException(503, "Live delivery is unavailable")
            return job_read(session, approve_job(session, payload, request.state.user_id))
    except IntegrityError:
        raise HTTPException(409, "A selected recipient already has a delivery claim") from None
    except SQLAlchemyError:
        raise HTTPException(503, "Database unavailable") from None


@jobs_router.get("/{job_id}")
def get_job(job_id: UUID, session: Db) -> JobRead:
    try:
        job = session.get(OutreachJob, job_id, options=[defer(OutreachJob.attachments)])
        if job is None:
            raise HTTPException(404, "Job not found")
        return job_read(session, job)
    except SQLAlchemyError:
        raise HTTPException(503, "Database unavailable") from None


@jobs_router.get("/{job_id}/items")
def list_job_items(
    job_id: UUID,
    session: Db,
    limit: Annotated[int, Query(ge=1, le=100)] = 50,
    offset: Annotated[int, Query(ge=0, le=100000)] = 0,
):
    try:
        if session.scalar(select(OutreachJob.id).where(OutreachJob.id == job_id)) is None:
            raise HTTPException(404, "Job not found")
        total = session.scalar(
            select(func.count())
            .select_from(OutreachDelivery)
            .where(OutreachDelivery.job_id == job_id)
        )
        items = session.scalars(
            select(OutreachDelivery)
            .where(OutreachDelivery.job_id == job_id)
            .order_by(OutreachDelivery.id)
            .limit(limit)
            .offset(offset)
        ).all()
        return {
            "items": [DeliveryRead.model_validate(item) for item in items],
            "total": total or 0,
            "limit": limit,
            "offset": offset,
        }
    except SQLAlchemyError:
        raise HTTPException(503, "Database unavailable") from None

import hashlib
import json
from collections import Counter
from datetime import UTC, datetime
from typing import Annotated, Literal
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy import BigInteger, Row, Text, func, or_, select
from sqlalchemy.dialects.postgresql import array
from sqlalchemy.exc import IntegrityError, SQLAlchemyError
from sqlalchemy.orm import Session, defer

from app.core.security import require_staff_access
from app.db.session import get_session
from app.modules.mny.models import VendorApplication
from app.modules.mny.outreach import candidates, capabilities, read_records
from app.modules.mny.outreach_job_models import OutreachDelivery, OutreachJob, VendorEvent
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
    template_id: UUID | None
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


class JobSummary(JobRead):
    template_name: str
    last_sent_at: datetime | None


class JobTotals(BaseModel):
    recipients: int
    sent: int
    failed: int
    uncertain: int
    pending: int


class JobPage(BaseModel):
    items: list[JobSummary]
    total: int
    totals: JobTotals
    has_pending: bool


class DeliveryHistory(DeliveryRead):
    recipient: str
    vendor_name: str
    message_id: str
    subject: str | None
    body_text: str | None


class JobHistory(BaseModel):
    job: JobSummary
    items: list[DeliveryHistory]


def lock_key(identity: str) -> int:
    digest = hashlib.sha256(identity.encode()).digest()
    return int.from_bytes(digest[:8], byteorder="big", signed=True)


def advisory_lock(session: Session, identity: str) -> None:
    session.execute(select(func.pg_advisory_xact_lock(lock_key(identity))))


def campaign_locks(session: Session, event_year: int, emails: list[str]) -> None:
    # Acquire in the same email order as single sends and other batches, in one round trip.
    keys = [lock_key(f"mny-outreach:{event_year}:{email}") for email in sorted(emails)]
    ordered = (
        func.unnest(array(keys, type_=BigInteger))
        .table_valued("key", with_ordinality="position")
        .render_derived()
    )
    session.execute(
        select(func.pg_advisory_xact_lock(ordered.c.key)).order_by(ordered.c.position)
    ).all()


def campaign_lock(session: Session, event_year: int, email: str) -> None:
    advisory_lock(session, f"mny-outreach:{event_year}:{email}")


def job_read(session: Session, job: OutreachJob) -> JobRead:
    counts = session.execute(
        select(OutreachDelivery.status, func.count())
        .where(OutreachDelivery.job_id == job.id)
        .group_by(OutreachDelivery.status)
    )
    return summarize(job, Counter(dict(counts.all())))


def summarize(job: OutreachJob | Row, totals: Counter[DeliveryState]) -> JobRead:
    counts: dict[DeliveryState, int] = {
        "queued": totals["queued"],
        "claimed": totals["claimed"],
        "sent": totals["sent"],
        "failed": totals["failed"],
        "uncertain": totals["uncertain"],
    }
    status = "complete"
    if counts["failed"] or counts["uncertain"] or sum(counts.values()) != job.intended_count:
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
    campaign_locks(session, payload.event_year, emails)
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
            OutreachDelivery.campaign_key == "application_invitation",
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
        template_name=template.name,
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
def get_job(job_id: UUID, request: Request, session: Db) -> JobRead:
    try:
        job = session.get(OutreachJob, job_id, options=[defer(OutreachJob.attachments)])
        if job is None or job.approved_by != request.state.user_id:
            raise HTTPException(404, "Job not found")
        return job_read(session, job)
    except SQLAlchemyError:
        raise HTTPException(503, "Database unavailable") from None


@jobs_router.get("/{job_id}/items")
def list_job_items(
    job_id: UUID,
    request: Request,
    session: Db,
    limit: Annotated[int, Query(ge=1, le=100)] = 50,
    offset: Annotated[int, Query(ge=0, le=100000)] = 0,
):
    try:
        if (
            session.scalar(
                select(OutreachJob.id).where(
                    OutreachJob.id == job_id, OutreachJob.approved_by == request.state.user_id
                )
            )
            is None
        ):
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


template_name = func.coalesce(
    OutreachJob.template_name, OutreachTemplate.name + " (current name)", OutreachJob.letter_key
)


def approved_jobs(actor_id: UUID):
    return (
        select(
            OutreachJob.id,
            OutreachJob.template_id,
            OutreachJob.template_revision,
            OutreachJob.event_year,
            OutreachJob.approved_by,
            OutreachJob.approved_at,
            OutreachJob.intended_count,
            template_name.label("template_name"),
        )
        .outerjoin(OutreachTemplate, OutreachTemplate.id == OutreachJob.template_id)
        .where(OutreachJob.approved_by == actor_id)
    )


@jobs_router.get("")
def list_jobs(
    request: Request,
    session: Db,
    limit: Annotated[int, Query(ge=1, le=100)] = 10,
    offset: Annotated[int, Query(ge=0, le=100000)] = 0,
    q: Annotated[str | None, Query(max_length=200, pattern=r"^[^\x00]*$")] = None,
    outcome: Literal["failed", "uncertain", "pending", "sent"] | None = None,
    sort: Literal["approved_at", "last_sent_at", "template_name"] = "approved_at",
    direction: Literal["asc", "desc"] = "desc",
) -> JobPage:
    states = ("sent", "failed", "uncertain", "queued", "claimed")
    counts = {state: func.count().filter(OutreachDelivery.status == state) for state in states}
    query = (
        approved_jobs(request.state.user_id)
        .outerjoin(OutreachDelivery, OutreachDelivery.job_id == OutreachJob.id)
        .add_columns(
            *(count.label(state) for state, count in counts.items()),
            func.max(OutreachDelivery.updated_at)
            .filter(OutreachDelivery.status == "sent")
            .label("last_sent_at"),
        )
        .group_by(OutreachJob.id, OutreachTemplate.id)
    )
    if search := (q or "").strip():
        query = query.where(
            or_(
                template_name.icontains(search, autoescape=True),
                OutreachJob.event_year.cast(Text).contains(search, autoescape=True),
            )
        )
    # Read totals and page from the same snapshot while the worker updates deliveries.
    batches = query.cte("searched_batches")
    cols = batches.c
    pending = cols.queued + cols.claimed
    matches = select(batches)
    if outcome:
        matches = matches.where(
            {
                "pending": pending > 0,
                "sent": cols.sent == cols.intended_count,
                "uncertain": cols.uncertain > 0,
                "failed": cols.failed > 0,
            }[outcome]
        )

    # A pending batch may enter the outcome filter on the next poll.
    has_pending = select(batches.c.id).where(pending > 0).exists()
    matches = matches.cte("matching_jobs")
    cols = matches.c
    totals = select(
        func.count().label("total"),
        has_pending.label("has_pending"),
        func.sum(cols.intended_count).label("recipients"),
        func.sum(cols.sent).label("total_sent"),
        func.sum(cols.failed).label("total_failed"),
        func.sum(cols.uncertain).label("total_uncertain"),
        func.sum(cols.queued + cols.claimed).label("pending"),
    ).subquery()
    field = func.lower(cols.template_name) if sort == "template_name" else cols[sort]
    order = field.asc() if direction == "asc" else field.desc()
    ranked = select(
        matches,
        func.row_number().over(order_by=[order.nulls_last(), cols.id.desc()]).label("position"),
    ).subquery()
    try:
        rows = session.execute(
            select(totals, ranked)
            .outerjoin_from(totals, ranked, ranked.c.position.between(offset + 1, offset + limit))
            .order_by(ranked.c.position)
        ).all()
        totals_row = rows[0]
        return JobPage(
            total=totals_row.total,
            has_pending=totals_row.has_pending,
            totals=JobTotals(
                recipients=totals_row.recipients or 0,
                sent=totals_row.total_sent or 0,
                failed=totals_row.total_failed or 0,
                uncertain=totals_row.total_uncertain or 0,
                pending=totals_row.pending or 0,
            ),
            items=[
                JobSummary(
                    **summarize(row, Counter({s: getattr(row, s) for s in states})).model_dump(),
                    template_name=row.template_name,
                    last_sent_at=row.last_sent_at,
                )
                for row in rows
                if row.id is not None
            ],
        )
    except SQLAlchemyError:
        raise HTTPException(503, "Database unavailable") from None


@jobs_router.get("/{job_id}/history")
def job_history(job_id: UUID, request: Request, session: Db) -> JobHistory:
    try:
        job = session.execute(
            approved_jobs(request.state.user_id).where(OutreachJob.id == job_id)
        ).one_or_none()
        if job is None or job.approved_by != request.state.user_id:
            raise HTTPException(404, "Job not found")
        deliveries = session.execute(
            select(
                OutreachDelivery,
                VendorApplication.business_name,
                VendorApplication.contact_name,
                func.coalesce(OutreachDelivery.subject, VendorEvent.details["subject"].astext),
                func.coalesce(OutreachDelivery.body_text, VendorEvent.details["body_text"].astext),
            )
            .join(VendorApplication, VendorApplication.id == OutreachDelivery.vendor_id)
            .outerjoin(
                VendorEvent,
                (OutreachDelivery.status == "sent")
                & (OutreachDelivery.body_text.is_(None))
                & (VendorEvent.details["archived_at"].astext.is_(None))
                & (VendorEvent.vendor_id == OutreachDelivery.vendor_id)
                & (
                    VendorEvent.dedupe_key == "delivery:" + OutreachDelivery.id.cast(Text) + ":sent"
                ),
            )
            .where(OutreachDelivery.job_id == job.id)
            .order_by(OutreachDelivery.normalized_email)
        )
        items = [
            DeliveryHistory(
                **DeliveryRead.model_validate(item).model_dump(),
                recipient=item.normalized_email,
                vendor_name=business or contact or item.normalized_email,
                message_id=item.message_id,
                subject=subject,
                body_text=body,
            )
            for item, business, contact, subject, body in deliveries
        ]
        summary = summarize(job, Counter(item.status for item in items))
        return JobHistory(
            job=JobSummary(
                **summary.model_dump(),
                template_name=job.template_name,
                last_sent_at=max(
                    (item.updated_at for item in items if item.status == "sent"), default=None
                ),
            ),
            items=items,
        )
    except SQLAlchemyError:
        raise HTTPException(503, "Database unavailable") from None

"""Review a saved letter and approve only the exact recipients and content shown."""

from datetime import UTC, datetime
from typing import Annotated, Literal
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError, SQLAlchemyError
from sqlalchemy.orm import Session

from app.core.email_address import valid_recipient
from app.core.security import require_staff_access
from app.db.session import get_session
from app.modules.mny.booking_access import origin
from app.modules.mny.booking_email import LetterKey, Template, read_template
from app.modules.mny.models import VendorApplication
from app.modules.mny.outreach_job_models import OutreachDelivery, OutreachJob
from app.modules.mny.outreach_jobs import advisory_lock, campaign_locks, job_read
from app.modules.mny.outreach_worker import live_provider_ready, run_once
from app.modules.mny.segments import SegmentId
from app.modules.mny.vendor_branding import Signature
from app.modules.mny.vendor_events import add_vendor_event
from app.modules.mny.vendor_letters import RecipientPreview, digest, preview_recipient, recipients

router = APIRouter(prefix="/mny", tags=["mny"], dependencies=[Depends(require_staff_access)])
Db = Annotated[Session, Depends(get_session)]


class LetterApproval(BaseModel):
    model_config = ConfigDict(extra="forbid")
    segment_id: SegmentId
    revision: int = Field(ge=0, strict=True)
    fingerprint: str = Field(pattern=r"^[0-9a-f]{64}$")
    idempotency_key: UUID
    approved: Literal[True]


class BatchPreview(BaseModel):
    revision: int
    fingerprint: str
    recipients: list[RecipientPreview]
    signature: Signature | None
    attachment_names: list[str]
    can_send: bool


def review(
    session: Session, template: Template, segment: str, base: str, ready: bool
) -> BatchPreview:
    selected = recipients(session, template.key, segment)
    if len(selected) > 100:
        raise HTTPException(422, "Choose a smaller segment of at most 100 vendors")
    previews = [preview_recipient(template, vendor, details, base) for vendor, details in selected]
    previews.sort(key=lambda row: (row.name.casefold(), row.email))
    if len({row.email for row in previews}) != len(previews) or any(
        not valid_recipient(row.email) for row in previews
    ):
        raise HTTPException(409, "Resolve duplicate or invalid email addresses before sending")
    return BatchPreview(
        revision=template.revision,
        fingerprint=digest(
            [segment, template.model_dump(mode="json"), [r.model_dump() for r in previews]]
        ),
        recipients=previews,
        attachment_names=[file.name for file in template.attachments],
        signature=template.signature,
        can_send=ready and bool(previews),
    )


@router.get("/vendor-templates/{key}/bulk-preview")
def preview_batch(
    key: LetterKey, segment_id: SegmentId, request: Request, response: Response, session: Db
) -> BatchPreview:
    response.headers["Cache-Control"] = "no-store"
    state = request.app.state
    try:
        ready = live_provider_ready(state.settings, state.email_provider)
        return review(session, read_template(session, key), segment_id, origin(request), ready)
    except SQLAlchemyError:
        raise HTTPException(503, "Unable to preview this batch") from None


def approve_letters(
    session: Session, key: LetterKey, approval: LetterApproval, actor: UUID, base: str
) -> OutreachJob:
    advisory_lock(session, f"mny-outreach-approval:{approval.idempotency_key}")
    fingerprint = digest([key, actor, approval.model_dump()])
    prior = session.scalar(
        select(OutreachJob).where(OutreachJob.idempotency_key == approval.idempotency_key)
    )
    if prior is not None:
        if prior.approval_fingerprint != fingerprint:
            raise HTTPException(409, "Approval already used for a different batch")
        return prior

    template = read_template(session, key)
    batch = review(session, template, approval.segment_id, base, True)
    if (
        not batch.recipients
        or batch.revision != approval.revision
        or batch.fingerprint != approval.fingerprint
    ):
        raise HTTPException(409, "The letter or recipient list changed. Review the batch again.")
    campaign_locks(session, 2027, [row.email for row in batch.recipients])
    session.expire_all()
    if (
        review(session, read_template(session, key), approval.segment_id, base, True).fingerprint
        != approval.fingerprint
    ):
        raise HTTPException(409, "The letter or recipient list changed. Review the batch again.")

    now = datetime.now(UTC)
    job = OutreachJob(
        id=uuid4(),
        idempotency_key=approval.idempotency_key,
        approval_fingerprint=fingerprint,
        letter_key=key,
        segment_id=approval.segment_id,
        template_revision=template.revision,
        template_name=template.name,
        event_year=2027,
        subject=template.subject,
        body_html=template.body_html,
        signature=template.signature.model_dump() if template.signature else None,
        attachments=[a.model_dump() for a in template.attachments],
        approved_by=actor,
        approved_at=now,
        intended_count=len(batch.recipients),
    )
    session.add(job)
    session.flush()
    vendors = {
        v.id: v
        for v in session.scalars(
            select(VendorApplication).where(
                VendorApplication.id.in_([r.id for r in batch.recipients])
            )
        )
    }
    for row in batch.recipients:
        item = OutreachDelivery(
            id=uuid4(),
            job_id=job.id,
            vendor_id=row.id,
            event_year=2027,
            normalized_email=row.email,
            campaign_key=key,
            review_hash=digest(row.model_dump()),
            status="queued",
            attempts=0,
            message_id=f"<{uuid4()}@calpulli.invalid>",
            next_attempt_at=now,
            updated_at=now,
        )
        session.add(item)
        add_vendor_event(
            session,
            vendors[row.id],
            "email_queued",
            actor_id=actor,
            details={
                "job_id": str(job.id),
                "delivery_id": str(item.id),
                "template_key": key,
                "template_revision": template.revision,
                "campaign_year": 2027,
            },
        )
    session.flush()
    return job


@router.post("/vendor-templates/{key}/bulk-send", status_code=201)
def send_batch(key: LetterKey, payload: LetterApproval, request: Request, session: Db):
    state = request.app.state
    if not live_provider_ready(state.settings, state.email_provider):
        raise HTTPException(503, "Live Gmail delivery is unavailable")
    try:
        with session.begin():
            job = approve_letters(session, key, payload, request.state.user_id, origin(request))
            return job_read(session, job)
    except IntegrityError:
        raise HTTPException(409, "A recipient already has a delivery claim") from None
    except SQLAlchemyError:
        raise HTTPException(503, "Unable to confirm this batch. Check bulk send history") from None


@router.post("/outreach/jobs/{job_id}/process")
def process_batch(job_id: UUID, request: Request, session: Db):
    state = request.app.state
    try:
        with session.begin():
            owned = session.scalar(
                select(OutreachJob.id).where(
                    OutreachJob.id == job_id,
                    OutreachJob.approved_by == request.state.user_id,
                    OutreachJob.letter_key.is_not(None),
                )
            )
            if not owned:
                raise HTTPException(404, "Batch not found")
        if not live_provider_ready(state.settings, state.email_provider):
            raise HTTPException(503, "Live Gmail delivery is unavailable")
        processed = run_once(
            state.session_factory, state.email_provider, state.settings, job_id=job_id
        )
        pending = session.scalar(
            select(OutreachDelivery.id)
            .where(
                OutreachDelivery.job_id == job_id,
                OutreachDelivery.status.in_(("queued", "claimed")),
            )
            .limit(1)
        )
        return {"processed": processed, "pending": pending is not None}
    except SQLAlchemyError:
        raise HTTPException(503, "Check bulk send history before continuing") from None

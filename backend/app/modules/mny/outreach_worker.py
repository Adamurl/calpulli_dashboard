import argparse
import asyncio
import logging
from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session, defer

from app.core.config import Settings
from app.core.email_address import valid_recipient
from app.integrations.gmail import EmailProvider, OutgoingEmail, ProviderError
from app.modules.mny.models import VendorApplication
from app.modules.mny.outreach import (
    OutreachOptions,
    candidates,
    normalized_email,
    read_records,
    remember,
)
from app.modules.mny.outreach_job_models import OutreachDelivery, OutreachJob
from app.modules.mny.outreach_jobs import campaign_lock
from app.modules.mny.outreach_rendering import render_template
from app.modules.mny.sent_email import sent_preview
from app.modules.mny.vendor_events import add_vendor_event

logger = logging.getLogger(__name__)
SessionFactory = Callable[[], Session]
MAX_ATTEMPTS = 3
CLAIM_LIFETIME = timedelta(minutes=5)


@dataclass(frozen=True)
class ClaimedDelivery:
    id: UUID
    message: OutgoingEmail
    attempt: int
    preview: dict


def live_provider_ready(settings: Settings, provider: EmailProvider) -> bool:
    if (
        settings.email_provider != "gmail"
        or settings.email_test_mode
        or getattr(provider, "provider_name", None) != "gmail"
        or not settings.google_client_id
        or not settings.google_client_secret
        or not settings.google_client_secret.get_secret_value().strip()
        or not valid_recipient(settings.gmail_sender_email)
    ):
        return False
    supplier = getattr(provider, "refresh_token_supplier", None)
    try:
        return (
            bool(supplier())
            if callable(supplier)
            else bool(
                settings.google_refresh_token
                and settings.google_refresh_token.get_secret_value().strip()
            )
        )
    except (ProviderError, SQLAlchemyError):
        return False


def event_details(item: OutreachDelivery, job: OutreachJob) -> dict[str, object]:
    return {
        "job_id": str(job.id),
        "template_id": str(job.template_id),
        "template_revision": job.template_revision,
        "campaign_year": item.event_year,
        "delivery_id": str(item.id),
        "status": item.status,
        "attempt": item.attempts,
    }


def finish_delivery(
    session: Session,
    item: OutreachDelivery,
    status: str,
    now: datetime,
    *,
    error_code: str | None = None,
    provider_message_id: str | None = None,
    claim: ClaimedDelivery | None = None,
) -> None:
    item.status = status
    item.updated_at = now
    item.error_code = error_code
    item.provider_message_id = provider_message_id
    vendor = session.get(VendorApplication, item.vendor_id, with_for_update=True)
    job = session.get(OutreachJob, item.job_id, options=[defer(OutreachJob.attachments)])
    if vendor is None or job is None:
        raise RuntimeError("Delivery reference unavailable")
    legacy_status = {"uncertain": "delivery_unknown", "queued": "sending"}.get(status, status)
    remember(vendor, item.event_year, legacy_status, message_id=item.message_id)
    if status in {"sent", "failed", "uncertain"}:
        add_vendor_event(
            session,
            vendor,
            {"sent": "email_sent", "failed": "email_failed", "uncertain": "email_uncertain"}[
                status
            ],
            actor_kind="worker",
            details={
                **event_details(item, job),
                **(
                    {
                        "recipient": claim.message.recipient_email,
                        "subject": claim.message.subject,
                        "body_text": claim.message.body_text,
                        "preview": claim.preview,
                    }
                    if status == "sent" and claim
                    else {}
                ),
            },
            dedupe_key=f"delivery:{item.id}:{status}",
        )


def expire_claims(session: Session, now: datetime) -> int:
    expired = session.scalars(
        select(OutreachDelivery)
        .where(
            OutreachDelivery.status == "claimed",
            OutreachDelivery.claimed_at < now - CLAIM_LIFETIME,
        )
        .order_by(OutreachDelivery.id)
        .limit(100)
        .with_for_update(skip_locked=True)
    ).all()
    for item in expired:
        finish_delivery(session, item, "uncertain", now, error_code="claim_expired")
    return len(expired)


def eligible_at_execution(session: Session, item: OutreachDelivery) -> VendorApplication | None:
    records = read_records(session, item.event_year)
    selected = next(
        (
            candidate
            for candidate in candidates(records, item.event_year)
            if candidate.id == item.vendor_id
        ),
        None,
    )
    if selected is None or selected.email != item.normalized_email:
        return None
    for record in records:
        if (
            record.event_year >= item.event_year
            or normalized_email(record) != item.normalized_email
        ):
            continue
        stored = record.responses.get("outreach", {}).get(str(item.event_year), {})
        if stored.get("status") in {"sending", "sent", "failed", "delivery_unknown"}:
            if stored.get("message_id") != item.message_id:
                return None
    return next(record for record in records if record.id == item.vendor_id)


def claim_delivery(session: Session, now: datetime) -> ClaimedDelivery | None:
    item = session.scalar(
        select(OutreachDelivery)
        .where(OutreachDelivery.status == "queued", OutreachDelivery.next_attempt_at <= now)
        .order_by(OutreachDelivery.next_attempt_at, OutreachDelivery.id)
        .limit(1)
        .with_for_update(skip_locked=True)
    )
    if item is None:
        return None
    campaign_lock(session, item.event_year, item.normalized_email)
    vendor = session.get(VendorApplication, item.vendor_id, with_for_update=True)
    if vendor is None or eligible_at_execution(session, item) is None:
        finish_delivery(session, item, "failed", now, error_code="eligibility_changed")
        return None
    job = session.get(OutreachJob, item.job_id)
    try:
        options = OutreachOptions.model_validate(job, from_attributes=True)
        message = render_template(
            job.subject, job.body_html, vendor, session=session, event_year=job.event_year
        )
    except ValueError:
        finish_delivery(session, item, "failed", now, error_code="template_data_unavailable")
        return None
    item.status = "claimed"
    item.claimed_at = now
    item.updated_at = now
    item.attempts += 1
    remember(vendor, item.event_year, "sending", message_id=item.message_id)
    outgoing = OutgoingEmail(
        recipient_email=item.normalized_email,
        recipient_name=vendor.contact_name or "",
        subject=message.subject,
        body_text=message.body_text,
        body_html=message.body_html,
        message_id=item.message_id,
    )
    return ClaimedDelivery(
        item.id,
        options.apply(outgoing),
        item.attempts,
        sent_preview(message.body_html, options.signature, options.attachments),
    )


def run_once(
    session_factory: SessionFactory,
    provider: EmailProvider,
    settings: Settings,
    *,
    now: datetime | None = None,
) -> bool:
    timestamp = now or datetime.now(UTC)
    with session_factory() as session, session.begin():
        expired = expire_claims(session, timestamp)
    if not live_provider_ready(settings, provider):
        return bool(expired)
    with session_factory() as session, session.begin():
        claim = claim_delivery(session, timestamp)
    if claim is None:
        return bool(expired)
    status = "uncertain"
    error_code = None
    provider_message_id = None
    try:
        result = provider.send_email(claim.message)
    except ProviderError as error:
        if error.delivery_unknown:
            status, error_code = "uncertain", "provider_delivery_uncertain"
        elif error.retryable and claim.attempt < MAX_ATTEMPTS:
            status, error_code = "queued", "provider_retryable"
        else:
            status, error_code = "failed", "provider_rejected"
        logger.warning(
            "outreach_provider_failure",
            extra={"delivery_id": str(claim.id), "error_code": error_code},
        )
    except Exception:
        error_code = "provider_delivery_uncertain"
        logger.warning(
            "outreach_provider_uncertain",
            extra={"delivery_id": str(claim.id), "error_code": error_code},
        )
    else:
        status = "sent"
        provider_message_id = result.message_id
    try:
        with session_factory() as session, session.begin():
            item = session.get(OutreachDelivery, claim.id, with_for_update=True)
            if item is None or item.status != "claimed" or item.attempts != claim.attempt:
                logger.warning(
                    "outreach_finalization_superseded", extra={"delivery_id": str(claim.id)}
                )
                return True
            finish_delivery(
                session,
                item,
                status,
                datetime.now(UTC) if now is None else timestamp,
                error_code=error_code,
                provider_message_id=provider_message_id,
                claim=claim,
            )
            if status == "queued":
                item.next_attempt_at = timestamp + timedelta(seconds=30 * 2 ** (claim.attempt - 1))
    except SQLAlchemyError:
        logger.error("outreach_finalization_unavailable", extra={"delivery_id": str(claim.id)})
    return True


async def run_worker(loop: bool) -> None:
    from app.main import create_app

    app = create_app()
    async with app.router.lifespan_context(app):
        while True:
            try:
                run_once(app.state.session_factory, app.state.email_provider, app.state.settings)
            except SQLAlchemyError:
                logger.error("outreach_worker_database_unavailable")
            if not loop:
                return
            await asyncio.sleep(2)


def main() -> None:
    parser = argparse.ArgumentParser(description="Process approved vendor outreach deliveries")
    parser.add_argument("--loop", action="store_true", help="Poll until stopped")
    arguments = parser.parse_args()
    asyncio.run(run_worker(arguments.loop))


if __name__ == "__main__":
    main()

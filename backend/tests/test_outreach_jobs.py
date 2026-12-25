from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta
from threading import Event
from uuid import uuid4

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient
from sqlalchemy import delete, select
from sqlalchemy.exc import OperationalError
from sqlalchemy.orm import sessionmaker

from app.core.config import Settings
from app.db.session import build_engine
from app.integrations.gmail import ProviderError, SendResult
from app.main import create_app
from app.modules.mny.models import VendorApplication
from app.modules.mny.outreach_job_models import OutreachDelivery, OutreachJob, VendorEvent
from app.modules.mny.outreach_jobs import JobApproval, approve_job
from app.modules.mny.outreach_template_models import OutreachTemplate
from app.modules.mny.outreach_worker import CLAIM_LIFETIME, claim_delivery, run_once
from tests.conftest import STAFF_ID, UNAVAILABLE_URL
from tests.test_mny_outreach import PDF
from tests.test_presentations_database import pg_session as pg_session  # noqa: F401

HEADERS = {"Authorization": "Bearer staff-token"}
GMAIL_CONFIG = {
    "email_provider": "gmail",
    "email_test_mode": False,
    "google_client_id": "fictional-client",
    "google_client_secret": "fictional-secret",
    "google_refresh_token": "fictional-refresh",
    "gmail_sender_email": "sender@example.org",
}


class Provider:
    provider_name = "gmail"

    def __init__(self, failures=None):
        self.messages = []
        self.failures = list(failures or [])

    def send_email(self, message):
        self.messages.append(message)
        if self.failures:
            raise self.failures.pop(0)
        return SendResult(message_id="fictional-provider-id", thread_id="fictional-thread")


@pytest.fixture
def job_setup(database_url, pg_session):
    settings = Settings(_env_file=None, database_url=database_url, app_env="test", **GMAIL_CONFIG)
    engine = build_engine(settings)
    factory = sessionmaker(bind=engine, expire_on_commit=False)
    vendor_ids, template_ids = [], []

    def seed(*, year=2026, body="<p>Hello {contact_name}</p>", responses=None, email=None):
        now = datetime.now(UTC)
        vendor = VendorApplication(
            id=uuid4(),
            event_year=year,
            source="legacy_vendor",
            source_key=str(uuid4()),
            business_name="Fictional business",
            contact_name="Fictional contact",
            email=email or f"{uuid4()}@example.org",
            responses=responses or {},
        )
        template = OutreachTemplate(
            id=uuid4(),
            name="Invitation",
            audience="Eligible past vendors",
            subject="Hello {vendor_name}",
            body_html=body,
            fields=["contact_name", "vendor_name"],
            revision=1,
            created_at=now,
            updated_at=now,
            created_by=STAFF_ID,
            updated_by=STAFF_ID,
        )
        with factory() as session, session.begin():
            session.add_all([vendor, template])
        vendor_ids.append(vendor.id)
        template_ids.append(template.id)
        payload = JobApproval(
            template_id=template.id,
            revision=1,
            event_year=2027,
            vendor_ids=[vendor.id],
            approved=True,
            idempotency_key=uuid4(),
        )
        return vendor, template, payload

    try:
        yield factory, settings, seed
    finally:
        with factory() as session, session.begin():
            jobs = select(OutreachJob.id).where(OutreachJob.template_id.in_(template_ids))
            session.execute(delete(VendorEvent).where(VendorEvent.vendor_id.in_(vendor_ids)))
            session.execute(delete(OutreachDelivery).where(OutreachDelivery.job_id.in_(jobs)))
            session.execute(delete(OutreachJob).where(OutreachJob.template_id.in_(template_ids)))
            session.execute(delete(OutreachTemplate).where(OutreachTemplate.id.in_(template_ids)))
            session.execute(delete(VendorApplication).where(VendorApplication.id.in_(vendor_ids)))
        engine.dispose()


def approve(factory, payload):
    with factory() as session, session.begin():
        return approve_job(session, payload, STAFF_ID).id


def outcome(factory, job_id):
    with factory() as session:
        return session.scalar(select(OutreachDelivery).where(OutreachDelivery.job_id == job_id))


@pytest.mark.integration
def test_batch_of_100_resumes_and_reports_each_delivery(job_setup, staff_auth):
    factory, settings, seed = job_setup
    seeded = [seed() for _ in range(100)]
    vendors = [item[0] for item in seeded]
    payload = seeded[0][2].model_copy(update={"vendor_ids": [vendor.id for vendor in vendors]})
    config = Settings(_env_file=None, **(settings.model_dump() | staff_auth("staff-token")))
    app = create_app(config)
    provider = Provider()
    with TestClient(app) as client:
        app.state.email_provider = provider
        route = "/api/v1/mny/outreach/jobs"
        response = client.post(route, headers=HEADERS, json=payload.model_dump(mode="json"))
        assert response.status_code == 201
        job_id = response.json()["id"]
        assert response.json()["counts"]["queued"] == 100
        for _ in range(37):
            assert run_once(factory, provider, settings)
        progress = client.get(f"{route}/{job_id}", headers=HEADERS).json()
        assert progress["counts"]["sent"] == 37
        assert progress["counts"]["queued"] == 63
        for _ in range(63):
            assert run_once(factory, provider, settings)
        assert not run_once(factory, provider, settings)
        progress = client.get(f"{route}/{job_id}", headers=HEADERS).json()
        assert progress["status"] == "complete"
        assert progress["counts"] == {
            "queued": 0,
            "claimed": 0,
            "sent": 100,
            "failed": 0,
            "uncertain": 0,
        }
        outcomes = client.get(f"{route}/{job_id}/items?limit=100", headers=HEADERS).json()
        assert outcomes["total"] == 100
        assert {item["vendor_id"] for item in outcomes["items"]} == {
            str(vendor.id) for vendor in vendors
        }
        assert all(item["status"] == "sent" and item["attempts"] == 1 for item in outcomes["items"])
        assert len(provider.messages) == 100
        assert len({message.recipient_email for message in provider.messages}) == 100


@pytest.mark.parametrize("path", ["", f"/{uuid4()}", f"/{uuid4()}/items"])
def test_job_routes_require_staff(staff_auth, path):
    app = create_app(
        Settings(
            _env_file=None,
            database_url=UNAVAILABLE_URL,
            app_env="test",
            **staff_auth("staff-token"),
        )
    )
    with TestClient(app) as client:
        response = (
            client.post("/api/v1/mny/outreach/jobs", json={})
            if not path
            else client.get("/api/v1/mny/outreach/jobs" + path)
        )
    assert response.status_code == 401


def test_job_validation_rejects_empty_or_duplicate_selection():
    values = dict(
        template_id=uuid4(), revision=1, event_year=2027, approved=True, idempotency_key=uuid4()
    )
    with pytest.raises(ValueError):
        JobApproval(**values, vendor_ids=[])
    vendor_id = uuid4()
    with pytest.raises(ValueError):
        JobApproval(**values, vendor_ids=[vendor_id, vendor_id])


@pytest.mark.integration
def test_approval_is_idempotent_and_snapshot_survives_template_edit(job_setup):
    factory, settings, seed = job_setup
    vendor, template, payload = seed()
    job_id = approve(factory, payload)
    assert approve(factory, payload) == job_id
    with factory() as session, session.begin():
        edited = session.get(OutreachTemplate, template.id)
        edited.subject = "Edited after approval"
        edited.revision = 2
    provider = Provider()
    assert run_once(factory, provider, settings)
    assert outcome(factory, job_id).status == "sent"
    assert len(provider.messages) == 1
    assert provider.messages[0].subject == "Hello Fictional business"
    assert provider.messages[0].body_text == "Hello Fictional contact"
    assert not run_once(factory, provider, settings)
    with factory() as session:
        events = session.scalars(
            select(VendorEvent).where(VendorEvent.vendor_id == vendor.id)
        ).all()
        assert {event.kind for event in events} == {"email_queued", "email_sent"}
        assert next(event for event in events if event.kind == "email_queued").actor_id == STAFF_ID
        assert next(event for event in events if event.kind == "email_sent").actor_kind == "worker"
        sent = next(event for event in events if event.kind == "email_sent")
        assert sent.details["subject"] == provider.messages[0].subject
        assert sent.details["body_text"] == provider.messages[0].body_text
        assert session.get(VendorApplication, vendor.id).responses.get("decision") is None


@pytest.mark.integration
def test_changed_approval_key_and_duplicate_alias_cannot_create_second_job(job_setup):
    factory, _, seed = job_setup
    vendor, _, payload = seed()
    approve(factory, payload)
    changed = payload.model_copy(update={"event_year": 2028})
    with pytest.raises(HTTPException) as error:
        approve(factory, changed)
    assert error.value.status_code == 409
    alias, _, alias_payload = seed(year=2025, email=vendor.email.upper())
    with pytest.raises(HTTPException) as error:
        approve(factory, alias_payload)
    assert error.value.status_code == 409
    repeated = payload.model_copy(update={"idempotency_key": uuid4()})
    with pytest.raises(HTTPException) as error:
        approve(factory, repeated)
    assert error.value.status_code == 409


@pytest.mark.integration
@pytest.mark.parametrize("status", ["sending", "sent", "failed", "delivery_unknown"])
def test_historical_alias_claims_are_conservative_permanent_denials(job_setup, status):
    factory, _, seed = job_setup
    vendor, _, payload = seed()
    seed(
        year=2025, email=vendor.email.upper(), responses={"outreach": {"2027": {"status": status}}}
    )
    with pytest.raises(HTTPException) as error:
        approve(factory, payload)
    assert error.value.status_code == 409


@pytest.mark.integration
def test_new_current_applicant_blocks_already_approved_delivery(job_setup):
    factory, settings, seed = job_setup
    vendor, _, payload = seed()
    job_id = approve(factory, payload)
    seed(year=2027, email=vendor.email.upper())
    provider = Provider()
    run_once(factory, provider, settings)
    assert outcome(factory, job_id).status == "failed"
    assert outcome(factory, job_id).error_code == "eligibility_changed"
    assert provider.messages == []


@pytest.mark.integration
def test_historical_operational_money_is_never_used_for_current_campaign(job_setup):
    factory, _, seed = job_setup
    _, _, payload = seed(
        body="<p>Pay {money_owed}</p>",
        responses={"staff_details": {"payment_subtotal_cents": 9000, "payment_paid_cents": 0}},
    )
    with pytest.raises(HTTPException) as error:
        approve(factory, payload)
    assert error.value.status_code == 422


@pytest.mark.integration
def test_expired_claim_becomes_uncertain_after_worker_restart(job_setup):
    factory, settings, seed = job_setup
    _, _, payload = seed()
    job_id = approve(factory, payload)
    start = datetime.now(UTC)
    with factory() as session, session.begin():
        assert claim_delivery(session, start) is not None
    provider = Provider()
    assert run_once(factory, provider, settings, now=start + CLAIM_LIFETIME + timedelta(seconds=1))
    assert outcome(factory, job_id).status == "uncertain"
    assert provider.messages == []
    assert not run_once(factory, provider, settings, now=start + timedelta(hours=1))


@pytest.mark.integration
def test_safe_transient_failure_retries_boundedly_with_stable_message_identity(job_setup):
    factory, settings, seed = job_setup
    _, _, payload = seed()
    job_id = approve(factory, payload)
    provider = Provider([ProviderError("rate_limited", "Private raw error", True)] * 3)
    now = datetime.now(UTC)
    run_once(factory, provider, settings, now=now)
    assert outcome(factory, job_id).status == "queued"
    assert not run_once(factory, provider, settings, now=now + timedelta(seconds=1))
    run_once(factory, provider, settings, now=now + timedelta(seconds=31))
    run_once(factory, provider, settings, now=now + timedelta(seconds=92))
    assert outcome(factory, job_id).status == "failed"
    assert outcome(factory, job_id).attempts == 3
    assert len(provider.messages) == 3
    assert len({message.message_id for message in provider.messages}) == 1
    assert not run_once(factory, provider, settings, now=now + timedelta(hours=1))


@pytest.mark.integration
def test_ambiguous_provider_response_never_retries_and_logs_no_content(job_setup, caplog):
    factory, settings, seed = job_setup
    vendor, _, payload = seed()
    job_id = approve(factory, payload)
    provider = Provider(
        [
            ProviderError(
                "raw_private_code", "Secret private provider payload", True, delivery_unknown=True
            )
        ]
    )
    now = datetime.now(UTC)
    run_once(factory, provider, settings, now=now)
    assert outcome(factory, job_id).status == "uncertain"
    assert outcome(factory, job_id).error_code == "provider_delivery_uncertain"
    assert not run_once(factory, provider, settings, now=now + timedelta(hours=1))
    assert len(provider.messages) == 1
    for private in [
        vendor.email,
        "Secret private provider payload",
        "Fictional contact",
        "raw_private_code",
    ]:
        assert private not in caplog.text


@pytest.mark.integration
def test_two_workers_cannot_send_the_same_delivery(job_setup):
    factory, settings, seed = job_setup
    _, _, payload = seed()
    job_id = approve(factory, payload)
    entered, release = Event(), Event()

    class BlockingProvider(Provider):
        def send_email(self, message):
            entered.set()
            assert release.wait(timeout=10)
            return super().send_email(message)

    provider = BlockingProvider()
    with ThreadPoolExecutor(max_workers=2) as workers:
        first = workers.submit(run_once, factory, provider, settings)
        try:
            assert entered.wait(timeout=10)
            second = workers.submit(run_once, factory, provider, settings)
            assert second.result(timeout=10) is False
        finally:
            release.set()
        assert first.result(timeout=10)
    assert outcome(factory, job_id).status == "sent"
    assert len(provider.messages) == 1


@pytest.mark.integration
def test_mock_and_test_mode_never_consume_queued_deliveries(job_setup):
    factory, settings, seed = job_setup
    _, _, payload = seed()
    job_id = approve(factory, payload)
    provider = Provider()
    assert not run_once(factory, provider, settings.model_copy(update={"email_test_mode": True}))
    provider.provider_name = "mock"
    assert not run_once(factory, provider, settings)
    assert outcome(factory, job_id).status == "queued"
    assert provider.messages == []


@pytest.mark.integration
def test_job_api_requires_reviewed_revision_and_reports_private_progress(job_setup, staff_auth):
    factory, settings, seed = job_setup
    vendor, template, payload = seed()
    config = Settings(_env_file=None, **(settings.model_dump() | staff_auth("staff-token")))
    app = create_app(config)
    with TestClient(app) as client:
        app.state.email_provider = Provider()
        route = "/api/v1/mny/outreach/jobs"
        body = payload.model_dump(mode="json")
        spoofed = client.post(route, headers=HEADERS, json={**body, "approved_by": str(uuid4())})
        assert spoofed.status_code == 422
        stale = client.post(route, headers=HEADERS, json={**body, "revision": 2})
        assert stale.status_code == 409
        created = client.post(route, headers=HEADERS, json=body)
        assert created.status_code == 201
        job = created.json()
        assert job["approved_by"] == str(STAFF_ID)
        assert job["intended_count"] == 1
        assert job["template_revision"] == template.revision
        assert job["counts"] == {"queued": 1, "claimed": 0, "sent": 0, "failed": 0, "uncertain": 0}
        assert client.post(route, headers=HEADERS, json=body).json()["id"] == job["id"]
        progress = client.get(route + "/" + job["id"], headers=HEADERS)
        assert progress.status_code == 200
        assert progress.json()["status"] == "queued"
        outcomes = client.get(route + "/" + job["id"] + "/items?limit=1", headers=HEADERS)
        assert outcomes.status_code == 200
        data = outcomes.json()
        assert data["total"] == 1
        assert data["items"][0]["vendor_id"] == str(vendor.id)
        for private in [vendor.email, template.body_html, template.subject]:
            assert private not in outcomes.text
        assert client.get(route + "/" + job["id"] + "/items").status_code == 401


@pytest.mark.integration
def test_provider_acceptance_followed_by_database_failure_never_resends(job_setup):
    factory, settings, seed = job_setup
    _, _, payload = seed()
    job_id = approve(factory, payload)
    provider = Provider()
    calls = 0

    def fail_finalization():
        nonlocal calls
        calls += 1
        if calls == 3:
            raise OperationalError("fictional unavailable", None, Exception("private details"))
        return factory()

    now = datetime.now(UTC)
    assert run_once(fail_finalization, provider, settings, now=now)
    assert outcome(factory, job_id).status == "claimed"
    assert len(provider.messages) == 1
    assert run_once(factory, provider, settings, now=now + CLAIM_LIFETIME + timedelta(seconds=1))
    assert outcome(factory, job_id).status == "uncertain"
    assert len(provider.messages) == 1


@pytest.mark.integration
def test_concurrent_approvals_cannot_claim_the_same_campaign_address(job_setup):
    factory, _, seed = job_setup
    vendor, _, payload = seed()

    def attempt(approval):
        try:
            return approve(factory, approval)
        except HTTPException as error:
            return error.status_code

    with ThreadPoolExecutor(max_workers=2) as workers:
        results = list(
            workers.map(attempt, [payload, payload.model_copy(update={"idempotency_key": uuid4()})])
        )
    assert results.count(409) == 1
    with factory() as session:
        deliveries = session.scalars(
            select(OutreachDelivery).where(OutreachDelivery.vendor_id == vendor.id)
        ).all()
        assert len(deliveries) == 1
        queued = session.scalars(
            select(VendorEvent).where(
                VendorEvent.vendor_id == vendor.id, VendorEvent.kind == "email_queued"
            )
        ).all()
        assert len(queued) == 1


@pytest.mark.integration
def test_worker_sends_approved_signature_and_files_after_template_changes(job_setup):
    factory, settings, seed = job_setup
    _, template, payload = seed()
    with factory() as session, session.begin():
        saved = session.get(OutreachTemplate, template.id)
        saved.attachments = [PDF]
        saved.signature = {"name": "Approved team"}
    job_id = approve(factory, payload)
    with factory() as session, session.begin():
        edited = session.get(OutreachTemplate, template.id)
        edited.signature = None
        edited.attachments = []
        edited.revision = 2
    provider = Provider()
    assert run_once(factory, provider, settings)
    assert outcome(factory, job_id).status == "sent"
    message = provider.messages[0]
    assert message.body_text.endswith("Approved team")
    assert "<strong>Approved team</strong>" in message.body_html
    assert message.inline_logo is not None
    assert [item.model_dump() for item in message.attachments] == [PDF]

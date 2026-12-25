from concurrent.futures import ThreadPoolExecutor
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError
from sqlalchemy import delete, text
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.db.session import build_engine, get_session
from app.modules.mny.outreach_rendering import render_template
from app.modules.mny.outreach_template_models import OutreachTemplate
from app.modules.mny.outreach_templates import TemplateContent
from app.modules.mny.spot_inventory import Spot, VendorSpot
from tests.conftest import STAFF_ID
from tests.test_mny_outreach import HEADERS, PDF, outreach_app, vendor
from tests.test_presentations_database import pg_session as pg_session  # noqa: F401

API = "/api/v1/mny/outreach"
CONTENT = {
    "name": "Invitation",
    "audience": "Eligible past vendors",
    "subject": "Welcome {vendor_name}",
    "body_html": "<p>Hello <strong>{contact_name}</strong></p>",
    "fields": ["contact_name", "vendor_name"],
}


@pytest.mark.parametrize(
    "changes",
    [
        {"name": " "},
        {"fields": ["social_profile"]},
        {"fields": ["contact_name", "contact_name"]},
        {"body_html": "<script>bad</script>"},
        {"subject": "{unknown}"},
        {"created_by": str(uuid4())},
        {"subject": "Hello\n"},
    ],
)
def test_invalid_template_shape_rejects_untrusted_fields(changes):
    with pytest.raises(ValidationError):
        TemplateContent.model_validate(CONTENT | changes)


@pytest.mark.parametrize(
    ("method", "path"),
    [
        ("get", "/templates"),
        ("post", "/templates"),
        ("get", f"/templates/{uuid4()}"),
        ("put", f"/templates/{uuid4()}"),
        ("post", "/render"),
        ("post", f"/templates/{uuid4()}/test"),
    ],
)
def test_template_routes_require_staff_before_database_access(staff_auth, method, path):
    app = outreach_app(staff_auth)
    with TestClient(app) as client:
        response = getattr(client, method)(API + path)
    assert response.status_code == 401


@pytest.mark.integration
def test_explicit_save_reload_noop_conflict_and_actor_attribution(pg_session, staff_auth):
    app = outreach_app(staff_auth)
    app.dependency_overrides[get_session] = lambda: pg_session
    with TestClient(app) as client:
        created = client.post(API + "/templates", headers=HEADERS, json=CONTENT)
        assert created.status_code == 201
        first = created.json()
        assert first["revision"] == 1
        assert first["created_by"] == str(STAFF_ID)
        assert first["updated_by"] == str(STAFF_ID)
        route = API + "/templates/" + first["id"]
        reloaded = client.get(route, headers=HEADERS)
        assert reloaded.json() == first
        noop = client.put(route, headers=HEADERS, json=CONTENT | {"revision": 1})
        assert noop.status_code == 200
        assert noop.json() == first
        saved = client.put(
            route, headers=HEADERS, json=CONTENT | {"name": "Updated", "revision": 1}
        )
        assert saved.status_code == 200
        second = saved.json()
        assert second["revision"] == 2
        assert second["updated_at"] >= first["updated_at"]
        stale = client.put(route, headers=HEADERS, json=CONTENT | {"revision": 1})
        assert stale.status_code == 409
        assert client.get(route, headers=HEADERS).json() == second
        page = client.get(API + "/templates?limit=1&offset=0", headers=HEADERS).json()
        assert page["limit"] == 1
        assert len(page["items"]) == 1
        assert page["total"] >= 1
        assert client.get(API + "/templates?limit=101", headers=HEADERS).status_code == 422


@pytest.mark.integration
def test_preview_and_saved_test_use_same_renderer_without_saving(pg_session, staff_auth):
    record = vendor(email=f"{uuid4()}@example.org")
    pg_session.add(record)
    pg_session.flush()
    app = outreach_app(staff_auth, email_test_recipient="review@example.org")
    app.dependency_overrides[get_session] = lambda: pg_session
    with TestClient(app) as client:
        created = client.post(API + "/templates", headers=HEADERS, json=CONTENT).json()
        preview = client.post(
            API + "/render",
            headers=HEADERS,
            json={
                "subject": CONTENT["subject"],
                "body_html": CONTENT["body_html"],
                "fields": CONTENT["fields"],
                "vendor_id": str(record.id),
                "event_year": 2027,
            },
        )
        assert preview.status_code == 200
        payload = {"revision": 1, "vendor_id": str(record.id), "event_year": 2027}
        sent = client.post(API + f"/templates/{created['id']}/test", headers=HEADERS, json=payload)
        assert sent.status_code == 200
        assert sent.json() == {"status": "mock", "recipient": "review@example.org"}
        message = app.state.email_provider.messages[0]
        assert message.body_html == preview.json()["body_html"]
        assert message.body_text == preview.json()["body_text"]
        assert message.subject == "[TEST] " + preview.json()["subject"]
        after = client.get(API + f"/templates/{created['id']}", headers=HEADERS).json()
        assert after == created
        assert "outreach" not in pg_session.get(type(record), record.id).responses
        rejected = client.post(
            API + f"/templates/{created['id']}/test",
            headers=HEADERS,
            json=payload | {"recipient": "customer@example.org"},
        )
        assert rejected.status_code == 409
        assert len(app.state.email_provider.messages) == 1
        stale = client.post(
            API + f"/templates/{created['id']}/test",
            headers=HEADERS,
            json=payload | {"revision": 2},
        )
        assert stale.status_code == 409
        assert len(app.state.email_provider.messages) == 1


@pytest.mark.integration
def test_invalid_render_does_not_save_or_send(pg_session, staff_auth):
    record = vendor(email=f"{uuid4()}@example.org")
    pg_session.add(record)
    pg_session.flush()
    app = outreach_app(staff_auth)
    app.dependency_overrides[get_session] = lambda: pg_session
    with TestClient(app) as client:
        response = client.post(
            API + "/render",
            headers=HEADERS,
            json={
                "subject": "Hello",
                "body_html": "<p>{money_owed}</p>",
                "fields": ["money_owed"],
                "vendor_id": str(record.id),
                "event_year": 2027,
            },
        )
        assert response.status_code == 422
        assert not app.state.email_provider.messages
        assert pg_session.get(OutreachTemplate, uuid4()) is None


@pytest.mark.integration
def test_concurrent_saves_cannot_overwrite_a_revision(database_url, pg_session, staff_auth):
    engine = build_engine(Settings(_env_file=None, database_url=database_url, app_env="test"))
    app = outreach_app(staff_auth)

    def session_override():
        with Session(engine) as session:
            yield session

    app.dependency_overrides[get_session] = session_override
    template_id = None
    try:
        with TestClient(app) as client:
            created = client.post(API + "/templates", headers=HEADERS, json=CONTENT)
            assert created.status_code == 201
            template_id = created.json()["id"]
            route = API + "/templates/" + template_id

            def save(name):
                return client.put(
                    route, headers=HEADERS, json=CONTENT | {"revision": 1, "name": name}
                )

            with ThreadPoolExecutor(max_workers=2) as executor:
                responses = list(executor.map(save, ["First editor", "Second editor"]))
            assert sorted(response.status_code for response in responses) == [200, 409]
            saved = client.get(route, headers=HEADERS).json()
            assert saved["revision"] == 2
            assert saved["name"] in {"First editor", "Second editor"}
    finally:
        if template_id:
            with engine.begin() as connection:
                connection.execute(
                    delete(OutreachTemplate).where(OutreachTemplate.id == template_id)
                )
        engine.dispose()


@pytest.mark.integration
def test_operational_spots_are_year_scoped_and_private_table_uses_rls(pg_session):
    record = vendor(email=f"{uuid4()}@example.org")
    pg_session.add(record)
    pg_session.flush()
    spot_id = str(uuid4())
    pg_session.add(Spot(event_year=2026, id=spot_id, label="A1", status="assigned", price=None))
    pg_session.flush()
    pg_session.add(VendorSpot(event_year=2026, spot_id=spot_id, vendor_id=record.id))
    pg_session.flush()
    assert (
        render_template(
            "Booth", "<p>{spot_assignment}</p>", record, pg_session, event_year=2026
        ).body_text
        == "A1"
    )
    with pytest.raises(ValueError, match="unavailable"):
        render_template("Booth", "<p>{spot_assignment}</p>", record, pg_session, event_year=2027)
    assert pg_session.scalar(
        text("SELECT relrowsecurity FROM pg_class WHERE oid = 'mny_outreach_templates'::regclass")
    )
    assert not pg_session.scalar(
        text("""
            SELECT EXISTS (
                SELECT 1 FROM pg_class,
                LATERAL aclexplode(COALESCE(relacl, acldefault('r', relowner))) acl
                WHERE oid = 'mny_outreach_templates'::regclass AND acl.grantee = 0
            )
        """)
    )


@pytest.mark.integration
def test_signature_and_files_save_reload_test_and_clear(pg_session, staff_auth):
    record = vendor(email=f"{uuid4()}@example.org")
    pg_session.add(record)
    pg_session.flush()
    app = outreach_app(staff_auth, email_test_recipient="review@example.org")
    app.dependency_overrides[get_session] = lambda: pg_session
    with TestClient(app) as client:
        created = client.post(API + "/templates", headers=HEADERS, json=CONTENT).json()
        route = API + "/templates/" + created["id"]
        changes = CONTENT | {
            "signature": {"name": "Team", "logo": False},
            "attachments": [PDF],
            "revision": 1,
        }
        saved = client.put(route, headers=HEADERS, json=changes).json()
        assert saved["revision"] == 2
        assert saved["attachments"] == [PDF]
        assert saved["signature"]["name"] == "Team"
        assert client.get(route, headers=HEADERS).json() == saved
        assert client.put(route, headers=HEADERS, json=CONTENT | {"revision": 2}).json() == saved
        page = client.get(API + "/templates", headers=HEADERS).json()
        summary = next(item for item in page["items"] if item["id"] == created["id"])
        assert "attachments" not in summary
        payload = {"revision": 2, "vendor_id": str(record.id), "event_year": 2027}
        sent = client.post(route + "/test", headers=HEADERS, json=payload)
        assert sent.status_code == 200
        message = app.state.email_provider.messages[0]
        assert message.body_text.endswith("Team")
        assert "<strong>Team</strong>" in message.body_html
        assert message.inline_logo is None
        assert [item.model_dump() for item in message.attachments] == [PDF]
        clear = CONTENT | {"revision": 2, "attachments": [], "signature": None}
        result = client.put(route, headers=HEADERS, json=clear).json()
        assert result["revision"] == 3
        assert result["attachments"] == []
        assert result["signature"] is None

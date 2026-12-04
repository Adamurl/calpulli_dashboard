import csv
import importlib.util
from pathlib import Path
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError
from sqlalchemy import select, text

from app.core.config import Settings
from app.db.session import get_session
from app.imports.mny_vendors import apply_import, read_csv
from app.main import create_app
from app.modules.mny.categories import VENDOR_CATEGORIES
from app.modules.mny.models import VendorApplication
from app.modules.mny.router import VendorBulkEditItem, VendorPatch
from app.modules.mny.stage import vendor_stage
from tests.test_mny_vendors import API, request_session  # noqa: F401
from tests.test_mny_vendors import form_csv as form_csv
from tests.test_presentations_database import pg_session as pg_session  # noqa: F401


@pytest.mark.parametrize("category", ["Food Hold", "HOLD", "Other", "SMALL", "unrecognized"])
def test_profile_and_bulk_reject_removed_categories(category):
    with pytest.raises(ValidationError, match="supported vendor category"):
        VendorPatch(category=category)
    with pytest.raises(ValidationError, match="supported vendor category"):
        VendorBulkEditItem(
            id=uuid4(), expected_stage="applied", expected_category=None, category=category
        )


@pytest.mark.parametrize(
    ("raw", "category", "hold"),
    [
        ("Food Hold", "FOOD", True),
        ("HOLD", None, True),
        ("A&C", "ARTS_CRAFTS", False),
        ("Other", None, False),
        ("Small", None, False),
    ],
)
def test_csv_separates_category_and_hold(form_csv, raw, category, hold):
    with form_csv.open(newline="") as file:
        rows = list(csv.reader(file))
    rows[1][2] = raw
    with form_csv.open("w", newline="") as file:
        csv.writer(file).writerows(rows)
    [record] = read_csv(form_csv, event_year=2027, timezone="America/Los_Angeles")
    assert record["category"] == category
    assert record["responses"]["category_response"] == raw
    assert record["responses"].get("decision") == ({"status": "hold"} if hold else None)


@pytest.mark.integration
def test_hold_decision_preserves_category_and_can_be_resolved(pg_session, database_url, staff_auth):
    apply_import(
        pg_session,
        [
            {
                "event_year": 2027,
                "source": "form_csv",
                "source_key": "hold-workflow",
                "category": "FOOD",
                "responses": {},
            }
        ],
    )
    app = create_app(
        Settings(_env_file=None, database_url=database_url, **staff_auth("hold-token"))
    )
    app.dependency_overrides[get_session] = request_session(pg_session)
    headers = {"Authorization": "Bearer hold-token"}
    params = {"event_year": 2027}
    with TestClient(app) as client:
        categories = client.get(f"{API}/categories", headers=headers).json()
        assert set(categories) == set(VENDOR_CATEGORIES)
        vendor = client.get(API, params=params, headers=headers).json()["items"][0]
        path = f"{API}/{vendor['id']}/decision"
        held = client.post(
            path,
            params=params,
            headers=headers,
            json={"status": "hold", "expected_stage": "applied"},
        )
        assert held.status_code == 200
        assert held.json()["stage"] == "hold"
        assert held.json()["category"] == "FOOD"
        filtered = client.get(API, params=params | {"stage": "hold"}, headers=headers)
        assert filtered.json()["total"] == 1
        retry = client.post(
            path,
            params=params,
            headers=headers,
            json={"status": "hold", "expected_stage": "applied"},
        )
        assert retry.json()["responses"]["decision"] == held.json()["responses"]["decision"]
        stale = client.post(
            path,
            params=params,
            headers=headers,
            json={"status": "accepted", "expected_stage": "applied"},
        )
        assert stale.status_code == 409
        accepted = client.post(
            path,
            params=params,
            headers=headers,
            json={"status": "accepted", "expected_stage": "hold"},
        )
        assert accepted.status_code == 200
        assert accepted.json()["stage"] == "accepted"


@pytest.mark.integration
def test_category_migration_preserves_source_and_explicit_staff_decisions(pg_session, monkeypatch):
    for category, decision in [
        ("Food Hold", {}),
        ("Hold", {}),
        ("Other", {}),
        ("Small", {}),
        ("A&C", {}),
        ("Food Hold", {"decision": {"status": "accepted"}}),
    ]:
        pg_session.add(
            VendorApplication(
                event_year=2027,
                source="form_csv",
                source_key=str(uuid4()),
                category=category,
                responses=decision,
            )
        )
    pg_session.flush()
    migration_path = Path(__file__).parents[1] / "alembic/versions/0014_vendor_category_status.py"
    spec = importlib.util.spec_from_file_location("vendor_category_migration", migration_path)
    migration = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(migration)
    monkeypatch.setattr(migration.op, "execute", lambda sql: pg_session.execute(text(sql)))
    migration.upgrade()
    pg_session.expire_all()
    records = pg_session.execute(select(VendorApplication, vendor_stage())).all()
    actual = {
        (record.category, stage, record.responses.get("category_response"))
        for record, stage in records
    }
    assert actual == {
        ("FOOD", "hold", "Food Hold"),
        (None, "hold", "Hold"),
        (None, "applied", "Other"),
        (None, "applied", "Small"),
        ("A&C", "applied", None),
        ("FOOD", "accepted", "Food Hold"),
    }

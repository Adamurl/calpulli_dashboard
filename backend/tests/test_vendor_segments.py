from uuid import uuid4

import pytest
from fastapi.testclient import TestClient

from app.core.config import Settings
from app.db.session import get_session
from app.main import create_app
from app.modules.mny.booth_payment import paid_pair, payment_status
from app.modules.mny.models import VendorApplication
from app.modules.mny.segments import build_segments
from tests.test_presentations_database import pg_session as pg_session  # noqa: F401

URL = "/api/v1/mny/outreach/segments"


def vendor(year=2027, email="crafts@example.org", **staff):
    return VendorApplication(
        id=uuid4(),
        event_year=year,
        email=email,
        business_name="Sample Crafts",
        contact_name="Avery",
        category="ARTS_CRAFTS",
        source="form_csv",
        source_key=str(uuid4()),
        responses={"staff_details": staff, "booth_size_requested": "10 x 20"},
    )


def preview(*vendors, labels=None, available=None):
    return build_segments(
        [(v, "accepted") for v in vendors],
        labels or {},
        available or {},
        clearance={"21": False, "22": False, "11": True, "12": False},
        neighbors={"21": "22"},
    )


@pytest.mark.parametrize(
    ("paid", "subtotal", "discount", "status"),
    [
        (None, None, None, "review"),
        (0, 50000, None, "unpaid"),
        (10000, 50000, 0, "partial"),
        (95000, 95000, None, "paid"),
        (95000, 105000, 10000, "paid"),
        (95000, 100000, 0, "partial"),
        (100000, 95000, 0, "review"),
        (95000, None, None, "review"),
        (True, 1, None, "review"),
        (0, 0, None, "paid"),
        (0, 50000, 50000, "paid"),
        (None, 0, None, "review"),
        (0, 0, 1, "review"),
        (100, 0, None, "review"),
        (-50, 50000, None, "review"),
    ],
)
def test_invoice_must_be_settled(paid, subtotal, discount, status):
    record = vendor(
        payment_paid_cents=paid, payment_subtotal_cents=subtotal, payment_discount_cents=discount
    )
    assert payment_status(record) == status
    assert paid_pair(record) == (paid == 95000 and status == "paid")


def test_paid_returns_and_incomplete_assignments():
    past = vendor(2026)
    past.responses = {"legacy_vendor": {"spot_numbers": ["21", "22"]}}
    current = vendor(payment_paid_cents=95000, payment_subtotal_cents=95000)
    [first] = preview(past, current, available={"21": False, "22": False})
    assert first.group == "paid" and not first.alerts
    [partial] = preview(past, current, labels={current.id: ["21"]})
    assert partial.group == "paid" and partial.alerts
    [final] = preview(past, current, labels={current.id: ["21", "22"]})
    assert final.group == "paid" and not final.alerts


def test_review_and_conflicting_location():
    previous = vendor(2026)
    current = vendor(payment_paid_cents=70000, payment_subtotal_cents=70000)
    current.authorized_spots = 1
    current.authorized_depth_ft = 20
    [member] = preview(current, previous, labels={previous.id: ["12"]}, available={"12": False})
    assert member.group == "paid"
    assert "cannot extend" in member.alerts[0]
    current.responses["staff_details"]["payment_paid_cents"] = 30000
    [member] = preview(current)
    assert member.group == "review"
    assert "Partial" in member.alerts[0]


def test_accepted_unpaid_and_returning_without_application():
    previous = vendor(2026)
    assert not preview(previous, labels={previous.id: ["1"]})
    [member] = preview(previous, vendor(payment_paid_cents=0), labels={previous.id: ["1"]})
    assert member.group == "unpaid"


def test_ambiguous_identity_and_ineligible_records():
    past = vendor(2026)
    current = vendor(email="changed@example.org")
    assert all(m.group == "review" for m in preview(past, current, labels={past.id: ["2"]}))
    assert all(m.group == "review" for m in preview(vendor(), vendor()))
    food = vendor()
    food.category = "FOOD"
    fixture = vendor(9999)
    fixture.responses["test_fixture"] = True
    assert not preview(food, fixture)
    for stage in ("applied", "declined", "hold"):
        assert not build_segments([(past, "accepted"), (vendor(), stage)], {past.id: ["1"]}, {})


def test_segment_auth(staff_auth):
    from tests.conftest import UNAVAILABLE_URL

    app = create_app(
        Settings(
            _env_file=None, app_env="test", database_url=UNAVAILABLE_URL, **staff_auth("staff")
        )
    )
    with TestClient(app) as client:
        assert client.get(URL).status_code == 401
        assert client.get(URL, headers={"Authorization": "Bearer staff"}).status_code == 503

        assert client.post(URL, json={"name": "New", "member_ids": []}).status_code == 401
        assert (
            client.put(f"{URL}/paid/members/{uuid4()}", json={"included": True}).status_code == 401
        )
        headers = {"Authorization": "Bearer staff"}
        for name in ("  ", "a" * 101, "one\ntwo"):
            assert (
                client.post(URL, headers=headers, json={"name": name, "member_ids": []}).status_code
                == 422
            )


@pytest.mark.integration
def test_staff_manage_segments_without_changing_vendors(staff_auth, database_url, pg_session):
    current = vendor(payment_paid_cents=95000, payment_subtotal_cents=95000)
    current.responses["decision"] = {"status": "accepted"}
    current.phone = "4085550100"
    other = vendor(2027, "other@example.org")
    past = vendor(2026, "past@example.org")
    other.business_name = "Other"
    fixture = vendor(9999)
    fixture.responses["test_fixture"] = True
    pg_session.add_all([current, other, fixture, past])
    pg_session.flush()
    app = create_app(
        Settings(_env_file=None, app_env="test", database_url=database_url, **staff_auth("staff"))
    )
    app.dependency_overrides[get_session] = lambda: pg_session
    with TestClient(app, headers={"Authorization": "Bearer staff"}) as client:

        def directory():
            response = client.get(URL)
            assert response.status_code == 200
            assert "no-store" in response.headers["Cache-Control"]
            data = response.json()
            assert set(data) == {"contacts", "segments"}
            contact = next(c for c in data["contacts"] if c["id"] == str(current.id))
            assert set(contact) == {"id", "name", "email", "phone", "year"}
            assert contact["phone"] == current.phone
            assert str(fixture.id) not in {c["id"] for c in data["contacts"]}
            return {s["id"]: s for s in data["segments"]}

        original = directory()
        assert set(original) >= {"paid", "unpaid", "review"}
        assert "apply" not in original
        assert str(current.id) in original["paid"]["member_ids"]
        assert original["paid"]["created_at"] and original["paid"]["automatic"]
        for invalid in (fixture.id, past.id, uuid4()):
            assert (
                client.post(URL, json={"name": "Invalid", "member_ids": [str(invalid)]}).status_code
                == 422
            )
        payload = {"name": "  Weekend vendors  ", "member_ids": [str(current.id)] * 2}
        created = client.post(URL, json=payload)
        assert created.status_code == 201
        key = created.json()["id"]
        saved = directory()[key]
        assert saved["name"] == "Weekend vendors" and not saved["automatic"]
        assert saved["member_ids"] == [str(current.id)]
        assert client.post(URL, json={**payload, "name": "weekend vendors"}).status_code == 409
        path = f"{URL}/paid/members/{current.id}"
        for _ in range(2):
            assert client.put(path, json={"included": False}).status_code == 204
        changed = directory()
        assert str(current.id) in changed["paid"]["excluded_ids"]
        assert str(current.id) not in changed["paid"]["member_ids"]
        assert changed[key] == saved
        assert client.put(path, json={"included": True}).status_code == 204
        assert directory()["paid"] == original["paid"]
        assert (
            client.put(f"{URL}/paid/members/{other.id}", json={"included": True}).status_code == 409
        )
        for _ in range(2):
            assert (
                client.put(f"{URL}/{key}/members/{other.id}", json={"included": True}).status_code
                == 204
            )
        assert (
            client.put(f"{URL}/{key}/members/{current.id}", json={"included": False}).status_code
            == 204
        )
        assert directory()[key]["member_ids"] == [str(other.id)]
        batch = f"{URL}/{key}/members"
        ids = [str(current.id), str(other.id)]
        assert client.put(batch, json={"included": True, "member_ids": ids}).status_code == 204
        assert set(directory()[key]["member_ids"]) == set(ids)
        assert (
            client.put(
                batch, json={"included": False, "member_ids": [*ids, str(past.id)]}
            ).status_code
            == 422
        )
        assert set(directory()[key]["member_ids"]) == set(ids)
        assert (
            client.put(
                f"{URL}/paid/members", json={"included": False, "member_ids": ids}
            ).status_code
            == 409
        )
        assert directory()["paid"] == original["paid"]
        assert client.put(batch, json={"included": False, "member_ids": ids}).status_code == 204
        assert directory()[key]["member_ids"] == []
        assert (
            client.put(batch, json={"included": True, "member_ids": [str(other.id)]}).status_code
            == 204
        )
        pg_session.delete(other)
        pg_session.flush()
        assert not directory()[key]["member_ids"]


def test_unknown_payment_or_payment_before_acceptance_needs_review():
    [unknown] = preview(vendor())
    assert unknown.group == "review"
    current = vendor(payment_paid_cents=20000, payment_subtotal_cents=50000)
    [member] = build_segments([(current, "hold")], {}, {})
    assert member.group == "review"
    assert any("without acceptance" in alert for alert in member.alerts)
    assert any("Partial" in alert for alert in member.alerts)


def test_shared_previous_assignment_requires_review():
    first = vendor(2026)
    second = vendor(2026, email="second@example.org")
    second.business_name = "Second Crafts"
    current = vendor(payment_paid_cents=50000, payment_subtotal_cents=50000)
    current.authorized_spots = 1
    current.authorized_depth_ft = 10
    members = preview(
        first, second, current, labels={first.id: ["8"], second.id: ["8"]}, available={"8": True}
    )
    returning = next(m for m in members if m.id == current.id)
    assert any("shared" in alert for alert in returning.alerts)


def test_existing_assignment_must_fit_before_confirmation():
    current = vendor(payment_paid_cents=95000, payment_subtotal_cents=95000)
    [member] = preview(current, labels={current.id: ["11", "12"]})
    assert member.group == "paid" and member.alerts
    current = vendor(payment_paid_cents=70000, payment_subtotal_cents=70000)
    current.authorized_spots = 1
    current.authorized_depth_ft = 20
    [member] = preview(current, labels={current.id: ["12"]})
    assert member.group == "paid" and member.alerts

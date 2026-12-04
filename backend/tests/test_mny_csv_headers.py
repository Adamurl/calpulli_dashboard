import csv
from pathlib import Path

import pytest

from app.imports.mny_vendors import FORM_COLUMNS, FORM_HEADER_ALIASES, read_csv


def write_application(path: Path, headers: list[str], *, category: str = "") -> None:
    values = {
        "timestamp": "12/03/2026 08:00:00",
        "email": "vendor@example.org",
        "business_name": "Example Vendor",
        "website": "https://example.org",
        "facebook": "https://facebook.com/example",
        "instagram": "@example",
        "followers": "2k",
        "category": category,
    }
    with path.open("w", encoding="utf-8", newline="") as file:
        writer = csv.writer(file)
        writer.writerow(headers)
        writer.writerow(
            values.get(FORM_COLUMNS[FORM_HEADER_ALIASES.get(header, header)], "")
            if FORM_HEADER_ALIASES.get(header, header) in FORM_COLUMNS
            else ""
            for header in headers
        )


def test_december_headers_preserve_application_identity_and_fields(tmp_path):
    original = tmp_path / "original.csv"
    updated = tmp_path / "updated.csv"
    aliases = {canonical: alias for alias, canonical in FORM_HEADER_ALIASES.items()}
    write_application(original, list(FORM_COLUMNS))
    write_application(updated, [aliases.get(header, header) for header in FORM_COLUMNS])

    original_records = read_csv(original, event_year=2027, timezone="America/Los_Angeles")
    updated_records = read_csv(updated, event_year=2027, timezone="America/Los_Angeles")

    assert updated_records == original_records
    [record] = updated_records
    assert record["responses"]["website"] == "https://example.org"
    assert record["responses"]["facebook"] == "https://facebook.com/example"
    assert record["responses"]["instagram"] == "@example"
    assert record["follower_count"] == 2000


@pytest.mark.parametrize("replacement", ["Unexpected header", "website?"])
def test_aliases_do_not_allow_unknown_or_duplicate_columns(tmp_path, replacement):
    path = tmp_path / "invalid.csv"
    headers = list(FORM_COLUMNS)
    headers[0] = replacement
    write_application(path, headers)

    with pytest.raises(ValueError, match="headers"):
        read_csv(path, event_year=2027, timezone="America/Los_Angeles")


@pytest.mark.parametrize(
    ("raw_category", "category", "status"),
    [
        ("A&C", "ARTS_CRAFTS", None),
        ("FOOD HOLD", "FOOD", "hold"),
        ("HOLD", None, "hold"),
        ("Danzantes", "DANZANTE", None),
    ],
)
def test_csv_keeps_hold_separate_from_category(tmp_path, raw_category, category, status):
    path = tmp_path / "applications.csv"
    write_application(path, list(FORM_COLUMNS), category=raw_category)

    [record] = read_csv(path, event_year=2027, timezone="America/Los_Angeles")

    assert record["category"] == category
    assert record["responses"].get("decision", {}).get("status") == status
    assert record["responses"]["category_response"] == raw_category

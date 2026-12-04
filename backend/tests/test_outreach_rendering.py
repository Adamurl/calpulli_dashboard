from uuid import uuid4

import pytest

from app.modules.mny.models import VendorApplication
from app.modules.mny.outreach_rendering import (
    canonical_markup,
    plain_text,
    render_template,
    validate_template,
)


def vendor(**changes):
    return VendorApplication(
        id=uuid4(),
        event_year=2026,
        source="legacy_vendor",
        source_key=str(uuid4()),
        business_name="A & B <goods>",
        contact_name="Avery & <friends>",
        email="vendor@example.org",
        responses={},
        **changes,
    )


def test_one_renderer_preserves_formatting_and_escapes_personalized_values():
    result = render_template(
        "Hello {vendor_name}",
        "<p>Hello <b>{contact_name}</b></p><ol><li><i>First</i></li>"
        "<li><u>Second</u></li></ol><blockquote>Indented</blockquote>",
        vendor(),
    )
    assert result.subject == "Hello A & B <goods>"
    assert "<strong>Avery &amp; &lt;friends&gt;</strong>" in result.body_html
    assert "<em>First</em>" in result.body_html
    assert result.body_text == "Hello Avery & <friends>\n\n1. First\n2. Second\n\n  Indented"


@pytest.mark.parametrize(
    "body",
    [
        "<script>alert(1)</script>",
        '<p style="color:red">Hello</p>',
        '<img src="https://example.org/tracker">',
        '<a href="https://example.org">link</a>',
        "<strong>Unclosed",
        "<strong><em>wrong</strong></em>",
        "<p>{unknown}</p>",
        "<p>{contact_<strong>name}</strong></p>",
        "<p>{contact_name</p>",
        "<!-- comment --><p>hello</p>",
        "<!DOCTYPE html><p>hello</p>",
        "<?unsafe?><p>hello</p>",
        "<p>\x00hello</p>",
        "<p> </p>",
        "<div>" * 33 + "deep" + "</div>" * 33,
    ],
)
def test_rejects_unsafe_malformed_or_unresolved_template_content(body):
    with pytest.raises(ValueError):
        validate_template("Hello", body)


@pytest.mark.parametrize("subject", ["", " ", "Hello\r\nBcc: victim@example.org", "{unknown}"])
def test_rejects_invalid_subject(subject):
    with pytest.raises(ValueError):
        validate_template(subject, "<p>Hello</p>")


@pytest.mark.parametrize("field", ["money_owed", "spot_assignment"])
def test_unavailable_operational_values_are_never_inferred_from_imported_history(field):
    record = vendor()
    record.responses = {
        "legacy_vendor": {"amount_due": "100", "spot_numbers": "A1"},
        "staff_details": {"payment_subtotal_cents": 10000},
    }
    with pytest.raises(ValueError, match="unavailable"):
        render_template("Hello", "<p>{" + field + "}</p>", record)


def test_personalized_subject_cannot_inject_headers():
    record = vendor()
    record.contact_name = "Hello\r\nBcc: victim@example.org"
    with pytest.raises(ValueError, match="single line"):
        render_template("{contact_name}", "<p>Hello</p>", record)


def test_missing_contact_is_an_error_when_referenced():
    record = vendor()
    record.contact_name = None
    with pytest.raises(ValueError, match="unavailable"):
        render_template("Hello", "<p>{contact_name}</p>", record)
    assert render_template("Hello", "<p>Welcome</p>", record).body_text == "Welcome"


def test_nested_lists_keep_indentation_in_plain_text():
    result = render_template(
        "Hello", "<ul><li>One<ul><li>Nested</li></ul></li><li>Two</li></ul>", vendor()
    )
    assert result.body_text == "- One\n  - Nested\n- Two"


def test_rendered_literal_braces_are_not_interpreted_as_template_variables():
    body = "<p>Avery {literal} &amp; friends</p>"
    assert canonical_markup(body) == body
    assert plain_text(body) == "Avery {literal} & friends"


def test_authoritative_same_year_payment_values_support_money_owed():
    record = vendor()
    record.responses = {
        "staff_details": {
            "payment_subtotal_cents": 105000,
            "payment_discount_cents": 2500,
            "payment_paid_cents": 10000,
        }
    }
    assert (
        render_template("Balance", "<p>{money_owed}</p>", record, event_year=2026).body_text
        == "$925.00"
    )
    with pytest.raises(ValueError, match="unavailable"):
        render_template("Balance", "<p>{money_owed}</p>", record, event_year=2027)


@pytest.mark.parametrize("value", [None, -1, True, "100", 1.2, 2147483648])
def test_money_requires_complete_valid_operational_values(value):
    record = vendor()
    record.responses = {
        "staff_details": {
            "payment_subtotal_cents": 10000,
            "payment_discount_cents": 0,
            "payment_paid_cents": value,
        }
    }
    with pytest.raises(ValueError, match="unavailable"):
        render_template("Balance", "<p>{money_owed}</p>", record, event_year=2026)

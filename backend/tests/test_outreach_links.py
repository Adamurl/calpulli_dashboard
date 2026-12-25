import pytest

from app.modules.mny.booking_email import DEFAULTS, draft, render_booking_invitation, validate_edit
from app.modules.mny.outreach_rendering import canonical_markup, plain_text, render_template
from tests.test_outreach_rendering import vendor


def test_links_keep_formatted_personalization_and_escape_query_once():
    href = "https://example.org:8443/apply?year=2027&amp;lang=es#form"
    body = f'<p>Apply for <a href="{href}"><b>{{vendor_name}}</b></a>.</p>'
    result = render_template("Hello", body, vendor())
    assert result.body_html == (
        f'<p>Apply for <a href="{href}"><strong>A &amp; B &lt;goods&gt;</strong></a>.</p>'
    )
    assert canonical_markup(result.body_html) == result.body_html
    assert result.body_text == (
        "Apply for A & B <goods> (https://example.org:8443/apply?year=2027&lang=es#form)."
    )
    assert plain_text(result.body_html) == result.body_text


def test_plain_text_does_not_duplicate_visible_url():
    url = "http://example.org/guide"
    assert plain_text(f'<a href="{url}">{url}</a>') == url


@pytest.mark.parametrize(
    "href",
    [
        "javascript:alert(1)",
        "data:text/html,test",
        "mailto:team@example.org",
        "//example.org",
        "/relative",
        "https:///example.org",
        "https://",
        "https://:80/path",
        "https://example.org:99999",
        "https://name:password@example.org",
        "https://@example.org",
        "https://example.org\\path",
        "https://example.org/a b",
        "https://example.org/&#9;foo",
        "https://example.org/\x7f",
        "https://example.org/{vendor_name}",
        "https://example.org/?code=&#123;verification_code&#125;",
    ],
)
def test_unsafe_link_destinations_are_rejected_even_in_rendered_markup(href):
    with pytest.raises(ValueError):
        canonical_markup(f'<a href="{href}">Read</a>')


@pytest.mark.parametrize(
    "markup",
    [
        "<a>Read</a>",
        '<a href="">Read</a>',
        '<a href="https://example.org"></a>',
        '<a href="https://example.org" onclick="alert(1)">Read</a>',
        '<a href="https://example.org" href="https://other.org">Read</a>',
        '<a href="https://example.org"><em><a href="https://other.org">Read</a></em></a>',
    ],
)
def test_link_structure_is_restricted(markup):
    with pytest.raises(ValueError):
        canonical_markup(markup)


@pytest.mark.parametrize(
    ("key", "field"), [("verification", "verification_code"), ("selection", "selection_link")]
)
def test_workflow_private_fields_cannot_be_linked(key, field):
    template = DEFAULTS[key]
    token = "{" + field + "}"
    body = template.body_html.replace(token, f'<a href="https://example.org"><i>{token}</i></a>')
    with pytest.raises(ValueError, match="outside links"):
        validate_edit(key, template.model_copy(update={"body_html": body}))


def test_workflow_links_survive_draft_and_selection_invitation():
    guide = '<a href="https://example.org/?a=1&amp;b=2">Guide</a>'
    approval = DEFAULTS["approval"].model_copy(update={"body_html": guide + " {event_year}"})
    assert validate_edit("approval", approval) == approval.body_html
    _, html = draft(approval, {"event_year": "2027"})
    assert html == guide + " 2027"
    selection = DEFAULTS["selection"].model_copy(update={"body_html": guide + " {selection_link}"})
    assert validate_edit("selection", selection) == selection.body_html
    _, body = render_booking_invitation("Staff", "https://example.org/book", template=selection)
    assert guide in body.html
    assert '<a href="https://example.org/book">Choose your spots</a>' in body.html
    assert "Guide (https://example.org/?a=1&b=2) https://example.org/book" in body.text

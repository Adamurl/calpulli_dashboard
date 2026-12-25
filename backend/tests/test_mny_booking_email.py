from email import policy
from email.parser import BytesParser

from app.integrations.gmail import OutgoingEmail, build_mime
from app.modules.mny.booking_email import (
    DEFAULTS,
    receipt_body,
    render_booking_invitation,
    verification_body,
)
from app.modules.mny.vendor_branding import LOGO, Signature


def test_invitation_contains_private_link_and_verification_instructions():
    link = "https://example.org/vendor-spots#fictional-invitation"
    subject, body = render_booking_invitation("Example Vendor", link)

    assert subject == "Choose your vendor spots"
    assert "Hello Example Vendor," in body.text
    assert body.text.count(link) == 1
    assert "verification code" in body.text
    assert "keep this link private" in body.text
    assert "[TEST]" not in subject


def test_test_invitation_is_labeled_and_blank_name_has_generic_greeting():
    subject, body = render_booking_invitation("  ", "https://example.org/", is_test=True)

    assert subject.startswith("[TEST]")
    assert body.text.startswith("This is a test invitation.\n\nHello,")


def test_logo_and_signature_are_safe_in_html_and_plain_text():
    _, invitation = render_booking_invitation('<img src="bad">', "https://example.org/#secret")
    assert '<img src="bad">' not in invitation.html
    assert 'href="https://example.org/#secret"' in invitation.html
    receipt = receipt_body("Example", "A & B")
    assert "A &amp; B" in receipt.html
    for body in (receipt, invitation):
        assert "Adriana Villa" not in body.text
        assert "MNY Vendor Coordination Team\nEmail |" in body.text
        assert "<em>MNY Vendor Coordination Team</em><br>Email |" in body.html
        assert "tel:" not in body.html
        assert (
            body.html.index("Tlazocamati (Thank you),")
            < body.html.index("<img")
            < body.html.index("mailto:")
        )
        assert "Tlazocamati (Thank you)," in body.text
        assert "Email | vendors@aztecadancers.com\nWebsite | aztecadancers.com" in body.text
        assert 'Email | <a href="mailto:vendors@aztecadancers.com"' in body.html
        assert 'Website | <a href="https://aztecadancers.com"' in body.html
    code = verification_body("012345", True)
    for part in (code.text, code.html):
        assert "012345" in part and "10 minutes" in part and "test verification" in part
        assert "Adriana Villa" not in part
    assert f"cid:{LOGO.content_id}" in code.html


def test_gmail_receipt_has_a_related_png_and_text_fallback():
    body = receipt_body("Example", "12")
    message = OutgoingEmail(
        "test@example.org",
        "Example",
        "Receipt",
        body.text,
        body.html,
        "<example@example.org>",
        inline_logo=LOGO,
    )
    raw = build_mime(message, "sender@example.org", "Team")
    mime = BytesParser(policy=policy.default).parsebytes(raw)
    assert mime.get_body(("plain",)).get_content().splitlines() == body.text.splitlines()
    assert f"cid:{LOGO.content_id}" in mime.get_body(("html",)).get_content()
    (image,) = [part for part in mime.walk() if part.get_content_type() == "image/png"]
    assert image["Content-ID"] == f"<{LOGO.content_id}>"
    assert image.get_content_disposition() == "inline"
    assert image.get_payload(decode=True) == LOGO.data


def test_invitation_custom_and_omitted_signatures():
    link = "https://example.org/#mock"
    signature = Signature(logo=False, name="<Example>", phone="(408) 509-4971")
    _, custom = render_booking_invitation(
        "Vendor", link, template=DEFAULTS["selection"].model_copy(update={"signature": signature})
    )
    assert "&lt;Example&gt;" in custom.html
    assert 'href="tel:+14085094971"' in custom.html
    assert custom.logo is None and "mailto:" not in custom.html
    _, unsigned = render_booking_invitation(
        "Vendor", link, template=DEFAULTS["selection"].model_copy(update={"signature": None})
    )
    assert "cid:" not in unsigned.html and unsigned.logo is None
    assert "aztecadancers.com" not in unsigned.text

from app.modules.mny.booking_email import render_booking_invitation


def test_invitation_contains_private_link_and_verification_instructions():
    link = "https://example.org/vendor-spots#fictional-invitation"
    subject, body = render_booking_invitation("Example Vendor", link)

    assert subject == "Choose your vendor spots"
    assert "Hello Example Vendor," in body
    assert body.count(link) == 1
    assert "verification code" in body
    assert "keep this link private" in body
    assert "[TEST]" not in subject


def test_test_invitation_is_labeled_and_blank_name_has_generic_greeting():
    subject, body = render_booking_invitation("  ", "https://example.org/", is_test=True)

    assert subject.startswith("[TEST]")
    assert body.startswith("This is a test invitation.\n\nHello,")

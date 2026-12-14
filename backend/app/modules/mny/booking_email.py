"""Email copy for a vendor's private spot-selection invitation."""


def render_booking_invitation(
    name: str | None, url: str, *, is_test: bool = False
) -> tuple[str, str]:
    subject = "Choose your vendor spots"
    greeting = f"Hello {name.strip()}," if name and name.strip() else "Hello,"
    body = (
        f"{greeting}\n\n"
        "You can now choose your vendor spots for Mexica New Year. "
        "Use your private link below to get started:\n\n"
        f"{url}\n\n"
        "We will email you a verification code before you select your spots. "
        "Please keep this link private and do not share it.\n\n"
        "If you need help or your email address is incorrect, please contact the event team.\n\n"
        "Thank you,\nCalpulli Tonalehqueh"
    )
    if is_test:
        subject = f"[TEST] {subject}"
        body = f"This is a test invitation.\n\n{body}"
    return subject, body

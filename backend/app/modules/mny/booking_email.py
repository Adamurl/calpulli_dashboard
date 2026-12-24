"""Email copy for a vendor's private spot-selection invitation."""


def render_booking_invitation(
    name: str | None, url: str, *, is_test: bool = False
) -> tuple[str, str]:
    subject = "Choose your vendor spots"
    greeting = f"Hello {name.strip()}," if name and name.strip() else "Hello,"
    body = (
        f"{greeting}\n\n"
        "Choose your Mexica New Year vendor spots using your private link.\n\n"
        f"{url}\n\n"
        "Open the link and request a verification code. Please keep this link private.\n\n"
        "Thank you,\nCalpulli Tonalehqueh"
    )
    if is_test:
        subject = f"[TEST] {subject}"
        body = f"This is a test invitation.\n\n{body}"
    return subject, body

"""Validate rendered editor markup through the shared outreach parser."""

from app.modules.mny.outreach_rendering import canonical_markup


def test_email_markup(value: str) -> str:
    return canonical_markup(value)

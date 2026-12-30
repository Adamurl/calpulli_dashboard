"""Shared signatures for vendor emails and the verification code header."""

import json
from dataclasses import dataclass
from html import escape
from pathlib import Path

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.core.email_address import valid_recipient
from app.integrations.gmail import InlinePng

LOGO = InlinePng(
    "vendor-logo@calpulli.invalid", Path(__file__).with_name("email_logo.png").read_bytes()
)
CONTACT = json.loads(Path(__file__).with_name("vendor_signature.json").read_text(encoding="utf-8"))
LOGO_HTML = (
    f'<img src="cid:{LOGO.content_id}" width="180" alt="{escape(CONTACT["organization"])}" '
    'style="display:block;width:180px;max-width:100%;height:auto;margin-bottom:12px">'
)


class Signature(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True, str_strip_whitespace=True)

    logo: bool = Field(default=True, strict=True)
    name: str = Field(default="", max_length=100)
    role: str = Field(default="", max_length=100)
    phone: str = Field(default="", max_length=30, pattern=r"^[0-9 +().-]*$")
    email: str = Field(default="", max_length=254)
    website: str = Field(
        default="", max_length=253, pattern=r"^$|^([a-zA-Z0-9-]+\.)+[a-zA-Z]{2,63}$"
    )

    @field_validator("name", "role", "email")
    @classmethod
    def single_line(cls, value: str) -> str:
        if not value.isprintable() and value:
            raise ValueError("Use one line of text")
        return value

    @field_validator("email")
    @classmethod
    def check_email(cls, value: str) -> str:
        if value and (not valid_recipient(value) or any(c in value for c in "?#%")):
            raise ValueError("Invalid signature email")
        return value

    @field_validator("phone")
    @classmethod
    def check_phone(cls, value: str) -> str:
        if value and not 7 <= sum(c.isdigit() for c in value) <= 15:
            raise ValueError("Use a phone number with 7 to 15 digits")
        return value


DEFAULT_SIGNATURE = Signature(
    role=CONTACT["team_role"], email=CONTACT["email"], website=CONTACT["website"]
)


@dataclass(frozen=True)
class VendorBody:
    text: str
    html: str
    logo: InlinePng | None
    content_html: str


def vendor_body(
    text: str, html: str, signature: Signature | None = DEFAULT_SIGNATURE
) -> VendorBody:
    """Wrap canonicalized message HTML and build plain text from the same fields."""
    content_html = html
    logo = None
    if signature:
        lines = []
        if signature.logo:
            logo = LOGO
            lines.append(CONTACT["organization"])
        parts = []
        for field, tag in ((signature.name, "strong"), (signature.role, "em")):
            if field:
                lines.append(field)
                parts.append(f"<{tag}>{escape(field)}</{tag}>")
        if signature.phone:
            digits = "".join(c for c in signature.phone if c.isdigit())
            prefix = "+" if signature.phone.startswith("+") else "+1" if len(digits) == 10 else ""
            lines.append(signature.phone)
            parts.append(f'<a href="tel:{prefix}{digits}">{escape(signature.phone)}</a>')
        if signature.email:
            email = escape(signature.email)
            lines.append(f"Email | {signature.email}")
            parts.append(f'Email | <a href="mailto:{email}">{email}</a>')
        if signature.website:
            domain = signature.website
            lines.append(f"Website | {domain}")
            parts.append(f'Website | <a href="https://{domain}">{domain}</a>')
        if lines:
            text += "\n\n" + "\n".join(lines)
            html += (
                '<div style="margin-top:20px;font-size:14px;line-height:1.5;color:#424242">'
                + (LOGO_HTML if logo else "")
                + "<br>".join(parts)
                + "</div>"
            )
    return VendorBody(
        text,
        '<div style="background:#fff;color:#171717;font:16px/1.5 Arial,sans-serif;'
        f'overflow-wrap:break-word;padding:16px">{html}</div>',
        logo,
        content_html,
    )


def verification_message(text: str, html: str, signature: Signature | None) -> VendorBody:
    footer = signature.model_copy(update={"logo": False}) if signature else None
    body = vendor_body(text + "\n\n" + CONTACT["organization"], LOGO_HTML + html, footer)
    return VendorBody(body.text, body.html, LOGO, body.content_html)

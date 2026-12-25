"""Templates shared by staff previews and vendor email delivery."""

import re
from datetime import UTC, datetime
from html import escape
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy.orm import Session

from app.modules.mny.outreach_rendering import TOKEN, canonical_markup, plain_text
from app.modules.mny.outreach_template_models import VendorEmailTemplate
from app.modules.mny.vendor_branding import (
    DEFAULT_SIGNATURE,
    Signature,
    VendorBody,
    vendor_body,
    verification_message,
)

TemplateKey = Literal[
    "approval", "declined", "hold", "individual", "selection", "verification", "receipt"
]


class TemplateEdit(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    subject: str = Field(min_length=1, max_length=500)
    body_html: str = Field(min_length=1, max_length=30000)
    signature: Signature | None = DEFAULT_SIGNATURE
    revision: int = Field(ge=0, strict=True, default=0)


class Template(TemplateEdit):
    key: TemplateKey
    name: str
    updated_at: datetime | None = None
    required: tuple[str, ...] = ()
    fields: tuple[str, ...] = ("contact_name", "vendor_name", "event_year")


SIGN_OFF = "<p>Tlazocamati (Thank you),</p>"
DEFAULTS = {
    item.key: item
    for item in (
        Template(
            key="approval",
            name="Application approval",
            subject="Application accepted for Mexica New Year {event_year}",
            body_html="<p>Hello {contact_name},</p><p>We are pleased to let you know that "
            "{vendor_name} has been accepted as a vendor for Mexica New Year {event_year}.</p>"
            "<p>We will follow up with additional event details.</p>" + SIGN_OFF,
        ),
        Template(
            key="declined",
            name="Application denial",
            subject="Mexica New Year {event_year} application update",
            body_html="<p>Hello {contact_name},</p><p>Thank you for applying to Mexica New Year "
            "{event_year}. Unfortunately, we’re unable to offer {vendor_name} a vendor spot "
            "for this event.</p>" + SIGN_OFF,
        ),
        Template(
            key="hold",
            name="Application on hold",
            subject="Mexica New Year {event_year} application update",
            body_html="<p>Hello {contact_name},</p><p>The application for {vendor_name} for Mexica "
            "New Year {event_year} is on hold. We haven’t made a final decision yet.</p>"
            + SIGN_OFF,
        ),
        Template(
            key="individual",
            name="Individual vendor email",
            subject="Mexica New Year {event_year}",
            body_html="<p>Hello {contact_name},</p>",
        ),
        Template(
            key="selection",
            name="Spot selection invitation",
            subject="Choose your vendor spots",
            body_html="<p>{greeting}</p><p>Choose your Mexica New Year vendor spots using your "
            "private link.</p><p>{selection_link}</p><p>Open the link and request a verification "
            "code. Please keep this link private.</p>" + SIGN_OFF,
            fields=("greeting", "contact_name", "selection_link"),
            required=("selection_link",),
        ),
        Template(
            key="verification",
            name="Spot verification code",
            subject="Your vendor spot verification code",
            body_html="<p>Your vendor spot verification code</p><p>{verification_code}</p>"
            "<p>It expires in {expiry_minutes} minutes. If you did not request it, "
            "ignore this message.</p>",
            fields=("verification_code", "expiry_minutes"),
            required=("verification_code", "expiry_minutes"),
            signature=None,
        ),
        Template(
            key="receipt",
            name="Spot confirmation receipt",
            subject="Your confirmed vendor spots",
            body_html="<p>Your confirmed spots for {event_name}: {spots}.</p>" + SIGN_OFF,
            fields=("event_name", "spots"),
            required=("event_name", "spots"),
        ),
    )
}


def read_template(session: Session, key: TemplateKey) -> Template:
    return template_content(key, session.get(VendorEmailTemplate, key))


def template_content(key: TemplateKey, row: VendorEmailTemplate | None) -> Template:
    if row is None:
        return DEFAULTS[key]
    return DEFAULTS[key].model_copy(
        update={
            "subject": row.subject,
            "body_html": row.body_html,
            "revision": row.revision,
            "updated_at": row.updated_at.astimezone(UTC),
            "signature": Signature.model_validate(row.signature)
            if row.signature is not None
            else None,
        }
    )


def validate_edit(key: TemplateKey, edit: TemplateEdit) -> str:
    template = DEFAULTS[key]
    literal = edit.subject.replace("{event_year}", "")
    if not edit.subject.isprintable() or "{" in literal or "}" in literal:
        raise ValueError("Only the event year can be inserted in a subject")
    if "{event_year}" in edit.subject and "event_year" not in template.fields:
        raise ValueError("This subject does not support the event year")
    body = canonical_markup(edit.body_html)
    tokens = TOKEN.findall(body)
    if (
        not plain_text(body)
        or set(tokens).difference(template.fields)
        or re.search(r"[{}]", TOKEN.sub("", body))
    ):
        raise ValueError("Use supported fields in a nonempty message")
    for required in template.required:
        if tokens.count(required) != 1:
            raise ValueError(f"Include {{{required}}} exactly once")
    if key == "verification" and edit.signature is not None:
        raise ValueError("Verification emails use the code header")
    return body


def draft(template: Template, values: dict[str, str]) -> tuple[str, str]:
    subject = template.subject.replace("{event_year}", values.get("event_year", ""))
    html = TOKEN.sub(lambda match: escape(values[match[1]]), template.body_html)
    return subject, html


def render_booking_invitation(
    name: str | None, url: str, *, is_test: bool = False, template: Template = DEFAULTS["selection"]
) -> tuple[str, VendorBody]:
    contact = (name or "").strip()
    greeting = f"Hello {contact}," if contact else "Hello,"
    values = {"contact_name": contact or "Vendor", "greeting": greeting, "selection_link": url}
    label = "This is a test invitation." if is_test else ""
    text = TOKEN.sub(lambda m: values[m[1]], plain_text(template.body_html))
    html = TOKEN.sub(
        lambda m: (
            f'<a href="{escape(url)}">Choose your spots</a>'
            if m[1] == "selection_link"
            else escape(values[m[1]])
        ),
        template.body_html,
    )
    if label:
        text = label + "\n\n" + text
        html = f"<p>{label}</p>" + html
    return ("[TEST] " if is_test else "") + template.subject, vendor_body(
        text, html, template.signature
    )


CODE_MINUTES = 10


def verification_body(
    code: str, is_test: bool, template: Template = DEFAULTS["verification"]
) -> VendorBody:
    label = "This is a test verification code." if is_test else ""
    _, html = draft(template, {"expiry_minutes": str(CODE_MINUTES), "verification_code": code})
    text = plain_text(html)
    html = template.body_html.replace("{expiry_minutes}", str(CODE_MINUTES)).replace(
        "{verification_code}",
        f'<strong style="font-size:32px;letter-spacing:5px">{escape(code)}</strong>',
    )
    if label:
        text = label + "\n\n" + text
        html = f"<p>{label}</p>" + html
    return verification_message(text, html)


def receipt_body(
    event_name: str, spots: str, template: Template = DEFAULTS["receipt"]
) -> VendorBody:
    _, html = draft(template, {"event_name": event_name, "spots": spots})
    return vendor_body(plain_text(html), html, template.signature)

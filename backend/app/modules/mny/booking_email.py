"""Templates shared by staff previews and vendor email delivery."""

import re
from base64 import b64encode
from datetime import UTC, datetime
from html import escape
from pathlib import Path
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy.orm import Session

from app.core.email_attachments import Attachment, Attachments, parse_attachments
from app.modules.mny.outreach_rendering import TOKEN, canonical_markup, plain_text
from app.modules.mny.outreach_template_models import VendorEmailTemplate
from app.modules.mny.vendor_branding import (
    DEFAULT_SIGNATURE,
    Signature,
    VendorBody,
    vendor_body,
    verification_message,
)

LetterKey = Literal["booth_reminder", "application_invitation", "returning_spot"]
TemplateKey = (
    LetterKey
    | Literal[
        "approval", "declined", "individual", "payment", "selection", "verification", "receipt"
    ]
)


class TemplateEdit(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    subject: str = Field(min_length=1, max_length=500)
    body_html: str = Field(min_length=1, max_length=30000)
    signature: Signature | None = DEFAULT_SIGNATURE
    attachments: Attachments = Field(default_factory=list)
    revision: int = Field(ge=0, strict=True, default=0)


class Template(TemplateEdit):
    key: TemplateKey
    name: str
    updated_at: datetime | None = None
    required: tuple[str, ...] = ()
    fields: tuple[str, ...] = ("contact_name", "vendor_name", "event_year")


def attachment_summary(template: Template) -> dict:
    return {
        "attachment_names": [file.name for file in template.attachments],
        "attachment_bytes": sum(file.size for file in template.attachments),
    }


SALUTATION = "<p>Hello {contact_name},</p>"
THANK_YOU = "<strong>Tlazocamati</strong> (thank you)"
COMMUNITY_THANKS = (
    f"<p>{THANK_YOU} for sharing your work and helping us create a welcoming space "
    "for our community to celebrate Mexica New Year.</p>"
)


def vendor_pdf(filename: str, title: str) -> Attachment:
    return Attachment(
        name=f"Mexica New Year 2027 {title}.pdf",
        content_type="application/pdf",
        content_base64=b64encode(Path(__file__).with_name(filename).read_bytes()).decode("ascii"),
    )


GUIDE = vendor_pdf("vendor-guide-2027.pdf", "Vendor Guide")
PRICING = vendor_pdf("vendor-pricing-2027.pdf", "Booth Pricing")
LETTER_FIELDS = ("contact_name", "vendor_name", "event_year", "guide_link", "map_link")
DEFAULTS = {
    item.key: item
    for item in (
        Template(
            key="booth_reminder",
            name="Booth payment reminder",
            subject="Mexica New Year {event_year} | Early pricing ends December 31",
            body_html=SALUTATION
            + "<p>We’re looking forward to welcoming <strong>{vendor_name}</strong> to Mexica "
            "New Year in San José, March 12–14, {event_year}. We’ve accepted your application "
            "and haven’t yet recorded your payment. If you’ve already paid, please don’t pay "
            "again.</p>"
            "<p><strong>Early pricing ends December 31, 2026.</strong> Returning vendors who "
            "pay in full by then have priority for last year’s location. If you expand your "
            "booth or change its orientation, we may not be able to offer you the same spot "
            "you had last year.</p>"
            "<p><strong>Before you pay, please review both attached PDFs.</strong> "
            "The <strong>Vendor Guide</strong> shows how the spaces fit together. "
            "Use the <strong>Booth Pricing</strong> sheet to find the amount for the layout "
            "you want and the date you pay. Both are in English and Spanish.</p>"
            "<p>For example, if you requested 20 × 10, you can choose either orientation. "
            "These prices apply through December 31, 2026.</p>"
            "<ul><li><strong>20 ft wide × 10 ft deep ($950)</strong> gives you two spots "
            "side by side with 20 feet facing customers.</li>"
            "<li><strong>10 ft wide × 20 ft deep ($700)</strong> gives you one spot with "
            "10 feet facing customers and a rear extension.</li></ul>"
            "<p>Check the {map_link} to see which spots allow a rear extension.</p>"
            "<p><strong>PAYMENT INSTRUCTIONS</strong></p>"
            "<p><strong>Pay via Zelle</strong></p>"
            "<p>Send the amount for your layout to <strong>aztecadancers@gmail.com</strong>. "
            "You don’t need to reply to this email to choose your layout.</p>"
            "<p><strong>Be sure to include both items in your Zelle payment note.</strong></p>"
            "<ol><li><strong>Your business name exactly as it appears on your "
            "application.</strong></li>"
            "<li>The booth size you want, with the customer-facing width first and depth "
            "second.</li></ol>"
            "<p>Example payment note<br>"
            "<strong>Example Studio, 20 ft wide by 10 ft deep</strong></p>"
            "<p><strong>Please save your receipt.</strong></p>" + COMMUNITY_THANKS,
            fields=LETTER_FIELDS,
            attachments=[GUIDE, PRICING],
        ),
        Template(
            key="application_invitation",
            name="Invitation to apply",
            subject="Join us in San José | Mexica New Year {event_year} vendor application",
            body_html=SALUTATION
            + "<p>We’d love to welcome <strong>{vendor_name}</strong> back for the "
            "29th Annual Mexica New Year celebration, <strong>March 12–14, {event_year}</strong>, "
            "at Emma Prusch Park in San José.</p>"
            "<p>Returning vendors who pay in full by <strong>December 31, 2026</strong> "
            "get priority when we review requests for last year’s spot. After that, "
            "we’ll offer the remaining spots on a first-come, first-served basis.</p>"
            "<p><strong>{application_link}</strong></p>"
            "<p>If you’ve already applied, you don’t need to apply again.</p>",
            fields=(*LETTER_FIELDS, "application_link"),
            required=("application_link",),
            signature=Signature(logo=False, role=DEFAULT_SIGNATURE.role),
        ),
        Template(
            key="returning_spot",
            name="Returning vendor spot preference",
            subject="Mexica New Year {event_year} | Keep your 2026 {previous_spots}?",
            body_html=SALUTATION
            + "<p><strong>Your 2026 {previous_spots}</strong><br>{map_link}</p>"
            "<p>We’re using the same spot map for {event_year} as we did in 2026. "
            "Please reply with one of these two options.</p>"
            "<p><strong>KEEP MY LOCATION</strong><br>"
            "We’ll review your request and email you when we confirm your location. "
            "If we can’t accommodate your request, we’ll contact you directly.</p>"
            "<p><strong>CHOOSE DIFFERENT SPOT</strong><br>"
            "Once all returning vendors have decided and we’ve confirmed their placements, "
            "we’ll email you a private link and a step-by-step guide to choosing a new spot "
            "from the remaining spots that fit your booth.</p>"
            "<p>Thank you for your payment of <strong>{amount_paid}</strong> for "
            "<strong>{vendor_name}</strong>. We look forward to seeing you in San José!</p>"
            "<p>Please see the attached <strong>Vendor Guide</strong> for an overview of "
            "the process in English and Spanish.</p>",
            fields=(*LETTER_FIELDS, "amount_paid", "previous_spots"),
            required=("amount_paid", "previous_spots", "map_link"),
            attachments=[GUIDE],
        ),
        Template(
            key="approval",
            name="Application approval",
            subject="Welcome to Mexica New Year {event_year} | Vendor application accepted",
            body_html=SALUTATION
            + "<p>We’re happy to welcome <strong>{vendor_name}</strong> to Mexica New Year "
            "{event_year}! We’ve accepted your vendor application.</p>"
            "<p>Once we’ve confirmed your payment, we’ll email you a private link to choose "
            "your spot. You’ll receive a confirmation email with your spot number once you "
            "finish your reservation.</p>"
            "<p>If you have questions or need to update your vendor information, please "
            "reply to this email.</p>" + COMMUNITY_THANKS,
        ),
        Template(
            key="declined",
            name="Application denial",
            subject="Your vendor application for Mexica New Year {event_year}",
            body_html=SALUTATION + f"<p>{THANK_YOU} for taking the time to tell us about "
            "<strong>{vendor_name}</strong> and the work you do.</p>"
            "<p>We’re sorry we won’t be able to offer you a vendor space at Mexica New Year "
            "{event_year}. We know how much time goes into preparing for an event, and we "
            "appreciate your interest in celebrating with our community.</p>"
            "<p>We hope you’ll join us for the celebration. If you have questions about "
            "your application, please reply to this email.</p>",
        ),
        Template(
            key="individual",
            name="Individual vendor email",
            subject="Mexica New Year {event_year} | Vendor check-in",
            body_html=SALUTATION
            + "<p>We’re checking in about {vendor_name} and Mexica New Year {event_year}. "
            "Is there anything you’d like us to know as we prepare for the celebration?</p>"
            "<p>If your contact information has changed or you have a question for our "
            "vendor team, please reply here so we can follow up with you.</p>"
            f"<p>{THANK_YOU} for staying in touch.</p>",
        ),
        Template(
            key="payment",
            name="Payment confirmation",
            subject="Payment confirmed for Mexica New Year {event_year}",
            body_html=SALUTATION + "<p>Thank you! We’ve received the full vendor payment for "
            "<strong>{vendor_name}</strong> for Mexica New Year {event_year}.</p>"
            "<p>If you already received a spot selection link, please follow the instructions "
            "and deadline in that email. Otherwise, please wait for another email with your "
            "booth location or instructions to choose a spot.</p>"
            "<p>If you paid after December 31, 2026, please expect to choose from the available "
            "spots through the regular selection process. We can’t guarantee last year’s "
            "location.</p>"
            "<p>If you have any questions, please reply to this email.</p>",
        ),
        Template(
            key="selection",
            name="Spot selection invitation",
            subject="Choose your vendor spots for Mexica New Year",
            body_html=SALUTATION + "<p>It’s time to choose your vendor space for Mexica New Year! "
            "Please keep this link private. You’ll need access to this email account "
            "to verify your reservation.</p>"
            "<p>{selection_link}</p>"
            "<ol><li>Open your link and select <strong>Send verification code</strong>. "
            "Enter the six-digit code in the same tab.</li>"
            "<li>Check your vendor details before you start. Once you start, you’ll have "
            "up to 10 minutes to choose and confirm. If you’re choosing more than one spot, "
            "pick spots next to each other in the same row.</li>"
            "<li>Review your selection and confirm before the timer runs out. "
            "Your reservation is complete when you see your confirmation number.</li></ol>"
            "<p>If anything looks wrong, contact us at vendors@aztecadancers.com "
            "before you confirm.</p>"
            f"<p>{THANK_YOU} for being part of our celebration.</p>",
            fields=("contact_name", "selection_link"),
            required=("selection_link",),
        ),
        Template(
            key="verification",
            name="Spot verification code",
            subject="Your Mexica New Year vendor verification code",
            body_html="<p>Enter this code in the tab where you opened your "
            "Mexica New Year vendor link.</p><p>{verification_code}</p>"
            "<p>It expires in {expiry_minutes} minutes. If it expires, select "
            "<strong>Send another code</strong> on the verification page.</p>"
            "<p>Please keep this code private. If you didn’t request it, you can "
            "ignore this email.</p>",
            fields=("verification_code", "expiry_minutes"),
            required=("verification_code", "expiry_minutes"),
            signature=None,
        ),
        Template(
            key="receipt",
            name="Spot confirmation receipt",
            subject="Mexica New Year | Vendor reservation confirmed",
            body_html=SALUTATION
            + "<p>Your reservation for <strong>{event_name}</strong> is confirmed. "
            "Please keep this email for your records.</p>"
            "<p><strong>Confirmation #</strong> {confirmation_number}<br>"
            "<strong>Vendor name</strong> {vendor_name}<br>"
            "<strong>Spot numbers</strong> {spots}</p>"
            "<p>We’ll email you with any event updates. If anything looks incorrect, "
            "please reply with your confirmation number so we can help.</p>" + COMMUNITY_THANKS,
            fields=("contact_name", "event_name", "vendor_name", "spots", "confirmation_number"),
            required=("event_name", "spots", "confirmation_number"),
        ),
    )
}


def contact_label(name: str | None) -> str:
    contact = (name or "").strip()
    return contact if any(char.isalpha() for char in contact) else "there"


def read_template(session: Session, key: TemplateKey) -> Template:
    return template_content(key, session.get(VendorEmailTemplate, key))


def template_content(
    key: TemplateKey, row: VendorEmailTemplate | None, *, include_attachments: bool = True
) -> Template:
    if row is None:
        return DEFAULTS[key]
    return DEFAULTS[key].model_copy(
        update={
            "subject": row.subject,
            "body_html": row.body_html.replace("{greeting}", "Hello {contact_name},")
            if key == "selection"
            else row.body_html,
            "revision": row.revision,
            "attachments": parse_attachments(row.attachments) if include_attachments else [],
            "updated_at": row.updated_at.astimezone(UTC),
            "signature": Signature.model_validate(row.signature)
            if row.signature is not None
            else None,
        }
    )


def validate_edit(key: TemplateKey, edit: TemplateEdit) -> str:
    template = DEFAULTS[key]
    literal = edit.subject.replace("{event_year}", "")
    if key == "returning_spot":
        literal = literal.replace("{previous_spots}", "")
    if not edit.subject.isprintable() or "{" in literal or "}" in literal:
        raise ValueError("Use only supported subject fields")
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
    return body


def draft(template: Template, values: dict[str, str]) -> tuple[str, str]:
    subject = template.subject.replace("{event_year}", values.get("event_year", ""))
    html = TOKEN.sub(lambda match: escape(values[match[1]]), template.body_html)
    return subject, html


def render_booking_invitation(
    name: str | None, url: str, *, is_test: bool = False, template: Template = DEFAULTS["selection"]
) -> tuple[str, VendorBody]:
    values = {"contact_name": contact_label(name), "selection_link": url}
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
    return verification_message(text, html, template.signature)


def receipt_body(
    event_name: str,
    spots: str,
    template: Template = DEFAULTS["receipt"],
    *,
    confirmation_number: str,
    vendor_name: str,
    contact_name: str | None,
) -> VendorBody:
    _, html = draft(
        template,
        {
            "event_name": event_name,
            "spots": spots,
            "vendor_name": vendor_name,
            "confirmation_number": confirmation_number,
            "contact_name": contact_label(contact_name),
        },
    )
    return vendor_body(plain_text(html), html, template.signature)

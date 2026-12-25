"""Staff history uses the reviewed markup, without private links or file contents."""

from collections.abc import Iterable
from html import escape

from app.core.email_attachments import Attachment
from app.modules.mny.booking_email import DEFAULTS, contact_label, draft
from app.modules.mny.models import VendorApplication
from app.modules.mny.outreach_rendering import plain_text
from app.modules.mny.vendor_branding import CONTACT, DEFAULT_SIGNATURE, Signature, vendor_body


def sent_preview(html: str, signature: Signature | None, files: Iterable[Attachment] = ()) -> dict:
    return {
        "body_html": html,
        "signature": signature.model_dump() if signature else None,
        "attachment_names": [file.name for file in files],
    }


_PRESETS = (
    DEFAULT_SIGNATURE,
    Signature(**{key: CONTACT[key] for key in ("name", "role", "phone", "email", "website")}),
)


def legacy_preview(text: str, purpose: str | None, vendor: VendorApplication) -> dict:
    signature = None
    for preset in _PRESETS:
        suffix = vendor_body("", "", preset).text
        if text.endswith(suffix):
            text = text.removesuffix(suffix)
            signature = preset
            break

    # Restore formatting only when the complete historical message still matches.
    if purpose in ("spot_selection", "approval"):
        template = DEFAULTS["selection" if purpose == "spot_selection" else "approval"]
        _, html = draft(
            template,
            {
                "contact_name": contact_label(vendor.contact_name),
                "selection_link": "[Private selection link omitted]",
                "vendor_name": vendor.business_name or "Vendor",
                "event_year": str(vendor.event_year),
            },
        )
        if plain_text(html) == text:
            return sent_preview(html, signature)
    return sent_preview(
        "".join(f"<p>{escape(line) or '<br>'}</p>" for line in text.splitlines()), signature
    )

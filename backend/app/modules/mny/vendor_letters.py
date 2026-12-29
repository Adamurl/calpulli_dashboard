"""The 2027 letters use the same placement checks as the automatic segments."""

import hashlib
import json
import re
from collections import Counter
from dataclasses import dataclass
from html import escape
from typing import get_args
from uuid import UUID

from fastapi import HTTPException
from pydantic import BaseModel
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.modules.mny.booking_access_models import BookingInvitation
from app.modules.mny.booking_email import LetterKey, Template, contact_label
from app.modules.mny.booth_payment import paid_pair, recorded_cents
from app.modules.mny.categories import imported_category
from app.modules.mny.models import VendorApplication
from app.modules.mny.outreach import normalized_email
from app.modules.mny.outreach_rendering import TOKEN
from app.modules.mny.segments import (
    business_key,
    delivery_claims,
    invitation_candidates,
    letter_members,
    placement_review,
)
from app.modules.mny.stage import VendorStage

LETTERS = get_args(LetterKey)
APPLICATION = (
    "https://docs.google.com/forms/d/e/"
    "1FAIpQLSfMZNVW8MyMdqqMggFk1OZFKprxpzIj0EohiOcg4Rs7SZRiTQ/viewform"
)


@dataclass(frozen=True)
class LetterDetails:
    contact: str
    business: str
    numbers: tuple[str, ...] = ()
    paid_cents: int = 0


SAMPLE = LetterDetails("Marisol", "Example Studio", ("23", "24"), 95000)


def render_letter(template: Template, info: LetterDetails, origin: str) -> tuple[str, str]:
    returning = template.key == "returning_spot"
    spot_label = "spot" if len(info.numbers) == 1 else "spots"
    map_url = origin + "/vendor-map"
    if returning:
        map_url += "?spots=" + ",".join(info.numbers)
    links = {
        "map_link": (
            map_url,
            f"View your {spot_label} on the map" if returning else "View the spot map",
        ),
        "guide_link": (origin + "/vendor-guide-2027.pdf", "Open the bilingual vendor guide (PDF)"),
        "application_link": (APPLICATION, "Apply for a 2027 vendor booth"),
    }
    values = {
        "contact_name": contact_label(info.contact),
        "vendor_name": info.business.strip() or "your business",
        "event_year": "2027",
        "amount_paid": f"${info.paid_cents / 100:,.2f}",
        "previous_spots": spot_label + " " + ", ".join(f"#{n}" for n in info.numbers),
    }

    def substitute(match: re.Match[str]) -> str:
        if match[1] in links:
            url, title = links[match[1]]
            return f'<a href="{escape(url)}">{title}</a>'
        return escape(values[match[1]])

    subject = template.subject.replace("{event_year}", "2027").replace(
        "{previous_spots}", values["previous_spots"]
    )
    return subject, TOKEN.sub(substitute, template.body_html)


class RecipientPreview(BaseModel):
    id: UUID
    name: str
    email: str
    subject: str
    body_html: str


def digest(value: object) -> str:
    return hashlib.sha256(json.dumps(value, sort_keys=True, default=str).encode()).hexdigest()


def preview_recipient(
    template: Template, vendor: VendorApplication, details: LetterDetails, base: str
) -> RecipientPreview:
    subject, html = render_letter(template, details, base)
    return RecipientPreview(
        id=vendor.id,
        name=vendor.business_name or vendor.contact_name or normalized_email(vendor),
        email=normalized_email(vendor),
        subject=subject,
        body_html=html,
    )


def recipients(
    session: Session,
    key: LetterKey,
    segment_id: str | None = None,
    *,
    delivery_id: UUID | None = None,
) -> list[tuple[VendorApplication, LetterDetails]]:
    return [
        (vendor, details)
        for vendor, details in _eligible(session, key, segment_id, delivery_id=delivery_id)
        if not any(
            entry.get("status") in {"sending", "uncertain"}
            for entry in vendor.responses.get("individual_email_sends", {}).values()
        )
    ]


def _eligible(
    session: Session,
    key: LetterKey,
    segment_id: str | None = None,
    *,
    delivery_id: UUID | None = None,
) -> list[tuple[VendorApplication, LetterDetails]]:
    if key == "application_invitation":
        candidates = invitation_candidates(session, delivery_id=delivery_id)
        included = letter_members(session, "apply", segment_id, {v.id for v in candidates})
        return [
            (v, LetterDetails(v.contact_name or "", v.business_name or ""))
            for v in candidates
            if v.id in included
        ]
    records, labels, members = placement_review(session)
    records = [(v, s) for v, s in records if v.responses.get("test_fixture") is not True]
    names = Counter((v.event_year, business_key(v)) for v, _ in records if business_key(v))
    past = {
        normalized_email(v): v
        for v, stage in records
        if v.event_year == 2026 and stage == VendorStage.ACCEPTED
    }
    group = "unpaid" if key == "booth_reminder" else "paid"
    eligible = letter_members(
        session, group, segment_id, {m.id for m in members if m.group == group and not m.alerts}
    )
    eligible.difference_update(
        session.scalars(
            select(BookingInvitation.vendor_id).where(
                BookingInvitation.event_year == 2027,
                BookingInvitation.revoked_at.is_(None),
                BookingInvitation.expires_at > func.clock_timestamp(),
            )
        )
    )
    claimed_ids, claimed = delivery_claims(session, key, delivery_id)
    eligible.difference_update(claimed_ids)
    results = []
    for vendor, _ in records:
        if (
            vendor.id not in eligible
            or labels.get(vendor.id)
            or normalized_email(vendor) in claimed
        ):
            continue
        if any(
            entry.get("template_key") == key and entry.get("status") != "failed"
            for entry in vendor.responses.get("individual_email_sends", {}).values()
        ):
            continue
        contact = vendor.contact_name or ""
        business = vendor.business_name or ""
        if key == "booth_reminder":
            results.append((vendor, LetterDetails(contact, business)))
            continue
        name = business_key(vendor)
        previous = past.get(normalized_email(vendor))
        if (
            not previous
            or imported_category(previous.category)[0] in (None, "FOOD")
            or not name
            or names[2026, name] != 1
            or business_key(previous) != name
            or (vendor.responses.get("legacy_vendor") or {}).get("paid_before_deadline") is False
        ):
            continue
        numbers = labels.get(previous.id, [])
        if not 1 <= len(numbers) <= 3 or not all(
            re.fullmatch(r"[1-9][0-9]{0,2}", n) for n in numbers
        ):
            continue
        count, depth = (
            (2, 10) if paid_pair(vendor) else (vendor.authorized_spots, vendor.authorized_depth_ft)
        )
        if not depth or count != len(numbers):
            continue
        results.append(
            (
                vendor,
                LetterDetails(
                    contact,
                    business,
                    tuple(sorted(numbers, key=int)),
                    recorded_cents(vendor) or 0,
                ),
            )
        )
    return results


def recipient_letter(
    session: Session,
    template: Template,
    vendor: VendorApplication,
    origin: str,
    segment_id: str | None = None,
) -> tuple[str, str]:
    for record, info in recipients(session, template.key, segment_id):
        if record.id == vendor.id:
            return render_letter(template, info, origin)
    raise HTTPException(409, "Review the application, payment, previous spots and delivery history")

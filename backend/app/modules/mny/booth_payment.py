"""Use the recorded invoice, never today's rates or an authorization, as payment proof."""

from typing import Literal

from app.modules.mny.categories import imported_category
from app.modules.mny.legacy import LegacyVendorFacts
from app.modules.mny.models import VendorApplication

PaymentStatus = Literal["paid", "partial", "unpaid", "review"]


def recorded_cents(vendor: VendorApplication) -> int | None:
    staff = vendor.responses.get("staff_details", {})
    if not isinstance(staff, dict):
        return None
    paid = staff.get("payment_paid_cents")
    if paid is not None:
        return paid if type(paid) is int and 0 <= paid <= 2147483647 else None
    legacy = vendor.responses.get("legacy_vendor") or {}
    if not isinstance(legacy, dict):
        return None
    amount = LegacyVendorFacts.from_snapshot(legacy, None).amount_paid
    if amount is None or not 0 <= amount <= 21474836 or int(amount * 100) != amount * 100:
        return None
    return int(amount * 100)


def payment_status(vendor: VendorApplication) -> PaymentStatus:
    paid = recorded_cents(vendor)
    if paid is None:
        return "review"
    staff = vendor.responses.get("staff_details") or {}
    subtotal = staff.get("payment_subtotal_cents")
    discount = staff.get("payment_discount_cents")
    if discount is None:
        discount = 0
    if subtotal is None and not paid and type(discount) is int and not discount:
        return "unpaid"
    if (
        type(subtotal) is not int
        or type(discount) is not int
        or not 0 <= discount <= subtotal <= 2147483647
    ):
        return "review"
    total = subtotal - discount
    if not paid and total:
        return "unpaid"
    if paid > total:
        return "review"
    return "paid" if paid == total else "partial"


def paid_pair(vendor: VendorApplication) -> bool:
    return (
        vendor.event_year == 2027
        and imported_category(vendor.category)[0] != "FOOD"
        and payment_status(vendor) == "paid"
        and recorded_cents(vendor) == 95000
    )

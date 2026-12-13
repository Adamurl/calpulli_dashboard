from enum import StrEnum

from sqlalchemy import and_, case, cast, func, or_, select
from sqlalchemy.dialects.postgresql import JSONPATH

from app.modules.mny.models import VendorApplication
from app.modules.mny.spot_inventory import VendorSpot


class VendorStage(StrEnum):
    APPLIED = "applied"
    HOLD = "hold"
    ACCEPTED = "accepted"
    DECLINED = "declined"
    UNKNOWN = "unknown"


def historical_spot_assumption():
    application = VendorApplication
    linked = (
        select(VendorSpot.vendor_id)
        .where(
            VendorSpot.event_year == application.event_year, VendorSpot.vendor_id == application.id
        )
        .exists()
    )
    labels = func.jsonb_path_exists(
        application.responses["legacy_vendor"]["spot_numbers"],
        cast(
            '$[*] ? (@.type() == "number" || '
            '(@.type() == "string" && @ like_regex "[^[:space:]]"))',
            JSONPATH,
        ),
    )
    snapshot_links = func.jsonb_path_exists(
        application.responses["linked_spots"], cast("$[*] ? (@.spot.label != null)", JSONPATH)
    )
    return and_(application.event_year == 2026, or_(linked, labels, snapshot_links))


def vendor_stage():
    application = VendorApplication
    legacy = application.responses["legacy_vendor"]
    return case(
        (
            and_(
                historical_spot_assumption(),
                application.responses["decision"]["created_at"].astext.is_(None),
            ),
            VendorStage.ACCEPTED.value,
        ),
        (
            application.responses["decision"]["status"].astext == "hold",
            VendorStage.HOLD.value,
        ),
        (
            application.responses["decision"]["status"].astext == "applied",
            VendorStage.APPLIED.value,
        ),
        (
            application.responses["decision"]["status"].astext == "declined",
            VendorStage.DECLINED.value,
        ),
        (
            or_(
                application.responses["decision"]["status"].astext == "accepted",
                legacy["acceptance_email_sent"].astext == "true",
                func.nullif(func.btrim(legacy["acceptance_email_sent_at"].astext), "").is_not(None),
            ),
            VendorStage.ACCEPTED.value,
        ),
        (application.source == "form_csv", VendorStage.APPLIED.value),
        else_=VendorStage.UNKNOWN.value,
    )

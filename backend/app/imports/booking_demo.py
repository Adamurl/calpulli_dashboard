"""Prepare a local, isolated checkout rehearsal without sending mail."""

from sqlalchemy import select
from sqlalchemy.engine import make_url
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.core.email_address import valid_recipient
from app.db.session import build_engine
from app.modules.mny.models import VendorApplication
from app.modules.mny.spot_inventory import Spot


def prepare(session: Session, email: str) -> None:
    vendor = session.scalar(
        select(VendorApplication).where(
            VendorApplication.event_year == 9999,
            VendorApplication.source == "form_csv",
            VendorApplication.source_key == "booking-demo",
        )
    )
    if vendor is None:
        session.add(
            VendorApplication(
                event_year=9999,
                source="form_csv",
                source_key="booking-demo",
                business_name="Checkout rehearsal",
                email=email,
                responses={
                    "test_fixture": True,
                    "decision": {"status": "accepted"},
                    "individual_email_sends": {"demo": {"purpose": "approval", "status": "sent"}},
                    "staff_details": {"payment_paid_cents": 100, "payment_subtotal_cents": 100},
                },
            )
        )
    elif vendor.email != email or vendor.responses.get("test_fixture") is not True:
        raise SystemExit("Existing test vendor does not match. No changes made.")
    if session.scalar(select(Spot.id).where(Spot.event_year == 9999).limit(1)) is None:
        session.add_all(
            Spot(event_year=9999, id=f"TEST:{n}", label=str(n), status="free") for n in range(1, 25)
        )


def main() -> None:
    settings = Settings()
    url = make_url(settings.database_url.get_secret_value())
    if (
        settings.app_env == "production"
        or not settings.email_test_mode
        or url.host not in {"localhost", "127.0.0.1", "::1"}
        or url.query
        or not (url.database or "").endswith("_test")
    ):
        raise SystemExit("Requires a local _test database and email test mode.")
    email = (settings.resend_booking_test_recipient or "").strip().casefold()
    if not valid_recipient(email):
        raise SystemExit("Configure RESEND_BOOKING_TEST_RECIPIENT for this rehearsal.")
    engine = build_engine(settings)
    try:
        with Session(engine) as session, session.begin():
            prepare(session, email)
    except SQLAlchemyError:
        raise SystemExit("Setup failed. Check local database access and migrations.") from None
    finally:
        engine.dispose()
    print("Open Checkout rehearsal in Test workspace. No email was sent.")


if __name__ == "__main__":
    main()

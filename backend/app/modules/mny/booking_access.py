"""Invitation and email verification for vendor booking."""

import base64
import hashlib
import hmac
import secrets
from datetime import UTC, datetime, timedelta
from typing import Literal
from urllib.parse import urlsplit
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import delete, func, select

from app.core.email_address import valid_recipient
from app.core.errors import error_response
from app.core.security import require_staff_access
from app.integrations.gmail import OutgoingEmail, ProviderError
from app.integrations.resend import ResendVerificationProvider
from app.modules.mny.booking import (
    BookingError,
    assigned_count,
    require_footprint,
    revoke_invitations,
    uses_footprint,
)
from app.modules.mny.booking_access_models import BookingInvitation
from app.modules.mny.booking_email import (
    CODE_MINUTES,
    Template,
    TemplateEdit,
    attachment_summary,
    contact_label,
    draft,
    read_template,
    receipt_body,
    render_booking_invitation,
    validate_edit,
    verification_body,
)
from app.modules.mny.booth_payment import paid_pair, payment_status
from app.modules.mny.models import VendorApplication
from app.modules.mny.public_map import map_geometry
from app.modules.mny.sent_email import sent_preview
from app.modules.mny.stage import VendorStage, vendor_stage
from app.modules.mny.vendor_branding import VendorBody
from app.modules.mny.vendor_events import add_vendor_event

router = APIRouter(prefix="/mny/booking", tags=["vendor booking"])


class Input(BaseModel):
    model_config = ConfigDict(extra="forbid")


class CodeRequest(Input):
    token: str = Field(min_length=20, max_length=200)


class CodeVerify(CodeRequest):
    code: str = Field(min_length=6, max_length=6, pattern=r"^[0-9]{6}$")


class InviteRequest(Input):
    wave_confirmed: bool = Field(default=False, strict=True)
    expected_depth_ft: Literal[10, 20] | None = None
    expected_quantity: int | None = None
    request_id: UUID
    edit: TemplateEdit | None = None
    template_revision: int | None = Field(default=None, ge=0)


def digest(value: str) -> str:
    return hashlib.sha256(value.encode()).hexdigest()


def confirmation_number(year: int, vendor_id: UUID, spot_ids: list[str]) -> str:
    """Stable display reference for a reservation, independent of selection order."""
    identity = f"{year}:{vendor_id}:{sorted(spot_ids)!r}"
    return base64.b32encode(hashlib.sha256(identity.encode()).digest()[:5]).decode()


def secret(request: Request) -> bytes:
    value = request.app.state.settings.booking_code_secret
    if value is None:
        raise HTTPException(503, "Booking unavailable")
    return value.get_secret_value().encode()


def origin(request: Request) -> str:
    value = request.app.state.settings.booking_public_origin or ""
    parsed = urlsplit(value)
    valid_scheme = parsed.scheme == "https" or (
        request.app.state.settings.app_env != "production"
        and parsed.scheme == "http"
        and parsed.hostname in {"localhost", "127.0.0.1"}
    )
    if (
        not valid_scheme
        or not parsed.hostname
        or parsed.username
        or parsed.password
        or parsed.path not in {"", "/"}
        or parsed.query
        or parsed.fragment
    ):
        raise HTTPException(503, "Booking unavailable")
    return value.rstrip("/")


def code_digest(request: Request, invitation_id: UUID, code: str) -> str:
    return hmac.new(secret(request), f"{invitation_id}:{code}".encode(), hashlib.sha256).hexdigest()


def booking_gmail(request: Request):
    settings = request.app.state.settings
    provider = request.app.state.gmail_provider
    if (settings.gmail_sender_email or "").casefold() != "vendors@aztecadancers.com" or getattr(
        provider, "provider_name", None
    ) != "gmail":
        raise HTTPException(503, "Vendor Gmail unavailable")
    return provider


def ready_code_provider(request: Request):
    settings = request.app.state.settings
    key, sender = settings.resend_api_key, settings.resend_verification_sender
    if (
        key is None
        or not sender
        or not valid_recipient(sender)
        or (
            settings.email_test_mode
            and (
                not settings.resend_booking_test_recipient
                or not valid_recipient(settings.resend_booking_test_recipient)
            )
        )
    ):
        raise HTTPException(503, "Booking email unavailable")
    return ResendVerificationProvider(key.get_secret_value(), sender)


def authorize_booking_delivery(request: Request, event_year: int, email: str) -> bool:
    settings = request.app.state.settings
    if event_year != 9999:
        if settings.email_test_mode:
            raise HTTPException(403, "Booking test delivery unavailable")
        return False
    recipient = settings.resend_booking_test_recipient
    if (
        not recipient
        or not valid_recipient(recipient)
        or email.strip().casefold() != recipient.strip().casefold()
    ):
        raise HTTPException(403, "Booking test delivery unavailable")
    return True


def check_gmail_recipient(request: Request, email: str) -> None:
    settings = request.app.state.settings
    if (
        settings.email_test_mode
        and not settings.email_allow_custom_test_recipients
        and (settings.email_test_recipient or "").strip().casefold() != email.casefold()
    ):
        raise HTTPException(403, "Booking test delivery unavailable")


def send(
    provider,
    email: str,
    name: str,
    subject: str,
    body: VendorBody,
    message_id: str,
    template: Template,
) -> tuple[str, str | None]:
    try:
        provider.send_email(
            OutgoingEmail(
                recipient_email=email,
                recipient_name=name,
                subject=subject,
                body_text=body.text,
                body_html=body.html,
                inline_logo=body.logo,
                attachments=tuple(template.attachments),
                message_id=message_id,
            )
        )
        return "sent", None
    except ProviderError as exc:
        return ("uncertain" if exc.delivery_unknown else "failed"), exc.code
    except Exception:
        return "uncertain", None


def _access(session, column, value: str, *, lock: bool = False, verified: bool = False):
    invitation = session.scalar(select(BookingInvitation).where(column == digest(value)))
    if invitation is None:
        raise HTTPException(401, "Invalid or expired access")
    vendor_query = select(VendorApplication).where(
        VendorApplication.id == invitation.vendor_id,
        VendorApplication.event_year == invitation.event_year,
    )
    if lock:
        vendor_query = vendor_query.with_for_update()
    vendor = session.scalar(vendor_query)
    if lock:
        invitation = session.scalar(
            select(BookingInvitation)
            .where(BookingInvitation.id == invitation.id)
            .with_for_update()
            .execution_options(populate_existing=True)
        )
    now = session.scalar(select(func.clock_timestamp()))
    if (
        invitation is None
        or getattr(invitation, column.key) != digest(value)
        or invitation.revoked_at is not None
        or (
            verified
            and invitation.selection_expires_at is not None
            and invitation.selection_expires_at <= now
        )
        or invitation.expires_at <= now
        or vendor is None
        or (vendor.email or "").strip().casefold() != invitation.email
        or (
            verified
            and (invitation.session_expires_at is None or invitation.session_expires_at <= now)
        )
    ):
        raise HTTPException(401, "Invalid or expired access")

    stage = session.scalar(select(vendor_stage()).where(VendorApplication.id == vendor.id))
    try:
        require_footprint(vendor, vendor.authorized_spots, vendor.authorized_depth_ft)
    except BookingError:
        raise HTTPException(403, "Access unavailable") from None
    if vendor.authorized_spots <= 0 or stage != VendorStage.ACCEPTED:
        raise HTTPException(403, "Access unavailable")
    if (
        not verified
        and assigned_count(session, vendor.event_year, vendor.id) >= vendor.authorized_spots
    ):
        raise HTTPException(401, "Invalid or expired access")
    return invitation, vendor


def current(session, token: str, *, lock: bool = False):
    return _access(session, BookingInvitation.token_hash, token, lock=lock)


def session_vendor(session, request: Request, *, lock: bool = False):
    authorization = request.headers.get("authorization", "")
    if not authorization.startswith("Bearer ") or len(authorization) > 220:
        raise HTTPException(401, "Invalid or expired access")
    return _access(
        session, BookingInvitation.session_hash, authorization[7:], lock=lock, verified=True
    )


@router.post("/invitation")
def invitation_details(payload: CodeRequest, request: Request, response: Response):
    response.headers["Cache-Control"] = "no-store"
    with request.app.state.session_factory() as session:
        invitation, _ = current(session, payload.token)
        local, domain = invitation.email.rsplit("@", 1)
        return {"masked_email": f"{local[:1]}***@{domain}"}


@router.post("/code")
def request_code(payload: CodeRequest, request: Request, response: Response):
    response.headers["Cache-Control"] = "no-store"
    provider = ready_code_provider(request)
    secret(request)
    with request.app.state.session_factory.begin() as session:
        invitation, vendor = current(session, payload.token, lock=True)
        now = session.scalar(select(func.clock_timestamp()))
        is_test = authorize_booking_delivery(request, invitation.event_year, invitation.email)
        if invitation.code_sends >= 10 or invitation.code_attempts >= 10:
            raise HTTPException(429, "Access exhausted; request a new link")
        if invitation.last_code_at and invitation.last_code_at > now - timedelta(seconds=60):
            raise HTTPException(429, "Please wait before requesting another code")
        code = f"{secrets.randbelow(1_000_000):06d}"
        invitation.code_hash = code_digest(request, invitation.id, code)
        invitation.code_expires_at = now + timedelta(minutes=CODE_MINUTES)
        template = read_template(session, "verification")
        invitation.last_code_at = now
        invitation.code_sends += 1
        email, name = invitation.email, vendor.contact_name or ""
    status, _ = send(
        provider,
        email,
        name,
        ("[TEST] " if is_test else "") + template.subject,
        verification_body(code, is_test, template),
        f"<{uuid4().hex}@calpulli.invalid>",
        template,
    )
    if status != "sent":
        raise HTTPException(503, "Email delivery unavailable")
    return {"status": "sent"}


@router.post("/verify")
def verify_code(payload: CodeVerify, request: Request, response: Response):
    response.headers["Cache-Control"] = "no-store"
    accepted = False
    token = secrets.token_urlsafe(32)
    with request.app.state.session_factory.begin() as session:
        invitation, _ = current(session, payload.token, lock=True)
        now = session.scalar(select(func.clock_timestamp()))
        if invitation.code_attempts >= 10:
            raise HTTPException(429, "Access exhausted; request a new link")
        invitation.code_attempts += 1
        if (
            invitation.code_hash
            and invitation.code_expires_at
            and invitation.code_expires_at > now
            and hmac.compare_digest(
                invitation.code_hash, code_digest(request, invitation.id, payload.code)
            )
        ):
            invitation.code_hash = None
            invitation.code_expires_at = None
            invitation.session_hash = digest(token)
            invitation.session_expires_at = min(now + timedelta(minutes=20), invitation.expires_at)
            invitation.selection_expires_at = None
            from app.modules.mny.booking_models import BookingAllocation

            session.execute(
                delete(BookingAllocation).where(
                    BookingAllocation.event_year == invitation.event_year,
                    BookingAllocation.vendor_id == invitation.vendor_id,
                    BookingAllocation.state == "held",
                )
            )
            accepted = True
    if not accepted:
        raise HTTPException(401, "Invalid or expired code")
    return {"session_token": token}


class EntitlementInput(Input):
    assign_labels: list[str] | None = Field(default=None, min_length=1, max_length=3)
    depth_ft: Literal[10, 20] | None = None
    quantity: int = Field(ge=0, le=100)
    paid: bool


class SpotsInput(Input):
    spot_ids: list[str] = Field(min_length=1, max_length=100)


def staff_state(session, event_year: int, vendor_id: UUID):
    vendor = session.scalar(
        select(VendorApplication).where(
            VendorApplication.id == vendor_id, VendorApplication.event_year == event_year
        )
    )
    if vendor is None:
        raise HTTPException(404)
    assigned = assigned_count(session, event_year, vendor_id)
    quantity = vendor.authorized_spots
    template = read_template(session, "selection")
    subject, html = draft(
        template,
        {
            "contact_name": contact_label(vendor.contact_name),
            "selection_link": "{selection_link}",
        },
    )
    return {
        "quantity": quantity,
        "depth_ft": vendor.authorized_depth_ft,
        "footprint_required": uses_footprint(vendor),
        "payment_verified": payment_status(vendor) == "paid",
        "paid_pair": paid_pair(vendor),
        "paid": quantity > 0,
        "assigned_count": assigned,
        "preview": {
            "subject": subject,
            "body_html": html.replace("{selection_link}", "[Private selection link]"),
            "editable_body_html": html,
            "signature": template.signature,
            "revision": template.revision,
            "attachments": template.attachments,
            **attachment_summary(template),
        },
    }


@router.get("/staff/{vendor_id}", dependencies=[Depends(require_staff_access)])
def get_staff(vendor_id: UUID, event_year: int, request: Request):
    with request.app.state.session_factory() as session:
        return staff_state(session, event_year, vendor_id)


def assign_labels(session, year: int, vendor_id: UUID, labels: list[str]):
    from app.modules.mny.booking import confirm_spots, hold_spots
    from app.modules.mny.spot_inventory import Spot

    vendor = session.get(VendorApplication, vendor_id)
    if not uses_footprint(vendor) or len(labels) != vendor.authorized_spots:
        raise BookingError("full_frontage_required")
    stage = session.scalar(select(vendor_stage()).where(VendorApplication.id == vendor_id))
    if stage != VendorStage.ACCEPTED:
        raise BookingError("acceptance_required")
    spots = session.scalars(
        select(Spot)
        .where(Spot.event_year == year, Spot.label.in_(labels))
        .order_by(Spot.id)
        .with_for_update()
    ).all()
    if len(spots) != len(labels) or {s.label for s in spots} != set(labels):
        raise BookingError("invalid_spots")
    ids = [s.id for s in spots]
    hold_spots(session, year, vendor_id, ids)
    confirm_spots(session, year, vendor_id, ids)
    revoke_invitations(session, year, vendor_id)


@router.put("/staff/{vendor_id}", dependencies=[Depends(require_staff_access)])
def put_staff(vendor_id: UUID, event_year: int, payload: EntitlementInput, request: Request):
    from app.modules.mny.booking import set_entitlement

    if payload.paid != (payload.quantity > 0):
        raise HTTPException(422, "Paid status and quantity disagree")
    try:
        with request.app.state.session_factory.begin() as session:
            if not payload.paid:
                vendor = session.scalar(
                    select(VendorApplication)
                    .where(
                        VendorApplication.id == vendor_id,
                        VendorApplication.event_year == event_year,
                    )
                    .with_for_update()
                )
                if vendor is None:
                    raise HTTPException(404)
                revoke_invitations(session, event_year, vendor_id)
            set_entitlement(
                session,
                event_year,
                vendor_id,
                payload.quantity,
                request.state.user_id,
                depth_ft=payload.depth_ft,
            )
            if payload.assign_labels is not None:
                assign_labels(session, event_year, vendor_id, payload.assign_labels)
            return staff_state(session, event_year, vendor_id)
    except BookingError as exc:
        raise HTTPException(404 if exc.code == "vendor_not_found" else 409, exc.code) from None


@router.post("/staff/{vendor_id}/invite", dependencies=[Depends(require_staff_access)])
def invite(vendor_id: UUID, event_year: int, payload: InviteRequest, request: Request):
    try:
        base = origin(request)
        secret(request)
        provider = booking_gmail(request)
    except HTTPException as exc:
        if exc.status_code != 503:
            raise
        return error_response(
            503,
            "booking_not_configured",
            "Booking email is not configured. No invitation was sent.",
            request.state.request_id,
        )

    token = secrets.token_urlsafe(32)
    now = datetime.now(UTC)
    with request.app.state.session_factory.begin() as session:
        vendor = session.scalar(
            select(VendorApplication)
            .where(VendorApplication.id == vendor_id, VendorApplication.event_year == event_year)
            .with_for_update()
        )
        if vendor is None:
            raise HTTPException(404)
        prior = session.get(BookingInvitation, payload.request_id)
        if prior:
            if prior.vendor_id != vendor_id or prior.event_year != event_year:
                raise HTTPException(409, "Request already used")
            return {
                "status": "uncertain"
                if prior.delivery_status == "sending"
                else prior.delivery_status
            }
        template = read_template(session, "selection")
        if (
            payload.template_revision is not None or template.attachments or payload.edit
        ) and payload.template_revision != template.revision:
            raise HTTPException(409, "Selection email changed. Reopen the preview before sending.")
        if payload.edit is not None:
            try:
                body_html = validate_edit("selection", payload.edit)
            except ValueError as error:
                raise HTTPException(422, str(error)) from None
            template = template.model_copy(
                update={
                    "subject": payload.edit.subject,
                    "body_html": body_html,
                    "signature": payload.edit.signature,
                    "attachments": payload.edit.attachments,
                }
            )
        stage = session.scalar(select(vendor_stage()).where(VendorApplication.id == vendor_id))
        if stage != VendorStage.ACCEPTED:
            raise HTTPException(409, "Application must be accepted before sending selection access")
        try:
            require_footprint(vendor, vendor.authorized_spots, vendor.authorized_depth_ft)
        except BookingError as exc:
            raise HTTPException(409, exc.code) from None
        if uses_footprint(vendor) and not payload.wave_confirmed:
            raise HTTPException(409, "Confirm returning requests and the selection wave")
        if uses_footprint(vendor) and (payload.expected_quantity, payload.expected_depth_ft) != (
            vendor.authorized_spots,
            vendor.authorized_depth_ft,
        ):
            raise HTTPException(409, "Booth configuration changed. Reopen the preview.")
        pending = session.scalar(
            select(BookingInvitation.id).where(
                BookingInvitation.event_year == event_year,
                BookingInvitation.vendor_id == vendor_id,
                BookingInvitation.delivery_status.in_(["sending", "uncertain"]),
            )
        )
        if pending:
            raise HTTPException(409, "Previous delivery requires review")
        email = (vendor.email or "").strip().casefold()
        if vendor.authorized_spots <= 0 or not valid_recipient(email):
            raise HTTPException(409, "Vendor is not eligible")
        is_test = authorize_booking_delivery(request, event_year, email)
        check_gmail_recipient(request, email)
        if assigned_count(session, event_year, vendor_id) >= vendor.authorized_spots:
            raise HTTPException(409, "All authorized spots are already assigned")
        revoke_invitations(session, event_year, vendor_id)
        invitation = BookingInvitation(
            id=payload.request_id,
            event_year=event_year,
            vendor_id=vendor_id,
            email=email,
            token_hash=digest(token),
            expires_at=now + timedelta(days=30),
            delivery_status="sending",
            code_sends=0,
            code_attempts=0,
        )
        session.add(invitation)
        add_vendor_event(
            session, vendor, "booking_invitation_issued", actor_id=request.state.user_id
        )
        if vendor.authorized_depth_ft:
            template = template.model_copy(
                update={
                    "body_html": template.body_html
                    + (
                        f"<p>Your paid booth has {vendor.authorized_spots * 10} feet of frontage "
                        f"facing the public aisle and is {vendor.authorized_depth_ft} feet deep. "
                        f"Choose {vendor.authorized_spots} numbered "
                        + ("spot." if vendor.authorized_spots == 1 else "spots side by side.")
                        + "</p>"
                    )
                }
            )
        name = vendor.contact_name or ""
    url = f"{base}/vendor-spots#{token}"
    subject, body = render_booking_invitation(name, url, is_test=is_test, template=template)
    _, preview_html = draft(
        template,
        {
            "contact_name": contact_label(name),
            "selection_link": "[Private selection link omitted]",
        },
    )
    if is_test:
        preview_html = "<p>This is a test invitation.</p>" + preview_html
    status, reason = send(
        provider,
        email,
        name,
        subject,
        body,
        f"<{payload.request_id.hex}@calpulli.invalid>",
        template,
    )
    try:
        with request.app.state.session_factory.begin() as session:
            invitation = session.get(BookingInvitation, payload.request_id)
            if invitation is None:
                return {"status": "uncertain"}
            invitation.delivery_status = status
            vendor = session.get(VendorApplication, vendor_id)
            if vendor is not None:
                add_vendor_event(
                    session,
                    vendor,
                    {
                        "sent": "email_sent",
                        "failed": "email_failed",
                        "uncertain": "email_uncertain",
                    }[status],
                    actor_id=request.state.user_id,
                    details={
                        "purpose": "spot_selection",
                        "request_id": str(payload.request_id),
                        **(
                            {
                                "subject": subject,
                                "preview": sent_preview(
                                    preview_html, template.signature, template.attachments
                                ),
                                "body_text": body.text.replace(
                                    url, "[Private selection link omitted]"
                                ),
                                "recipient": email,
                            }
                            if status == "sent"
                            else {}
                        ),
                    },
                    dedupe_key=f"booking-email:{payload.request_id}",
                )
    except Exception:
        return {"status": "uncertain"}
    if status == "failed" and reason in (
        "gmail_permission_denied",
        "gmail_rate_limited",
        "gmail_unavailable",
        "email_configuration",
    ):
        return {"status": status, "error_code": reason}
    return {"status": status}


@router.post("/staff/{vendor_id}/revoke", dependencies=[Depends(require_staff_access)])
def revoke(vendor_id: UUID, event_year: int, request: Request):
    with request.app.state.session_factory.begin() as session:
        vendor = session.scalar(
            select(VendorApplication)
            .where(VendorApplication.id == vendor_id, VendorApplication.event_year == event_year)
            .with_for_update()
        )
        if vendor is None:
            raise HTTPException(404)
        if revoke_invitations(session, event_year, vendor_id):
            add_vendor_event(
                session, vendor, "booking_invitation_revoked", actor_id=request.state.user_id
            )
    return {"status": "revoked"}


@router.post("/start")
def start_selection(request: Request, response: Response):
    response.headers["Cache-Control"] = "no-store"
    with request.app.state.session_factory.begin() as session:
        invitation, _ = session_vendor(session, request, lock=True)
        now = session.scalar(select(func.clock_timestamp()))
        if invitation.selection_expires_at is None:
            invitation.selection_expires_at = min(
                now + timedelta(minutes=10), invitation.expires_at
            )
            invitation.session_expires_at = invitation.selection_expires_at
        return {
            "selection_expires_at": invitation.selection_expires_at.astimezone(UTC),
            "server_now": now,
        }


def selection_deadline(invitation):
    if invitation.selection_expires_at is None:
        raise HTTPException(409, "Selection unavailable")
    return invitation.selection_expires_at


@router.get("/spots")
def list_spots(request: Request, response: Response):
    from app.modules.mny.booking import availability, spot_neighbors

    response.headers["Cache-Control"] = "no-store"
    try:
        with request.app.state.session_factory.begin() as session:
            invitation, vendor = session_vendor(session, request, lock=True)
            rows = availability(session, invitation.event_year, vendor.id)
            reserved = [row["id"] for row in rows if row["state"] == "your_reservation"]
            neighbors = spot_neighbors(session, invitation.event_year)
            bounds, positions = map_geometry(session, invitation.event_year)
            status = {
                "your_hold": "mine_held",
                "your_reservation": "mine_reserved",
                "held": "held",
                "available": "available",
                "unavailable": "unavailable",
            }
            return {
                "selection_expires_at": invitation.selection_expires_at.astimezone(UTC)
                if invitation.selection_expires_at
                else None,
                "server_now": session.scalar(select(func.clock_timestamp())),
                "bounds": bounds,
                "authorized_depth_ft": vendor.authorized_depth_ft,
                "session_expires_at": invitation.session_expires_at,
                "vendor_name": vendor.business_name or "Vendor",
                "event_year": invitation.event_year,
                "authorized_count": vendor.authorized_spots,
                "confirmation_number": confirmation_number(
                    invitation.event_year, vendor.id, reserved
                )
                if reserved
                else None,
                "spots": [
                    {
                        "id": row["id"],
                        "label": row["label"],
                        "rear_extension_allowed": row["rear_extension_allowed"],
                        "next_spot_id": neighbors.get(row["id"]),
                        "position": positions.get(row["id"]),
                        "status": status[row["state"]],
                        "hold_expires_at": row["expires_at"],
                    }
                    for row in rows
                    if not uses_footprint(vendor)
                    or (row["label"] or "").isascii()
                    and (row["label"] or "").isdigit()
                ],
            }
    except BookingError:
        raise HTTPException(403, "Access unavailable") from None


@router.post("/hold")
def hold(payload: SpotsInput, request: Request, response: Response):
    from app.modules.mny.booking import hold_spots

    response.headers["Cache-Control"] = "no-store"
    try:
        with request.app.state.session_factory.begin() as session:
            invitation, vendor = session_vendor(session, request, lock=True)
            expires = hold_spots(
                session,
                invitation.event_year,
                vendor.id,
                payload.spot_ids,
                deadline=selection_deadline(invitation),
            )
            return {"hold_expires_at": expires}
    except BookingError:
        raise HTTPException(409, "Unable to hold selected spots") from None


@router.post("/confirm")
def confirm(payload: SpotsInput, request: Request, response: Response):
    from app.modules.mny.booking import confirm_spots
    from app.modules.mny.outreach_job_models import VendorEvent
    from app.modules.mny.spot_inventory import Spot, VendorSpot

    response.headers["Cache-Control"] = "no-store"
    try:
        with request.app.state.session_factory.begin() as session:
            invitation, vendor = session_vendor(session, request, lock=True)
            confirm_spots(
                session,
                invitation.event_year,
                vendor.id,
                payload.spot_ids,
                deadline=selection_deadline(invitation),
            )
            # Consume the emailed token while preserving the short session for receipt retries.
            invitation.token_hash = digest(secrets.token_urlsafe(32))
            year, vendor_id, email = invitation.event_year, vendor.id, invitation.email
            rows = session.execute(
                select(Spot.id, Spot.label)
                .join(
                    VendorSpot,
                    (VendorSpot.event_year == Spot.event_year) & (VendorSpot.spot_id == Spot.id),
                )
                .where(VendorSpot.event_year == year, VendorSpot.vendor_id == vendor_id)
                .order_by(Spot.id)
            ).all()
            spot_ids = [row.id for row in rows]
            number = confirmation_number(year, vendor_id, spot_ids)
            fingerprint = digest(repr(spot_ids))
            key = f"booking-receipt:{year}:{vendor_id}:{fingerprint}"
            existing = session.scalar(select(VendorEvent).where(VendorEvent.dedupe_key == key))
            if existing:
                return {
                    "status": "confirmed",
                    "email_status": existing.kind.removeprefix("email_"),
                    "confirmation_number": number,
                }
            event = add_vendor_event(
                session,
                vendor,
                "email_uncertain",
                actor_kind="worker",
                details={"purpose": "spot_confirmation"},
                dedupe_key=key,
            )
            event_id = event.id
            spots = ", ".join(row.label or row.id for row in rows)
            template = read_template(session, "receipt")
            vendor_name = vendor.business_name or "Vendor"
            contact_name = vendor.contact_name
        status = "failed"
        try:
            is_test = authorize_booking_delivery(request, year, email)
            check_gmail_recipient(request, email)
            provider = booking_gmail(request)
        except HTTPException:
            pass
        else:
            subject = ("[TEST] " if is_test else "") + template.subject
            event_name = "the test workspace" if is_test else f"Mexica New Year {year}"
            body = receipt_body(
                event_name,
                spots,
                template,
                confirmation_number=number,
                vendor_name=vendor_name,
                contact_name=contact_name,
            )
            status, _ = send(
                provider,
                email,
                "",
                subject,
                body,
                f"<{event_id.hex}@calpulli.invalid>",
                template,
            )
        with request.app.state.session_factory.begin() as session:
            event = session.get(VendorEvent, event_id)
            if event is not None:
                event.kind = f"email_{status}"
                if status == "sent":
                    event.details = {
                        **event.details,
                        "recipient": email,
                        "subject": subject,
                        "body_text": body.text,
                        "preview": sent_preview(
                            body.content_html, template.signature, template.attachments
                        ),
                    }
        return {"status": "confirmed", "email_status": status, "confirmation_number": number}
    except BookingError:
        raise HTTPException(409, "Unable to confirm selected spots") from None

from hashlib import sha256
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Request, Response

from app.core.security import require_authenticated_user, require_staff_access
from app.integrations.supabase_auth import AuthenticatedUser

router = APIRouter(prefix="/auth", tags=["auth"])


@router.get("/me", response_model=AuthenticatedUser)
def current_user(
    user: Annotated[AuthenticatedUser, Depends(require_staff_access)], response: Response
) -> AuthenticatedUser:
    response.headers["Cache-Control"] = "no-store"
    return user


# Pin the three existing accounts so future signups do not inherit preview access.
PREVIEW_ACCOUNTS = frozenset(
    {
        "1153dbc54d0bb150cf1ada37119095cd9003c81b42a1bd059be18a8897d44476",
        "9a312fa1c9b393382c9014c4f034fa74453fcbd50dfd7db4e5ce1175ba633873",
        "ff10023a177fc419304a41d5bbce392771c0b16c27ea89c9f8af85fd1a249c39",
    }
)


@router.get("/booking-preview", response_model=AuthenticatedUser)
def booking_preview_access(
    request: Request,
    user: Annotated[AuthenticatedUser, Depends(require_authenticated_user)],
) -> AuthenticatedUser:
    fingerprint = sha256(str(user.id).encode()).hexdigest()
    if not request.app.state.settings.staff_user_ids or fingerprint not in PREVIEW_ACCOUNTS:
        raise HTTPException(403, "Preview access required")
    return user

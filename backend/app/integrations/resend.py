"""Resend delivery for vendor booking messages."""

import logging
from base64 import b64encode
from email.headerregistry import Address

import httpx

from app.core.email_address import valid_recipient
from app.integrations.gmail import OutgoingEmail, ProviderError


def _failure_code(response: httpx.Response) -> str:
    if response.status_code >= 500:
        return "resend_server"
    if response.status_code == 429:
        return "resend_limit"
    try:
        data = response.json()
    except ValueError:
        data = None
    if not isinstance(data, dict):
        data = {}
    message = data.get("message")
    detail = message.lower() if isinstance(message, str) else ""
    if (
        response.status_code == 401
        or data.get("name")
        in ("missing_api_key", "invalid_api_key", "restricted_api_key", "suspended_api_key")
        or "api key is invalid" in detail
    ):
        return "resend_auth"
    if "domain is not verified" in detail or "domain is not yet verified" in detail:
        return "resend_sender"
    if response.status_code == 403:
        return "resend_forbidden"
    return "resend_request"


class ResendVerificationProvider:
    def __init__(self, api_key: str, sender: str):
        self._api_key = api_key
        self._sender = sender

    def send_email(self, message: OutgoingEmail) -> None:
        if not valid_recipient(self._sender) or not valid_recipient(message.recipient_email):
            raise ProviderError("invalid_recipient", "Email delivery unavailable", False)
        sender = str(Address(display_name="Calpulli Vendor Team", addr_spec=self._sender))
        payload = {
            "from": sender,
            "to": [message.recipient_email],
            "subject": message.subject,
            "text": message.body_text,
        }
        if message.body_html:
            payload["html"] = message.body_html
            if logo := message.inline_logo:
                payload["attachments"] = [
                    {
                        "content": b64encode(logo.data).decode("ascii"),
                        "filename": "logo.png",
                        "content_id": logo.content_id,
                        "content_type": "image/png",
                    }
                ]
        for file in message.attachments:
            payload.setdefault("attachments", []).append(
                {
                    "content": file.content_base64,
                    "filename": file.name,
                    "content_type": file.content_type,
                }
            )
        try:
            with httpx.Client(timeout=12, follow_redirects=False, trust_env=False) as client:
                response = client.post(
                    "https://api.resend.com/emails",
                    headers={
                        "Authorization": f"Bearer {self._api_key}",
                        "Idempotency-Key": message.message_id,
                    },
                    json=payload,
                )
        except httpx.HTTPError:
            raise ProviderError(
                "delivery_unknown", "Email delivery unavailable", False, True
            ) from None
        if not 200 <= response.status_code < 300:
            code = _failure_code(response)
            logging.getLogger(__name__).warning(
                "resend_delivery_failed",
                extra={"status_code": response.status_code, "error_code": code},
            )
            raise ProviderError(
                code, "Email delivery unavailable", False, response.status_code >= 500
            )
        try:
            result = response.json()
        except ValueError:
            result = None
        if (
            not isinstance(result, dict)
            or not isinstance(result.get("id"), str)
            or not result["id"]
        ):
            raise ProviderError("delivery_unknown", "Email delivery unavailable", False, True)

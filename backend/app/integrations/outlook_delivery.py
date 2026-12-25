from base64 import b64encode
from html import escape

from app.core.config import Settings
from app.core.email_address import valid_recipient
from app.integrations.gmail import OutgoingEmail, ProviderError, SendResult
from app.integrations.microsoft_graph import MicrosoftGraph


class OutlookDelivery:
    provider_name = "microsoft"

    def __init__(self, config: Settings, graph: MicrosoftGraph | None) -> None:
        self.config = config
        self.graph = graph

    def available_graph(self) -> MicrosoftGraph:
        if self.graph is None:
            raise ProviderError("configuration", "Outlook email is unavailable", False)
        return self.graph

    def address(self, recipient: str, reply_to: str | None) -> tuple[str, str | None]:
        if not self.config.email_test_mode:
            return recipient, reply_to
        test_recipient = self.config.email_test_recipient
        if not valid_recipient(test_recipient):
            raise ProviderError("configuration", "Configure an Outlook test recipient", False)
        return test_recipient, None

    def send_email(self, message: OutgoingEmail) -> SendResult:
        return self._send(message, None)

    def send_reply(self, message: OutgoingEmail) -> SendResult:
        if not message.provider_reply_id:
            raise ProviderError("invalid_reply", "Select an Outlook message to reply to", False)
        return self._send(message, message.provider_reply_id)

    def _send(self, message: OutgoingEmail, reply_to: str | None) -> SendResult:
        recipient, reply_to = self.address(message.recipient_email, reply_to)
        attachments = [file.model_dump() for file in message.attachments]
        if message.body_html and (logo := message.inline_logo):
            attachments.append(
                {
                    "content_id": logo.content_id,
                    "content_type": "image/png",
                    "name": "logo.png",
                    "content_base64": b64encode(logo.data).decode("ascii"),
                }
            )
        return self.available_graph().send(
            recipient=recipient,
            subject=message.subject,
            html=message.body_html or escape(message.body_text).replace("\n", "<br>"),
            attachments=attachments,
            reply_to=reply_to,
        )

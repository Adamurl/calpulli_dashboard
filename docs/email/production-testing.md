# Test production email

Use this procedure after the code is deployed and the sender configuration is reviewed. It sends real email. Obtain authorization for the environment, sender, exact recipient, and content before invoking a test. Local test results do not establish production configuration or inbox delivery.

## Configure a test-only rollout

Keep these backend settings together:

```dotenv
APP_ENV=production
EMAIL_TEST_MODE=true
EMAIL_ALLOW_CUSTOM_TEST_RECIPIENTS=true
EMAIL_TEST_RECIPIENT=your-default-review-inbox@example.org
```

`EMAIL_TEST_RECIPIENT` is optional when custom test recipients are enabled. It remains the redirect destination for ordinary email, so configure it if ordinary workflows will be exercised. Never disable global test mode merely to unlock the test recipient field.

Choose the test path:

| Path | Access | Provider selection |
| --- | --- | --- |
| `POST /api/gmail/test-send` | Verified staff also listed in `GMAIL_ADMIN_USER_IDS` | Dedicated Gmail provider, independent of `EMAIL_PROVIDER`. Can send real Gmail even when ordinary delivery is mock. |
| Outreach editor Send test, `POST /api/v1/mny/outreach/test`, or saved-template test | Verified allowlisted staff | `EMAIL_PROVIDER=gmail` for real Gmail; mock remains simulation. |

The custom-recipient setting permits one valid address per explicit test request. It does not permit recipient lists or change ordinary delivery and worker policy. Staff authentication remains required. Setting it to false restores the configured-destination restriction when global test mode is on.

Configure `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GMAIL_SENDER_EMAIL`, and sender authentication using [the Gmail setup guide](gmail-oauth.md). Prefer the encrypted OAuth connection. When `GMAIL_TOKEN_ENCRYPTION_KEY` is set, the saved connection must be readable with that key. Without it, configure the legacy `GOOGLE_REFRESH_TOKEN`. Credentials stay server-side.

For an initial administrator test, ordinary `EMAIL_PROVIDER=mock` can remain unchanged. To use the outreach editor for real tests, choose `EMAIL_PROVIDER=gmail` while keeping global test mode on. Review that change because it also selects Gmail for ordinary email workflows, whose destinations remain redirected.

## Connect the sender

Open **Settings → Gmail connection** in the signed-in staff workspace and choose **Connect Gmail**. Authorize `vendors@aztecadancers.com` and return to Settings. Only approved Gmail administrators can manage the connection. Missing server prerequisites appear in Settings; secrets remain in deployment configuration. See [workspace settings](../settings/README.md).

## Check readiness without sending

With a staff bearer token, read `GET /api/v1/mny/outreach/capabilities`. For an outreach Gmail test, expect `can_test=true`, `can_choose_test_recipient=true`, and `can_send=false` with the configuration above. A mock provider can also report `can_test=true`; check the provider mode. Readiness checks configuration and locally available credentials, not Google consent validity or recipient deliverability.

An administrator can read `GET /api/gmail/status` to check whether an OAuth connection is stored. A stored connection alone does not prove the token is usable. No vendor records are required for a direct administrator test. The template editor uses a representative vendor to render personalization.

## Send one reviewed message

Call the selected endpoint once using the current Supabase staff access token. Do not place tokens in URLs or source files. For the dedicated administrator endpoint, use a body like this with the reviewed recipient substituted:

```json
{
  "recipient": "reviewed-person@example.org",
  "subject": "Production delivery check",
  "body_text": "This is the reviewed production test message.",
  "body_html": "<p>This is the reviewed <strong>production test</strong> message.</p>"
}
```

Tests prefix the subject with `[TEST]`. Supported HTML excludes links, images, attributes, and executable content. With formatted content, the server derives plain text from the same markup. Tests do not save a template or mark a vendor invited or accepted. Attachments are not delivered.

A mock receipt means no real email was sent. `test_sent` means the provider accepted the request, not that the inbox received it. Verify the exact To address and sender in the destination mailbox, inspect formatting, and confirm the message in the sender's Sent folder. Record the request ID and provider IDs when available without copying email bodies or credentials into logs.

If the request fails or its result is uncertain, inspect Sent before trying again. Test endpoints do not automatically retry, and repeated manual requests can send another copy. Gmail send permission does not give this application mailbox read access for automatic reconciliation.

## Prepare an approved vendor batch

After the single-message check succeeds, review the saved template revision, event year, eligible vendor selection, and recipient count. The current batch API accepts up to 100 vendors per job and uses an idempotency key. It does not accept an arbitrary address list. Review the preview and invitation purpose before approving.

A separate authorized rollout must set `EMAIL_TEST_MODE=false`, use `EMAIL_PROVIDER=gmail`, and operate the [durable outreach worker](../mny/outreach-operations.md#approve-and-process-a-batch). A serverless API deployment alone does not establish that a continuously polling worker runs. The API and worker need compatible database, sender, and encryption configuration. Keep worker startup and campaign approval explicit.

Validate provider limits and recipient permissions for the actual mailbox before increasing volume. Confirmed transient rejection can retry with bounded backoff. Unknown provider acceptance or an expired claim requires reconciliation, not automatic resend. Broader campaigns need audience and suppression rules tracked in [B04](../BACKLOG.md#b04-outreach-operations-and-attachments).

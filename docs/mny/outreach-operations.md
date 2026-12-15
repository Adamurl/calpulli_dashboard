# Operate vendor outreach

Shared templates and approved delivery jobs use the application's PostgreSQL database. Apply revisions 0015 and 0016 only after reviewing the target. Local verification does not authorize a shared database migration or email delivery.

Revision 0015 adds templates. Revision 0016 adds jobs, deliveries, and milestones. Both migrations are additive and leave existing vendor records and historical outreach claims intact. Downgrading to 0014 drops these four new tables and their contents. Revision 0014 itself is forward-only. Verify the new round trip between 0014 and head on a disposable `_test` database rather than downgrading the existing history to base.

## Save and review a template

1. Open Vendor Outreach and create or select a template.
2. Edit the name, audience, subject, formatted body, and supported field selection.
3. Choose Save to persist the draft. Cancel restores the saved baseline.
4. If Save reports a conflict, retain a copy of your draft before reloading the latest revision.

Templates use canonical restricted HTML. Formatting supports bold, italic, underline, lists, indentation, paragraphs, and line breaks. Attributes, links, images, scripts, malformed markup, unknown variables, and variables split across formatting nodes are rejected. Keep each variable within one formatting node.

The supported variables are `{contact_name}`, `{vendor_name}`, `{recipient_email}`, `{money_owed}`, and `{spot_assignment}`. Preview, saved-template tests, and batch delivery use the same server renderer. Missing referenced data blocks rendering. Current-year staff payment values and relational assignments may supply operational fields. Previous-year applications do not establish current-year balances or assignments.

File selections remain local to the editor. Template saves do not upload files, and tests and jobs do not deliver them.

## Configure the existing email provider

The existing Settings implementation supports mock, Gmail, and Microsoft providers. Vendor batch delivery requires the Gmail provider and server test mode disabled. Keep test mode enabled while reviewing a separately authorized test.

Gmail requires `EMAIL_PROVIDER=gmail`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, and a valid `GMAIL_SENDER_EMAIL`. `GMAIL_SENDER_NAME` controls the sender label. Authentication uses a configured `GOOGLE_REFRESH_TOKEN` or the existing encrypted Gmail OAuth connection.

OAuth connections additionally require `GOOGLE_REDIRECT_URI`, `GMAIL_TOKEN_ENCRYPTION_KEY`, and an authorized user in both `STAFF_USER_IDS` and `GMAIL_ADMIN_USER_IDS`. The existing OAuth endpoints are under `/api/gmail`. The redirect ends in `/api/gmail/callback`. Stored refresh tokens are encrypted with the configured Fernet key. The API and worker must use the same database and encryption configuration. Review credential changes separately and never paste token values into logs or tickets.

By default, `EMAIL_TEST_MODE=true` restricts test delivery to `EMAIL_TEST_RECIPIENT`. Set `EMAIL_ALLOW_CUSTOM_TEST_RECIPIENTS=true` to let staff choose any single valid address for explicit test sends, including saved-template tests, without disabling global test mode. A configured default is then optional. Ordinary delivery still redirects and bulk jobs remain blocked while `EMAIL_TEST_MODE=true`. With global test mode disabled, outreach tests also support a chosen address. Tests prefix the subject with `[TEST]`, never write vendor outreach history, and report mock delivery as simulated.

## Approve and process a batch

Review the saved template revision, event year, and selected eligible vendors before approval. Approval records the staff actor, time, template snapshot, recipient selection, and idempotency key. A later template save cannot change approved content. Approval accepts at most 100 vendors per job.

Run the separately managed worker from `backend/` after the deployment and delivery target have been authorized.

```bash
uv run python -m app.modules.mny.outreach_worker
uv run python -m app.modules.mny.outreach_worker --loop
```

The first command processes at most one queued delivery and expires stale claims. The second polls until stopped. Starting the worker does not enable live mode. Provider readiness and server configuration gate delivery.

Delivery states are `queued`, `claimed`, `sent`, `failed`, and `uncertain`. A worker claims work atomically, closes that transaction before contacting Gmail, and finalizes in another transaction. Confirmed retryable provider failures have at most three attempts with backoff. A claim older than five minutes becomes uncertain. A process crash after provider acceptance cannot cause an automatic resend.

Treat uncertain outcomes as requiring mailbox reconciliation. Inspect the intended delivery and its durable Message-ID through authorized server tools, then verify provider acceptance before deciding on recovery. No automatic operator-reset endpoint is provided. Do not clear database claims to retry without that review. Existing `responses.outreach` claims remain duplicate barriers across historical email aliases. The old synchronous `/api/v1/mny/outreach/send` route returns 410.

Sending an invitation does not accept the vendor. Major stage, operational payment, import, and email events appear alongside existing comments and historical timeline entries. Routine profile corrections and test emails do not create milestone events. Historical imports identify the import actor and do not invent a staff actor or original action time.

New successful individual, outreach, and spot selection email events store the recipient, subject, and plain-text message in the staff-only event history. Staff can open the saved message from its Activity entry. Spot selection snapshots omit the private access link. Older events that did not save content cannot display a message; consult the sending mailbox for those. Provider acceptance does not prove delivery to the recipient.

## API reference

All routes below require verified allowlisted staff access. Pagination uses bounded `limit` and `offset` parameters. Template and event tables have RLS enabled and browser-role access revoked.

| Method | Route | Purpose |
| --- | --- | --- |
| GET | `/api/v1/mny/outreach/capabilities` | Read test-recipient policy and provider readiness without loading vendor data. Does not send or validate credentials with Google. |
| GET, POST | `/api/v1/mny/outreach/templates` | List saved templates or explicitly create one. |
| GET, PUT | `/api/v1/mny/outreach/templates/{id}` | Read or update a template. PUT supplies its edited revision. Stale saves return 409; no-op saves keep the timestamp and revision. |
| POST | `/api/v1/mny/outreach/render` | Render an unsaved draft for a representative vendor without saving. |
| POST | `/api/v1/mny/outreach/templates/{id}/test` | Render the specified saved revision and send a controlled test. |
| POST | `/api/v1/mny/outreach/test` | Send an explicitly labeled unsaved test without persisting it. |
| POST | `/api/v1/mny/outreach/jobs` | Approve a saved revision and eligible vendor selection with an idempotency key. |
| GET | `/api/v1/mny/outreach/jobs/{id}` | Read progress and counts for each delivery state. |
| GET | `/api/v1/mny/outreach/jobs/{id}/items` | Read paginated per-vendor outcomes without message content. |
| GET | `/api/v1/mny/vendors/{id}/events?event_year=2027` | Read paginated attributed milestones for that vendor and year. |

## Review one separately authorized test email

No real address or template revision is authorized by this local implementation. Complete this record with the operator before a real test.

1. Record the reviewed environment, exact destination address, provider mode, sender, and whether server test mode is enabled.
2. Record the saved template UUID and revision, campaign year, and representative vendor UUID.
3. Inspect the server-rendered subject, formatting, plain-text fallback, and resolved values. Confirm that no local attachments are included.
4. Verify that the dialog shows the allowed destination. Keep server test mode enabled when testing its configured destination.
5. Obtain authorization for that concrete destination and test. Send once using the saved-template test action.
6. Record the API outcome. A mock response establishes simulation only. A failure or ambiguous response does not establish delivery.
7. Verify the `[TEST]` message in the destination mailbox and record the observed outcome. Confirm that template revision and vendor invitation history did not change.

Use [the production email test procedure](../email/production-testing.md) before enabling batch delivery. Custom test permission does not enable arbitrary-address bulk campaigns; the existing worker targets approved eligible vendor selections.

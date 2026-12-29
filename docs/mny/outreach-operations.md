# Operate vendor outreach

Shared templates and approved delivery jobs use the application's PostgreSQL database. Review the target and apply migrations through 0029 before running the updated API and worker. Revision 0029 separates duplicate checks by letter. Its downgrade stops if the database contains named letter batches. Downgrading 0028 discards saved template names and per-delivery message snapshots. Downgrading 0025 discards attachment data and outreach signatures. Local verification does not authorize a shared database migration or email delivery.

Revision 0015 adds templates. Revision 0016 adds jobs, deliveries, and milestones. Both migrations are additive and leave existing vendor records and historical outreach claims intact. Downgrading to 0014 drops these four new tables and their contents. Revision 0014 itself is forward-only. Verify the new round trip between 0014 and head on a disposable `_test` database rather than downgrading the existing history to base.

## Save and review a template

1. Open Vendor Outreach and create or select a template.
2. Edit the subject and formatted body. Use Fields to insert variables. Choose the signature and add any files. Custom templates also support renaming.
3. Choose Save to persist the draft. Cancel restores the saved baseline.
4. If Save reports a conflict, retain a copy of your draft before reloading the latest revision.

To add a link, select the words in the body, choose the chain icon, enter a web address and choose **Apply**. The editor adds HTTPS to a bare domain. To edit an existing link, place the cursor in its text and choose the chain icon again. Clear the address and choose **Apply** to keep the text and remove the link. Plain-text email includes the destination.

Templates support bold, italic, underline, lists, indentation, paragraphs, line breaks and HTTP or HTTPS links. Only the `href` attribute on a link is allowed. Keep each variable within one formatting node. URLs cannot contain credentials or template variables. Keep `{selection_link}` and `{verification_code}` outside links. The server rejects nested links, inline images, scripts, malformed markup and unsupported variables.

For [workflow templates](vendor-spot-booking.md#editing-vendor-templates), the editor shows the fields for each message. For custom outreach the supported variables are `{contact_name}`, `{vendor_name}`, `{recipient_email}`, `{money_owed}`, and `{spot_assignment}`. The render API, saved-template tests and batch delivery use the same server renderer. Missing referenced data blocks rendering. Current-year staff payment values and relational assignments may supply operational fields. Previous-year applications do not establish current-year balances or assignments.

Use **Add attachments** for PDFs, Office documents, text, CSV, PNG, JPEG, GIF, WebP or HEIC. Each email supports up to eight files totaling 2,500,000 bytes before encoding. Check the contents before saving. The server checks filenames, extensions, encoding and size. It does not scan for malware.

Save stores files with the staff-only template in PostgreSQL. Each attachment contains `name`, `content_type` and `content_base64`. Lists omit file content. Use the detail endpoint to retrieve it. Remove a file and save to exclude it from future sends. Already approved jobs retain their own copy of the signature and files. One-time composer files go to the provider with the message and do not update the template.

The three 2027 vendor letters offer [bulk review](#approve-and-process-a-batch). Custom templates offer **Send test email** with an event year and sample vendor. Both draft and saved tests include files and the selected signature. A draft test transmits the files without saving the template.

## Reuse a document

Choose **Add attachments** in Vendor Outreach or a vendor email. Search saved files by name and sort by name, size or date added. Check the files you want or use the header checkbox to select all matching files within the attachment limits. You can also drop files into the upload area or choose **Upload files**. Review the selected files at the bottom of the picker.

**Done** saves every new upload to the private Supabase library for authorized staff and attaches a copy to the current message. Reusing a saved file skips the upload. **Cancel** discards pending selections. If a save fails, the picker stays open for retry. Any earlier successful uploads remain in the library. Saving a template or sending a message is a separate action.

PDF cards show a softly blurred first page and a white paper icon. The editor renders thumbnails in the browser and keeps the original file intact. A PDF that cannot be previewed still shows its file icon. Hover over a preview card or tab to its circular remove button to detach a file from the draft. Touchscreens show the button directly. Removing a file or canceling the draft leaves its library copy available. Individual messages also show files inherited from their template. Edit the saved template to change those files.

Use the library for shared handouts and event instructions. Each upload has its own identifier, even when filenames match. Check the name, date and size before attaching. A confirmed deletion removes the shared file from Storage. Drafts, saved templates and approved jobs keep their own copies. Remove those attachments separately where applicable.

The backend reads `SUPABASE_STORAGE_KEY` from `backend/.env` locally or its private environment when hosted. Use a Supabase secret API key for the same project as `SUPABASE_URL`. Never add it to frontend variables, source control or logs. Restart the backend after setting it. Without this key the library returns 503 and new uploads cannot be confirmed.

The shared private bucket is `document_library`. It uses the project’s file limits. Each workflow can use its own top-level folder. The vendor API lists, uploads, reads and removes files only under `vendors/`. It accepts the supported email attachment types up to 2,500,000 bytes per file. Keep browser roles out of the bucket. The API checks staff access and bucket privacy for every operation. Upload through the app so it can assign the object key and preserve the display name. The server checks file names, sizes and basic format indicators, including the PDF header and end marker. These checks do not scan content for malware.

## Configure the existing email provider

The existing Settings implementation supports mock, Gmail, and Microsoft providers. Vendor batch delivery requires the Gmail provider and server test mode disabled. Keep test mode enabled while reviewing a separately authorized test.

Gmail requires `EMAIL_PROVIDER=gmail`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, and a valid `GMAIL_SENDER_EMAIL`. `GMAIL_SENDER_NAME` controls the sender label. Authentication uses a configured `GOOGLE_REFRESH_TOKEN` or the existing encrypted Gmail OAuth connection.

OAuth connections additionally require `GOOGLE_REDIRECT_URI`, `GMAIL_TOKEN_ENCRYPTION_KEY`, and an authorized user in both `STAFF_USER_IDS` and `GMAIL_ADMIN_USER_IDS`. The existing OAuth endpoints are under `/api/gmail`. The redirect ends in `/api/gmail/callback`. Stored refresh tokens are encrypted with the configured Fernet key. The API and worker must use the same database and encryption configuration. Review credential changes separately and never paste token values into logs or tickets.

By default, `EMAIL_TEST_MODE=true` restricts test delivery to `EMAIL_TEST_RECIPIENT`. Set `EMAIL_ALLOW_CUSTOM_TEST_RECIPIENTS=true` to let staff choose any single valid address for explicit test sends, including saved-template tests, without disabling global test mode. A configured default is then optional. Ordinary delivery still redirects and bulk jobs remain blocked while `EMAIL_TEST_MODE=true`. With global test mode disabled, outreach tests also support a chosen address. Tests prefix the subject with `[TEST]`, never write vendor outreach history, and report mock delivery as simulated.

## Approve and process a batch

For the three 2027 letters, save edits and select a segment. Choose **Send** above **Fields**. Scroll through the list and click a name to review that vendor’s personalized email, attachments and links. Clicking a name changes the preview only. Every listed address receives a separate message. To change the audience, cancel and edit the segment. Approval accepts 1 to 100 vendors. For a larger list, make smaller segments.

Check the review box and confirm the displayed count. **View sending progress** opens the approved batch. Keep the dashboard tab open and awake until the batch finishes. Closing the dialog leaves processing active. If the tab closes, the approving staff member can reopen the pending batch in **Bulk send history** to resume. Check history after a connection error before approving anything else.

The server checks the saved revision, audience, addresses, rendered content, signature and files against the preview. An edit after approval cannot change the approved snapshot. Each delivery rechecks eligibility, including payment, applications, segment membership and address changes. A changed recipient or message stops that delivery. Review any failure in history. The same email can receive different letters as eligibility changes. Custom invitations and the invitation to apply share one duplicate check.

For unattended processing or custom jobs, run the separately managed worker from `backend/` after the deployment and delivery target have been authorized.

```bash
uv run python -m app.modules.mny.outreach_worker
uv run python -m app.modules.mny.outreach_worker --loop
```

The first command processes at most one queued delivery and expires stale claims. The second polls until stopped. Starting the worker does not enable live mode. Provider readiness and server configuration gate delivery.

Delivery states are `queued`, `claimed`, `sent`, `failed`, and `uncertain`. A worker claims work atomically, closes that transaction before contacting Gmail, and finalizes in another transaction. Confirmed retryable provider failures have at most three attempts with backoff. A claim older than five minutes becomes uncertain. A process crash after provider acceptance cannot cause an automatic resend.

Treat uncertain outcomes as requiring mailbox reconciliation. Inspect the intended delivery and its durable Message-ID through authorized server tools, then verify provider acceptance before deciding on recovery. No automatic operator-reset endpoint is provided. Do not clear database claims to retry without that review. Existing `responses.outreach` claims remain duplicate barriers across historical email aliases. The old synchronous `/api/v1/mny/outreach/send` route returns 410.

Sending an invitation does not accept the vendor. Major stage, operational payment, import, and email events appear alongside existing comments and historical timeline entries. Routine profile corrections and test emails do not create milestone events. Historical imports identify the import actor and do not invent a staff actor or original action time.

New successful individual, outreach, and spot selection email events store the recipient, subject, and plain-text message in the staff-only event history. Staff can open the saved message from its Activity entry. Spot selection snapshots omit the private access link. Older events that did not save content cannot display a message; consult the sending mailbox for those. Provider acceptance does not prove delivery to the recipient.

## Check bulk sends

Supabase PostgreSQL stores each approved batch in `mny_outreach_jobs` and one row per intended recipient in `mny_outreach_deliveries`. Approval saves these together before sending starts. Retries update the same recipient row with its current status, total attempts, latest message and any error code. The vendor timeline in `mny_vendor_events` records queued and final outcomes. It does not keep a separate message copy for each retry.

Open **Vendor Outreach → Bulk send history** at `/mexica-new-year/outreach/bulk-send-history`. The template page summarizes your latest ten approved batches across event years. History covers every batch approved by your signed-in staff account. Single emails, tests and manual Gmail sends are outside these totals.

Search by template name or event year. Filter by outcome and use **Columns** to change the sort order or hide columns. The totals include all recipients in matching batches across every page. **Last sent** shows the latest recorded Gmail acceptance in Pacific time. A dash means no send has been confirmed for that batch.

Open a template row to see the whole batch. Choose **All except sent** to find every recipient without confirmed acceptance. Search by vendor or email and select the address to see the last attempt, subject, plain text, reason and Message-ID. The page checks for changes every ten seconds while sends are pending.

For a read-only demonstration, open `/tests/bulk-send-preview.html` on the local Vite development server. The sample data stays in the browser. The production build excludes the preview.

| Outcome | What to check |
| --- | --- |
| Sent | Gmail accepted the message. Inbox placement and later bounces are unknown. |
| Pending | Queued or sending. Check the worker and provider configuration if progress stalls. |
| Failed | No more automatic attempts. Review the reason and attempt count. Zero attempts means the worker stopped before sending. |
| Uncertain | Check the sender’s mailbox using the recipient, time and Message-ID before considering a resend. |

Revision 0028 records the template name at approval and saves the most recent rendered message when a worker claims delivery. A stored message alone does not prove that the worker reached Gmail. Earlier batches display the current template name and the approved revision. Older successful sends can use saved, unarchived activity records. Missing messages are never recreated from edited templates.

## API reference

All routes below require verified allowlisted staff access. Pagination uses bounded `limit` and `offset` parameters. Template and event tables have RLS enabled and browser-role access revoked.

| Method | Route | Purpose |
| --- | --- | --- |
| GET, POST | `/api/v1/mny/vendor-documents` | List up to 50 file summaries per page using `offset` and `next_offset`, or upload one JSON attachment to the staff library. |
| GET, DELETE | `/api/v1/mny/vendor-documents/{key}` | Retrieve an attachment for a draft or delete the shared file after confirmation. |
| GET | `/api/v1/mny/outreach/capabilities` | Read test-recipient policy and provider readiness without loading vendor data. Does not send or validate credentials with Google. |
| GET, POST | `/api/v1/mny/outreach/templates` | List saved templates or explicitly create one. |
| GET, PUT | `/api/v1/mny/outreach/templates/{id}` | Read or update a template. PUT supplies its edited revision. Stale saves return 409; no-op saves keep the timestamp and revision. |
| POST | `/api/v1/mny/outreach/render` | Render an unsaved draft for a representative vendor without saving. |
| POST | `/api/v1/mny/outreach/templates/{id}/test` | Render the specified saved revision and send a controlled test. |
| POST | `/api/v1/mny/outreach/test` | Send an explicitly labeled unsaved test without persisting it. |
| GET | `/api/v1/mny/outreach/jobs` | List the signed-in approver’s batches, newest approvals first. Search with `q` (up to 200 characters), filter by `outcome` (`sent` for all sent, or `failed`, `uncertain`, `pending` for any match), and sort by `approved_at`, `last_sent_at` or `template_name` with `direction=asc` or `desc`. Returns paginated items, total batches and recipient totals. `has_pending` includes pending batches matching the search before the outcome filter. |
| POST | `/api/v1/mny/outreach/jobs/{id}/process` | Process at most one due delivery for a named letter batch owned by the signed-in approver. Returns `pending` and `processed`. |
| GET | `/api/v1/mny/outreach/jobs/{id}/history` | Return one batch and up to 100 recipient outcomes with saved message text. Other approvers receive 404. |
| POST | `/api/v1/mny/outreach/jobs` | Approve a saved revision and eligible vendor selection with an idempotency key. |
| GET | `/api/v1/mny/outreach/jobs/{id}` | Read progress and counts for each delivery state. |
| GET | `/api/v1/mny/outreach/jobs/{id}/items` | Read paginated per-vendor outcomes without message content. |
| GET | `/api/v1/mny/vendors/{id}/events?event_year=2027` | Read paginated attributed milestones for that vendor and year. |

## Review one separately authorized test email

No real address or template revision is authorized by this local implementation. Complete this record with the operator before a real test.

1. Record the reviewed environment, exact destination address, provider mode, sender, and whether server test mode is enabled.
2. Record the saved template UUID and revision, campaign year, and representative vendor UUID.
3. Inspect the server-rendered subject, formatting, plain-text fallback, and resolved values. Verify the signature and each intended attachment.
4. Verify that the dialog shows the allowed destination. Keep server test mode enabled when testing its configured destination.
5. Obtain authorization for that concrete destination and test. Send once using the saved-template test action.
6. Record the API outcome. A mock response establishes simulation only. A failure or ambiguous response does not establish delivery.
7. Verify the `[TEST]` message in the destination mailbox and record the observed outcome. Confirm that template revision and vendor invitation history did not change.

Use [the production email test procedure](../email/production-testing.md) before enabling batch delivery. Custom test permission does not enable arbitrary-address bulk campaigns; the existing worker targets approved eligible vendor selections.

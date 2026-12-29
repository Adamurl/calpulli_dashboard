# Mexica New Year vendors

Open **Mexica New Year → Vendors** in the staff workspace. Select 2027 for new applications or 2026 for the historical archive. The cards summarize the full year. Search narrows the table by business, contact, or category. Filter by workflow stage, sort from the Columns menu, and choose 5, 10, 20, 25, or 50 rows per page. Select a vendor name to open their record. The arrows move through the selected year in business-name order. In 2026, a recorded spot implies acceptance unless staff later records a decision. Other statuses use a recorded decision, a recorded acceptance email, or a submitted application. Staff can edit profile details and post private comments in Activity. Earlier notes appear in Activity without a date. The detail page calculates requested spots when both booth dimensions are multiples of 10 feet. Amount due appears once acceptance or paid status is recorded.

The Applications page shows the selected event year’s total applications, compared with the prior event year through the same date. Requested spots include accepted applications with recorded or calculable requested sizes. **Spot Assignments** shows the same selected-year statistics above the legacy park layout and a paginated list of accepted vendors. Select a spot to inspect its status and linked vendors; drag the map to move and use Shift+scroll or the zoom controls to explore. Missing inventory is shown as unknown. The layout has not been confirmed for each year. Selecting a spot does not save an assignment; that workflow remains in [B07](../BACKLOG.md#b07-vendor-decisions-and-spot-assignments). Vendor Outreach stores shared templates and reviews eligible past vendors who have not applied for the selected year. Approved batches use a separately managed worker. Provider configuration and separate delivery authorization are required. Use the bulk editor to change application decisions for selected vendors. A decision does not send an email.

## Staff API

Each route requires a Supabase access token for a server-allowlisted staff user and an explicit `event_year`. The workspace uses the same-origin `/api/v1` API.

| Method | Route | Response |
| --- | --- | --- |
| GET | `/api/v1/mny/vendors?event_year=2027` | Vendor summaries sorted by business name and ID. Returns `items`, `total`, `limit`, and `offset`. `limit` defaults to 50 and caps at 100. `offset` defaults to 0. Optional `q` matches business name, contact name, or category. Use `status` for the displayed badge (`applied`, `hold`, `accepted`, `paid`, `spot_selected`, or `declined`). Use `stage` for the underlying decision, including all accepted vendors regardless of payment or placement. Use `sort` (`name`, `received`, `contact`, `category`, `stage`) with `direction` (`asc` or `desc`) to order the full result before pagination. |
| GET | `/api/v1/mny/vendors/{vendor_id}?event_year=2027` | Vendor details and original responses, with nullable `previous_id` and `next_id`. Returns 404 if the ID does not belong to the requested year. |
| PATCH | `/api/v1/mny/vendors/{vendor_id}?event_year=2027` | Updates the supplied profile or note fields and returns the vendor detail. Returns 404 for a different year. |
| POST | `/api/v1/mny/vendors/{vendor_id}/decision?event_year=2027` | Records `status` as `accepted`, `declined`, or `hold` for an application awaiting a decision. Repeating the same decision is safe. A conflicting or inapplicable decision returns 409. This does not send email. |
| POST | `/api/v1/mny/vendors/{vendor_id}/comments?event_year=2027` | Appends a staff comment. Returns 201 with its ID, body, and creation timestamp. |
| GET | `/api/v1/mny/vendors/statistics?event_year=2027` | Full-year `total_vendors`, `total_paid`, `requested_spots`, and `assigned_spots`. |
| GET | `/api/v1/mny/spots?event_year=2026` | `event_year`, `inventory_available`, and `spots`. Each spot includes its label as text when recorded, spot status, optional price, and linked vendor summaries. Includes free booths if the source inventory has them. |

Vendor summaries include `stage`, `contact_name`, `requested_spot_count`, `assigned_spot_labels`, `booth_payment_status`, and `paid_before_deadline`. Accepted applications show one badge. **Spot selected** takes priority over **Paid**, followed by **Accepted**. Payment status comes from the recorded balance for 2027 nonfood booths. **Paid before deadline** is available from Columns and hidden by default. For 2027, the first dimension is the frontage along the aisle. Every 10 feet of frontage counts as one requested spot. A 20 × 20 or 20 × 10 booth needs two spots. A 10 × 15, 10 × 20 or 10 × 30 booth needs one. Staff spot counts take priority. If the frontage is not a multiple of 10 feet, the recorded count is used when available. The 2026 archive retains its area-based calculation. The Spot Assignments table, vendor details and assigned totals combine current assignments from the map with imported labels for the same vendor and year. Matching labels count once per vendor. Spots without a label display their spot ID. Temporary holds do not count. The detail response preserves both original source records.

Statistics sum recorded payments and booth counts. The requested-spot total uses the assigned-label count when a requested count is absent. A form booth-size preference does not establish a count. Metrics with no recorded data return `null`. An explicit recorded zero counts as data.

CSV detail contains submitted contact and booth preferences. `follower_count` is nullable. `responses.follower_count_kind` indicates an exact count, approximate count, or lower bound. `follower_response` holds the original text for review.

Historical detail contains the original vendor under `responses.legacy_vendor` and original link and spot rows under `responses.linked_spots`. Recorded payments, email dates, notes, spot status, and both assignment representations remain available as stored by the source. The archive reflects what the old database records at import time.

Profile edits accept `business_name`, `category`, `contact_name`, `email`, `phone`, `requested_space`, `website`, `instagram`, and `facebook`. The `staff_note` field remains available for editing the previous single-note format. An omitted field keeps its value. A null or blank value clears the field. Requested space, links, and the note are stored under `responses.staff_details` alongside the imported responses.

Vendor categories are Food, Arts & Crafts, Danzante, Non-Profit, School, Corporation, Tribal, and Government. Profile and bulk edits accept these labels or their canonical codes and store the codes. Unsupported categories return 422. A null or blank category clears the selection. Food Hold, Hold, Other, and Small are not selectable categories.

Hold is an application status that marks a vendor for later follow-up without changing their category. CSV and archive imports map Food Hold to Food with Hold status, and Hold to an unspecified category with Hold status. Other and Small become unspecified categories. Original category values remain in the imported responses. A&C maps to Arts & Crafts and does not accept an application. Revision 0014 applies the removed-category cleanup to existing records while preserving explicit staff decisions.

The vendor detail type selector saves the normalized category through the profile PATCH endpoint. It includes `expected_category`, which must match the stored value, including null, or the server returns 409 without applying changes.

At staff direction, vendors with assigned spots in event year 2026 are assumed accepted and paid in full. This is a historical assumption, not a verified payment transaction. The detail view labels payment as assumed and does not invent an amount or date. Explicit staff decisions take precedence over assumed acceptance. Original conflicting spot labels and linked assignments remain available.

The vendor detail response includes `approval_email_sent`. An accepted application with a successful approval on file shows **Update payment** until the balance is settled, then **Send selection email**. This includes approvals imported from Gmail. A failed or uncertain attempt, an archived event alone, or an unrelated message does not count. Opening the record never resends the letter.

Accept and Deny are available for applications awaiting a decision. Accepted, Denied, and Hold can be changed from the three-dot menu through `POST /api/v1/mny/vendors/{id}/decision?event_year=2027`. The detail page includes `expected_stage` so staff can correct a previous decision. The server locks the record and returns 409 if its stage changed since loading. Repeating the same decision is safe and preserves its timestamp. Requests without `expected_stage` can only decide an application awaiting review, or repeat its recorded decision. Use the approval action to review the acceptance letter. The separate **Email vendor** button opens the individual message draft, including for accepted vendors. Change reusable copy and signatures in [Templates](vendor-spot-booking.md#editing-vendor-templates).

Post a comment with a nonblank `body` of at most 10,000 characters. Vendor detail includes saved comments in `responses.comments`.

Vendor detail can send an individually reviewed email through configured live Gmail with test mode disabled. The server checks the vendor's current email, records an idempotent send claim before contacting Gmail, and reports sent, failed, or uncertain. Sent means Gmail accepted the request, not that the recipient received it. An uncertain or interrupted send blocks another individual email for that vendor until an operator reconciles it; no automatic recovery action is provided. Test mode continues to block this live action; use the separate test-send workflow for labeled tests.

## Data tables

`mny_vendors` is the central table for every event year. Vendor IDs and the original form or legacy payload are preserved. `mny_spots` holds individual booths by year. `mny_vendor_spots` links vendors to booths, with database constraints that require both records to belong to the same year.

Revision 0009 moves vendor reads to the central table and backfills booth and link rows from the archived inventory. The original inventory snapshot remains available for audit, and a restricted compatibility view serves older vendor API instances during rollout.

## Import and archive

From `backend/`, preview the private CSV. Use the timezone configured in the source spreadsheet.

```bash
uv run python -m app.imports.mny_vendors csv "../TEMP/application-export.csv" \
  --event-year 2027 --timezone America/Los_Angeles
```

To preview the 2026 source, use `uv run python -m app.imports.mny_vendors archive-2026`. It reads `public.vendors`, `public.vendor_spots`, and `public.spots` in a read-only transaction. Confirm those tables contain the 2026 dataset. Set `MNY_LEGACY_DATABASE_URL` in the local environment when the source differs from the destination.

After reviewing the target and preview totals, run `uv run alembic upgrade head` against the intended destination. Repeat the import commands with `--apply` to write to that database. The commands report counts, and the application keeps legacy tables outside its migration ownership.

Each import is atomic. Reruns skip an application with the same event year, submission timestamp, email, and business name, or a legacy vendor with the same source ID. Keep the same source timezone on reruns. Store private exports in the ignored `TEMP/` directory.

Revision 0008 adds year-scoped booth inventory. Rerun the 2026 archive after upgrading to capture inventory for an earlier vendor-only archive. The backfill records the inventory at the time of the rerun. Existing vendor detail snapshots retain their original archive dates. Until a year's inventory is loaded, the API returns `inventory_available: false`. The 2027 application CSV supplies no booth inventory.

Revision 0019 prepares `mny_spot_maps` and `mny_spot_positions` for a separate map per year. Each position references a spot in the same year and stores its coordinates, dimensions, and rotation. Revision 0020 removes the per-year background; the park image is shared. If 2027 has no saved map, it displays the saved 2026 layout; if neither is saved, both years display the legacy layout. Inventory and assignments always belong to the selected year. The migrations do not populate positions or inventory. Loading reviewed layouts remains in [B08](../BACKLOG.md#b08-event-workspace-and-map).

The one-time `python -m app.imports.mny_map_backfill` command loads the checked legacy positions and creates free 2027 inventory from matching 2026 labels. It leaves 2026 records and assignments intact, does not carry over prices, and refuses to run if either map or any 2027 inventory already exists. Review the target database and source inventory before running it.

`GET /api/v1/mny/spots/layout?event_year=2027` returns that year's map and positions. Staff can call `PUT /api/v1/mny/spots/{spot_id}/assignment?event_year=2027` with `{"vendor_id":"<uuid>"}` to assign an available spot to a vendor from the same year. The operation is repeatable for the same assignment and rejects existing assignments, unavailable spots, and active vendor holds. It does not record payment or send email. Assignment removal and correction remain in [B07](../BACKLOG.md#b07-vendor-decisions-and-spot-assignments).

## Bulk editing

Select up to 100 vendors in the table and choose **Bulk edit** to open a dedicated spreadsheet page. The URL preserves the selected IDs and event year for refresh and login. `GET /api/v1/mny/vendors` accepts repeated `ids` query parameters, up to 100 UUIDs, to load this selection within the requested year.

Edit business name, contact name, vendor type, application status, total followers, and requested spots in the grid. Booth assignments and payment history remain read-only. Text and dropdown edits show the new value directly. Only numeric edits show the previous value and an arrow to the new value. A floating Save/Discard bar stays visible while changes are pending. Focused cells have a blue outline and white background. Arrow keys move between cells; Enter focuses the cell's editor. Discard restores the last saved values. Save keeps the editor open and confirms success with a toast. Failed saves preserve edits and show an error. The editor's Back button warns before discarding pending edits. Sidebar navigation, browser Back, and browser reload also warn while edits are unsaved. Navigation is blocked during a save.

The server saves the group in one transaction and rejects it if a selected record has changed since loading. Refresh the list and select the records again after a conflict. Changing application status does not send email.

`GET /api/v1/mny/vendors/categories` returns the supported category codes. `POST /api/v1/mny/vendors/bulk-edit?event_year=2027` accepts `items` with each vendor's ID, expected stage and category, and the changed stage or category. Stages include `applied`, `accepted`, `declined`, and `hold`. Category options use the supported catalog above. Staff authorization is required for both endpoints.

The sidebar automatically switches to icon mode when entering bulk editing. The panel icon expands or collapses it. In icon mode, the Presentations and Mexica New Year icons open menus to their right on hover or click, preserving access to each subpage.

Additional bulk fields are `business_name`, `contact_name`, `follower_count`, and `requested_spot_count`. Each supplied field requires its corresponding `expected_business_name`, `expected_contact_name`, `expected_follower_count`, or `expected_requested_spot_count`. Counts accept null or integers from 0 through 2147483647. Stale values reject the entire batch. Requested spot counts are staff overrides stored under `responses.staff_details.requested_spot_count`; explicit null and zero are honored by vendor detail and statistics. Imported responses, actual booth assignments, and payment history are preserved.


## Vendor outreach

Open **Mexica New Year > Vendor Outreach** to edit the [vendor workflow templates](vendor-spot-booking.md#editing-vendor-templates) or create a custom draft with **New template** at the top right. The index supports search, column controls, and selection checkboxes. There are no template bulk-edit actions or analytics. Open a custom template at `/mexica-new-year/outreach/templates/{template_id}` to edit its name, subject, formatting, and supported fields. Saved UUID links load after refresh. New drafts are local until Save succeeds.

Templates use shared database storage. Only Save creates or updates a template. The server assigns revision, actor, and timestamps. Cancel restores the saved baseline. Failed or stale saves retain the draft; a stale revision returns 409. A no-op save preserves the timestamp and revision. Back, next, sidebar, browser navigation, refresh, and close warn about unsaved template edits.

The five custom template variables are `{contact_name}`, `{vendor_name}`, `{recipient_email}`, `{money_owed}`, and `{spot_assignment}`. A shared server renderer supplies formatted previews, tests, and approved messages with a consistent plain-text fallback. It escapes values and rejects unknown variables, split variables, unsupported HTML, and missing referenced values. Current-year operational payment records and relational assignments supply money and spot values where available. Historical applications do not establish those values for the campaign year.

The [three 2027 outreach letters](2027-vendor-rollout.md#reviewing-the-three-letters) support one reviewed recipient at a time in the dashboard. Custom bulk campaign approval is available through the API only. Eligibility deduplicates trimmed, case-insensitive addresses across earlier years and excludes current applicants, invalid addresses, and historical delivery attempts. Approval records a saved template revision, immutable content, campaign year, selected vendors, staff actor, and idempotency key. Jobs accept at most 100 recipients. The worker rechecks eligibility, and durable campaign/address claims prevent duplicate batches. Delivery progress distinguishes queued, claimed, sent, failed, and uncertain outcomes. An uncertain outcome requires reconciliation, not automatic resend. An invitation never accepts a vendor.

Choose **Add attachments** to open the [document library](outreach-operations.md#reuse-a-document). Select saved files or upload new ones. **Done** stores new uploads in the shared staff library and shows the attachments beneath the email. Save stores the selected signature and attachments. Tests and approved jobs include both. Tests use either the saved revision or an explicitly labeled unsaved draft and do not save changes or alter invitation history. The server prefixes `[TEST]`. Mock mode reports simulation. Server test mode allows only the configured destination; outside test mode staff can choose a valid address. Provider readiness still gates delivery.

Vendor Activity merges structured process events with comments and historical entries. New imports identify the import actor; stage transitions and operational payment changes identify verified staff; delivery outcomes identify the worker. Routine profile corrections, template editing, previews, and test messages do not create milestones. No invented actors are assigned to old historical facts.

See [Operate vendor outreach](outreach-operations.md) for API routes, configuration, worker commands, recovery limits, migration notes, and the separately authorized test checklist. Revisions 0015 and 0016 add private templates, jobs, deliveries, and events. Production migrations, provider activation, and real email are separate reviewed operations. The synchronous `/api/v1/mny/outreach/send` endpoint is retired with 410.

Outlook mailbox, composer, and mailbox analytics have been removed from the frontend. Stored presentation email workflows remain available. Home email metrics show unavailable until a replacement source is implemented.

Revision 0014 cleans up existing removed vendor categories. Revisions 0014 through 0016 were applied to the configured Supabase database with explicit user authorization. The two original outreach templates, Invitation to apply and Application reminder, remain saved for reference. The dashboard omits these older drafts when the current invitation is available.

The template editor shows its title and last update above the email, fields in the right sidebar and previous/next buttons in the top bar. The toolbar inside the body includes formatting, [links](outreach-operations.md#save-and-review-a-template), the attachment picker and signature menu. The signature and attachment cards appear below the message. The Base UI shadcn toggle-group variant is scoped to this editor; existing React Aria toggle groups remain unchanged. PDF.js renders first-page thumbnails locally.

Template editing uses a draft and an explicit Save/Cancel confirmation bar. Name, subject, body, formatting, and field changes trigger the bar. Changing the signature or files also triggers the bar. The [implementation prompt](outreach-backend-prompt.md) records the requested scope. Subject and Body are stacked above their inputs using payment-sublabel typography.

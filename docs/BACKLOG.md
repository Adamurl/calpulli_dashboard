# Product and engineering backlog

This is the single queue for future plans, open decisions, and remaining acceptance work. Reviewed December 4, 2026 against the repository. An item records intent, not authorization to deploy, send email, change credentials, or modify shared data.

## Keep this backlog current

When the user requests future work, add or update an item here in the same task. Use a stable ID, status, concrete outcome, acceptance criteria, dependencies, and links to relevant feature contracts. Search existing items first. Mark work complete only with implementation evidence; distinguish local completion from live verification. Feature docs describe current behavior and link here for future work. Historical verification records retain their original dates and results.

Statuses are open, needs decision, blocked, and done locally. Priority order below is a recommendation, not a requirement to implement every item.

## B01 Backend verification and migration acceptance

Status: local locked Python 3.12, Ruff, 562 tests, fresh PostgreSQL migrations, and schema drift verified on December 4, 2026. Compose and observed CI remain open.

Run locked Python 3.12 installation, Ruff, formatting, and pytest using the committed `backend/uv.lock`. Execute PostgreSQL integration tests, schema drift checks, and migration round trips against a dedicated disposable database ending in `_test`. Review revisions 0015 and 0016 between 0014 and head; 0014 is forward-only. Validate Compose configuration, build, startup, health, and readiness when Docker is available. Observe actual CI before reporting CI success.

Acceptance: record commands, results, skipped checks, and environment limits in [verification](VERIFICATION.md). Historical reports of missing uv or lockfiles are observations from those sessions, not current repository facts.

## B02 Wix delivery and recovery

Status: blocked on target review and explicit live authorization.

Review fictional payload previews for presentation and Contact Us forms, including checkbox arrays, integer mappings, empty values, form IDs, and stable submission identities. Verify hosted HTTPS delivery, duplicate retries, conflicting reuse, and failure recovery before activation. Define rate controls, alerts, and reconciliation of missed submissions. Receiver persistence does not establish email delivery or resume a failed email on a duplicate webhook.

Acceptance: reviewed target and configuration, observed end-to-end delivery and retry results, then separately authorized activation. Contracts: [Wix](presentations/wix-webhook.md), [integration setup](INTEGRATIONS.md).

## B03 Mailbox ingestion and follow-ups

Status is in progress. The first [Emails view](mny/emails.md) covers dashboard sends. Gmail ingestion requires separate authorization. The source is only `vendors@aztecadancers.com`. Staff see only Mexica New Year correspondence. Gmail admins review uncertain matches privately.

The goal is a searchable conversation history for each vendor and season. Staff should see messages sent manually in Gmail, including Adriana’s BCC announcements, alongside personalized dashboard mail, vendor questions and replies.

1. **Connect and reconcile.** Keep sending available independently. Request [read-only Gmail access](https://developers.google.com/workspace/gmail/api/auth/scopes) through an explicit admin reconnection, verify the granted scope and mailbox, and confirm the import window before copying mail. Record Gmail message and thread IDs on future successful sends. Reconcile existing sends with exact RFC Message-ID matches where available. Require review for uncertain duplicates. Keep the redacted dashboard copy when a Gmail copy contains a booking link.
2. **Import safely.** Start with a dry run reporting counts only. Exclude draft, spam and trash. Uniquely identify each message by mailbox and Gmail message ID. Process bounded pages, commit a durable cursor only after saving the page, and resume with [Gmail history](https://developers.google.com/workspace/gmail/api/guides/sync). Retry transient failures with backoff. Reconcile periodically and rescan on expired history. Verify Pub/Sub notifications before using them as a sync trigger. Keep credentials, addresses, message content and tokens out of logs. Use private migrations and deny browser database access.
3. **Decide visibility per message.** An exact dashboard reference or an approved MNY label can establish event scope. Link incoming replies through verified parent IDs and participants. Treat subject keywords, a familiar address, or a Gmail thread ID alone as hints. Exclude unrelated mail. Hold uncertain matches for an admin to assign a vendor and event year or dismiss. Record decisions and preserve them on resync. Keep unapproved mail out of staff counts, search, previews and vendor timelines. Render imported bodies as escaped text, remove verification codes and private booking links including quoted copies, and block remote images.
4. **Group conversations.** Use Gmail thread IDs for display after checking individual messages. Store a sent BCC announcement once, with one relationship per confirmed recipient from the sender’s copy. If BCC headers are missing, leave the audience unknown. Never expose fellow recipients on a vendor record or in replies. Keep each response tied to its author. Collapse dashboard outreach by job ID with individual personalized copies available. Offer Inbox, Sent and Needs reply views, plus season, vendor, topic and staff tags. Keep workflow status separate from topic. Leave sending and Gmail read state unchanged.
5. **Acceptance.** Run fake-provider tests for replay, stale cursors, missing BCC headers, shared addresses, mixed threads, duplicate sends, quoted links, access denial, admin review and withdrawal of consent. Demonstrate a single announcement with two private replies and no cross-vendor attribution. Require a separately authorized mailbox smoke test before rollout. Show unavailable metrics until the source is healthy.

Dependencies include [Gmail provider](email/gmail-provider.md), [OAuth](email/gmail-oauth.md), Google consent requirements and a reviewed database migration. Presentation mailbox support, the [retained Outlook API](email/outlook.md) and scheduled delivery waves remain separate decisions.

## B04 Outreach operations and attachments

The three vendor letters support [bulk review and progress](mny/outreach-operations.md#approve-and-process-a-batch). Migration 0029 and the private PDF copies are verified on Supabase. Live Gmail acceptance, mailbox reconciliation and unattended worker operation remain open.

Status: custom-recipient backend tests, Gmail Settings connection, and email loading improvements done locally. Vendor template attachments and the [document library](mny/outreach-operations.md#reuse-a-document) are implemented. Migration 0025, private storage in `document_library/vendors/` and local key configuration are in place. Hosted configuration and live acceptance remain open.

Shared templates, explicit saves, revisions, restricted rendering, controlled tests, durable approved jobs, bounded retries, uncertain outcomes, and vendor milestones are implemented. The December 4 request adds explicit production test sends to a staff-chosen single address while global test mode continues blocking bulk jobs. See [production testing](email/production-testing.md). The December 6 request adds a [Settings connection button](settings/README.md) with accurate live/demo states and skeletons for template lists, editor loading, recipients, and preview rendering. Local checks passed 569 backend and 46 browser tests. Deployment and real Google consent remain separate operations. Do not rerun the retired implementation prompt as new work.

Verify saved-template reload, no-op and stale saves, preserved drafts after errors, navigation guards, representative-vendor rendering, test-mode recipient restrictions, duplicate aliases, current-year eligibility, concurrent claims, restart recovery, and log redaction against real local artifacts. Uncertain delivery requires mailbox reconciliation before recovery. Design an operator recovery workflow only after defining evidence and resend authorization.

Before mass email, verify a reviewed sender and recipient, real provider acceptance and mailbox receipt, worker hosting, campaign selection, and provider rejection/uncertainty recovery. Broader arbitrary-contact bulk campaigns need a defined audience, suppression and unsubscribe policy, and delivery rules beyond current vendor invitations.

Add an explicitly selected current-applicant audience and stage-appropriate messages; the existing invitation audience covers eligible past vendors without a current application. Choose and document a low-volume worker hosting approach, monitoring, and an operator workflow for failed and uncertain deliveries. Preserve single-recipient test sends when live batches are enabled; review any retry or dead-letter recovery against provider evidence before resending.

Verify [attachment delivery](mny/outreach-operations.md#save-and-review-a-template) with the approved provider and recipient during live acceptance. The December 6 request specifies editable staff review for acceptance letters; provider-backed delivery, sent status, and retries remain open. Invitation delivery must never imply vendor acceptance.

Acceptance: PostgreSQL and browser evidence for applicant selection, test sends, bounded retries, and recovery; a reviewed hosting and monitoring procedure; plus the separately authorized single-email checklist in [outreach operations](mny/outreach-operations.md). No automatic resend after ambiguous provider acceptance. Dependencies: B03 for reply matching; B06 for hosting and operational ownership.

### B04.1 Custom outreach segments and communications navigation

Status is in progress. [Vendor segments](mny/2027-vendor-rollout.md) support named lists, per-list membership and automatic exclusions. Year selection is deferred. Add a year selector that scopes segment counts, contacts, exclusions and custom memberships to the chosen season. Verify that switching years preserves saved lists without exposing records from other years. The main directory covers 2027. The invitation template has a separate directory for eligible 2026 vendors. All template editors support inline segment management. The next step is a main Communications page with source tags for Vendors and Presentation contacts. Keep the records separate when email addresses match. Staff should be able to filter by source, open the original record, reuse saved filters, review duplicates and exclusions, and check final recipients before a separately approved send. Decide how Inbox, Outreach and sent Emails fit into that navigation. Depends on B03, B04, B05 and [B10](#b10-shared-contacts-members-tasks-and-reporting).

## B05 Staff roles, audit coverage, and data policy

Status: needs decision.

Define coordinator/admin capabilities, per-record ownership where needed, offboarding ownership, and a least-privilege production database role. Extend verified actor attribution to remaining presentation/email workflow operations. Preserve existing actor UUIDs and vendor milestones; never invent actors for historical data.

Define retention, archival, correction, export, deletion, bilingual requirements, and administrative access to source snapshots and backups. Review existing Supabase function-execution and password-protection advisories against the actual target before changing settings.

Acceptance: reviewed permission matrix and data policy, authorization tests at affected boundaries, immutable operational facts, and no personal data in logs. Reference: [security](SECURITY.md).

## B06 Production monitoring and recovery

Status: blocked on environment review and authorization.

Review hosting plan, database TLS and pool mode, connection limits, prepared statements, restrictive CORS, proxies, documentation exposure, request limits, secrets, worker operation, and deployment recovery. Establish alert ownership, backup ownership, retention, recovery-point and recovery-time objectives, and tested restores in a separate environment.

Acceptance: documented target review, observed recovery results, and explicit authorization for each deployment or credential change. Existing historical deployment notes do not authorize new external writes.

## B07 Vendor decisions and spot assignments

Status: open; acceptance-letter delivery and spot assignment remain open.

Single and bulk status edits and vendor milestone history already exist. Staff can reverse decisions from the three-dot menu, and accepted vendors can open an editable acceptance email draft. Decide how declined applications appear and add durable, provider-backed letter delivery with status and recovery. Keep decisions, payment, assignments, and email outcomes independent.

Add staff spot-assignment workflows using year-scoped inventory. Define capacity, unavailable spots, concurrent assignment conflicts, payment interactions, and before/after assignment milestones. Existing inventory reads and historical links are not an editable assignment workflow.

Vendor self-service request (December 11, 2026): initially, vendors pay by Zelle outside the platform; staff manually verifies and records payment and the authorized number of spots before sending a vendor-specific selection link. Vendors temporarily hold available spots for five minutes and confirm assignments without duplicate bookings. Decide entitlement quantities, link delivery and recovery, refund and cancellation rules, and treatment of existing assignments before implementation. A staff-recorded payment and a confirmed assignment are separate facts. Include staff review and reconciliation for payment or delivery failures. A later phase may add an integrated vendor portal with online payment and fully self-service purchasing; its provider and workflow remain undecided.

Staff should send the selection email from a dashboard button using the existing reviewed email workflow. The permitted quantity reflects the spots requested and paid for, explicitly authorized by staff. A bearer link is acceptable to the user; consider a separately requested email verification code as an additional safeguard, with expiry, attempt limits, and safe recovery. Decide whether verification is required and define partial payment, quantity changes, and multi-spot confirmation behavior.

Local implementation adds staff-authorized quantities, invitation email, separate email-code verification, five-minute holds, and vendor confirmation. See [vendor spot selection](mny/vendor-spot-booking.md). Before live activation, implement and verify shared edge rate and request-size limits, review hosting and email settings, resolve uncertain invitation delivery through a safe operator workflow, and define cancellation and assignment correction. Verify imports and any future assignment writers against live allocation rules. Deployment, shared database migrations, and real emails remain separately authorized.

Timed selection and year-specific maps are implemented locally. Before activation, verify the reviewed map against physical spot numbers, test mobile and keyboard selection, rehearse competing vendors on the deployment target and confirm private test email delivery. Decide how to handle shared inboxes, deliberate hold cycling, layout changes during checkout and permanent invalidation after email or eligibility changes. Acceptance requires an isolated rehearsal with one winner per spot, no cross-vendor disclosures and recovery from lost responses. Depends on the reviewed inventory, migrations 0021 and 0022 and the [booking runbook](mny/vendor-spot-booking.md).

Confirmation reference request (December 15, 2026): decide whether each confirmed booking should receive a durable confirmation number. If adopted, the same reference must survive refreshes and retries, identify the confirmed vendor, year, and spots, appear on the confirmation screen and staff record, and support an authorized confirmation email when that delivery workflow is implemented. Dependencies: B07 booking rules, a reviewed database migration, and B04 for email delivery.

Gmail booking invitations and Resend verification-code delivery are implemented locally, with a separately isolated test workspace and a single-recipient test-mode exception. Review the sending address, verify DNS authentication and delivery events, and account for daily limits and failed or uncertain messages before activation. The test entitlement and simulated payment do not represent a real Zelle transaction.

Self-service acceptance: authorized staff can record and correct externally verified payment and spot entitlement with audit history; revocable vendor-scoped links; server-enforced authorized quantities; atomic holds and confirmations shared with staff assignments; concurrent PostgreSQL tests proving exclusive allocation and expiry; accessible availability and conflict feedback; and documented payment reconciliation and operational recovery. Later integrated payments require verified, idempotent provider processing. Dependencies: B08 for reviewed event inventory and map; B04 for any authorized email delivery; B06 for hosting and monitoring. Provider setup, real payments, delivery, migrations against shared databases, and deployment require separate authorization.

Acceptance: transaction-safe assignment changes, stable audit events, conflict tests, and no carryover of decisions or spots between years. References: [vendors](mny/vendors.md), [database](DATABASE.md).

### B07.1 Vendor selection email signature

Status: done locally. The [vendor email design](mny/vendor-spot-booking.md#vendor-email-design) uses the default Calpulli signature for individual letters, invitations and receipts. Verification codes use the header alone.

Acceptance: preview the header and signature, capture both provider formats, and verify plain text, contact links and private link redaction. The logo ships inline with the message.

### B07.2 Custom vendor signatures

Status: done locally. Staff can create, edit, remove and choose signatures in Templates. Saved vendor templates share the selected signature details. Calpulli is the default. Custom signatures are saved per staff account in the current browser.

Acceptance: preview the chosen signature before sending, omit blank fields, preserve previously sent messages and show the selected signature in both HTML and plain text.

Dependencies: B05 staff permissions and the [vendor email design](mny/vendor-spot-booking.md#vendor-email-design).

### B07.3 Editable vendor emails

Status: done locally. [Templates](mny/vendor-spot-booking.md#editing-vendor-templates) lists six vendor messages and links to existing campaigns under the Vendors tag.

Acceptance: staff can edit subjects and formatted messages, preserve required fields and see saved changes in future emails. Stale revisions are rejected. Saving sends no email.

Dependencies: B07.2 and Alembic revision 0023. The configured Supabase database is at 0024. Application rollout is pending.

### B07.4 Approve the 2027 vendor rollout

Status: needs supervisor decision. Confirm the offered nonfood layouts, pricing by frontage and depth, rear canopy charges, legacy 10 × 15 and 10 × 30 requests, concessions, refunds and charge corrections. Define proof of payment, cutoff time, handling of late replies, conflicting claims, relocation priority and wave order. Confirm whether all payments after December 31, 2026 require regular selection, including returning vendors. Verify receipt dates and exceptions before automating this rule. Acceptance requires a reconciled staff ledger, resolution of prior claims and open invitations, a physical check for overlapping rear clearances and accessible aisles, and agreement across the form, guide and drafts. Depends on B04, B07 and B08. See the [rollout sequence](mny/2027-vendor-rollout.md).

### B07.5 Clarify individual booth requests before payment

Status: open. Help staff ask an accepted, unpaid vendor about unclear measurements or a change from last year without assuming intent. For example, a 20 × 10 request after a 10 × 10 booth could require a wider frontage or a rear extension.

Acceptance: show the original request and verified prior dimensions separately in staff review. Let staff preview a question about width facing customers, depth, and any desired change. Handle missing or conflicting history without guessing. Keep prices, assignments and payments unchanged until confirmed. No automatic email.

Depends on B07.4 and reliable vendor matching. See [vendor outreach](mny/2027-vendor-rollout.md).

### B07.6 Send food vendor invitations separately

Status: deferred until the food vendor application process opens. The Dec 19 invitation list excludes eight food vendors from rows 42–49 of the private Not Applied Yet worksheet.

Acceptance: recheck the eight contacts against current applications, duplicate addresses and prior outreach. Prepare a separate food vendor invitation with the correct application link and deadlines. Preview the final recipients and obtain staff approval before sending.

Depends on the food vendor team's schedule and application instructions. See the [outreach walkthrough](mny/2027-vendor-rollout.md#staff-walkthrough).

## B08 Event workspace and map

Status: open; the legacy spot map and rolling 30-day year-over-year signup trends are implemented locally. Layout confirmation and a year-to-date view remain open.

The initial map reuses the layout and background from the [legacy MNY vendor dashboard](https://github.com/Adamurl/MNY-vendor-dashboard), matches labels to the year-scoped spots API, and treats missing inventory as unknown. Confirm that the layout applies to each event year. Spot editing and saved assignments remain under B07.

Yearly layout request (December 13, 2026): staff will prepare layouts in Figma and code, not through a dashboard editor or copy feature. Store each year's map and spot geometry independently, and render the selected year's saved data. Staff can assign vendors for the new year through B07 and inspect vendors recorded for a spot in past years. Decide how to retire a spot with existing assignments or holds without losing history, and how to handle conflicting historical assignment sources.

Yearly layout acceptance: load reviewed layout data for each year and render it with that year's inventory and recorded vendors. Later-year changes leave earlier maps and assignments intact. The map and booking availability use the same inventory; changes coordinate with active holds and assignments. Verify 2026 and 2027 isolation, historical shared assignments, missing inventory, and concurrent booking conflicts. Dependencies: reviewed 2026 source map and inventory, B07 assignment rules, and a tested database migration. A backlog entry does not authorize changes to a shared database.

The map's top bar displays the Applications page's selected-year metrics: applications, total paid, requested spots, and assigned spots.

Keep Mexica New Year as an event workspace. The Applications page compares the selected event year’s total with prior-year applications through the same date. Add a year-to-date view for application totals and trends. Confirm authoritative map coordinates and add links to vendor records. See B03 for email history and outstanding follow-ups.

Define volunteer, dancer, parking, Día de Muertos, participant, and logistics workflows before adding modules. Consider a cross-event Vendors section only when another event needs it. A shared vendor profile must keep event-specific applications, decisions, payments, and assignments separate.

Acceptance: the initial map displays the reviewed layout, supports accessible spot selection and details, and accurately represents available inventory or its absence. Full event workspace acceptance requires agreed workflows and authoritative map/inventory data. Dependencies: source layout review; B03 and B07 where applicable.

### B08.1 Move the public vendor map to aztecadancers.com

Status: deferred. Serve the [bilingual map and guide](mny/2027-vendor-rollout.md) at the approved main-site address. Preserve existing links, anonymous read-only access and private booking separation. Verify mobile use, Spanish links, PDF delivery, fresh inventory, cache behavior and redirects. Depends on B06, B07.4, site access and separately approved hosting changes.

## B09 Presentation scheduling and coordination

Status: needs decision.

Define coordinator assignment, timezone rules, scheduling conflicts, proposal delivery, signed-contract evidence, payment verification, and booking milestones. Existing status labels alone do not prove contracts or payments.

Add a month calendar distinguishing proposed dates from confirmed bookings, with links to inquiries and an accessible list view. Add presentation notifications for new inquiries, relevant contact messages, new email, and unanswered conversations after matching rules are defined.

Acceptance: explicit booking and conflict rules, timezone cases, accessible calendar/list parity, and correctly scoped follow-ups. References: [presentation domain](presentations/README.md), [email workflow](email/README.md).

## B10 Shared contacts, members, tasks, and reporting

Status: needs decision.

Define ownership and deduplication before introducing shared contacts or organizations. Preserve submitted snapshots and avoid merging people based only on a shared email address. Member management, task assignment, cross-event reporting, and response-time targets require product decisions and measured baselines.

Acceptance: agreed identities, ownership, access rules, and concrete workflows before adding schemas or modules.

## Consolidated sources

Future-work notes were consolidated from the former roadmap, event workspace plan, outreach implementation prompt, PRD, architecture, integration, and security documents. Feature contracts and historical verification evidence remain in their original documents. The old plan paths redirect here so existing links continue to work.

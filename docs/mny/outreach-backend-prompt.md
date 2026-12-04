# Vendor outreach backend implementation prompt

Implement this prompt in the next session. Read the repository AGENTS.md, current working tree, and `docs/mny/vendors.md` first. Preserve unrelated uncommitted changes. Follow the repository's pstack workflow, synchronous SQLAlchemy, staff authentication, Alembic, and verification conventions.

## Outcome

Connect the existing MNY outreach template editor to shared database storage. Only an explicit Save persists edits and changes the server last-updated timestamp. Cancel restores the last saved version. Support a controlled formatted test email, then durable approved vendor batch delivery. Add a vendor timeline of major process events, without logging routine profile edits such as name corrections.

Do not deploy, run production migrations, activate providers, send real emails, or write to a shared database without the target review and authorization required by AGENTS.md. Build and test locally first. Local schema work is authorized by this prompt; production changes are a separate operation.

## Inspect the current implementation

- `frontend/src/modules/outreach/VendorOutreach.tsx`: sample-template index and routing; Save currently updates React memory only.
- `frontend/src/modules/outreach/TemplateEditor.tsx`: editable draft, Save/Cancel confirmation bar, navigation guards, recipient selection, personalized preview, formatting, local attachment cards, test dialog, previous/next controls.
- `frontend/src/modules/outreach/templates.tsx`: template shape and the five supported fields. Keep contact name, vendor name, recipient email, money owed, and spot assignment; exclude social profiles and arbitrary application answers.
- `frontend/src/modules/outreach/outreachApi.ts`: runtime-validated eligibility API and test delivery client.
- `backend/app/modules/mny/outreach.py`: staff-only eligibility, test endpoint, and an existing synchronous per-vendor invitation endpoint. This is not a background batch system.
- `backend/app/modules/mny/email_preview.py`: strict allowed-formatting HTML parser for test messages. No attributes, tracking images, links, or executable content are accepted.
- `backend/app/modules/mny/router.py`: vendor decisions and bulk edits, payment/profile changes where implemented, comments, and submission activity counts. The aggregate `/activity` route is not an actor-attributed operational audit trail.
- `backend/app/modules/mny/stage.py`: the actual stage model, including applied, hold, accepted, declined, and unknown.
- `frontend/src/modules/vendors/components/VendorActivityPanel.tsx`: existing derived/imported events and comments, to extend rather than replace.
- Existing Gmail provider, OAuth, settings, encryption, and email workflow modules. Reuse their boundaries and errors. Do not introduce another email provider or agent framework.

## 1. Shared templates and explicit saves

Design the smallest typed template record needed for the current editor: UUID, name, intended audience, subject, validated formatted body, selected supported fields, created/updated timestamps, optimistic revision, and authenticated staff actor IDs where appropriate. Choose one canonical body representation; preserve the current formatting and generate a consistent plain-text fallback. Do not store arbitrary browser HTML unsanitized.

Create a reviewed Alembic migration and explicitly register models with Alembic metadata. Never create tables at application startup. Follow existing private-table ownership/RLS patterns: anonymous and browser roles must not expose template contents or vendor data. No client service-role credentials.

Provide staff-only list, get, create, and update endpoints with bounded pagination and input sizes. Use server timestamps and concurrency protection: an update supplies the revision it edited; stale saves return 409 without overwriting someone else's work. A no-op save should not invent a new edit timestamp. Create a new template only when its draft is explicitly saved; do not persist an empty placeholder simply because New template was clicked.

Connect the UI through Zod-validated API responses. Keep the saved baseline separate from the editable draft. Typing, formatting, field selection, and previewing must not write to the API. Save performs one request; keep the draft and confirmation bar on errors. Cancel restores the baseline. Update last-edited only from a successful response. Guard back/next/sidebar navigation, browser Back/Forward, and tab close when there are unsaved changes. Deep-linked UUID templates must load after refresh. Remove sample-data behavior from the production path rather than quietly falling back on load errors.

Attachments remain local-only for this phase. Do not upload or claim delivery of files. Explicitly distinguish a local attachment selection from database template persistence. Real attachment storage/delivery needs a separate authorized design covering access, type/size limits, lifecycle, and provider limits.

## 2. Formatting, variables, and controlled test delivery

The existing `POST /api/v1/mny/outreach/test` already supports subject, body_text, optional validated recipient, and optional restricted body_html. It prefixes `[TEST]`, reports mock mode honestly, and does not change invitation history. When server email test mode is enabled, a different recipient must be rejected before invoking the provider. With test mode off, a valid staff-chosen test address can be used without a configured default; provider readiness still gates sending. Preserve these guarantees.

Use the same template rendering for previews, tests, and approved sends. Preserve bold, italic, underline, ordered/unordered lists, and indentation. Keep a plain-text fallback and reject unsupported HTML and unresolved variables. Safely escape variable values. Handle tokens split across formatting nodes deliberately. Define explicit behavior for missing money owed/spot assignment; do not silently send unavailable-value placeholders or infer financial values from old applications. Use authoritative current operational data when available.

For a saved-template test, prefer rendering the saved revision on the server from the selected representative vendor. If an unsaved-draft test is retained, label it explicitly and validate it with the same renderer. Previewing and test delivery must not silently save changes. Report the actual allowed recipient and provider outcome; never show mock, failed, or uncertain delivery as sent. Exclude attachments until their delivery is implemented.

Document required configuration from the actual Settings/provider code: provider choice, OAuth connection or refresh credentials, sender, encrypted token storage where used, test mode, and test destination. Do not print token values, email bodies, or private environment files. Do not enable live mode merely to make a test pass.

## 3. Durable batch delivery

Do not loop over the existing synchronous send endpoint from the browser. Add a durable job/outbox mechanism and a separately runnable worker consistent with the monolith. Use the simplest justified infrastructure; explain any new dependency and update the lockfile through uv.

An explicit approval records the selected template revision, event year, eligible vendor IDs, approval actor/time, and an idempotency key. Validate the selection server-side; never trust client-supplied addresses, amounts, spot assignments, or eligibility. Recheck eligibility at execution time, including duplicate historical email aliases and current-year applicants.

Persist per-vendor queued, claimed, sent, failed, and uncertain states. Claim work atomically, send outside long database transactions, and finalize the outcome in a short transaction. Keep database sessions task-local. Account for crashes before/after provider acceptance. Use bounded retries only for confirmed safe-to-retry failures; uncertain outcomes require provider reconciliation or operator recovery, not blind resend. Preserve the existing no-duplicate guarantees and define migration/reconciliation of historical `responses.outreach` claims.

Expose staff-readable job progress and per-vendor outcomes without logging content. Batch approval, template revision, and intended recipient count must be reviewable before dispatch. Do not mark a vendor accepted just because an invitation was sent.

## 4. Major vendor events only

Persist structured domain events for process milestones:

- Application received, with imported history clearly distinguished from new tracked events.
- Stage transitions: accepted, declined, hold, and a return to applied when supported.
- Approved vendor email queued, successfully sent, failed, or delivery uncertain.
- Payment marked/cleared or spot assignment changed only where those operational actions actually exist and are included in the approved implementation scope.

Do not create timeline events for routine names, contact details, categories, website/social links, editor keystrokes, cursor formatting, previews, or template typing. Test emails should not appear as real vendor outreach. Reuse existing staff comments without duplicating them into synthetic audit events.

Each event should have an immutable ID, vendor/year, server timestamp, authenticated staff UUID (or explicitly identified worker/system actor), event type, and minimal operational metadata. For a stage transition, store before/after stage; for email outcomes, store job/template revision and delivery correlation/status, not message bodies, full application answers, tokens, addresses, or raw provider errors. Never accept actor identity from the browser.

Write stage changes and their events in the same transaction. Repeating an idempotent action must not create duplicate events. Record only facts established by the operation: provider uncertainty is not a sent event. Define actor attribution for single decisions, bulk decisions, and worker outcomes. Existing historical timestamps without reliable actor identity must not be given invented actors.

Add a staff-only paginated event API and merge those events into the vendor detail timeline alongside existing comments/imported events. Ensure stable ordering and no duplicate historical events. Use structured redacted server logs for failures; keep domain history separate from debug logs.

Decide template and event migrations together or separately based on actual coupling. Keep each migration reviewable and validate upgrade/downgrade against a fresh dedicated PostgreSQL database ending in `_test`.

## Acceptance and verification

- Editing makes no template-write request; Save persists once and reload shows the saved data/timestamp; Cancel restores the saved data.
- Failed/stale saves preserve the draft and show actionable errors; no-op saves do not fabricate edits.
- Unsaved navigation works for top-bar back/next, sidebar, browser Back/Forward, refresh, and close.
- No anonymous, non-allowlisted, or browser-role access to protected records; actors are derived from verified staff tokens.
- Preview and test render the same escaped, supported formatting; invalid HTML, email headers/addresses, unknown variables, and missing operational data are tested.
- Test mode cannot be bypassed with a custom address. Mock mode never claims delivery. Verify tests using fake provider boundaries before any separately authorized real test.
- A repeated batch approval, duplicate alias, current applicant, worker restart, transient failure, and ambiguous provider response cannot trigger an unsafe duplicate send.
- A real stage transition produces exactly one attributed timeline event; a name correction produces none. Bulk actions and email outcomes have the same guarantees.
- Do not log message bodies, application responses, secrets, or personal contact details. Assert logs do not leak these on error paths.
- Run committed-lock dependency checks, Ruff, formatting, pytest, frontend build/formatting, and browser journeys using existing repository commands. Run required PostgreSQL/migration tests only on a dedicated `_test` database; report unavailable checks.
- Inspect the diff and refresh API/schema/operation documentation. Do not claim CI, live provider delivery, deployment, or production migration success without observing it.

Deliver the local implementation, test evidence and remaining environment limits, migration review notes, and a concrete manual checklist for one separately authorized test email (target address, template/revision, representative vendor, preview, provider mode, and actual outcome verification).

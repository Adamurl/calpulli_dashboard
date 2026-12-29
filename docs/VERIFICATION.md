# Verification record

## 2026-12-29 Named vendor letter batches

Verified upgrade to 0029, schema comparison, downgrade to 0028 and re-upgrade on isolated PostgreSQL. All 766 backend tests passed, including a complete 78-recipient invitation run with simulated delivery, changed eligibility, concurrent duplicate protection and approver-only progress. Ruff, the frontend build and 38 focused Chrome checks passed. Docker was unavailable locally.

After authorization, applied 0029 to the configured Calpulli project. Verified RLS and browser role restrictions for jobs, deliveries and vendor email templates. No jobs or deliveries existed at migration time. Both PDFs were uploaded to the private vendor library and verified byte for byte. Saved the reminder with both attachments and preserved its custom wording and signature. A read-only preview using the updated code and configured database rendered 78 invitations, 18 reminders and 4 returning-vendor letters. No real emails were queued or sent by these checks.

## 2026-12-29 Vendor release candidate

The isolated candidate excluded ongoing bulk send history work and retained the schema through 0028. The fresh PostgreSQL upgrade and schema comparison passed, along with Ruff, 754 backend tests, frontend formatting and build, 62 navigation assertions and 113 focused Chrome tests. Browser checks used fictional records and simulated delivery. The built guide and attachment had identical SHA-256 hashes. Docker was unavailable locally for Compose validation.

The approved correction to one existing 2027 authorization was verified separately. The confirmed spot permits a rear extension. Readback confirmed one front spot at 20 feet deep with unchanged payment data, assignment and invitation. A completed booking cannot select additional spots. No email was sent.

## 2026-12-29 Bulk send table and preview

On a fresh local PostgreSQL database, Alembic found no schema drift and 754 backend tests passed. After updating automatic status checks for filtered batches, all 34 focused outreach and database access tests passed again. Ruff, the frontend build, changed-file formatting, 62 navigation assertions and 32 Chrome tests passed.

Checked the [local preview](mny/outreach-operations.md#check-bulk-sends) on desktop and mobile. The preview used seven fictional batches and made no API requests during the tested flow. Browser tests also covered old links, search, filtered totals, automatic updates and a last page that disappears as sends finish. No production deployment, Supabase writes or email delivery were part of this UI change.

## 2026-12-29 Supabase bulk send storage

Verified that the configured database and Supabase Auth point to Calpulli Tonalehqueh. Applied Alembic revision 0028 through the Supabase migration tool after checking revision 0027 and the existing private tables. Readback confirmed revision 0028, `mny_outreach_jobs.template_name`, and `mny_outreach_deliveries.subject` and `body_text`. Row-level security remains enabled on both tables and `mny_vendor_events`. Neither browser role has direct read or write access.

Before and after the migration there were zero bulk jobs and zero delivery rows. Vendor activity contained 46 sent and 3 failed email events. These are separate from the batch totals. No message bodies were inspected, no data was backfilled and no email was sent. Application and worker deployment remain separate.

## 2026-12-29 Template recipient segments

All 753 backend tests passed using a dedicated PostgreSQL test database. Coverage includes rejecting incompatible segments, respecting automatic exclusions in custom lists and stopping delivery after a membership change. Ruff, Prettier and the frontend build passed. All 21 focused Chrome tests passed, including inline membership editing, draft preservation, narrow screens, first-save selection and individual review with simulated delivery. Checked the three defaults in the local preview with fictional contacts. The staff directory check was read-only. No live delivery, membership updates or deployment occurred.

## 2026-12-29 Vendor bulk send history

The full backend suite passed 753 tests on isolated PostgreSQL. After refining older message handling, all 26 outreach job tests passed on a second fresh database. The tests cover 100 simulated recipients, concurrent workers, retries, interrupted sends, mixed outcomes, saved messages and access by approver. Migration 0028 passed upgrade, schema comparison, downgrade to 0027 and re-upgrade. Locked sync and Ruff passed.

The frontend build, focused formatting checks and 23 Chrome tests passed. All three history tests passed again after the failure wording changed. The browser used synthetic data, including a mobile refresh from queued to sent. No live delivery, shared migration or deployment was performed.

## 2026-12-29 Vendor Outreach letters

Checked the three numbered templates, signature, links and PDF in local Chrome with fictional vendors. The approved attachment matches the public PDF byte for byte. All 18 focused browser tests passed, including English and Spanish map references, stale edits and confirmation before individual delivery. The frontend build, Prettier, Ruff and isolated PostgreSQL checks passed. The backend suite passed 741 tests before the final historical matching checks. Follow-up tests covered conflicting 2026 numbers, prior campaign attempts, an application arriving between preview and delivery, and duplicate sends. All delivery tests used a fake provider. The public host still returned HTML for the guide and 404 for the map API when checked. No deployment, live message or payment update was performed for the template changes.

## 2026-12-28 Mexica New Year email history

The local staff history passed 56 focused backend tests using isolated PostgreSQL revision 0025, 20 browser tests with synthetic mail and 62 navigation assertions. The frontend build and Ruff checks passed. Chrome checks at 1280 and 390 pixels covered the sent table and mobile filters. No live mailbox access, provider changes, production import or delivery took place.

Two independent [B03](BACKLOG.md#b03-mailbox-ingestion-and-follow-ups) design probes were rerun. Neither finding was dropped.

| Probe | Observed output | Required behavior |
| --- | --- | --- |
| Sol, fake Gmail provider returning a successful individual send | `provider message ID persisted: False` and `provider thread ID persisted: False` | The import cannot assume old dashboard sends have Gmail IDs. Match by exact recorded identifiers where available and review ambiguities. |
| Terra, synthetic two-vendor thread assigned by any matching address | Both synthetic vendor histories contained both private quotes | Associate each message separately and hold ambiguous matches for admin review. This demonstrates a proposed rule’s failure, not an observed disclosure. |

## 2026-12-24 PDF cards and automatic document storage

Locked sync, Ruff, 689 backend tests on isolated PostgreSQL, the frontend build, focused formatting checks and 32 Chrome tests passed. A two-page test PDF verified that the thumbnail showed page one. Browser checks covered automatic upload, cancel, retry, cross-draft reuse and the toolbar layout on small screens. Storage tests used a simulated private bucket for all supported file types. No live files were uploaded, messages sent or changes deployed.

## 2026-12-24 vendor email toolbar and links

Locked sync, Ruff, 673 backend tests on isolated PostgreSQL, the frontend build and 29 focused Chrome tests passed. The checks covered safe link rendering, plain-text URLs, rejected destinations, protected booking fields, one-time signatures and saved template links. Desktop and phone layouts were checked using local fixtures. Delivery was simulated. No deployment or live email occurred.

## 2026-12-24 vendor attachment picker

The frontend build, focused formatting check, and 27 Chrome tests passed. Mocked tests covered selecting and reusing PDFs, canceling draft changes, mixing device and library files, preserving template attachments, and retrying a partially completed upload. Desktop and mobile checks confirmed the selection tray and attachment cards stayed visible above the action bars. No live documents were uploaded, vendor messages sent, or application deployed for these checks.

## 2026-12-24 shared document library

The private `document_library` bucket replaced the empty `vendor-documents` bucket. The server key in the ignored local backend environment authenticated successfully. Storage readback and a separate metadata query confirmed the new bucket is private and the vendor folder exists. The vendor API listed no documents for the empty folder. The shared bucket uses project limits and the vendor API retains its PDF and size restrictions. No vendor files were uploaded or emailed.

## 2026-12-24 vendor attachments and shared PDFs

After explicit target approval, Alembic upgraded the configured Calpulli Supabase database from 0024 to 0025. The private `vendor-documents` bucket was created with a 2,500,000-byte limit and a PDF-only allowlist. Readback confirmed the migration, attachment and signature columns, zero browser grants on the template and job tables, Storage row-level security, no object policies and an empty bucket.

Locked sync, Ruff, 644 backend tests on isolated PostgreSQL, the frontend production build and 25 focused browser tests passed. Tests used simulated Storage and mail providers. The backend lacked a Storage key, so no live file was uploaded or email sent. No hosted deployment or CI run was performed.

## 2026-12-24 spot authorization on vendor applications

A fresh local PostgreSQL database upgraded to 0023, then 0024 with synthetic active and zero authorizations, an application without authorization and a hold. Downgrade restored both authorization records exactly and preserved the hold. Re-upgrade and Alembic check passed. Locked sync, Ruff checks and 634 backend tests passed on a dedicated test database. The configured Supabase database upgraded to 0024. The migration verified the copied fields before removing the old table. A separate query verified one authorization, 180 assignments, the validated allocation foreign key and vendor row-level security. No hosted deployment or CI run was performed.

## 2026-12-24 shared migration and vendor error dialogs

After confirming the configured Supabase project and checking existing records for constraint violations, Alembic upgraded the shared database from 0020 to 0023. A separate query confirmed both test workspace constraints were validated, the invitation deadline column exists and row-level security is enabled on the vendor template table. Neither anon nor authenticated has direct read or write access.

The production frontend build and eight focused browser tests passed. They covered failed and uncertain invitations, template validation, and preserving a vendor draft after dismissing a delivery error. The tests used simulated delivery. No application deployment or email send occurred.

## 2026-12-24 vendor email templates

A fresh local PostgreSQL test database migrated to 0023, rolled back to 0022 and migrated again. Alembic check found no drift. Ruff and 633 backend tests passed, including a captured invitation and rejection of a stale preview. After the hold and denial wording changed, 13 focused email tests passed. The frontend build and six focused browser checks passed with fixture data. No live email, shared migration, deployment or CI run was performed. Docker was unavailable for Compose validation.

## 2026-12-21 vendor checkout

A fresh local PostgreSQL database migrated through 0022 and passed Alembic check. Locked sync, Ruff and the backend suite passed (623 tests). After adding the rehearsal fixture and extending captured-mail checkout, 28 focused booking and workspace tests passed. The setup command ran twice on isolated fictional data. The frontend production build, focused Prettier check and ten Chrome tests passed. Browser tests used preview data and mocked API responses. PostgreSQL tests used captured email. No live send, shared migration, deployment or CI run was performed. Docker was unavailable for Compose validation.

## 2026-12-13 vendor booking delivery and test workspace

This commit routes booking invitations and verification codes through Resend, adds reusable invitation copy, and reserves event year `9999` with synthetic spots for isolated test vendors. The single configured test recipient is enforced independently of live-email mode. Ruff passed, the frontend production build passed, and the full backend suite passed **494 tests** with **126 database and external-service integration tests skipped** when no PostgreSQL test URL was supplied. A focused run against a dedicated migrated PostgreSQL `_test` database passed **40 tests**. PostgreSQL migration 0021 and production deployment/configuration remain pending. The current production booking endpoint returned HTTP 503 during pre-deployment checks; no production test vendor or email was created/sent.

## 2026-12-13 spot map update

With staff authorization, the configured Calpulli Supabase database was upgraded from Alembic revision `0016` to `0020`. The map backfill saved 192 positions for each of 2026 and 2027 and created 192 free 2027 spots without copying prices or assignments. Read-only verification found no coordinate differences between years, and the count of 2026 vendor–spot links remained 180. The 2026 inventory and the reviewed drawing each had 192 matching labels, with no duplicate labels. The backfill was exercised first against a fresh dedicated PostgreSQL test database. This record does not imply deployment of the local application changes.

## Completed local checks

The current suite passed **61 tests**, with **five isolated PostgreSQL integration tests skipped**. Ruff lint and formatting passed across 40 Python files. These checks used preinstalled Python packages, not a locked installation. Local PostgreSQL initialization remains unavailable because `initdb` cannot resolve the process user.

Tests cover historical parsing and stable identities, strict new-form validation, protected routes, Wix normalization and safe errors, migration ownership, and PostgreSQL behavior when a separate test database is supplied. Independent review confirmed the historical identity-collision fix and found no additional issues in the final schema ownership, authentication, and import code review.

## Completed live Supabase work

On 2026-11-10, the authorized MCP operations targeted the verified **Calpulli Tonalehqueh** project. Existing presentation table names and Alembic history were absent before application.

- Applied the repository-generated schema SQL through Supabase migration history. Alembic revision is `0003`.
- Created `presentation_requests`, `presentation_import_batches`, and `presentation_activities`.
- Enabled RLS and revoked browser-role table privileges on those three tables and `alembic_version`. Live checks found no SELECT, INSERT, UPDATE, or DELETE privileges for `anon` or `authenticated`.
- Imported **883 historical requests**, **883 creation activities**, and **one import batch** from 896 CSV rows, skipping 13 blank rows. The source CSV remains private and unchanged.
- Compared every normalized field, source identity, source row number, and original JSON field of all 883 imported records against the source; all matched.
- Replayed the first import chunk and observed zero inserted requests and activities. Database source-identity uniqueness remains enforced.
- Confirmed one creation activity per imported request and `status=unknown` on all historical requests. Unknown event timezones remain NULL. Unsupported dates and guest counts retain their exact source text.
- Existing vendor tables retained their before/after counts: 148 vendors, 192 spots, 180 vendor-spot assignments, and three user-role records. None was modified by these migrations or imports.

The direct Python importer is an atomic whole-file operation. The authorized MCP import used resumable chunks of at most 40 records. Each SQL statement atomically inserted its requests and matching activities and updated counters. Final batch counters are 896 rows, 883 imported, and 13 skipped.

Alembic autogeneration now reflects only registered application tables. This prevents proposing removal of unrelated vendor tables in the shared project while retaining drift checks for owned columns and constraints.

## Existing project advisories

Before and after these changes, Supabase reported public and authenticated execution of the existing `is_admin` SECURITY DEFINER function and disabled leaked-password protection. These findings were not introduced or changed by this work:

- [Anonymous function execution advisory](https://supabase.com/docs/guides/database/database-linter?lint=0028_anon_security_definer_function_executable).
- [Authenticated function execution advisory](https://supabase.com/docs/guides/database/database-linter?lint=0029_authenticated_security_definer_function_executable).
- [Password protection guidance](https://supabase.com/docs/guides/auth/password-security#password-strength-and-leaked-password-protection).

The four new RLS-without-policy informational notices are intentional. Browser access is disabled; the trusted backend uses its protected routes. No permissive policy was added to silence a notice.

## Remaining acceptance checks

- Generate and review `backend/uv.lock`, then verify locked dependency installation on Python 3.12. No lockfile was fabricated.
- Run the five PostgreSQL integration tests against a separate `_test` database, including fresh migrations and schema drift checks. Do not point the test suite at real application data.
- Run Docker Compose validation, build, startup, health, and readiness checks; Docker is unavailable in this environment.
- Observe GitHub Actions with the generated lockfile and test PostgreSQL.
- Review a fictional Wix request preview, verify typed field mapping and stable provider IDs, configure a hosted HTTPS endpoint, and test delivery before activation.
- Review hosting, database pool mode, secrets, and the selected plan before any deployment.

No Vercel deployment, Wix activation, Gmail integration, Events module, or frontend is part of this delivery. Local Git metadata writes and shell network access are restricted; the GitHub connector also returned HTTP 403 for repository writes during packaging. Prepared commits and a Git bundle preserve the work if publishing remains blocked.


## Email workflow local verification

The email workflow was implemented on `feature/presentations-history`, the existing presentations branch, rather than the foundation-only `main`. No remote code, production database, mailbox, Wix configuration, or credentials were changed.

Observed checks for this change:

- Ruff lint and formatting pass.
- The final pytest run reports **128 passed, 5 skipped** with `TEST_DATABASE_URL` unset. The skipped tests require PostgreSQL. This includes 67 workflow and Gmail adapter tests.
- Focused mypy inspection of the seven new email Python modules passes. Whole-app mypy reports six existing errors in the legacy importer and environment-loaded Settings construction. A clean archive of the branch baseline reproduces the same six errors. Mypy is not a configured CI dependency.
- Alembic offline upgrade SQL generation through 0004 passes. This does not prove migration execution or metadata parity on PostgreSQL.
- JavaScript syntax checks pass for the staff panel and browser runner.
- Fresh PostgreSQL execution is unavailable: local `initdb` cannot resolve effective user ID 501, including after escalation. No application or external database was used as a substitute.
- `uv sync --locked` is unavailable because uv is absent. A temporary uv installation attempt failed because package DNS resolution is unavailable. The branch still has no `backend/uv.lock`; locked CI and Docker builds remain blocked.
- Docker/Compose is unavailable because Docker is not installed.
- Browser execution was attempted. The Playwright connector reports its Chrome extension missing. Direct Playwright launch of local Chrome exits with SIGABRT, including after escalation. Computer use reports no available browser. The repeatable runner is `backend/tests/browser/email_workflow.mjs`; it has not passed in this environment.

Tests ran under the available Python 3.14 runtime. CI targets Python 3.12. Gmail provider tests mock all HTTP and do not send real mail. Workflow service tests use SQLite and do not verify PostgreSQL row locking or migration execution. Live Gmail OAuth and redirected delivery still require an authorized smoke test.

## Historical operations local verification

Migration 0005, operational records, positional source evidence, guarded staging/reviewed apply, and a protected business-only read endpoint are implemented. Final backend run: 155 passed, 33 PostgreSQL integration tests skipped. Ruff lint/format and offline Alembic SQL generation pass. Five private CSV dry runs retain 361 overlapping event rows. No real CSV import or live migration was performed.

The confirmed project is siaxqqewpiowfrxfdpkl and the ignored backend/.env contains the user-supplied connection. DNS resolution failed for Supabase and an unrelated external domain, including after escalation; authentication was never reached. Local PostgreSQL initdb cannot resolve UID 501. PostgreSQL migration execution, live RLS privileges, and drift checks remain unverified. uv and Docker are unavailable; no locked-sync or Compose pass is claimed. See [operational import handoff](presentations/operations-import.md).


## Authorized Supabase migrations on November 11, 2026

The user authorized applying pending migrations to project `siaxqqewpiowfrxfdpkl`. Reviewed Alembic-generated SQL for `0004` and `0005` was applied sequentially through the connected Supabase migration tool. Each transaction locked and checked the expected prior application revision. Live read-back reports `0005`.

Migration `0004` had an incorrectly expanded activity constraint name. The upgrade and downgrade now use `op.f` for the existing full name. Two offline SQL regression cases reproduced the failure before the fix and pass afterward. The full backend run reports 157 passed and 33 PostgreSQL tests skipped; Ruff lint and formatting pass.

Live read-back verified five new private tables, RLS enabled, no browser policies, denied SELECT/INSERT/UPDATE/DELETE access for anon/authenticated, the new activity columns, and the composite operations/evidence foreign key. Counts remain 883 requests, 883 activities, three Auth accounts, and three admin-role rows. Fourteen template seeds are present and disabled; no messages, tasks, operational import rows, or operations exist. No user accounts or roles were removed, no CSV was imported, and no email was sent.

Fresh local PostgreSQL execution remains blocked because initdb cannot resolve OS user ID 501, including outside the sandbox. The local backend cannot resolve Supabase DNS, so full Alembic drift checking and backend-to-Supabase credential verification remain pending. uv and Docker are unavailable. Connector migration success does not establish password sign-in, local API connectivity, or CI success.

## Outlook frontend removal, December 4, 2026

`npm run build` and `npm run format:check` passed in `frontend/`. The build reports dependency annotation and bundle-size warnings. `npm test -- tests/home.spec.ts` attempted four tests, but Chrome exited with SIGABRT at launch before assertions ran. Browser behavior remains unverified in this environment. Static inspection found no Outlook imports or calls in `frontend/src`. The backend Outlook routes and credentials were not changed.

## Production custom-recipient email tests, December 4, 2026

Implemented `EMAIL_ALLOW_CUSTOM_TEST_RECIPIENTS`, copied explicit-test provider settings, staff-only outreach capabilities, and administrator Gmail test validation/receipts. `EMAIL_TEST_MODE=true` continues redirecting ordinary delivery and blocks approved vendor jobs. No dependencies or migrations were added.

Observed on Python 3.12.16:

- `uv sync --locked` passed with `UV_CACHE_DIR=/private/tmp/calpulli-uv-cache` because the default cache is sandbox-restricted.
- `uv run ruff check .` and `uv run ruff format --check .` passed across 135 Python files.
- Fresh `alembic upgrade head` and `alembic check` passed on a disposable local PostgreSQL database named `calpulli_email_test`.
- The full suite with that isolated `TEST_DATABASE_URL` passed **562 tests, none skipped**. One existing Starlette/httpx deprecation warning remains.
- The new 37-case production test suite inspects MIME through a fake Gmail HTTP transport, verifies chosen recipients and normal redirection, rejects invalid input and unauthorized access, and checks safe provider failure handling and encrypted credential selection. An independent read-only reviewer also ran those 37 cases and reported no correctness or security findings.
- OpenAPI and JSON Schema snapshots were regenerated from synthetic settings. This also brings previously stale outreach job/template and vendor-stage declarations into sync. Local documentation link targets and whitespace checks passed.

No real OAuth exchange, production configuration inspection, real email, deployment, or CI observation occurred. Docker is unavailable, so Compose execution was not run. The approved sender for the next reviewed production test is `vendors@aztecadancers.com`; destination, content, deployment target, and live authorization remain required. Follow [production email testing](email/production-testing.md). No frontend code changed in this task; browser tests were not rerun.

## Gmail Settings and email skeletons, December 6, 2026

Implemented the live Settings Gmail connection section, shared live/demo account page, typed administrator status, same-origin OAuth cookie handling, validated Google navigation, and clean return to Settings. Added shape-matched outreach list/editor/recipient/preview skeletons and independent retries. Existing presentation-template table skeletons are preserved. No migration, dependency, credential, or live mailbox change was made.

Observed checks:

- Before changes, the delayed template list showed **No matching templates** while loading and contained zero skeletons. The fixed page shows six placeholder rows and no empty message during loading.
- Locked dependency sync, Ruff, backend formatting, frontend build and full frontend formatting checks passed. Existing dependency annotation, bundle-size, and Starlette/httpx deprecation warnings remain.
- The initial full backend run started before the explicit migration-preparation step and reported one contact webhook failure with 503 responses. After applying `alembic upgrade head` to the disposable `calpulli_settings_test` database and verifying `alembic check`, the full run passed **569 tests, none skipped** on Python 3.12.16. No code change was needed for that test-environment preparation.
- The combined Chrome suite passed **46 tests** across Gmail Settings, email loading, existing outreach, authentication, and home navigation. New coverage includes cookie receipt before Google navigation, no automatic connect, missing setup, denied/expired sessions, invalid destinations, callback status confirmation, delayed rendering, stale preview suppression, independent retries, preserved drafts, mobile widths, and reduced motion. Fictional API fixtures were used. Existing auth tests emit expected local proxy failures when exercising pages without a backend on port 8000; assertions passed.
- Desktop/mobile Settings and editor skeleton screenshots were inspected. The Settings page fits a 390px viewport without horizontal overflow. Browser execution used escalation because sandboxed Chrome launch is restricted.
- Independent review found no correctness or security issues and ran 44 backend settings/production-email tests. Comment review reported no findings.
- API snapshots were regenerated from synthetic settings, local documentation links were checked, and the final diff passed whitespace review.

No real Google consent, external credential change, email send, production configuration verification, deployment, or CI run was performed for this change. Initial server OAuth prerequisites and Gmail administrator membership still need to be configured before the connection button can complete consent.

## 2026-12-29 · Nonfood vendor outreach and booth placement

- Ran locked dependency sync, Ruff checks and formatting, then the full backend suite on a dedicated local PostgreSQL test database. All 735 tests passed. The existing Starlette TestClient deprecation warning remains.
- Migrated a fresh database through 0026 and ran Alembic check. Rehearsed downgrade to 0025 and upgrade on a separate synthetic 2027 layout. There were 176 numbered spots, 97 allowing extensions and 79 front-only. No shared schema changes, payment writes, deliveries or publication.
- The frontend production build and Prettier check passed. Vite reported large assets. The full Chrome run recorded 165 passes and 12 failures. A focused run passed all 33 checks, including the three earlier failures in vendor header, approval preview and document selection. The nine remaining failures also occurred on an isolated copy of commit d98a1d9. These cover three presentation checks and six vendor list, profile, navigation and bulk-edit checks. No CI result was observed. Docker was unavailable for Compose validation.
- Verified the local public preview rendered 176 numbered markers, served the PDF, and showed the draft segment page and manual booth controls with sample data. See [staff rollout](mny/2027-vendor-rollout.md).

## 2026-12-29 · Vendor segment directory

- Applied 0027 on a fresh local PostgreSQL test database after 0026. Alembic found no drift. Downgrade to 0026 and reapplication passed. The locked environment check, Ruff checks and all 737 backend tests passed.
- All 18 Chrome tests covering segments, outreach and navigation passed with synthetic records. The frontend build, changed-file formatting checks and 62 navigation assertions passed. Docker was unavailable and CI was not observed.
- Applied approved migration 0027 to the configured Supabase database. Verified revision 0027, row-level security and denial of browser-role access on both new tables. A read-only directory check returned all four automatic lists. No live membership edits, email delivery or application deployment.

## 2026-12-29 · 2027 segment scope and payment email

- Verified 2027-only membership, historical placement checks and payment email preview with fictional records. The full backend suite passed 738 tests. All 25 template and segment tests passed again after clarifying the instructions for existing selection links.
- The production frontend build, changed-file formatting, backend Ruff checks and 33 Chrome tests for outreach, segments and booking access passed. No deployment or email delivery was performed.

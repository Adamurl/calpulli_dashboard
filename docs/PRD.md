# Product requirements

## Product purpose

Calpulli Platform brings presentation requests, communications, and cultural-event coordination into one staff workspace. Its users include presentation coordinators, organization leaders, and event coordinators.

## Implemented scope

The repository contains a FastAPI modular monolith, typed settings, synchronous SQLAlchemy, PostgreSQL, Alembic migrations, structured logs, request IDs, health endpoints, Docker development configuration, tests, and CI configuration.

Presentation workflows include historical and current requests, original source snapshots, protected list/detail and update routes, imports, activity, email drafts and approvals, and normalized Wix ingestion. Gmail sending and encrypted OAuth connection support are implemented. Incoming Gmail synchronization is not implemented.

MNY supports year-scoped vendor applications, historical imports and inventory, staff edits, decisions, comments, attributed milestones, shared outreach templates, and durable approved delivery jobs. Frontend screens provide staff workflows. The Outlook frontend is removed; backend Graph routes remain.

Staff access uses verified Supabase user identity and a server allowlist. Health stays public, while Wix ingestion uses separate form IDs and body secrets. Implementation does not establish live activation or successful deployment. See [verification](VERIFICATION.md) for dated evidence and [feature documentation](README.md) for contracts.

## Domain requirements

Preserve nullable historical fields and original answers. Imports and webhook retries must be idempotent. Validate external submissions and authenticate record access. Keep vendor decisions, payment, assignments, and email delivery independent. A presentation status alone does not prove a signed contract or received payment.

Email delivery requires explicit approval and honest provider outcomes. Unknown delivery must not trigger a blind resend. Private data and credentials must remain inaccessible to anonymous and browser database roles and excluded from logs.

## Future scope and decisions

All future requirements are maintained in [the backlog](BACKLOG.md). It covers verification, Wix activation, mailbox ingestion, outreach attachments and recovery, staff roles, production operations, vendor assignments, event workspaces, presentation scheduling, and shared capabilities. Backlog entries do not authorize external operations.

## Acceptance

Use committed-lock dependency checks, Ruff, formatting, and pytest. Verify schema changes and concurrency on a dedicated PostgreSQL database ending in `_test`. Validate frontend builds and changed user journeys. Report skipped checks and environment limits. Observe actual CI, provider delivery, and target migrations before claiming their success.

The product does not currently target a public customer portal, general-purpose CRM, independent microservices, or a full accounting system.

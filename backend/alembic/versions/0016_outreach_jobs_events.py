"""Add private approved outreach jobs, delivery claims, and vendor milestones."""

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision = "0016"
down_revision = "0015"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "mny_outreach_jobs",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("idempotency_key", sa.Uuid(), nullable=False, unique=True),
        sa.Column("approval_fingerprint", sa.String(), nullable=False),
        sa.Column(
            "template_id", sa.Uuid(), sa.ForeignKey("mny_outreach_templates.id"), nullable=False
        ),
        sa.Column("template_revision", sa.Integer(), nullable=False),
        sa.Column("event_year", sa.Integer(), nullable=False),
        sa.Column("subject", sa.String(), nullable=False),
        sa.Column("body_html", sa.Text(), nullable=False),
        sa.Column("approved_by", sa.Uuid(), nullable=False),
        sa.Column("approved_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("intended_count", sa.Integer(), nullable=False),
        sa.CheckConstraint("event_year BETWEEN 2001 AND 9999", name="year_range"),
        sa.CheckConstraint("template_revision > 0", name="positive_revision"),
        sa.CheckConstraint("intended_count BETWEEN 1 AND 100", name="recipient_count"),
    )
    op.create_table(
        "mny_outreach_deliveries",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("job_id", sa.Uuid(), sa.ForeignKey("mny_outreach_jobs.id"), nullable=False),
        sa.Column("vendor_id", sa.Uuid(), sa.ForeignKey("mny_vendors.id"), nullable=False),
        sa.Column("event_year", sa.Integer(), nullable=False),
        sa.Column("normalized_email", sa.String(), nullable=False),
        sa.Column("status", sa.String(), nullable=False),
        sa.Column("attempts", sa.Integer(), nullable=False),
        sa.Column("message_id", sa.String(), nullable=False),
        sa.Column("provider_message_id", sa.String(), nullable=True),
        sa.Column("error_code", sa.String(), nullable=True),
        sa.Column("claimed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("next_attempt_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint(
            "event_year", "normalized_email", name="uq_mny_outreach_campaign_email"
        ),
        sa.CheckConstraint(
            "status IN ('queued', 'claimed', 'sent', 'failed', 'uncertain')", name="status_allowed"
        ),
        sa.CheckConstraint("attempts BETWEEN 0 AND 3", name="attempts_range"),
        sa.CheckConstraint("event_year BETWEEN 2001 AND 9999", name="year_range"),
    )
    op.create_index("ix_mny_outreach_deliveries_job_id", "mny_outreach_deliveries", ["job_id"])
    op.create_index(
        "ix_mny_outreach_deliveries_queue",
        "mny_outreach_deliveries",
        ["status", "next_attempt_at", "id"],
    )
    op.create_table(
        "mny_vendor_events",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("vendor_id", sa.Uuid(), nullable=False),
        sa.Column("event_year", sa.Integer(), nullable=False),
        sa.Column("occurred_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("actor_id", sa.Uuid(), nullable=True),
        sa.Column("actor_kind", sa.String(), nullable=False),
        sa.Column("kind", sa.String(), nullable=False),
        sa.Column("details", postgresql.JSONB(), nullable=False),
        sa.Column("dedupe_key", sa.String(), nullable=True, unique=True),
        sa.ForeignKeyConstraint(
            ["event_year", "vendor_id"], ["mny_vendors.event_year", "mny_vendors.id"]
        ),
        sa.CheckConstraint(
            "actor_kind IN ('staff', 'worker', 'import')", name="actor_kind_allowed"
        ),
        sa.CheckConstraint(
            "(actor_kind = 'staff' AND actor_id IS NOT NULL) OR "
            "(actor_kind IN ('worker', 'import') AND actor_id IS NULL)",
            name="actor_attribution",
        ),
        sa.CheckConstraint(
            "kind IN ('application_received', 'application_imported', 'stage_changed', "
            "'email_queued', 'email_sent', 'email_failed', 'email_uncertain', 'payment_changed')",
            name="kind_allowed",
        ),
    )
    op.create_index(
        "ix_mny_vendor_events_timeline",
        "mny_vendor_events",
        ["vendor_id", "event_year", "occurred_at", "id"],
    )
    for table in ("mny_outreach_jobs", "mny_outreach_deliveries", "mny_vendor_events"):
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
        op.execute(f"REVOKE ALL ON {table} FROM PUBLIC")
        op.execute(f"""
            DO $$ BEGIN
                IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
                    REVOKE ALL ON {table} FROM anon;
                END IF;
                IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
                    REVOKE ALL ON {table} FROM authenticated;
                END IF;
            END $$
        """)


def downgrade() -> None:
    op.drop_table("mny_vendor_events")
    op.drop_table("mny_outreach_deliveries")
    op.drop_table("mny_outreach_jobs")

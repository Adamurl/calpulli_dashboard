"""Share bulk delivery history across vendor letters and custom invitations."""

import sqlalchemy as sa

from alembic import op

revision = "0029"
down_revision = "0028"
branch_labels = None
depends_on = None

JOBS = "mny_outreach_jobs"
DELIVERIES = "mny_outreach_deliveries"
UNIQUE_EMAIL = "uq_mny_outreach_campaign_email"


def upgrade() -> None:
    op.execute("SET LOCAL lock_timeout = '5s'")
    op.add_column(JOBS, sa.Column("letter_key", sa.Text()))
    op.add_column(JOBS, sa.Column("segment_id", sa.Text()))
    op.alter_column(JOBS, "template_id", nullable=True)
    op.drop_constraint("positive_revision", JOBS, type_="check")
    op.create_check_constraint(
        "template_source",
        JOBS,
        "(template_id IS NOT NULL AND letter_key IS NULL AND template_revision > 0) OR "
        "(template_id IS NULL AND letter_key IS NOT NULL AND template_revision >= 0 AND "
        "letter_key IN ('application_invitation', 'booth_reminder', 'returning_spot'))",
    )
    op.add_column(
        DELIVERIES,
        sa.Column(
            "campaign_key", sa.Text(), nullable=False, server_default="application_invitation"
        ),
    )
    op.add_column(DELIVERIES, sa.Column("review_hash", sa.Text()))
    op.create_check_constraint(
        "campaign_allowed",
        DELIVERIES,
        "campaign_key IN ('application_invitation', 'booth_reminder', 'returning_spot')",
    )
    op.drop_constraint(UNIQUE_EMAIL, DELIVERIES, type_="unique")
    op.create_unique_constraint(
        UNIQUE_EMAIL, DELIVERIES, ["event_year", "normalized_email", "campaign_key"]
    )


def downgrade() -> None:
    op.execute("SET LOCAL lock_timeout = '5s'")
    op.execute(
        """
        DO $$
        BEGIN
            IF EXISTS (SELECT 1 FROM mny_outreach_jobs WHERE letter_key IS NOT NULL) THEN
                RAISE EXCEPTION 'Revision 0028 cannot represent existing vendor letter batches';
            END IF;
        END $$;
        """
    )
    op.alter_column(JOBS, "template_id", nullable=False)
    op.drop_constraint("template_source", JOBS, type_="check")
    op.create_check_constraint("positive_revision", JOBS, "template_revision > 0")
    op.drop_column(JOBS, "segment_id")
    op.drop_column(JOBS, "letter_key")
    op.drop_constraint(UNIQUE_EMAIL, DELIVERIES, type_="unique")
    op.create_unique_constraint(UNIQUE_EMAIL, DELIVERIES, ["event_year", "normalized_email"])
    op.drop_constraint("campaign_allowed", DELIVERIES, type_="check")
    op.drop_column(DELIVERIES, "review_hash")
    op.drop_column(DELIVERIES, "campaign_key")

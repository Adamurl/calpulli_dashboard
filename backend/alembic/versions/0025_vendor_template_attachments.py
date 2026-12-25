"""Save vendor email attachments and freeze outreach branding and files at approval."""

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision = "0025"
down_revision = "0024"
branch_labels = None
depends_on = None

OUTREACH = ("mny_outreach_templates", "mny_outreach_jobs")
TEMPLATES_AND_JOBS = ("mny_vendor_email_templates", *OUTREACH)


def upgrade() -> None:
    op.execute("SET LOCAL lock_timeout = '5s'")
    for table in TEMPLATES_AND_JOBS:
        op.add_column(
            table,
            sa.Column("attachments", postgresql.JSONB(), nullable=False, server_default="[]"),
        )
    for table in OUTREACH:
        op.add_column(table, sa.Column("signature", postgresql.JSONB(), nullable=True))


def downgrade() -> None:
    for table in OUTREACH:
        op.drop_column(table, "signature")
    for table in TEMPLATES_AND_JOBS:
        op.drop_column(table, "attachments")

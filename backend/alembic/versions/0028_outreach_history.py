"""Keep approved template names and the last attempted message for each delivery."""

import sqlalchemy as sa

from alembic import op

revision = "0028"
down_revision = "0027"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("SET LOCAL lock_timeout = '5s'")
    op.add_column("mny_outreach_jobs", sa.Column("template_name", sa.Text()))
    op.add_column("mny_outreach_deliveries", sa.Column("subject", sa.Text()))
    op.add_column("mny_outreach_deliveries", sa.Column("body_text", sa.Text()))


def downgrade() -> None:
    op.execute("SET LOCAL lock_timeout = '5s'")
    op.drop_column("mny_outreach_deliveries", "body_text")
    op.drop_column("mny_outreach_deliveries", "subject")
    op.drop_column("mny_outreach_jobs", "template_name")

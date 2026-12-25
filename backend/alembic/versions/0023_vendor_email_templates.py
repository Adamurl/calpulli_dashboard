"""Store staff edits to vendor workflow emails independently of bulk campaigns."""

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision = "0023"
down_revision = "0022"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "mny_vendor_email_templates",
        sa.Column("key", sa.Text(), primary_key=True),
        sa.Column("subject", sa.Text(), nullable=False),
        sa.Column("body_html", sa.Text(), nullable=False),
        sa.Column("signature", postgresql.JSONB(), nullable=True),
        sa.Column("revision", sa.Integer(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_by", sa.Uuid(), nullable=False),
        sa.CheckConstraint("revision >= 1", name="positive_revision"),
    )
    op.execute("ALTER TABLE mny_vendor_email_templates ENABLE ROW LEVEL SECURITY")
    op.execute("REVOKE ALL ON mny_vendor_email_templates FROM PUBLIC")
    op.execute("""
        DO $$ BEGIN
            IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
                REVOKE ALL ON mny_vendor_email_templates FROM anon;
            END IF;
            IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
                REVOKE ALL ON mny_vendor_email_templates FROM authenticated;
            END IF;
        END $$
    """)


def downgrade() -> None:
    op.drop_table("mny_vendor_email_templates")

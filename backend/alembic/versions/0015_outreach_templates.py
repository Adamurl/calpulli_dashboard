"""Persist staff-only outreach templates with optimistic revisions."""

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision = "0015"
down_revision = "0014"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "mny_outreach_templates",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("name", sa.Text(), nullable=False),
        sa.Column("audience", sa.Text(), nullable=False),
        sa.Column("subject", sa.Text(), nullable=False),
        sa.Column("body_html", sa.Text(), nullable=False),
        sa.Column("fields", postgresql.JSONB(), nullable=False),
        sa.Column("revision", sa.Integer(), nullable=False),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.Column(
            "updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.Column("created_by", sa.Uuid(), nullable=False),
        sa.Column("updated_by", sa.Uuid(), nullable=False),
        sa.CheckConstraint("revision >= 1", name="positive_revision"),
    )
    op.create_index(
        "ix_mny_outreach_templates_updated_id", "mny_outreach_templates", ["updated_at", "id"]
    )
    op.execute("ALTER TABLE mny_outreach_templates ENABLE ROW LEVEL SECURITY")
    op.execute("REVOKE ALL ON mny_outreach_templates FROM PUBLIC")
    op.execute("""
        DO $$ BEGIN
            IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
                REVOKE ALL ON mny_outreach_templates FROM anon;
            END IF;
            IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
                REVOKE ALL ON mny_outreach_templates FROM authenticated;
            END IF;
        END $$
    """)


def downgrade() -> None:
    op.drop_index("ix_mny_outreach_templates_updated_id", table_name="mny_outreach_templates")
    op.drop_table("mny_outreach_templates")

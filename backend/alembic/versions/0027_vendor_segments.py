"""Save vendor segments, custom memberships and automatic exclusions."""

import sqlalchemy as sa

from alembic import op

revision = "0027"
down_revision = "0026"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("SET LOCAL lock_timeout = '5s'")
    segments = op.create_table(
        "mny_vendor_segments",
        sa.Column("id", sa.Text(), primary_key=True),
        sa.Column("name", sa.String(100), nullable=False),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
    )
    op.create_index(
        "uq_mny_vendor_segments_name", "mny_vendor_segments", [sa.text("lower(name)")], unique=True
    )
    op.create_table(
        "mny_segment_selections",
        sa.Column(
            "segment_id",
            sa.Text(),
            sa.ForeignKey("mny_vendor_segments.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column(
            "vendor_id",
            sa.Uuid(),
            sa.ForeignKey("mny_vendors.id", ondelete="CASCADE"),
            primary_key=True,
        ),
    )
    op.create_index("ix_mny_segment_selections_vendor_id", "mny_segment_selections", ["vendor_id"])
    for table in ("mny_vendor_segments", "mny_segment_selections"):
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
    op.bulk_insert(
        segments,
        [
            {"id": "paid", "name": "Paid in full"},
            {"id": "unpaid", "name": "Accepted · unpaid"},
            {"id": "apply", "name": "Invite to apply"},
            {"id": "review", "name": "Needs review"},
        ],
    )


def downgrade() -> None:
    op.drop_table("mny_segment_selections")
    op.drop_table("mny_vendor_segments")

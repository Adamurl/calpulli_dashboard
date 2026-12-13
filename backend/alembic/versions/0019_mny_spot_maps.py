"""Store a separate map and spot positions for each event year."""

import sqlalchemy as sa

from alembic import op

revision = "0019"
down_revision = "0018"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "mny_spot_maps",
        sa.Column("event_year", sa.Integer(), primary_key=True, autoincrement=False),
        sa.Column("background", sa.String(), nullable=False),
        sa.Column("left", sa.Float(), nullable=False),
        sa.Column("top", sa.Float(), nullable=False),
        sa.Column("width", sa.Float(), nullable=False),
        sa.Column("height", sa.Float(), nullable=False),
        sa.CheckConstraint("event_year BETWEEN 2000 AND 9999", name="year_range"),
        sa.CheckConstraint("width > 0 AND height > 0", name="positive_size"),
    )
    op.create_table(
        "mny_spot_positions",
        sa.Column("event_year", sa.Integer(), primary_key=True),
        sa.Column("spot_id", sa.String(), primary_key=True),
        sa.Column("left", sa.Float(), nullable=False),
        sa.Column("top", sa.Float(), nullable=False),
        sa.Column("width", sa.Float(), nullable=False),
        sa.Column("height", sa.Float(), nullable=False),
        sa.Column("rotation", sa.Float(), nullable=False),
        sa.ForeignKeyConstraint(["event_year"], ["mny_spot_maps.event_year"]),
        sa.ForeignKeyConstraint(
            ["event_year", "spot_id"], ["mny_spots.event_year", "mny_spots.id"]
        ),
        sa.CheckConstraint("width > 0 AND height > 0", name="positive_size"),
    )
    for table in ("mny_spot_maps", "mny_spot_positions"):
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
        op.execute(f"REVOKE ALL ON {table} FROM PUBLIC")
    op.execute("""
        DO $$ BEGIN
            IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
                REVOKE ALL ON mny_spot_maps, mny_spot_positions FROM anon;
            END IF;
            IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
                REVOKE ALL ON mny_spot_maps, mny_spot_positions FROM authenticated;
            END IF;
        END $$
    """)


def downgrade() -> None:
    raise RuntimeError("Revision 0019 is forward-only to preserve map history")

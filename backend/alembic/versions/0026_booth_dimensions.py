"""Record approved booth depth and the reviewed 2027 rear clearances."""

import sqlalchemy as sa

from alembic import op

revision = "0026"
down_revision = "0025"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("SET LOCAL lock_timeout = '5s'")
    op.add_column("mny_vendors", sa.Column("authorized_depth_ft", sa.Integer()))
    op.create_check_constraint(
        "booth_depth",
        "mny_vendors",
        "authorized_depth_ft IS NULL OR "
        "(authorized_depth_ft IN (10, 20) AND authorized_spots BETWEEN 1 AND 3)",
    )
    op.add_column(
        "mny_spots",
        sa.Column("rear_extension_allowed", sa.Boolean(), nullable=False, server_default="false"),
    )
    op.execute("""
        UPDATE mny_spots SET rear_extension_allowed = true
        WHERE event_year = 2027 AND CASE WHEN label ~ '^[1-9][0-9]{0,2}$' THEN
          label::int BETWEEN 1 AND 11 OR label::int BETWEEN 23 AND 46
          OR label::int BETWEEN 49 AND 95 OR label::int BETWEEN 102 AND 113
          OR label::int BETWEEN 174 AND 176
        ELSE false END
    """)


def downgrade() -> None:
    op.drop_constraint("booth_depth", "mny_vendors", type_="check")
    op.drop_column("mny_vendors", "authorized_depth_ft")
    op.drop_column("mny_spots", "rear_extension_allowed")

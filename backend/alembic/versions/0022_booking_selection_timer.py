"""Add explicit booking selection deadline."""

import sqlalchemy as sa

from alembic import op

revision = "0022"
down_revision = "0021"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column(
        "mny_booking_invitations",
        sa.Column("selection_expires_at", sa.DateTime(timezone=True), nullable=True),
    )


def downgrade():
    op.drop_column("mny_booking_invitations", "selection_expires_at")

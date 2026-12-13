"""Use the shared park background for all spot maps."""

from alembic import op

revision = "0020"
down_revision = "0019"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.drop_column("mny_spot_maps", "background")


def downgrade() -> None:
    raise RuntimeError("Revision 0020 is forward-only")

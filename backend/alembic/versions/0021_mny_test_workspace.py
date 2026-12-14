"""Reserve a separate event year and synthetic spots for booking tests."""

from alembic import op

revision = "0021"
down_revision = "0020"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_check_constraint(
        "test_workspace_year",
        "mny_vendors",
        "(event_year = 9999) = (responses @> '{\"test_fixture\": true}'::jsonb)",
    )
    op.create_check_constraint(
        "test_workspace_spot",
        "mny_spots",
        "(event_year = 9999) = (id LIKE 'TEST:%')",
    )


def downgrade() -> None:
    raise RuntimeError("Revision 0021 is forward-only to preserve test workspace isolation")

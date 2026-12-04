"""Separate legacy hold markers from vendor categories."""

from alembic import op

revision = "0014"
down_revision = "0013"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("""
        UPDATE mny_vendors
        SET responses = responses || jsonb_build_object('category_response', category)
            || CASE
                WHEN regexp_replace(lower(category), '[^a-z0-9]', '', 'g')
                    IN ('foodhold', 'hold')
                    AND COALESCE(responses->'decision'->>'status', '')
                        NOT IN ('applied', 'accepted', 'declined', 'hold')
                THEN jsonb_build_object('decision', jsonb_build_object('status', 'hold'))
                ELSE '{}'::jsonb
            END,
            category = CASE
                WHEN regexp_replace(lower(category), '[^a-z0-9]', '', 'g') = 'foodhold'
                THEN 'FOOD'
                ELSE NULL
            END
        WHERE regexp_replace(lower(category), '[^a-z0-9]', '', 'g')
            IN ('foodhold', 'hold', 'other', 'small')
    """)


def downgrade() -> None:
    raise RuntimeError("Revision 0014 is forward-only to preserve staff vendor decisions")

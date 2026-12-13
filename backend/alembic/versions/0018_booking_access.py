"""Add private vendor booking invitations and verification sessions."""

import sqlalchemy as sa

from alembic import op

revision = "0018"
down_revision = "0017"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.drop_constraint(
        op.f("ck_mny_vendor_events_kind_allowed"), "mny_vendor_events", type_="check"
    )
    op.create_check_constraint(
        "kind_allowed",
        "mny_vendor_events",
        "kind IN ('application_received', 'application_imported', 'stage_changed', "
        "'email_queued', 'email_sent', 'email_failed', 'email_uncertain', 'payment_changed', "
        "'booking_entitlement_changed', 'booking_invitation_issued', 'booking_invitation_revoked')",
    )
    op.create_table(
        "mny_booking_invitations",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("event_year", sa.Integer(), nullable=False),
        sa.Column("vendor_id", sa.Uuid(), nullable=False),
        sa.Column("email", sa.String(320), nullable=False),
        sa.Column("token_hash", sa.String(64), nullable=False, unique=True),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("revoked_at", sa.DateTime(timezone=True)),
        sa.Column("delivery_status", sa.String(), nullable=False),
        sa.Column("code_hash", sa.String(64)),
        sa.Column("code_expires_at", sa.DateTime(timezone=True)),
        sa.Column("last_code_at", sa.DateTime(timezone=True)),
        sa.Column("code_sends", sa.Integer(), nullable=False),
        sa.Column("code_attempts", sa.Integer(), nullable=False),
        sa.Column("session_hash", sa.String(64), unique=True),
        sa.Column("session_expires_at", sa.DateTime(timezone=True)),
        sa.ForeignKeyConstraint(
            ["event_year", "vendor_id"], ["mny_vendors.event_year", "mny_vendors.id"]
        ),
    )
    op.execute("ALTER TABLE mny_booking_invitations ENABLE ROW LEVEL SECURITY")
    op.execute("REVOKE ALL ON mny_booking_invitations FROM PUBLIC")
    op.execute(
        """DO $$ BEGIN
        IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'anon') THEN
            REVOKE ALL ON mny_booking_invitations FROM anon;
        END IF;
        IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'authenticated') THEN
            REVOKE ALL ON mny_booking_invitations FROM authenticated;
        END IF;
        END $$"""
    )


def downgrade() -> None:
    op.drop_table("mny_booking_invitations")
    op.drop_constraint(
        op.f("ck_mny_vendor_events_kind_allowed"), "mny_vendor_events", type_="check"
    )
    op.create_check_constraint(
        "kind_allowed",
        "mny_vendor_events",
        "kind IN ('application_received', 'application_imported', 'stage_changed', "
        "'email_queued', 'email_sent', 'email_failed', 'email_uncertain', 'payment_changed', "
        "'booking_entitlement_changed')",
    )

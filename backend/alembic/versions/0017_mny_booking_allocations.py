"""Add staff-authorized booth entitlements and exclusive allocations."""

import sqlalchemy as sa

from alembic import op

revision = "0017"
down_revision = "0016"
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
        "'booking_entitlement_changed')",
    )
    op.create_table(
        "mny_booking_entitlements",
        sa.Column("event_year", sa.Integer(), primary_key=True),
        sa.Column("vendor_id", sa.Uuid(), primary_key=True),
        sa.Column("quantity", sa.Integer(), nullable=False),
        sa.Column("paid_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_by", sa.Uuid(), nullable=False),
        sa.ForeignKeyConstraint(
            ["event_year", "vendor_id"], ["mny_vendors.event_year", "mny_vendors.id"]
        ),
        sa.CheckConstraint("quantity BETWEEN 0 AND 100", name="quantity_range"),
    )
    op.create_table(
        "mny_booking_allocations",
        sa.Column("event_year", sa.Integer(), primary_key=True),
        sa.Column("spot_id", sa.String(), primary_key=True),
        sa.Column("vendor_id", sa.Uuid(), nullable=False),
        sa.Column("state", sa.String(), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True)),
        sa.ForeignKeyConstraint(
            ["event_year", "spot_id"], ["mny_spots.event_year", "mny_spots.id"]
        ),
        sa.ForeignKeyConstraint(
            ["event_year", "vendor_id"],
            ["mny_booking_entitlements.event_year", "mny_booking_entitlements.vendor_id"],
        ),
        sa.CheckConstraint("state IN ('held', 'confirmed')", name="state_allowed"),
        sa.CheckConstraint(
            "(state = 'held' AND expires_at IS NOT NULL) OR "
            "(state = 'confirmed' AND expires_at IS NULL)",
            name="state_expiration",
        ),
    )
    for table in ("mny_booking_entitlements", "mny_booking_allocations"):
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
        op.execute(f"REVOKE ALL ON {table} FROM PUBLIC")
    op.execute("""
        DO $$ BEGIN
            IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
                REVOKE ALL ON mny_booking_entitlements, mny_booking_allocations FROM anon;
            END IF;
            IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
                REVOKE ALL ON mny_booking_entitlements, mny_booking_allocations FROM authenticated;
            END IF;
        END $$
    """)
    op.execute("""
        CREATE FUNCTION mny_guard_vendor_spot_allocation() RETURNS trigger
        LANGUAGE plpgsql AS $$
        BEGIN
            PERFORM 1 FROM mny_spots
                WHERE event_year = NEW.event_year AND id = NEW.spot_id FOR UPDATE;
            IF EXISTS (
                SELECT 1 FROM mny_booking_allocations a
                WHERE a.event_year = NEW.event_year AND a.spot_id = NEW.spot_id
                  AND ((a.state = 'held' AND a.expires_at > clock_timestamp())
                    OR (a.state = 'confirmed' AND a.vendor_id <> NEW.vendor_id))
            ) THEN
                RAISE EXCEPTION 'spot has an active booking' USING ERRCODE = '23505';
            END IF;
            RETURN NEW;
        END $$
    """)
    op.execute("""
        CREATE TRIGGER mny_vendor_spot_allocation_guard BEFORE INSERT OR UPDATE
        ON mny_vendor_spots FOR EACH ROW EXECUTE FUNCTION mny_guard_vendor_spot_allocation()
    """)


def downgrade() -> None:
    raise RuntimeError("Revision 0017 is forward-only to preserve booking records")

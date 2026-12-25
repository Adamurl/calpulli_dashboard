"""Store the authorized spot count and its audit fields on the application."""

import sqlalchemy as sa

from alembic import op

revision = "0024"
down_revision = "0023"
branch_labels = None
depends_on = None

OLD_FK = "fk_mny_booking_allocations_event_year_mny_booking_entitlements"
NEW_FK = "fk_mny_booking_allocations_event_year_mny_vendors"


def upgrade() -> None:
    op.execute("SET LOCAL lock_timeout = '5s'")
    op.execute(
        "LOCK TABLE mny_vendors, mny_booking_entitlements, mny_booking_allocations "
        "IN ACCESS EXCLUSIVE MODE"
    )
    op.add_column(
        "mny_vendors",
        sa.Column("authorized_spots", sa.Integer(), nullable=False, server_default="0"),
    )
    op.add_column("mny_vendors", sa.Column("spots_authorized_at", sa.DateTime(timezone=True)))
    op.add_column("mny_vendors", sa.Column("spots_authorized_by", sa.Uuid()))
    op.create_check_constraint(
        "authorized_spots_range", "mny_vendors", "authorized_spots BETWEEN 0 AND 100"
    )
    op.create_check_constraint(
        "spot_authorization_audit",
        "mny_vendors",
        "(authorized_spots = 0 AND spots_authorized_at IS NULL "
        "AND spots_authorized_by IS NULL) OR "
        "(spots_authorized_at IS NOT NULL AND spots_authorized_by IS NOT NULL)",
    )
    op.execute("""
        UPDATE mny_vendors v SET authorized_spots = e.quantity,
            spots_authorized_at = e.paid_at, spots_authorized_by = e.updated_by
        FROM mny_booking_entitlements e
        WHERE (v.event_year, v.id) = (e.event_year, e.vendor_id)
    """)
    op.execute("""
        DO $$ BEGIN
            IF EXISTS (
                SELECT event_year, vendor_id, quantity, paid_at, updated_by
                FROM mny_booking_entitlements
                EXCEPT
                SELECT event_year, id, authorized_spots, spots_authorized_at, spots_authorized_by
                FROM mny_vendors
            ) THEN RAISE EXCEPTION 'Incomplete vendor authorization migration';
            END IF;
        END $$
    """)
    op.create_foreign_key(
        NEW_FK,
        "mny_booking_allocations",
        "mny_vendors",
        ["event_year", "vendor_id"],
        ["event_year", "id"],
    )
    op.drop_constraint(OLD_FK, "mny_booking_allocations", type_="foreignkey")
    op.drop_table("mny_booking_entitlements")


def downgrade() -> None:
    op.execute("SET LOCAL lock_timeout = '5s'")
    op.execute("LOCK TABLE mny_vendors, mny_booking_allocations IN ACCESS EXCLUSIVE MODE")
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
    op.execute("ALTER TABLE mny_booking_entitlements ENABLE ROW LEVEL SECURITY")
    op.execute("REVOKE ALL ON mny_booking_entitlements FROM PUBLIC")
    op.execute("""
        DO $$ BEGIN
            IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
                REVOKE ALL ON mny_booking_entitlements FROM anon;
            END IF;
            IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
                REVOKE ALL ON mny_booking_entitlements FROM authenticated;
            END IF;
        END $$
    """)
    op.execute("""
        INSERT INTO mny_booking_entitlements (event_year, vendor_id, quantity, paid_at, updated_by)
        SELECT event_year, id, authorized_spots, spots_authorized_at, spots_authorized_by
        FROM mny_vendors WHERE spots_authorized_at IS NOT NULL
    """)
    op.create_foreign_key(
        OLD_FK,
        "mny_booking_allocations",
        "mny_booking_entitlements",
        ["event_year", "vendor_id"],
        ["event_year", "vendor_id"],
    )
    op.drop_constraint(NEW_FK, "mny_booking_allocations", type_="foreignkey")
    op.drop_constraint(
        op.f("ck_mny_vendors_spot_authorization_audit"), "mny_vendors", type_="check"
    )
    op.drop_constraint(op.f("ck_mny_vendors_authorized_spots_range"), "mny_vendors", type_="check")
    for column in ("authorized_spots", "spots_authorized_at", "spots_authorized_by"):
        op.drop_column("mny_vendors", column)

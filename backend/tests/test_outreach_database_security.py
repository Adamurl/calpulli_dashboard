import pytest
from sqlalchemy import text
from sqlalchemy.exc import ProgrammingError

from tests.test_presentations_database import pg_session as pg_session  # noqa: F401

TABLES = (
    "mny_vendor_segments",
    "mny_segment_selections",
    "mny_outreach_templates",
    "mny_vendor_email_templates",
    "mny_outreach_jobs",
    "mny_outreach_deliveries",
    "mny_vendor_events",
)


@pytest.mark.integration
@pytest.mark.parametrize("table", TABLES)
def test_outreach_records_are_private_to_server_database_role(pg_session, table):
    assert pg_session.scalar(
        text("SELECT relrowsecurity FROM pg_class WHERE oid = to_regclass(:table)"),
        {"table": table},
    )
    assert (
        pg_session.scalar(
            text("SELECT count(*) FROM pg_policies WHERE schemaname='public' AND tablename=:table"),
            {"table": table},
        )
        == 0
    )
    assert not pg_session.scalar(
        text(
            "SELECT EXISTS (SELECT 1 FROM pg_class c, "
            "LATERAL aclexplode(c.relacl) a WHERE c.oid=to_regclass(:table) AND a.grantee=0)"
        ),
        {"table": table},
    )
    for role in ("anon", "authenticated"):
        if not pg_session.scalar(
            text("SELECT 1 FROM pg_roles WHERE rolname=:role"), {"role": role}
        ):
            continue
        assert not pg_session.scalar(
            text("SELECT has_table_privilege(:role, :table, 'SELECT,INSERT,UPDATE,DELETE')"),
            {"role": role, "table": table},
        )
        with pytest.raises(ProgrammingError, match="permission denied"):
            with pg_session.begin_nested():
                pg_session.execute(text(f"SET LOCAL ROLE {role}"))
                pg_session.execute(text(f"SELECT * FROM {table} LIMIT 1"))

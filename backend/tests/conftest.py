import os
import re
from pathlib import Path

import psycopg
import pytest
from fastapi.testclient import TestClient
from psycopg import sql as pgsql
from psycopg.conninfo import conninfo_to_dict, make_conninfo

# --- The test database ------------------------------------------------------------------
# Tests never touch the working database "hospital_ward": the backend running in Docker
# keeps escalating alerts there (its background worker), which would change data under
# the tests. Before the first test the whole database is built again from db/setup.sql
# as "hospital_ward_test" on the same server, and the app under test uses only it.
# MEDBASE_TEST_DB names another test database; MEDBASE_TEST_DB="" turns this off and
# uses the databases from MEDBASE_DATABASE_URL / MEDBASE_TEST_ADMIN_URL as they are.

DB_DIR = Path(__file__).resolve().parents[2] / "db"
SETUP_SQL = DB_DIR / "setup.sql"
SEED_SQL = DB_DIR / "04_seed.sql"

TEST_DB = os.environ.get("MEDBASE_TEST_DB", "hospital_ward_test")
# Owner of the database server: only tests use it, to build the database and reload seed data
SERVER_URL = os.environ.get("MEDBASE_TEST_ADMIN_URL", "postgresql://medbase:medbase@127.0.0.1:55440/hospital_ward")
APP_URL = os.environ.get("MEDBASE_DATABASE_URL", "postgresql://medbase_api:medbase_api@127.0.0.1:55440/hospital_ward")

if TEST_DB:
    ADMIN_URL = make_conninfo(SERVER_URL, dbname=TEST_DB)
    APP_URL = make_conninfo(APP_URL, dbname=TEST_DB)
else:
    ADMIN_URL = SERVER_URL

# Set before the app reads its settings:
os.environ["MEDBASE_DATABASE_URL"] = APP_URL
# tests run escalation rounds themselves (app.escalation.escalate_overdue)
os.environ["MEDBASE_ESCALATION_ENABLED"] = "false"

from app.main import app  # noqa: E402

# Test accounts from db/04_seed.sql
NURSE = {"badge_id": "BADGE-1001", "pin": "1111"}
NURSE_2 = {"badge_id": "BADGE-1002", "pin": "2222"}
NURSE_3 = {"badge_id": "BADGE-1003", "pin": "3333"}
NURSE_4 = {"badge_id": "BADGE-1004", "pin": "4444"}
NURSE_OFF_SHIFT = {"badge_id": "BADGE-1005", "pin": "5555"}
HEAD_NURSE = {"badge_id": "BADGE-1010", "pin": "1010"}
ADMISSIONS = {"badge_id": "BADGE-2001", "pin": "2001"}
PUBLIC_STAFF = {"badge_id": "BADGE-3001", "pin": "3001"}
INACTIVE = {"badge_id": "BADGE-2002", "pin": "2002"}

INCLUDE = re.compile(r"^\s*\\ir\s+(\S+)\s*$")


def setup_script(path: Path = SETUP_SQL) -> str:
    """db/setup.sql as one script: "\\ir" files are inlined, other psql commands
    ("\\set", "\\echo") are dropped, so psycopg can run what psql would."""
    lines = []
    for line in path.read_text(encoding="utf-8").splitlines():
        include = INCLUDE.match(line)
        if include:
            lines.append(setup_script(path.parent / include.group(1)))
        elif not line.lstrip().startswith("\\"):
            lines.append(line)
    return "\n".join(lines)


@pytest.fixture(scope="session", autouse=True)
def test_database():
    """Build the test database from scratch once per test run."""
    if not TEST_DB:
        return
    with psycopg.connect(SERVER_URL, autocommit=True) as conn:
        if conninfo_to_dict(SERVER_URL).get("dbname") == TEST_DB:
            raise RuntimeError(f"MEDBASE_TEST_ADMIN_URL must point to another database than {TEST_DB}")
        conn.execute(pgsql.SQL("DROP DATABASE IF EXISTS {} WITH (FORCE)").format(pgsql.Identifier(TEST_DB)))
        conn.execute(pgsql.SQL("CREATE DATABASE {}").format(pgsql.Identifier(TEST_DB)))
    with psycopg.connect(ADMIN_URL, autocommit=True) as conn:
        conn.execute("SET client_min_messages = warning")
        conn.execute(setup_script())


@pytest.fixture
def client():
    # Tests only: persistent login state must not leak between test cases.
    with psycopg.connect(ADMIN_URL, autocommit=True) as conn:
        conn.execute('TRUNCATE TABLE "LoginThrottle"')
    # The context manager runs the lifespan, so the connection pool is opened
    with TestClient(app) as test_client:
        yield test_client


@pytest.fixture
def seed_data():
    """Reload db/04_seed.sql, so a test that changes data starts from the known state."""
    with psycopg.connect(ADMIN_URL, autocommit=True) as conn:
        conn.execute(SEED_SQL.read_text(encoding="utf-8"))


def login(client: TestClient, account: dict) -> None:
    response = client.post("/api/auth/login", json=account)
    assert response.status_code == 200, response.text


def run_as_owner(sql: str, params=None) -> None:
    """Change data directly, e.g. make an alert older than it is (tests only)."""
    with psycopg.connect(ADMIN_URL, autocommit=True) as conn:
        conn.execute(sql, params)

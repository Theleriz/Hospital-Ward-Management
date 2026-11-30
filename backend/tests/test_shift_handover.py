"""Shift handover in one action (decisions.md, record 18): POST /api/assignments/handover.

The head nurse names the nurses of the incoming shift. In one transaction
(sp_HandOverShift):
  1. they come on shift;
  2. every ward whose primary nurse is not among them gets one who is
     (a nurse who already works in the ward first, then the one with fewer wards);
  3. alerts still waiting (PENDING) for a nurse who leaves go to the ward's new primary;
  4. everyone else on shift goes off, except the head nurse who does it.
Every change of a primary nurse is in the assignment journal.

Seed state (db/04_seed.sql):
  NURSE-01 Available  ward 101 primary
  NURSE-02 Busy       ward 102 primary, ward 101 additional
  NURSE-03 Available  ward 103 primary, ward 102 additional
  NURSE-04 Available  ward 104 primary
  NURSE-05 OffShift   ward 104 additional
  NURSE-10 Available  head nurse
  ward 105 has no nurses yet
  ALT-1001 PENDING   ward 101, NURSE-01      ALT-1005 PENDING ward 102, NURSE-02
  ALT-1003 ESCALATED ward 101, NURSE-01 -> NURSE-03
"""

import psycopg
import pytest
from psycopg import errors

from tests.conftest import ADMIN_URL, ADMISSIONS, HEAD_NURSE, NURSE, NURSE_2, NURSE_3, NURSE_OFF_SHIFT, login

# NURSE-05 is off shift in the seed and comes on with the handover
NURSE_5 = NURSE_OFF_SHIFT

pytestmark = pytest.mark.usefixtures("seed_data")

URL = "/api/assignments/handover"
WARDS = (101, 102, 103, 104, 105)


# --- Helpers ---------------------------------------------------------------------------

def hand_over(client, incoming: list[str], **extra):
    login(client, HEAD_NURSE)
    return client.post(URL, json={"incoming": incoming, **extra})


def statuses() -> dict[str, str]:
    with psycopg.connect(ADMIN_URL) as conn:
        return dict(conn.execute('SELECT "NurseID", "Status" FROM "Nurse"').fetchall())


def primaries() -> dict[int, str]:
    with psycopg.connect(ADMIN_URL) as conn:
        return dict(conn.execute(
            'SELECT "WardID", "NurseID" FROM "NurseAssignment" WHERE "IsPrimary"').fetchall())


def assigned(alert_id: str) -> str | None:
    with psycopg.connect(ADMIN_URL) as conn:
        return conn.execute(
            'SELECT "AssignedNurseID" FROM "WardAlert" WHERE "AlertID" = %s', (alert_id,)).fetchone()[0]


def table(name: str) -> list:
    with psycopg.connect(ADMIN_URL) as conn:
        return conn.execute(
            psycopg.sql.SQL("SELECT to_jsonb(t)::text FROM {} t ORDER BY 1").format(psycopg.sql.Identifier(name))
        ).fetchall()


def snapshot() -> dict:
    return {name: table(name) for name in ("Nurse", "NurseAssignment", "NurseAssignmentLog", "WardAlert", "AlertEvent")}


# --- Who may do it -----------------------------------------------------------------------

@pytest.mark.parametrize("account, code", [(None, 401), (NURSE, 403), (ADMISSIONS, 403)])
def test_only_the_head_nurse_hands_over_the_shift(client, account, code):
    before = snapshot()
    if account:
        login(client, account)

    response = client.post(URL, json={"incoming": ["NURSE-05"]})

    assert response.status_code == code
    assert snapshot() == before


# --- The handover ------------------------------------------------------------------------

def test_incoming_shift_comes_on_and_the_outgoing_goes_off(client):
    response = hand_over(client, ["NURSE-05", "NURSE-03"])

    assert response.status_code == 200, response.text
    assert statuses() == {
        "NURSE-01": "OffShift", "NURSE-02": "OffShift", "NURSE-04": "OffShift",
        "NURSE-03": "Available",  # stayed on, was on already
        "NURSE-05": "Available",  # came on
        "NURSE-10": "Available",  # the head nurse doing it stays
    }
    body = response.json()
    assert [n["nurse_id"] for n in body["came_on"]] == ["NURSE-05", "NURSE-03"]
    assert sorted(n["nurse_id"] for n in body["went_off"]) == ["NURSE-01", "NURSE-02", "NURSE-04"]
    assert all(n["status"] == "OffShift" for n in body["went_off"])


def test_every_ward_gets_a_primary_nurse_from_the_incoming_shift(client):
    hand_over(client, ["NURSE-05", "NURSE-03"])

    result = primaries()
    assert set(result) == set(WARDS)
    assert set(result.values()) <= {"NURSE-05", "NURSE-03"}


def test_nurse_who_knows_the_ward_is_chosen_first(client):
    hand_over(client, ["NURSE-05", "NURSE-03"])

    result = primaries()
    # NURSE-05 already works in ward 104, NURSE-03 in ward 102
    assert result[104] == "NURSE-05"
    assert result[102] == "NURSE-03"
    # Ward 103 keeps NURSE-03: she or he stays on
    assert result[103] == "NURSE-03"


def test_wards_nobody_knows_are_shared_out_evenly(client):
    hand_over(client, ["NURSE-05", "NURSE-03"])

    counts: dict[str, int] = {}
    for nurse_id in primaries().values():
        counts[nurse_id] = counts.get(nurse_id, 0) + 1
    # 5 wards between 2 nurses: 3 and 2, never 4 and 1
    assert sorted(counts.values()) == [2, 3]


def test_ward_whose_primary_stays_on_is_not_touched(client):
    response = hand_over(client, ["NURSE-01", "NURSE-02", "NURSE-03", "NURSE-04"])

    # Only ward 105 had no primary nurse; the other four keep theirs
    assert response.json()["wards_changed"] == 1
    assert {k: v for k, v in primaries().items() if k != 105} == {
        101: "NURSE-01", 102: "NURSE-02", 103: "NURSE-03", 104: "NURSE-04"}


def test_old_primary_stays_in_the_ward_as_additional(client):
    hand_over(client, ["NURSE-05"])

    with psycopg.connect(ADMIN_URL) as conn:
        row = conn.execute(
            """SELECT "IsPrimary" FROM "NurseAssignment" WHERE "NurseID" = 'NURSE-01' AND "WardID" = 101"""
        ).fetchone()
    assert row == (False,)


def test_one_nurse_can_take_the_whole_department(client):
    response = hand_over(client, ["NURSE-05"])

    assert response.status_code == 200
    assert set(primaries().values()) == {"NURSE-05"}
    assert response.json()["wards_changed"] == 5


def test_head_nurse_may_be_in_the_incoming_shift(client):
    response = hand_over(client, ["NURSE-10"])

    assert response.status_code == 200
    assert set(primaries().values()) == {"NURSE-10"}
    assert statuses()["NURSE-10"] == "Available"


def test_busy_incoming_nurse_stays_busy(client):
    hand_over(client, ["NURSE-02", "NURSE-05"])

    assert statuses()["NURSE-02"] == "Busy"


def test_nurse_named_twice_counts_once(client):
    response = hand_over(client, ["NURSE-05", "NURSE-05"])

    assert response.status_code == 200
    assert [n["nurse_id"] for n in response.json()["came_on"]] == ["NURSE-05"]


def test_answer_has_the_new_board(client):
    body = hand_over(client, ["NURSE-05", "NURSE-03"]).json()

    board = {w["ward_id"]: w["primary_nurse_id"] for w in body["board"]["wards"]}
    assert board == primaries()


# --- Alerts ------------------------------------------------------------------------------

def test_waiting_alerts_of_the_outgoing_shift_go_to_the_new_primary(client):
    response = hand_over(client, ["NURSE-05", "NURSE-03"])

    result = primaries()
    assert assigned("ALT-1001") == result[101]
    assert assigned("ALT-1005") == result[102]
    assert response.json()["alerts_moved"] == 2


def test_escalated_and_acknowledged_alerts_keep_their_nurse(client):
    hand_over(client, ["NURSE-05", "NURSE-03"])

    assert assigned("ALT-1003") == "NURSE-01"  # escalated: the escalation goes on
    assert assigned("ALT-1002") == "NURSE-02"  # acknowledged: history


def test_alert_of_a_nurse_who_stays_on_is_not_moved(client):
    response = hand_over(client, ["NURSE-01", "NURSE-05"])

    assert assigned("ALT-1001") == "NURSE-01"
    assert response.json()["alerts_moved"] == 1  # only ALT-1005 of NURSE-02


def test_moved_alert_is_in_its_journal(client):
    hand_over(client, ["NURSE-05", "NURSE-03"])

    with psycopg.connect(ADMIN_URL) as conn:
        rows = conn.execute(
            """SELECT "EventType", "NurseID" FROM "AlertEvent" WHERE "AlertID" = 'ALT-1001'
               ORDER BY "EventID" """
        ).fetchall()
    assert rows[-1] == ("ASSIGNED", primaries()[101])


def test_new_nurse_sees_and_acknowledges_the_moved_alert(client):
    hand_over(client, ["NURSE-05", "NURSE-03"])
    new_primary = primaries()[101]
    account = {"NURSE-05": NURSE_5, "NURSE-03": NURSE_3}[new_primary]

    login(client, account)
    open_ids = {a["alert_id"] for a in client.get("/api/alerts").json()["open"]}
    assert "ALT-1001" in open_ids
    assert client.post("/api/alerts/ALT-1001/acknowledge").status_code == 200


def test_outgoing_nurse_can_no_longer_acknowledge(client):
    hand_over(client, ["NURSE-05", "NURSE-03"])

    login(client, NURSE_2)
    assert client.post("/api/alerts/ALT-1005/acknowledge").status_code == 409


def test_new_alert_after_the_handover_goes_to_the_new_shift(client):
    hand_over(client, ["NURSE-05", "NURSE-03"])

    login(client, NURSE_5)
    response = client.post("/api/simulator/alerts", json={
        "ward_id": 101, "source": "CALL_BUTTON", "priority": "HIGH"})

    assert response.status_code == 201
    assert response.json()["assigned_nurse_id"] == primaries()[101]


# --- Journal -----------------------------------------------------------------------------

def test_every_primary_change_is_in_the_assignment_journal(client):
    response = hand_over(client, ["NURSE-05", "NURSE-03"], reason="Night shift 20:00")

    login(client, HEAD_NURSE)
    log = client.get("/api/assignments/log", params={"limit": 50}).json()
    handover = [e for e in log if e["reason"] == "Night shift 20:00"]
    assert len(handover) == response.json()["wards_changed"] == 4  # all but ward 103
    assert all(e["action"] == "ASSIGN_PRIMARY" and e["changed_by_nurse_id"] == "NURSE-10" for e in handover)


def test_default_reason_says_it_was_a_handover(client):
    hand_over(client, ["NURSE-05"])

    login(client, HEAD_NURSE)
    log = client.get("/api/assignments/log", params={"limit": 10}).json()
    assert {e["reason"] for e in log[:5]} == {"Пересменка"}


# --- Wrong requests change nothing --------------------------------------------------------

@pytest.mark.parametrize("body", [
    {"incoming": []},
    {"incoming": [""]},
    {},
    {"incoming": ["NURSE-05"], "reason": "x" * 201},
])
def test_invalid_request_is_rejected(client, body):
    before = snapshot()
    login(client, HEAD_NURSE)

    assert client.post(URL, json=body).status_code == 422
    assert snapshot() == before


def test_unknown_nurse_is_rejected_and_nothing_changes(client):
    before = snapshot()

    response = hand_over(client, ["NURSE-05", "NURSE-99"])

    assert response.status_code == 404
    assert "NURSE-99" in response.json()["detail"]
    assert snapshot() == before


# --- Second layer: the database ---------------------------------------------------------

def call(incoming, by="NURSE-10"):
    with psycopg.connect(ADMIN_URL, autocommit=True) as conn:
        return conn.execute(
            "CALL sp_HandOverShift(%s::VARCHAR[], %s, NULL, NULL, NULL)", (incoming, by)).fetchone()


def test_procedure_returns_what_it_changed():
    assert call(["NURSE-05", "NURSE-03"]) == (4, 2)


def test_procedure_refuses_a_nurse_who_is_not_head_nurse():
    before = snapshot()
    with pytest.raises(errors.RaiseException, match="Only a HeadNurse"):
        call(["NURSE-05"], by="NURSE-01")
    assert snapshot() == before


@pytest.mark.parametrize("incoming, message", [
    ([], "at least one incoming nurse"),
    (None, "at least one incoming nurse"),
    (["NURSE-99"], "NURSE-99 does not exist"),
])
def test_procedure_refuses_a_bad_shift_and_changes_nothing(incoming, message):
    before = snapshot()
    with pytest.raises(errors.RaiseException, match=message):
        call(incoming)
    assert snapshot() == before


@pytest.mark.parametrize("role", ["medbase_nurse", "medbase_admissions", "medbase_alert_service", "medbase_board"])
def test_only_the_head_nurse_role_may_run_the_procedure(role):
    with psycopg.connect(ADMIN_URL) as conn:
        conn.execute(psycopg.sql.SQL("SET ROLE {}").format(psycopg.sql.Identifier(role)))
        with pytest.raises(errors.InsufficientPrivilege):
            conn.execute("CALL sp_HandOverShift(ARRAY['NURSE-05']::VARCHAR[], 'NURSE-10', NULL, NULL, NULL)")


def test_head_nurse_role_may_run_the_procedure():
    with psycopg.connect(ADMIN_URL) as conn:
        conn.execute("SET ROLE medbase_head_nurse")
        row = conn.execute(
            "CALL sp_HandOverShift(ARRAY['NURSE-05']::VARCHAR[], 'NURSE-10', NULL, NULL, NULL)").fetchone()
        conn.rollback()
    assert row == (5, 2)

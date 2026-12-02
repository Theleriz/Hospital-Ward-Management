"""The same signal again is one alert, not two or three (decisions.md, record 21).

A monitor or a call button may send the same signal several times. While the alert
is open and the signal repeats within 2 minutes of the last one, sp_RaiseAlert does
not create a new alert: it counts the repeat on the open one ("RepeatCount"). The post
shows one card with "×N", the sound plays once, the journal gets no extra steps.
Another patient, source or priority, an acknowledged alert or a long pause is a new alert.

Seed state (db/04_seed.sql):
  ward 101: NURSE-01 primary; patient 1 is admitted there
  ALT-1001  CRITICAL PENDING ward 101, patient 1, MONITOR, created 5 minutes ago
"""

import threading

import psycopg
import pytest
from psycopg import errors

from tests.conftest import ADMIN_URL, HEAD_NURSE, NURSE, NURSE_3, login, run_as_owner

pytestmark = pytest.mark.usefixtures("seed_data")


# --- Helpers ---------------------------------------------------------------------------

def signal(client, **fields):
    """The device sends a signal; ward 102, patient 3, monitor, HIGH unless said otherwise."""
    login(client, NURSE)
    body = {"ward_id": 102, "patient_id": 3, "source": "MONITOR", "priority": "HIGH", **fields}
    return client.post("/api/simulator/alerts", json=body)


def open_alerts(client, account=NURSE_3) -> list[dict]:
    """Open alerts on the post of NURSE-03 (works in ward 102)."""
    login(client, account)
    return client.get("/api/alerts").json()["open"]


def alert_row(alert_id: str) -> dict:
    with psycopg.connect(ADMIN_URL) as conn:
        row = conn.execute(
            """SELECT "RepeatCount", "LastRepeatAt", "CreatedAt", "Description", "AssignedNurseID"
               FROM "WardAlert" WHERE "AlertID" = %s""",
            (alert_id,),
        ).fetchone()
    return dict(zip(("repeat_count", "last_repeat_at", "created_at", "description", "assigned"), row))


def events(alert_id: str) -> list[str]:
    with psycopg.connect(ADMIN_URL) as conn:
        rows = conn.execute(
            'SELECT "EventType" FROM "AlertEvent" WHERE "AlertID" = %s ORDER BY "EventID"', (alert_id,)
        ).fetchall()
    return [r[0] for r in rows]


def alert_count() -> int:
    with psycopg.connect(ADMIN_URL) as conn:
        return conn.execute('SELECT count(*) FROM "WardAlert"').fetchone()[0]


# --- The same signal again ----------------------------------------------------------------

def test_first_signal_creates_the_alert(client):
    response = signal(client)

    assert response.status_code == 201
    assert response.json()["repeat_count"] == 1
    assert response.json()["assigned_nurse_id"] == "NURSE-02"


def test_same_signal_three_times_is_one_alert_counted_three_times(client):
    before = alert_count()
    first = signal(client).json()
    second = signal(client)
    third = signal(client)

    # 200, not 201: nothing new was created
    assert second.status_code == 200 and third.status_code == 200
    assert second.json()["alert_id"] == third.json()["alert_id"] == first["alert_id"]
    assert third.json()["repeat_count"] == 3
    assert alert_count() == before + 1


def test_post_shows_one_card_with_the_repeat_count(client):
    alert_id = signal(client).json()["alert_id"]
    signal(client)
    signal(client)

    cards = [a for a in open_alerts(client) if a["alert_id"] == alert_id]
    assert len(cards) == 1
    assert cards[0]["repeat_count"] == 3
    # Only one card from ward 102, patient 3 at HIGH on the post
    same = [a for a in open_alerts(client) if a["ward_id"] == 102 and a["priority"] == "HIGH"
            and a["patient_name"] == cards[0]["patient_name"]]
    assert len(same) == 1


def test_repeat_takes_the_latest_description(client):
    alert_id = signal(client, description="SpO2 89%").json()["alert_id"]
    signal(client, description="SpO2 86%")

    assert alert_row(alert_id)["description"] == "SpO2 86%"


def test_repeat_does_not_add_steps_to_the_journal(client):
    alert_id = signal(client).json()["alert_id"]
    journal = events(alert_id)
    signal(client)
    signal(client)

    assert events(alert_id) == journal == ["CREATED", "ASSIGNED"]


def test_repeat_records_when_it_came(client):
    alert_id = signal(client).json()["alert_id"]
    assert alert_row(alert_id)["last_repeat_at"] is None

    signal(client)
    row = alert_row(alert_id)
    assert row["repeat_count"] == 2
    assert row["last_repeat_at"] >= row["created_at"]


def test_repeat_keeps_the_nurse_of_the_open_alert(client):
    alert_id = signal(client).json()["alert_id"]
    # The head nurse makes NURSE-03 the primary nurse of ward 102 in between
    run_as_owner("CALL sp_AssignWardNurse(102, 'NURSE-03', TRUE, 'NURSE-10', 'test')")

    response = signal(client)

    assert response.json()["alert_id"] == alert_id
    assert response.json()["assigned_nurse_id"] == "NURSE-02"
    assert alert_row(alert_id)["assigned"] == "NURSE-02"


# --- What is a different alert ---------------------------------------------------------

@pytest.mark.parametrize("change", [
    {"priority": "CRITICAL"},
    {"source": "CALL_BUTTON"},
    # Patient 1 lies in ward 101: another patient, another ward
    {"ward_id": 101, "patient_id": 1},
    {"patient_id": None},
])
def test_another_priority_source_or_patient_is_a_new_alert(client, change):
    first = signal(client).json()["alert_id"]
    other = signal(client, **change)

    assert other.status_code == 201
    assert other.json()["alert_id"] != first


def test_same_signal_in_another_ward_is_a_new_alert(client):
    first = signal(client, ward_id=104, patient_id=None).json()["alert_id"]
    other = signal(client, ward_id=103, patient_id=None)

    assert other.status_code == 201
    assert other.json()["alert_id"] != first


def test_signal_after_acknowledgement_is_a_new_alert(client):
    first = signal(client).json()["alert_id"]
    login(client, NURSE_3)
    assert client.post(f"/api/alerts/{first}/acknowledge").status_code == 200

    again = signal(client)

    assert again.status_code == 201
    assert again.json()["alert_id"] != first


def test_signal_after_a_long_pause_is_a_new_alert(client):
    first = signal(client).json()["alert_id"]
    # The last signal came 3 minutes ago: longer than the 2-minute window
    run_as_owner(
        """UPDATE "WardAlert" SET "CreatedAt" = CURRENT_TIMESTAMP - INTERVAL '3 minutes'
           WHERE "AlertID" = %s""",
        (first,),
    )

    again = signal(client)

    assert again.status_code == 201
    assert again.json()["alert_id"] != first


def test_window_counts_from_the_last_repeat_not_from_the_first_signal(client):
    first = signal(client).json()["alert_id"]
    # Created 5 minutes ago, but the device repeated it a minute ago: still the same alert
    run_as_owner(
        """UPDATE "WardAlert" SET "CreatedAt" = CURRENT_TIMESTAMP - INTERVAL '5 minutes',
                                  "RepeatCount" = 2,
                                  "LastRepeatAt" = CURRENT_TIMESTAMP - INTERVAL '1 minute'
           WHERE "AlertID" = %s""",
        (first,),
    )

    again = signal(client)

    assert again.status_code == 200
    assert again.json() == {"alert_id": first, "assigned_nurse_id": "NURSE-02", "repeat_count": 3}


def test_old_seed_alert_is_not_reused(client):
    # ALT-1001 (ward 101, patient 1, MONITOR, CRITICAL) is open but 5 minutes quiet
    response = signal(client, ward_id=101, patient_id=1, priority="CRITICAL")

    assert response.status_code == 201
    assert response.json()["alert_id"] != "ALT-1001"


def test_escalated_alert_is_still_counted(client):
    first = signal(client).json()["alert_id"]
    run_as_owner(
        """UPDATE "WardAlert" SET "CreatedAt" = CURRENT_TIMESTAMP - INTERVAL '40 seconds',
                                  "UpdatedAt" = CURRENT_TIMESTAMP
           WHERE "AlertID" = %s""",
        (first,),
    )
    run_as_owner("CALL sp_EscalateAlert(%s, 'NURSE-04')", (first,))

    again = signal(client)

    assert again.status_code == 200
    assert again.json()["alert_id"] == first


# --- NEWS2: the same path ----------------------------------------------------------------

def test_news2_repeat_counts_the_open_alert(client):
    login(client, HEAD_NURSE)
    # Same measurements as tests/test_news2_integration.py: NEWS2 classifies them
    vitals = {
        "mode": "NEWS2", "spo2": 84, "heart_rate": 135, "systolic": 120, "diastolic": 80,
        "respiratory_rate": 16, "temperature": 36.6, "measurement_confirmed": True,
        "patient_at_rest": False, "acute_symptoms": False, "age_years": 30, "pregnant": False,
        "consciousness": "ALERT", "supplemental_oxygen": True, "spo2_scale": 1, "scale2_confirmed": False,
    }
    body = {"ward_id": 102, "patient_id": 3, "vitals": vitals}

    first = client.post("/api/simulator/alerts/from-vitals", json=body)
    second = client.post("/api/simulator/alerts/from-vitals", json=body)

    assert first.status_code == 201, first.text
    assert second.status_code == 200, second.text
    assert second.json()["alert_id"] == first.json()["alert_id"]
    assert second.json()["repeat_count"] == 2


# --- Second layer: the database ---------------------------------------------------------

def raise_in_db(conn) -> str:
    return conn.execute(
        "CALL sp_RaiseAlert(102, 3, 'MONITOR', 'HIGH', 'parallel', 'NURSE-02', NULL)"
    ).fetchone()[0]


def test_procedure_counts_a_repeat_without_the_backend():
    with psycopg.connect(ADMIN_URL, autocommit=True) as conn:
        first = raise_in_db(conn)
        second = raise_in_db(conn)

    assert first == second
    assert alert_row(first)["repeat_count"] == 2


def test_two_devices_at_the_same_moment_make_one_alert():
    """The advisory lock: both calls wait for each other and see one open alert."""
    before = alert_count()
    barrier = threading.Barrier(2)
    ids: list[str] = []
    failures: list[BaseException] = []

    def device():
        try:
            with psycopg.connect(ADMIN_URL) as conn:
                barrier.wait(timeout=10)
                ids.append(raise_in_db(conn))
                conn.commit()
        except BaseException as exc:  # noqa: BLE001 - reported below
            failures.append(exc)

    threads = [threading.Thread(target=device) for _ in range(2)]
    for t in threads:
        t.start()
    for t in threads:
        t.join(timeout=30)

    assert not failures, failures
    assert len(set(ids)) == 1
    assert alert_count() == before + 1
    assert alert_row(ids[0])["repeat_count"] == 2


@pytest.mark.parametrize("change", [
    '"RepeatCount" = 0',
    # Counted twice but no repeat time
    '"RepeatCount" = 2',
    # A repeat time without a repeat
    '"LastRepeatAt" = CURRENT_TIMESTAMP',
    # Repeated before it was created
    '"RepeatCount" = 2, "LastRepeatAt" = "CreatedAt" - INTERVAL \'1 minute\'',
])
def test_database_rejects_an_impossible_repeat(change):
    with pytest.raises(errors.CheckViolation):
        run_as_owner(f'UPDATE "WardAlert" SET {change} WHERE "AlertID" = \'ALT-1001\'')

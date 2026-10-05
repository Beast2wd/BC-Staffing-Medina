"""Backend tests for Chief voice assistant (parse, log, archive/delete, user prefs)."""
import os
import time
import pytest
import requests

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL", "https://medina-fire-staffing.preview.emergentagent.com").rstrip("/")

ADMIN_PAYROLL = "100001"
ADMIN_PASS = "admin123"
BC_PAYROLL = "100002"
BC_PASS = "bc123"

DATE = "2026-10-09"
TOMORROW = "2026-10-10"


@pytest.fixture(scope="module")
def admin_token():
    r = requests.post(f"{BASE_URL}/api/auth/login", json={"payroll_number": ADMIN_PAYROLL, "password": ADMIN_PASS}, timeout=20)
    assert r.status_code == 200, r.text
    return r.json()["access_token"]


@pytest.fixture(scope="module")
def admin_headers(admin_token):
    return {"Authorization": f"Bearer {admin_token}"}


@pytest.fixture(scope="module")
def bc_token():
    r = requests.post(f"{BASE_URL}/api/auth/login", json={"payroll_number": BC_PAYROLL, "password": BC_PASS}, timeout=20)
    if r.status_code != 200:
        return None
    return r.json()["access_token"]


# Shared state across tests
_created_log_ids = []


def _parse(headers, transcript, date=DATE):
    r = requests.post(
        f"{BASE_URL}/api/voice-command/parse",
        data={"date": date, "transcript": transcript, "page": "test"},
        headers=headers,
        timeout=90,
    )
    return r


class TestParse:
    def test_fill_in_castillo(self, admin_headers):
        r = _parse(admin_headers, "Chief, move Castillo from Station 15 to Ladder 10 seat B for minimum staffing, whole tour")
        assert r.status_code == 200, r.text
        d = r.json()
        print("fill_in result:", d.get("intent"), d.get("orders"), d.get("clarification"))
        assert d["intent"] == "orders"
        assert len(d["orders"]) == 1
        o = d["orders"][0]
        assert o["type"] == "fill_in"
        assert o["to_label"] == "Station 10"
        assert o["apparatus_name"] == "Ladder 10"
        assert o["position"] == "B"
        assert o["duration"] == "tour"
        assert d.get("log_id")
        _created_log_ids.append(d["log_id"])

    def test_question(self, admin_headers):
        r = _parse(admin_headers, "Chief, who is short today?")
        assert r.status_code == 200
        d = r.json()
        print("question result:", d.get("intent"), d.get("answer"))
        assert d["intent"] == "question"
        assert d.get("answer")
        _created_log_ids.append(d["log_id"])

    def test_leave_sick(self, admin_headers):
        r = _parse(admin_headers, "Castillo called in sick today")
        assert r.status_code == 200
        d = r.json()
        print("leave result:", d.get("intent"), d.get("orders"))
        assert d["intent"] == "orders"
        assert d["orders"][0]["type"] == "leave"
        assert d["orders"][0]["leave_type"] == "sick"
        _created_log_ids.append(d["log_id"])

    def test_overtime_tomorrow(self, admin_headers):
        r = _parse(admin_headers, "put Castillo on 12 hour overtime at station 20 tomorrow")
        assert r.status_code == 200
        d = r.json()
        print("overtime result:", d.get("intent"), d.get("orders"))
        assert d["intent"] == "orders"
        o = d["orders"][0]
        assert o["type"] == "overtime"
        assert o["hours"] == 12
        assert o["status"] == "assigned"
        assert o["date"] == TOMORROW
        _created_log_ids.append(d["log_id"])

    def test_multi_orders(self, admin_headers):
        r = _parse(admin_headers, "move Castillo to Engine 11 and mark him available for overtime tomorrow")
        assert r.status_code == 200
        d = r.json()
        print("multi result:", d.get("intent"), len(d.get("orders") or []), d.get("orders"))
        assert d["intent"] == "orders"
        assert len(d["orders"]) == 2
        _created_log_ids.append(d["log_id"])

    def test_unknown_smith(self, admin_headers):
        r = _parse(admin_headers, "send Smith to station 10")
        assert r.status_code == 200
        d = r.json()
        print("unknown result:", d.get("intent"), d.get("clarification"))
        assert d["intent"] == "unknown"
        assert d.get("clarification")
        _created_log_ids.append(d["log_id"])

    def test_log_has_rows(self, admin_headers):
        r = requests.get(f"{BASE_URL}/api/voice-command/log?archived=false", headers=admin_headers, timeout=20)
        assert r.status_code == 200
        rows = r.json()
        ids = {row["id"] for row in rows}
        for lid in _created_log_ids:
            assert lid in ids, f"log {lid} missing from active log"


class TestOutcome:
    def test_outcome_cancel(self, admin_headers):
        assert _created_log_ids, "need a log entry"
        lid = _created_log_ids[0]
        r = requests.post(
            f"{BASE_URL}/api/voice-command/log/{lid}/outcome",
            json={"outcome": "cancelled", "results": [], "confirmed_by_voice": False},
            headers=admin_headers, timeout=15,
        )
        assert r.status_code == 200, r.text
        rows = requests.get(f"{BASE_URL}/api/voice-command/log?archived=false", headers=admin_headers, timeout=15).json()
        row = next((x for x in rows if x["id"] == lid), None)
        assert row and row["outcome"] == "cancelled"

    def test_outcome_invalid(self, admin_headers):
        lid = _created_log_ids[0]
        r = requests.post(
            f"{BASE_URL}/api/voice-command/log/{lid}/outcome",
            json={"outcome": "bogus"}, headers=admin_headers, timeout=15,
        )
        assert r.status_code == 400


class TestArchiveDelete:
    def test_archive_unarchive(self, admin_headers):
        lid = _created_log_ids[1]  # question entry
        r = requests.post(f"{BASE_URL}/api/voice-command/log/{lid}/archive", json={"reason": "test archive"}, headers=admin_headers, timeout=15)
        assert r.status_code == 200
        archived = requests.get(f"{BASE_URL}/api/voice-command/log?archived=true", headers=admin_headers, timeout=15).json()
        assert any(x["id"] == lid for x in archived)
        audit = requests.get(f"{BASE_URL}/api/voice-command/audit", headers=admin_headers, timeout=15).json()
        arch_row = next((a for a in audit if a.get("log_id") == lid and a.get("action") == "archive"), None)
        assert arch_row
        assert arch_row.get("by_name")
        assert arch_row.get("entry", {}).get("transcript")

        # unarchive
        r = requests.post(f"{BASE_URL}/api/voice-command/log/{lid}/unarchive", json={"reason": "restore"}, headers=admin_headers, timeout=15)
        assert r.status_code == 200
        audit = requests.get(f"{BASE_URL}/api/voice-command/audit", headers=admin_headers, timeout=15).json()
        assert any(a.get("log_id") == lid and a.get("action") == "restore" for a in audit)

    def test_delete(self, admin_headers):
        lid = _created_log_ids[-1]
        r = requests.delete(f"{BASE_URL}/api/voice-command/log/{lid}?reason=test-delete", headers=admin_headers, timeout=15)
        assert r.status_code == 200
        audit = requests.get(f"{BASE_URL}/api/voice-command/audit", headers=admin_headers, timeout=15).json()
        assert any(a.get("log_id") == lid and a.get("action") == "delete" for a in audit)
        _created_log_ids.remove(lid)

    def test_non_admin_forbidden(self, bc_token, admin_headers):
        if not bc_token:
            pytest.skip("BC credentials unavailable (100002/bc123 invalid)")
        lid = _created_log_ids[0]
        r = requests.post(
            f"{BASE_URL}/api/voice-command/log/{lid}/archive",
            json={"reason": "x"}, headers={"Authorization": f"Bearer {bc_token}"}, timeout=15,
        )
        assert r.status_code == 403
        r2 = requests.delete(
            f"{BASE_URL}/api/voice-command/log/{lid}?reason=y",
            headers={"Authorization": f"Bearer {bc_token}"}, timeout=15,
        )
        assert r2.status_code == 403


class TestPreferences:
    def test_defaults_and_updates(self, admin_headers):
        r = requests.get(f"{BASE_URL}/api/users/me/preferences", headers=admin_headers, timeout=15)
        assert r.status_code == 200
        d = r.json()
        for k in ("chief_talks_back", "chief_everywhere", "chief_wake_word"):
            assert k in d

        # flip each flag
        r = requests.put(f"{BASE_URL}/api/users/me/preferences", json={"chief_talks_back": True}, headers=admin_headers, timeout=15)
        assert r.status_code == 200
        assert requests.get(f"{BASE_URL}/api/users/me/preferences", headers=admin_headers, timeout=15).json()["chief_talks_back"] is True

        requests.put(f"{BASE_URL}/api/users/me/preferences", json={"chief_everywhere": False}, headers=admin_headers, timeout=15)
        assert requests.get(f"{BASE_URL}/api/users/me/preferences", headers=admin_headers, timeout=15).json()["chief_everywhere"] is False

        requests.put(f"{BASE_URL}/api/users/me/preferences", json={"chief_wake_word": True}, headers=admin_headers, timeout=15)
        assert requests.get(f"{BASE_URL}/api/users/me/preferences", headers=admin_headers, timeout=15).json()["chief_wake_word"] is True

        # reset to defaults
        requests.put(f"{BASE_URL}/api/users/me/preferences", json={"chief_talks_back": False, "chief_everywhere": True, "chief_wake_word": False}, headers=admin_headers, timeout=15)
        d2 = requests.get(f"{BASE_URL}/api/users/me/preferences", headers=admin_headers, timeout=15).json()
        assert d2["chief_talks_back"] is False
        assert d2["chief_everywhere"] is True
        assert d2["chief_wake_word"] is False


def test_cleanup_remaining_logs(admin_headers):
    """Delete remaining logs we created."""
    for lid in list(_created_log_ids):
        requests.delete(f"{BASE_URL}/api/voice-command/log/{lid}?reason=test-cleanup", headers=admin_headers, timeout=15)
    print(f"Cleaned up {len(_created_log_ids)} remaining logs; audit rows retained.")

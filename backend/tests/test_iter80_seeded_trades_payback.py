"""Iter80: verify seeded calendar/trade/payback data (UIREQ1/2) via API: settings validation, trades/day, payback scoping, staffing annotation."""
import os
import requests
import pytest

API = (os.environ.get("REACT_APP_BACKEND_URL") or open("/app/frontend/.env").read().split("REACT_APP_BACKEND_URL=")[1].splitlines()[0].strip()).rstrip("/")


def login(payroll, pw):
    r = requests.post(f"{API}/api/auth/login", json={"payroll_number": payroll, "password": pw})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


@pytest.fixture(scope="module")
def admin():
    return login("100001", "admin123")


@pytest.fixture(scope="module")
def dana():
    return login("UIREQ1", "testpass1")


# Tenant settings
def test_settings_present(admin):
    s = requests.get(f"{API}/api/tenants/me", headers=admin).json().get("settings", {})
    assert s.get("max_off_per_shift") == 1
    assert s.get("trade_payback_tracking") is True


def test_settings_negative_rejected(admin):
    r = requests.put(f"{API}/api/tenants/settings", json={"max_off_per_shift": -1}, headers=admin)
    assert r.status_code == 400
    assert requests.get(f"{API}/api/tenants/me", headers=admin).json()["settings"]["max_off_per_shift"] == 1


def test_settings_forbidden_for_member(dana):
    r = requests.put(f"{API}/api/tenants/settings", json={"max_off_per_shift": 5}, headers=dana)
    assert r.status_code in (401, 403)


# Trades for a day
def test_trades_day_24(dana):
    r = requests.get(f"{API}/api/requests/trades/day", params={"date": "2026-11-24"}, headers=dana)
    assert r.status_code == 200
    d = r.json()
    assert len(d) == 1
    assert d[0]["off_name"] == "Dana Ortiz" and d[0]["working_name"] == "Mike Chen" and d[0]["station_id"] == "sta-10"


def test_trades_day_27_reverse(admin):
    d = requests.get(f"{API}/api/requests/trades/day", params={"date": "2026-11-27"}, headers=admin).json()
    assert len(d) == 1
    assert d[0]["off_name"] == "Mike Chen" and d[0]["working_name"] == "Dana Ortiz"


def test_trades_day_empty(admin):
    assert requests.get(f"{API}/api/requests/trades/day", params={"date": "2026-11-25"}, headers=admin).json() == []


# Payback tally
def test_payback_member_scoped(dana):
    d = requests.get(f"{API}/api/requests/payback", headers=dana).json()
    assert d["enabled"] is True
    assert len(d["members"]) == 1 and d["members"][0]["name"] == "Dana Ortiz"
    assert d["members"][0]["balance"] == 0


def test_payback_admin_all(admin):
    d = requests.get(f"{API}/api/requests/payback", headers=admin).json()
    names = {m["name"]: m for m in d["members"]}
    assert "Dana Ortiz" in names and "Mike Chen" in names
    assert names["Mike Chen"]["balance"] == 0


def test_payback_disabled_then_restore(admin):
    try:
        requests.put(f"{API}/api/tenants/settings", json={"trade_payback_tracking": False}, headers=admin)
        assert requests.get(f"{API}/api/requests/payback", headers=admin).json() == {"enabled": False, "members": []}
    finally:
        requests.put(f"{API}/api/tenants/settings", json={"trade_payback_tracking": True}, headers=admin)
    assert requests.get(f"{API}/api/requests/payback", headers=admin).json()["enabled"] is True


# Staffing annotation on pending holiday request
def test_staffing_annotation_pending_holiday(admin):
    d = requests.get(f"{API}/api/requests", params={"type": "leave", "status": "pending"}, headers=admin).json()
    rows = [r for r in d["requests"] if r["requester_name"] == "Mike Chen" and r["start_date"] == "2026-11-20"]
    assert rows, "seeded pending holiday for Mike Chen missing"
    r = rows[0]
    assert r["shift"] == "A" and r["off_count"] >= 1 and r["max_off"] == 1 and r["over_max"] is True

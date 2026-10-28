"""Iter81: cron trade-reminders (auth, run_id dedupe, run-now idempotency, notifications, tenant slot toggles) + shift-day validation."""
import os
import uuid
from datetime import date, timedelta

import pytest
import requests

API = open("/app/frontend/.env").read().split("REACT_APP_BACKEND_URL=")[1].splitlines()[0].strip().rstrip("/")
SECRET = [l.split("=", 1)[1].strip().strip('"') for l in open("/app/backend/.env").read().splitlines() if l.startswith("WEBHOOK_CRON_SECRET=")][0]
CRON = {"Authorization": f"Bearer {SECRET}"}


def shift_of(d):
    from auth import get_shift_for_date
    return get_shift_for_date(d)


def next_shift_day(shift, after_days=10):
    d = date.today() + timedelta(days=after_days)
    while shift_of(d.isoformat()) != shift:
        d += timedelta(days=1)
    return d.isoformat()


def next_off_day(shift, after_days=10):
    d = date.today() + timedelta(days=after_days)
    while shift_of(d.isoformat()) == shift:
        d += timedelta(days=1)
    return d.isoformat()


# far-out dates so no other trades collide
D1, D2 = next_shift_day("A", 150), next_shift_day("A", 157)


def login(payroll, pw):
    r = requests.post(f"{API}/api/auth/login", json={"payroll_number": payroll, "password": pw})
    r.raise_for_status()
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


@pytest.fixture(scope="module")
def ctx():
    admin = login("100001", "admin123")
    st = requests.get(f"{API}/api/stations", headers=admin).json()[0]
    made = []

    def mk(name, rank):
        payroll = f"T{uuid.uuid4().hex[:6]}"
        p = requests.post(f"{API}/api/personnel", json={"payroll_number": payroll, "name": name, "rank": rank, "station_id": st["id"], "shift": "A", "battalion_id": st["battalion_id"]}, headers=admin)
        assert p.status_code == 200, p.text
        made.append(p.json()["id"])
        return p.json()["id"], login(payroll, "changeme123")

    a_id, a = mk("TEST_Alpha81", "Firefighter")
    b_id, b = mk("TEST_Bravo81", "Engineer")
    s = (requests.get(f"{API}/api/tenants/me", headers=admin).json().get("settings") or {})
    prev = {"trade_reminder_morning": s.get("trade_reminder_morning", True), "trade_reminder_evening": s.get("trade_reminder_evening", True)}
    state = {}
    yield {"admin": admin, "a_id": a_id, "a": a, "b_id": b_id, "b": b, "state": state}
    if state.get("rid"):
        requests.post(f"{API}/api/requests/{state['rid']}/reverse", json={}, headers=admin)
    requests.put(f"{API}/api/tenants/settings", json=prev, headers=admin)
    for pid in made:
        requests.delete(f"{API}/api/personnel/{pid}", headers=admin)


# Cron auth
def test_cron_no_auth():
    assert requests.post(f"{API}/api/cron/trade-reminders", json={}).status_code == 401


def test_cron_wrong_bearer():
    assert requests.post(f"{API}/api/cron/trade-reminders", json={}, headers={"Authorization": "Bearer nope"}).status_code == 401
    assert requests.post(f"{API}/api/cron/trade-reminders/run-now", headers={"Authorization": "Bearer nope"}).status_code == 401


def test_cron_accept_and_duplicate():
    rid = f"TEST_{uuid.uuid4().hex[:8]}"
    r = requests.post(f"{API}/api/cron/trade-reminders", json={"run_id": rid}, headers=CRON)
    assert r.status_code == 200 and r.json()["status"] == "accepted"
    r2 = requests.post(f"{API}/api/cron/trade-reminders", json={"run_id": rid}, headers=CRON)
    assert r2.status_code == 200 and r2.json()["status"] == "duplicate"


def test_cron_bad_slot():
    assert requests.post(f"{API}/api/cron/trade-reminders/run-now", params={"slot": "noon"}, headers=CRON).status_code == 400


# Shift-day validation on trade create
def test_trade_off_shift_day_rejected(ctx):
    bad = next_off_day("A", 30)
    r = requests.post(f"{API}/api/requests/trade", json={"partner_personnel_id": ctx["b_id"], "my_date": bad, "partner_date": D2}, headers=ctx["a"])
    assert r.status_code == 400 and "Shift day" in r.text, r.text


def test_create_approved_trade(ctx):
    r = requests.post(f"{API}/api/requests/trade", json={"partner_personnel_id": ctx["b_id"], "my_date": D1, "partner_date": D2, "notes": "TEST81"}, headers=ctx["a"])
    assert r.status_code == 200, r.text
    rid = r.json()["id"]
    ctx["state"]["rid"] = rid
    assert requests.post(f"{API}/api/requests/{rid}/accept", headers=ctx["b"]).json()["status"] == "pending"
    ap = requests.post(f"{API}/api/requests/{rid}/approve", json={"note": "ok"}, headers=ctx["admin"])
    assert ap.status_code == 200 and ap.json()["status"] == "approved"


def test_run_now_evening_sends_and_idempotent(ctx):
    requests.put(f"{API}/api/tenants/settings", json={"trade_reminder_morning": True, "trade_reminder_evening": True}, headers=ctx["admin"]).raise_for_status()
    r = requests.post(f"{API}/api/cron/trade-reminders/run-now", params={"slot": "evening", "date": D1}, headers=CRON)
    assert r.status_code == 200 and r.json()["sent"] == 1, r.text
    r2 = requests.post(f"{API}/api/cron/trade-reminders/run-now", params={"slot": "evening", "date": D1}, headers=CRON)
    assert r2.json()["sent"] == 0


def test_notifications_both_members(ctx):
    na = requests.get(f"{API}/api/user-notifications", headers=ctx["a"]).json()
    nb = requests.get(f"{API}/api/user-notifications", headers=ctx["b"]).json()
    ta = [n["title"] for n in na if n["title"].startswith("Trade reminder —") and D1 in n["title"]]
    tb = [n["title"] for n in nb if n["title"].startswith("Trade reminder —") and D1 in n["title"]]
    assert len(ta) == 1 and "Engineer TEST_Bravo81 works for you" in ta[0], ta
    assert len(tb) == 1 and "you work tomorrow" in tb[0], tb


def test_settings_toggle_persist(ctx):
    r = requests.put(f"{API}/api/tenants/settings", json={"trade_reminder_evening": False}, headers=ctx["admin"])
    assert r.status_code == 200, r.text
    s = requests.get(f"{API}/api/tenants/me", headers=ctx["admin"]).json()["settings"]
    assert s["trade_reminder_evening"] is False and s.get("trade_reminder_morning", True) is True


def test_evening_disabled_morning_sends(ctx):
    r = requests.post(f"{API}/api/cron/trade-reminders/run-now", params={"slot": "evening", "date": D2}, headers=CRON)
    assert r.json()["sent"] == 0
    r2 = requests.post(f"{API}/api/cron/trade-reminders/run-now", params={"slot": "morning", "date": D2}, headers=CRON)
    assert r2.json()["sent"] == 1, r2.text
    na = requests.get(f"{API}/api/user-notifications", headers=ctx["a"]).json()
    assert any(n["title"].startswith("Trade reminder —") and D2 in n["title"] and "you work tomorrow" in n["title"] for n in na)

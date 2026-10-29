"""Iter84: leave requests only on scheduled work days (own shift or extra OT/fill-in/trade days); /requests/work-days."""
import os
import uuid
from datetime import date, timedelta

import pytest
import requests

API = (os.environ.get("REACT_APP_BACKEND_URL") or open("/app/frontend/.env").read().split("REACT_APP_BACKEND_URL=")[1].splitlines()[0].strip()).rstrip("/")


def next_shift_day(shift, after_days=10):
    from auth import get_shift_for_date
    d = date.today() + timedelta(days=after_days)
    while get_shift_for_date(d.isoformat()) != shift:
        d += timedelta(days=1)
    return d.isoformat()


def login(payroll, pw):
    r = requests.post(f"{API}/api/auth/login", json={"payroll_number": payroll, "password": pw})
    r.raise_for_status()
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


@pytest.fixture(scope="module")
def ctx():
    admin = login("100001", "admin123")
    st = requests.get(f"{API}/api/stations", headers=admin).json()[0]
    made = []

    def mk(name, rank, shift):
        payroll = f"T{uuid.uuid4().hex[:6]}"
        p = requests.post(f"{API}/api/personnel", json={"payroll_number": payroll, "name": name, "rank": rank, "station_id": st["id"], "shift": shift, "battalion_id": st["battalion_id"]}, headers=admin)
        assert p.status_code == 200, p.text
        made.append((p.json()["id"], payroll))
        return p.json()["id"], login(payroll, "changeme123")

    a_id, a = mk("TEST_LvAnn", "Firefighter", "A")
    b_id, b = mk("TEST_LvBob", "Engineer", "B")
    yield {"admin": admin, "a_id": a_id, "a": a, "b_id": b_id, "b": b}
    for r in requests.get(f"{API}/api/requests", params={"type": "trade"}, headers=admin).json()["requests"]:
        if r["requester_personnel_id"] in (a_id, b_id) and r["status"] == "approved":
            requests.post(f"{API}/api/requests/{r['id']}/reverse", json={"note": "cleanup"}, headers=admin)
    for pid, payroll in made:
        requests.delete(f"{API}/api/personnel/{pid}", headers=admin)
        for u in requests.get(f"{API}/api/users", headers=admin).json():
            if u.get("payroll_number") == payroll:
                requests.delete(f"{API}/api/users/{u['id']}", headers=admin)


def test_leave_only_on_own_shift_days(ctx):
    b_day = next_shift_day("B", 20)
    bad = requests.post(f"{API}/api/requests/leave", json={"leave_type": "vacation", "start_date": b_day, "end_date": b_day, "hours": 24}, headers=ctx["a"])
    assert bad.status_code == 400 and "A Shift" in bad.json()["detail"]
    a_day = next_shift_day("A", 20)
    ok = requests.post(f"{API}/api/requests/leave", json={"leave_type": "vacation", "start_date": a_day, "end_date": a_day, "hours": 24}, headers=ctx["a"])
    assert ok.status_code == 200, ok.text
    requests.post(f"{API}/api/requests/{ok.json()['id']}/cancel", headers=ctx["a"])
    # multi-day span crossing a non-shift day is rejected
    span = requests.post(f"{API}/api/requests/leave", json={"leave_type": "vacation", "start_date": a_day, "end_date": (date.fromisoformat(a_day) + timedelta(days=2)).isoformat(), "hours": 48}, headers=ctx["a"])
    assert span.status_code == 400


def test_extra_work_day_from_trade_is_selectable(ctx):
    # Ann (A) covers Bob's (B) shift → that B day becomes one of Ann's work days
    b_day, a_day = next_shift_day("B", 40), next_shift_day("A", 46)
    r = requests.post(f"{API}/api/requests/trade", json={"partner_personnel_id": ctx["a_id"], "my_date": b_day, "partner_date": a_day}, headers=ctx["b"]).json()
    requests.post(f"{API}/api/requests/{r['id']}/accept", json={}, headers=ctx["a"])
    assert requests.post(f"{API}/api/requests/{r['id']}/approve", json={"note": ""}, headers=ctx["admin"]).json()["status"] == "approved"
    wd = requests.get(f"{API}/api/requests/work-days", params={"start": date.today().isoformat(), "end": (date.today() + timedelta(days=90)).isoformat()}, headers=ctx["a"]).json()
    assert wd["shift"] == "A" and b_day in wd["days"]
    ok = requests.post(f"{API}/api/requests/leave", json={"leave_type": "sick", "start_date": b_day, "end_date": b_day, "hours": 24}, headers=ctx["a"])
    assert ok.status_code == 200, ok.text
    requests.post(f"{API}/api/requests/{ok.json()['id']}/cancel", headers=ctx["a"])

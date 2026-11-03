"""Iter94: + Add Sick/Vacation/Holiday in Leave Management goes through the request pipeline — no stacking, lands in approved
requests with entered_by / decided_by, optional pending, start..end expands to the member's work days."""
import os
import uuid
from datetime import date, timedelta

import pytest
import requests

API = (os.environ.get("REACT_APP_BACKEND_URL") or open("/app/frontend/.env").read().split("REACT_APP_BACKEND_URL=")[1].splitlines()[0].strip()).rstrip("/")


def shift_days(shift, after_days, n):
    from auth import get_shift_for_date
    d, out = date.today() + timedelta(days=after_days), []
    while len(out) < n:
        if get_shift_for_date(d.isoformat()) == shift:
            out.append(d.isoformat())
        d += timedelta(days=1)
    return out


def login(payroll, pw):
    r = requests.post(f"{API}/api/auth/login", json={"payroll_number": payroll, "password": pw})
    r.raise_for_status()
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


@pytest.fixture(scope="module")
def ctx():
    admin = login("100001", "admin123")
    st = requests.get(f"{API}/api/stations", headers=admin).json()[0]
    payroll = f"T{uuid.uuid4().hex[:6]}"
    p = requests.post(f"{API}/api/personnel", json={"payroll_number": payroll, "name": "TEST_OnBehalf", "rank": "Lieutenant", "station_id": st["id"], "shift": "A", "battalion_id": st["battalion_id"], "vacation_current_balance": 100, "sick_current_balance": 100, "holiday_current_balance": 100}, headers=admin)
    assert p.status_code == 200, p.text
    pid = p.json()["id"]
    yield {"admin": admin, "me": login(payroll, "changeme123"), "pid": pid, "payroll": payroll}
    for rec in requests.get(f"{API}/api/leave-records", params={"start_date": date.today().isoformat(), "end_date": (date.today() + timedelta(days=400)).isoformat()}, headers=admin).json():
        if rec["personnel_id"] == pid:
            requests.delete(f"{API}/api/leave-records/{rec['id']}", headers=admin)
    requests.delete(f"{API}/api/personnel/{pid}", headers=admin)
    for u in requests.get(f"{API}/api/users", headers=admin).json():
        if u.get("payroll_number") == payroll:
            requests.delete(f"{API}/api/users/{u['id']}", headers=admin)


def on_behalf(h, **body):
    return requests.post(f"{API}/api/requests/leave/on-behalf", json={"hours": 24, **body}, headers=h)


def bal(admin, pid, k):
    return float(requests.get(f"{API}/api/personnel/{pid}", headers=admin).json().get(f"{k}_current_balance") or 0)


def test_add_sick_lands_in_approved_requests_with_audit(ctx):
    admin, pid = ctx["admin"], ctx["pid"]
    d = shift_days("A", 30, 1)
    before = bal(admin, pid, "sick")
    r = on_behalf(admin, personnel_id=pid, leave_type="sick", days=d, notes="Called in")
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["status"] == "approved" and body["on_behalf"] is True and body["entered_by"] == "Admin User" and body["decided_by"] == "Admin User"
    assert bal(admin, pid, "sick") == before - 24
    # visible in the officer's approved list for that type
    rows = requests.get(f"{API}/api/requests", params={"type": "leave", "status": "approved"}, headers=admin).json()["requests"]
    row = next(x for x in rows if x["id"] == body["id"])
    assert row["leave_type"] == "sick" and row["entered_by"] == "Admin User"
    # worksheet record carries the audit note
    rec = [x for x in requests.get(f"{API}/api/leave-records", params={"start_date": d[0], "end_date": d[0]}, headers=admin).json() if x["personnel_id"] == pid][0]
    assert "entered by Admin User on the member's behalf" in rec["notes"]
    # no stacking: vacation on the same day is refused, naming the member
    v = on_behalf(admin, personnel_id=pid, leave_type="vacation", days=d)
    assert v.status_code == 400 and "TEST_OnBehalf" in v.json()["detail"] and "approved sick" in v.json()["detail"]
    # and the member can't stack on top of the BC entry either
    m = requests.post(f"{API}/api/requests/leave", json={"hours": 24, "leave_type": "holiday", "days": d}, headers=ctx["me"])
    assert m.status_code == 400 and "already covered" in m.json()["detail"]


def test_pending_option_and_range_expansion(ctx):
    admin, pid = ctx["admin"], ctx["pid"]
    d = shift_days("A", 60, 1)
    r = on_behalf(admin, personnel_id=pid, leave_type="holiday", days=d, approve=False)
    assert r.status_code == 200, r.text
    assert r.json()["status"] == "pending" and r.json()["entered_by"] == "Admin User" and r.json()["decided_by"] is None
    pend = requests.get(f"{API}/api/requests", params={"type": "leave", "status": "pending"}, headers=admin).json()["requests"]
    assert any(x["id"] == r.json()["id"] for x in pend)
    requests.post(f"{API}/api/requests/{r.json()['id']}/deny", json={"note": "test"}, headers=admin)
    # start..end expands to the member's A-shift days only
    a_days = shift_days("A", 90, 3)
    r = on_behalf(admin, personnel_id=pid, leave_type="vacation", days=[a_days[0]], end_date=a_days[-1])
    assert r.status_code == 200, r.text
    assert r.json()["days"] == a_days and r.json()["hours"] == 72
    # member can't do benefit on-behalf, and wrong type rejected
    assert on_behalf(ctx["me"], personnel_id=pid, leave_type="sick", days=shift_days("A", 120, 1)).status_code == 403
    assert on_behalf(admin, personnel_id=pid, leave_type="comp", days=shift_days("A", 120, 1)).status_code == 400


def test_member_can_cancel_pending_bc_entry_but_not_approved(ctx):
    admin, me, pid = ctx["admin"], ctx["me"], ctx["pid"]
    d = shift_days("A", 150, 1)
    r = on_behalf(admin, personnel_id=pid, leave_type="sick", days=d, approve=False)
    assert r.status_code == 200, r.text
    c = requests.post(f"{API}/api/requests/{r.json()['id']}/cancel", headers=me)
    assert c.status_code == 200 and c.json()["status"] == "cancelled"
    # approved BC entry: clear message, not the old "only your own undecided request"
    r = on_behalf(admin, personnel_id=pid, leave_type="sick", days=shift_days("A", 160, 1))
    assert r.status_code == 200, r.text
    c = requests.post(f"{API}/api/requests/{r.json()['id']}/cancel", headers=me)
    assert c.status_code == 400 and "ask your Battalion Chief" in c.json()["detail"]
    # someone else's request is still refused
    other = login("100001", "admin123")
    assert requests.post(f"{API}/api/requests/{r.json()['id']}/cancel", headers=other).status_code == 400

"""Iter85: multi-day leave requests (non-contiguous shift days) with partial approval."""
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
    p = requests.post(f"{API}/api/personnel", json={"payroll_number": payroll, "name": "TEST_MultiDay", "rank": "Firefighter", "station_id": st["id"], "shift": "A", "battalion_id": st["battalion_id"]}, headers=admin)
    assert p.status_code == 200, p.text
    pid = p.json()["id"]
    yield {"admin": admin, "pid": pid, "me": login(payroll, "changeme123")}
    for r in requests.get(f"{API}/api/requests", params={"type": "leave"}, headers=admin).json()["requests"]:
        if r["requester_personnel_id"] == pid and r["status"] == "approved":
            requests.post(f"{API}/api/requests/{r['id']}/reverse", json={"note": "cleanup"}, headers=admin)
    requests.delete(f"{API}/api/personnel/{pid}", headers=admin)
    for u in requests.get(f"{API}/api/users", headers=admin).json():
        if u.get("payroll_number") == payroll:
            requests.delete(f"{API}/api/users/{u['id']}", headers=admin)


def test_multi_day_request_partial_approval(ctx):
    days = shift_days("A", 30, 4)  # e.g. Dec 3, 4, 9, 10 — non-contiguous
    r = requests.post(f"{API}/api/requests/leave", json={"leave_type": "vacation", "days": days, "hours": 24, "notes": "family trip"}, headers=ctx["me"])
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["days"] == days and body["hours"] == 96 and body["hours_per_day"] == 24 and body["start_date"] == days[0] and body["end_date"] == days[-1]
    # staffing annotation per day
    lst = requests.get(f"{API}/api/requests", params={"type": "leave", "status": "pending"}, headers=ctx["admin"]).json()["requests"]
    row = next(x for x in lst if x["id"] == body["id"])
    assert set(row["day_staffing"]) == set(days) and row["shift"] == "A"
    # a non-shift day in the list is rejected
    from auth import get_shift_for_date
    b_day = next(d for d in (date.today() + timedelta(days=i) for i in range(30, 60)) if get_shift_for_date(d.isoformat()) == "B").isoformat()
    bad = requests.post(f"{API}/api/requests/leave", json={"leave_type": "vacation", "days": [days[0], b_day], "hours": 24}, headers=ctx["me"])
    assert bad.status_code == 400
    # approve only 3 of 4 days
    ap = requests.post(f"{API}/api/requests/{body['id']}/approve", json={"note": "short on the 2nd day", "days": days[:1] + days[2:]}, headers=ctx["admin"])
    assert ap.status_code == 200, ap.text
    a = ap.json()
    assert a["status"] == "approved" and a["approved_days"] == days[:1] + days[2:] and a["denied_days"] == [days[1]] and len(a["leave_record_ids"]) == 3 and a["hours"] == 72
    assert a["day_status"][days[1]] == "denied" and a["day_status"][days[0]] == "approved"
    recs = requests.get(f"{API}/api/leave-records", params={"personnel_id": ctx["pid"]}, headers=ctx["admin"]).json()
    recs = recs if isinstance(recs, list) else recs.get("records", recs)
    mine = [x for x in recs if x["personnel_id"] == ctx["pid"] and x["status"] == "approved"]
    assert sorted(x["start_date"] for x in mine) == days[:1] + days[2:]
    # reverse removes all three records
    rv = requests.post(f"{API}/api/requests/{body['id']}/reverse", json={"note": "undo"}, headers=ctx["admin"])
    assert rv.status_code == 200 and rv.json()["status"] == "reversed"
    recs = requests.get(f"{API}/api/leave-records", params={"personnel_id": ctx["pid"]}, headers=ctx["admin"]).json()
    recs = recs if isinstance(recs, list) else recs.get("records", recs)
    assert not [x for x in recs if x["personnel_id"] == ctx["pid"] and x["status"] == "approved"]


def test_legacy_range_still_works(ctx):
    d = shift_days("A", 60, 1)[0]
    r = requests.post(f"{API}/api/requests/leave", json={"leave_type": "sick", "start_date": d, "end_date": d, "hours": 24}, headers=ctx["me"])
    assert r.status_code == 200, r.text and r.json()["days"] == [d]
    assert requests.post(f"{API}/api/requests/{r.json()['id']}/approve", json={"note": ""}, headers=ctx["admin"]).json()["approved_days"] == [d]

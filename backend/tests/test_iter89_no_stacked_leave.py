"""Iter89: a member can't put in vacation/holiday/sick on a day already covered by their pending or approved benefit time."""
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
    p = requests.post(f"{API}/api/personnel", json={"payroll_number": payroll, "name": "TEST_NoStack", "rank": "Firefighter", "station_id": st["id"], "shift": "A", "battalion_id": st["battalion_id"]}, headers=admin)
    assert p.status_code == 200, p.text
    pid = p.json()["id"]
    yield {"admin": admin, "me": login(payroll, "changeme123"), "pid": pid}
    requests.delete(f"{API}/api/personnel/{pid}", headers=admin)
    for u in requests.get(f"{API}/api/users", headers=admin).json():
        if u.get("payroll_number") == payroll:
            requests.delete(f"{API}/api/users/{u['id']}", headers=admin)


def post_leave(h, leave_type, days):
    return requests.post(f"{API}/api/requests/leave", json={"leave_type": leave_type, "days": days, "hours": 24}, headers=h)


def test_pending_and_approved_days_block_other_requests(ctx):
    me, admin = ctx["me"], ctx["admin"]
    d = shift_days("A", 40, 4)
    vac = post_leave(me, "vacation", d[:2])
    assert vac.status_code == 200, vac.text
    # holiday on a day already pending as vacation → blocked, with a clear message
    clash = post_leave(me, "holiday", [d[1], d[2]])
    assert clash.status_code == 400 and "pending vacation" in clash.json()["detail"], clash.text
    # sick on an untouched day is fine
    sick = post_leave(me, "sick", [d[2]])
    assert sick.status_code == 200, sick.text
    # the work-days endpoint reports both as taken so the picker can grey them out
    wd = requests.get(f"{API}/api/requests/work-days", params={"start": d[0], "end": d[3]}, headers=me).json()
    assert wd["taken"][d[0]] == "pending vacation" and wd["taken"][d[2]] == "pending sick" and d[3] not in wd["taken"]
    # approve the vacation → now "approved vacation" blocks, and the pending request stays blocked
    assert requests.post(f"{API}/api/requests/{vac.json()['id']}/approve", json={"note": ""}, headers=admin).status_code == 200
    clash2 = post_leave(me, "holiday", [d[0]])
    assert clash2.status_code == 400 and "approved vacation" in clash2.json()["detail"], clash2.text
    assert requests.get(f"{API}/api/requests/work-days", params={"start": d[0], "end": d[3]}, headers=me).json()["taken"][d[0]] == "approved vacation"
    # editing the sick request: may keep its own day, may add a free day, may not add the approved vacation day
    sid = sick.json()["id"]
    assert requests.put(f"{API}/api/requests/{sid}/leave", json={"days": [d[2], d[3]]}, headers=me).status_code == 200
    bad = requests.put(f"{API}/api/requests/{sid}/leave", json={"days": [d[2], d[0]]}, headers=me)
    assert bad.status_code == 400 and "approved vacation" in bad.json()["detail"]
    # reversing the approval frees the days again
    requests.post(f"{API}/api/requests/{vac.json()['id']}/reverse", json={"note": "cleanup"}, headers=admin)
    assert d[0] not in requests.get(f"{API}/api/requests/work-days", params={"start": d[0], "end": d[3]}, headers=me).json()["taken"]
    requests.post(f"{API}/api/requests/{sid}/cancel", headers=me)

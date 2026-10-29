"""Iter86: switch a benefit-time request between vacation/holiday/sick in place (P-021: sick cannot go negative)."""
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
    p = requests.post(f"{API}/api/personnel", json={"payroll_number": payroll, "name": "TEST_Switch", "rank": "Firefighter", "station_id": st["id"], "shift": "A", "battalion_id": st["battalion_id"]}, headers=admin)
    assert p.status_code == 200, p.text
    pid = p.json()["id"]
    other_payroll = f"T{uuid.uuid4().hex[:6]}"
    o = requests.post(f"{API}/api/personnel", json={"payroll_number": other_payroll, "name": "TEST_Other", "rank": "Firefighter", "station_id": st["id"], "shift": "A", "battalion_id": st["battalion_id"]}, headers=admin)
    yield {"admin": admin, "pid": pid, "me": login(payroll, "changeme123"), "other": login(other_payroll, "changeme123")}
    for r in requests.get(f"{API}/api/requests", params={"type": "leave"}, headers=admin).json()["requests"]:
        if r["requester_personnel_id"] == pid and r["status"] == "approved":
            requests.post(f"{API}/api/requests/{r['id']}/reverse", json={"note": "cleanup"}, headers=admin)
    for x, pr in ((pid, payroll), (o.json()["id"], other_payroll)):
        requests.delete(f"{API}/api/personnel/{x}", headers=admin)
        for u in requests.get(f"{API}/api/users", headers=admin).json():
            if u.get("payroll_number") == pr:
                requests.delete(f"{API}/api/users/{u['id']}", headers=admin)


def balance(ctx, t):
    p = requests.get(f"{API}/api/personnel/{ctx['pid']}", headers=ctx["admin"]).json()
    return float(p.get(f"{t}_current_balance", 0) or 0)


def test_member_switch_pending_and_sick_block(ctx):
    d = shift_days("A", 30, 1)
    r = requests.post(f"{API}/api/requests/leave", json={"leave_type": "vacation", "days": d, "hours": 24}, headers=ctx["me"]).json()
    # another member can't touch it
    assert requests.post(f"{API}/api/requests/{r['id']}/type", json={"leave_type": "holiday"}, headers=ctx["other"]).status_code == 403
    # member switches vacation -> holiday while pending (holiday may go negative per P-021)
    sw = requests.post(f"{API}/api/requests/{r['id']}/type", json={"leave_type": "holiday"}, headers=ctx["me"])
    assert sw.status_code == 200, sw.text
    assert sw.json()["leave_type"] == "holiday" and sw.json()["type_changed_from"] == "vacation"
    # new hire has 0 sick → switch to sick blocked (sick cannot go negative)
    if balance(ctx, "sick") < 24:
        blocked = requests.post(f"{API}/api/requests/{r['id']}/type", json={"leave_type": "sick"}, headers=ctx["me"])
        assert blocked.status_code == 400 and "P-021" in blocked.json()["detail"]
    requests.post(f"{API}/api/requests/{r['id']}/cancel", headers=ctx["me"])


def test_officer_switch_after_approval_rebooks_records(ctx):
    d = shift_days("A", 40, 2)
    r = requests.post(f"{API}/api/requests/leave", json={"leave_type": "vacation", "days": d, "hours": 24}, headers=ctx["me"]).json()
    assert requests.post(f"{API}/api/requests/{r['id']}/approve", json={"note": ""}, headers=ctx["admin"]).json()["status"] == "approved"
    vac_before, hol_before = balance(ctx, "vacation"), balance(ctx, "holiday")
    # member may NOT switch once approved; officer may
    assert requests.post(f"{API}/api/requests/{r['id']}/type", json={"leave_type": "holiday"}, headers=ctx["me"]).status_code == 403
    sw = requests.post(f"{API}/api/requests/{r['id']}/type", json={"leave_type": "holiday"}, headers=ctx["admin"])
    assert sw.status_code == 200, sw.text
    body = sw.json()
    assert body["leave_type"] == "holiday" and len(body["leave_record_ids"]) == 2 and body["status"] == "approved"
    recs = requests.get(f"{API}/api/leave-records", params={"personnel_id": ctx["pid"]}, headers=ctx["admin"]).json()
    recs = recs if isinstance(recs, list) else recs.get("records", recs)
    mine = [x for x in recs if x["personnel_id"] == ctx["pid"] and x["status"] == "approved"]
    assert sorted(x["start_date"] for x in mine) == d and all(x["leave_type"] == "holiday" for x in mine)
    # balances moved: vacation restored by 48, holiday reduced by 48
    assert balance(ctx, "vacation") == pytest.approx(vac_before + 48) and balance(ctx, "holiday") == pytest.approx(hol_before - 48)

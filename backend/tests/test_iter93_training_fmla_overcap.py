"""Iter93: training leave (times, 2-hr blocks, BC/Admin approvers), BC on-behalf special leave entry, FMLA designation on
requests & records (max-off exclusion), military over-cap overflow onto vacation/holiday/unpaid, FMLA report."""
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


def balances(admin, pid):
    p = requests.get(f"{API}/api/personnel/{pid}", headers=admin).json()
    return {k: float(p.get(f"{k}_current_balance") or 0) for k in ("sick", "vacation", "holiday")}


def post(h, **body):
    return requests.post(f"{API}/api/requests/leave", json={"hours": 24, **body}, headers=h)


def recs_for(admin, pid, a, b):
    return [x for x in requests.get(f"{API}/api/leave-records", params={"start_date": a, "end_date": b}, headers=admin).json() if x["personnel_id"] == pid]


@pytest.fixture(scope="module")
def ctx():
    admin = login("100001", "admin123")
    st = requests.get(f"{API}/api/stations", headers=admin).json()[0]
    payroll = f"T{uuid.uuid4().hex[:6]}"
    p = requests.post(f"{API}/api/personnel", json={"payroll_number": payroll, "name": "TEST_Train", "rank": "Firefighter", "station_id": st["id"], "shift": "B", "battalion_id": st["battalion_id"], "vacation_current_balance": 100, "sick_current_balance": 100, "holiday_current_balance": 100, "is_military": True}, headers=admin)
    assert p.status_code == 200, p.text
    pid = p.json()["id"]
    yield {"admin": admin, "me": login(payroll, "changeme123"), "pid": pid, "payroll": payroll}
    for rec in requests.get(f"{API}/api/leave-records", params={"start_date": (date.today() - timedelta(days=30)).isoformat(), "end_date": (date.today() + timedelta(days=400)).isoformat()}, headers=admin).json():
        if rec["personnel_id"] == pid:
            requests.delete(f"{API}/api/leave-records/{rec['id']}", headers=admin)
    requests.delete(f"{API}/api/personnel/{pid}", headers=admin)
    for u in requests.get(f"{API}/api/users", headers=admin).json():
        if u.get("payroll_number") == payroll:
            requests.delete(f"{API}/api/users/{u['id']}", headers=admin)


def test_training_request_times_and_approval(ctx):
    me, admin, pid = ctx["me"], ctx["admin"], ctx["pid"]
    d = shift_days("B", 30, 1)
    assert post(me, leave_type="training", days=d, hours=4, training_desc="Pump Ops").status_code == 400  # times required
    assert post(me, leave_type="training", days=d, hours=4, training_desc="Pump Ops", training_start="12:00", training_end="08:00").status_code == 400
    r = post(me, leave_type="training", days=d, hours=4, training_desc="Pump Ops", training_start="08:00", training_end="12:00")
    assert r.status_code == 200, r.text
    rid = r.json()["id"]
    assert r.json()["training_start"] == "08:00" and r.json()["training_end"] == "12:00" and r.json()["hours"] == 4
    before = balances(admin, pid)
    assert requests.post(f"{API}/api/requests/{rid}/approve", json={"note": ""}, headers=admin).status_code == 200
    assert balances(admin, pid) == before  # department-paid, no bank touched
    recs = recs_for(admin, pid, d[0], d[0])
    assert len(recs) == 1 and recs[0]["leave_type"] == "training" and recs[0]["hours"] == 4 and "08:00–12:00" in recs[0]["notes"]
    # training never counts toward max-off in the officer view
    row = next(x for x in requests.get(f"{API}/api/requests", params={"type": "leave"}, headers=admin).json()["requests"] if x["id"] == rid)
    assert row["day_staffing"][d[0]]["off"] == 0


def test_on_behalf_entry_past_date_and_training_gate(ctx):
    admin, pid = ctx["admin"], ctx["pid"]
    from auth import get_shift_for_date
    past = next(x for x in ((date.today() - timedelta(days=i)).isoformat() for i in range(1, 12)) if get_shift_for_date(x) == "B")
    # member themselves can't use the on-behalf route
    assert requests.post(f"{API}/api/requests/leave/on-behalf", json={"personnel_id": pid, "leave_type": "bereavement", "days": [past], "hours": 24, "relationship": "parent", "service_date": past}, headers=ctx["me"]).status_code == 403
    r = requests.post(f"{API}/api/requests/leave/on-behalf", json={"personnel_id": pid, "leave_type": "bereavement", "days": [past], "hours": 24, "relationship": "parent", "service_date": past, "notes": "Phoned in"}, headers=admin)
    assert r.status_code == 200, r.text
    assert r.json()["status"] == "approved" and r.json()["on_behalf"] is True and r.json()["entered_by"] == "Admin User"
    recs = recs_for(admin, pid, past, past)
    assert len(recs) == 1 and recs[0]["leave_type"] == "bereavement" and "on the member's behalf" in recs[0]["notes"]
    # benefit time is now allowed through this route too (+ Add Sick in Leave Management) — approved with audit
    sk = requests.post(f"{API}/api/requests/leave/on-behalf", json={"personnel_id": pid, "leave_type": "sick", "days": shift_days("B", 50, 1), "hours": 24}, headers=admin)
    assert sk.status_code == 200 and sk.json()["status"] == "approved" and sk.json()["entered_by"] == "Admin User"
    # training on behalf, with FMLA irrelevant; hours from 2-hr blocks accepted
    d = shift_days("B", 40, 1)
    t = requests.post(f"{API}/api/requests/leave/on-behalf", json={"personnel_id": pid, "leave_type": "training", "days": d, "hours": 6, "training_desc": "EMS CE", "training_start": "13:00", "training_end": "18:30"}, headers=admin)
    assert t.status_code == 200, t.text
    assert recs_for(admin, pid, d[0], d[0])[0]["hours"] == 6


def test_fmla_designation_moves_out_of_max_off(ctx):
    me, admin, pid = ctx["me"], ctx["admin"], ctx["pid"]
    d = shift_days("B", 60, 1)
    r = post(me, leave_type="sick", days=d)
    assert r.status_code == 200, r.text
    rid = r.json()["id"]
    assert requests.post(f"{API}/api/requests/{rid}/approve", json={"note": ""}, headers=admin).status_code == 200
    rec = recs_for(admin, pid, d[0], d[0])[0]
    assert not rec.get("fmla")
    # member cannot designate; officer can (request route) → record flagged, request flagged
    assert requests.post(f"{API}/api/requests/{rid}/fmla-used", json={"fmla": True}, headers=me).status_code == 403
    f = requests.post(f"{API}/api/requests/{rid}/fmla-used", json={"fmla": True}, headers=admin)
    assert f.status_code == 200 and f.json()["fmla_used"] is True and f.json()["fmla_used_by"] == "Admin User"
    assert recs_for(admin, pid, d[0], d[0])[0]["fmla"] is True
    # a second member's request that day sees 0 approved off for that shift (FMLA excluded from max-off)
    row = next(x for x in requests.get(f"{API}/api/requests", params={"type": "leave"}, headers=admin).json()["requests"] if x["id"] == rid)
    assert row["day_staffing"][d[0]]["off"] == 0
    # record-level toggle syncs back to the request
    g = requests.put(f"{API}/api/leave-records/{rec['id']}/fmla", json={"fmla": False}, headers=admin)
    assert g.status_code == 200 and g.json()["fmla"] is False
    row = next(x for x in requests.get(f"{API}/api/requests", params={"type": "leave"}, headers=admin).json()["requests"] if x["id"] == rid)
    assert row["fmla_used"] is False and row["day_staffing"][d[0]]["off"] == 1
    # training / bereavement records can't be FMLA
    tr = [x for x in recs_for(admin, pid, shift_days("B", 30, 1)[0], shift_days("B", 30, 1)[0]) if x["leave_type"] == "training"][0]
    assert requests.put(f"{API}/api/leave-records/{tr['id']}/fmla", json={"fmla": True}, headers=admin).status_code == 400
    # report lists it with FMLA offered / designated columns
    rep = requests.get(f"{API}/api/requests/fmla-report", params={"start_date": d[0], "end_date": d[0]}, headers=admin).json()
    mine = [x for x in rep["rows"] if x["id"] == rid]
    assert len(mine) == 1 and mine[0]["leave_type"] == "sick" and mine[0]["fmla_used"] is False and mine[0]["fmla_offered"] is False


def test_military_over_cap_overflow(ctx):
    me, admin, pid = ctx["me"], ctx["admin"], ctx["pid"]
    # eat the fiscal-year allowance down to 1 remaining via BC entries, then ask for 3 days
    fy_days = shift_days("B", 90, 17)
    counter = requests.get(f"{API}/api/profile/me", headers=me).json()["balances"]["military"]
    need = counter["remaining"] - 1
    r = requests.post(f"{API}/api/requests/leave/on-behalf", json={"personnel_id": pid, "leave_type": "military", "days": fy_days[:need], "hours": 24, "orders_note": "Annual training orders"}, headers=admin)
    assert r.status_code == 200, r.text
    counter = requests.get(f"{API}/api/profile/me", headers=me).json()["balances"]["military"]
    assert counter["remaining"] == 1
    extra = fy_days[need:need + 3]
    r = post(me, leave_type="military", days=extra, orders_note="Deployment orders")
    assert r.status_code == 400 and "cover the extra 2" in r.json()["detail"]
    before = balances(admin, pid)
    r = post(me, leave_type="military", days=extra, orders_note="Deployment orders", overflow_source="holiday")
    assert r.status_code == 200, r.text
    rid = r.json()["id"]
    assert r.json()["overflow_source"] == "holiday" and r.json()["military_paid_days"] == 1 and set(r.json()["day_pay_sources"]) == set(extra[1:])
    assert requests.post(f"{API}/api/requests/{rid}/approve", json={"note": ""}, headers=admin).status_code == 200
    after = balances(admin, pid)
    assert after["holiday"] == before["holiday"] - 48 and after["vacation"] == before["vacation"]
    recs = sorted(recs_for(admin, pid, extra[0], extra[-1]), key=lambda x: x["start_date"])
    assert [x.get("pay_source") for x in recs] == [None, "holiday", "holiday"] and all(x["leave_type"] == "military" for x in recs)
    counter = requests.get(f"{API}/api/profile/me", headers=me).json()["balances"]["military"]
    assert counter["remaining"] == 0 and counter["used"] == 15
    # deleting an overflow record credits holiday back
    requests.delete(f"{API}/api/leave-records/{recs[1]['id']}", headers=admin)
    assert balances(admin, pid)["holiday"] == before["holiday"] - 24

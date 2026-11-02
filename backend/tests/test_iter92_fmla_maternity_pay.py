"""Iter92: FMLA-offered flag on sick/maternity requests; maternity pay source (sick/vacation/holiday/unpaid) with balance moves; BC can switch pay source."""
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


@pytest.fixture(scope="module")
def ctx():
    admin = login("100001", "admin123")
    st = requests.get(f"{API}/api/stations", headers=admin).json()[0]
    payroll = f"T{uuid.uuid4().hex[:6]}"
    p = requests.post(f"{API}/api/personnel", json={"payroll_number": payroll, "name": "TEST_Maternity", "rank": "Firefighter", "station_id": st["id"], "shift": "A", "battalion_id": st["battalion_id"], "vacation_current_balance": 100, "sick_current_balance": 20, "holiday_current_balance": 100}, headers=admin)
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


def post(h, **body):
    return requests.post(f"{API}/api/requests/leave", json={"hours": 24, **body}, headers=h)


def test_maternity_requires_pay_source_and_sick_cannot_go_negative(ctx):
    me = ctx["me"]
    d = shift_days("A", 30, 2)
    r = post(me, leave_type="maternity", days=d)
    assert r.status_code == 400 and "how maternity leave is paid" in r.json()["detail"]
    # 2 days x 24 = 48 hrs > 20 sick → blocked, told to pick another bank or unpaid
    r = post(me, leave_type="maternity", days=d, pay_source="sick")
    assert r.status_code == 400 and "Not enough sick" in r.json()["detail"]
    # unpaid is always fine
    r = post(me, leave_type="maternity", days=d, pay_source="unpaid", fmla_offered=True)
    assert r.status_code == 200, r.text
    assert r.json()["pay_source"] == "unpaid" and r.json()["fmla_offered"] is True
    requests.post(f"{API}/api/requests/{r.json()['id']}/cancel", json={"note": ""}, headers=me)


def test_fmla_flag_member_and_officer(ctx):
    me, admin = ctx["me"], ctx["admin"]
    d = shift_days("A", 60, 1)
    r = post(me, leave_type="sick", days=d)
    assert r.status_code == 200, r.text
    rid = r.json()["id"]
    assert r.json()["fmla_offered"] is False
    # member ticks while pending
    f = requests.post(f"{API}/api/requests/{rid}/fmla", json={"fmla_offered": True}, headers=me)
    assert f.status_code == 200 and f.json()["fmla_offered"] is True
    # vacation has no FMLA box
    v = post(me, leave_type="vacation", days=shift_days("A", 70, 1))
    assert requests.post(f"{API}/api/requests/{v.json()['id']}/fmla", json={"fmla_offered": True}, headers=me).status_code == 400
    requests.post(f"{API}/api/requests/{v.json()['id']}/cancel", json={"note": ""}, headers=me)
    # officer approves, then can still untick / tick; member cannot once approved
    assert requests.post(f"{API}/api/requests/{rid}/approve", json={"note": ""}, headers=admin).status_code == 200
    assert requests.post(f"{API}/api/requests/{rid}/fmla", json={"fmla_offered": False}, headers=me).status_code == 403
    o = requests.post(f"{API}/api/requests/{rid}/fmla", json={"fmla_offered": False}, headers=admin)
    assert o.status_code == 200 and o.json()["fmla_offered"] is False and o.json()["fmla_marked_by"] == "Admin User"


def test_pay_source_deducts_chosen_bank_and_bc_can_switch(ctx):
    me, admin, pid = ctx["me"], ctx["admin"], ctx["pid"]
    d = shift_days("A", 90, 1)
    before = balances(admin, pid)
    r = post(me, leave_type="maternity", days=d, pay_source="vacation")
    assert r.status_code == 200, r.text
    rid = r.json()["id"]
    # approval: vacation drops 24, record stays maternity with pay_source
    assert requests.post(f"{API}/api/requests/{rid}/approve", json={"note": ""}, headers=admin).status_code == 200
    after = balances(admin, pid)
    assert after["vacation"] == before["vacation"] - 24 and after["sick"] == before["sick"] and after["holiday"] == before["holiday"]
    recs = [x for x in requests.get(f"{API}/api/leave-records", params={"start_date": d[0], "end_date": d[0]}, headers=admin).json() if x["personnel_id"] == pid]
    assert len(recs) == 1 and recs[0]["leave_type"] == "maternity" and recs[0]["pay_source"] == "vacation"
    # maternity never counts toward max off: officer view shows 0 off for that day
    row = next(x for x in requests.get(f"{API}/api/requests", params={"type": "leave"}, headers=admin).json()["requests"] if x["id"] == rid)
    assert row["day_staffing"][d[0]]["off"] == 0
    # member can't switch once approved; BC moves it to holiday → vacation credited, holiday debited
    assert requests.post(f"{API}/api/requests/{rid}/pay-source", json={"pay_source": "holiday"}, headers=me).status_code == 403
    s = requests.post(f"{API}/api/requests/{rid}/pay-source", json={"pay_source": "holiday"}, headers=admin)
    assert s.status_code == 200, s.text
    assert s.json()["pay_source"] == "holiday" and s.json()["pay_source_changed_from"] == "vacation"
    b = balances(admin, pid)
    assert b["vacation"] == before["vacation"] and b["holiday"] == before["holiday"] - 24
    # BC puts member on unpaid → holiday credited back
    s = requests.post(f"{API}/api/requests/{rid}/pay-source", json={"pay_source": "unpaid"}, headers=admin)
    assert s.status_code == 200, s.text
    b = balances(admin, pid)
    assert b == before
    recs = [x for x in requests.get(f"{API}/api/leave-records", params={"start_date": d[0], "end_date": d[0]}, headers=admin).json() if x["personnel_id"] == pid]
    assert len(recs) == 1 and recs[0]["pay_source"] == "unpaid"
    # sick with 20 hrs can't cover 24 → blocked even for BC
    s = requests.post(f"{API}/api/requests/{rid}/pay-source", json={"pay_source": "sick"}, headers=admin)
    assert s.status_code == 400 and "Not enough sick" in s.json()["detail"]

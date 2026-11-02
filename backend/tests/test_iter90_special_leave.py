"""Iter90: bereavement / military / maternity leave per P-021 — District-paid, BC-approved, no balance deduction, exempt from max-off."""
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
    p = requests.post(f"{API}/api/personnel", json={"payroll_number": payroll, "name": "TEST_Special", "rank": "Firefighter", "station_id": st["id"], "shift": "A", "battalion_id": st["battalion_id"], "vacation_current_balance": 100, "sick_current_balance": 100, "holiday_current_balance": 100}, headers=admin)
    assert p.status_code == 200, p.text
    yield {"admin": admin, "me": login(payroll, "changeme123"), "pid": p.json()["id"]}
    requests.delete(f"{API}/api/personnel/{p.json()['id']}", headers=admin)
    for u in requests.get(f"{API}/api/users", headers=admin).json():
        if u.get("payroll_number") == payroll:
            requests.delete(f"{API}/api/users/{u['id']}", headers=admin)


def post(h, **body):
    return requests.post(f"{API}/api/requests/leave", json={"hours": 24, **body}, headers=h)


def test_bereavement_rules_and_no_deduction(ctx):
    me, admin = ctx["me"], ctx["admin"]
    d = shift_days("A", 30, 2)
    # non-qualifying relationship → told to use holiday/vacation
    r = post(me, leave_type="bereavement", days=[d[0]], relationship="cousin", service_date=d[0])
    assert r.status_code == 400 and "immediate family" in r.json()["detail"]
    # day outside the before/of/after window → rejected
    far = (date.fromisoformat(d[0]) + timedelta(days=9)).isoformat()
    r = post(me, leave_type="bereavement", days=[d[0]], relationship="parent", service_date=far)
    assert r.status_code == 400 and "day before" in r.json()["detail"]
    # valid: service on a shift day, leave that day
    r = post(me, leave_type="bereavement", days=[d[0]], relationship="parent", service_date=d[0])
    assert r.status_code == 200, r.text
    rid = r.json()["id"]
    assert r.json()["relationship"] == "parent"
    # can't switch District-paid leave to benefit time
    assert requests.post(f"{API}/api/requests/{rid}/type", json={"leave_type": "vacation"}, headers=me).status_code == 400
    before = requests.get(f"{API}/api/personnel/{ctx['pid']}", headers=admin).json()
    assert requests.post(f"{API}/api/requests/{rid}/approve", json={"note": ""}, headers=admin).status_code == 200
    after = requests.get(f"{API}/api/personnel/{ctx['pid']}", headers=admin).json()
    for k in ("vacation_current_balance", "holiday_current_balance", "sick_current_balance"):
        assert before[k] == after[k], k
    # approved bereavement day shows as taken in the picker, but does NOT count toward max-off on a vacation request that day by someone else
    wd = requests.get(f"{API}/api/requests/work-days", params={"start": d[0], "end": d[1]}, headers=me).json()
    assert wd["taken"][d[0]] == "approved bereavement"
    requests.post(f"{API}/api/requests/{rid}/reverse", json={"note": "cleanup"}, headers=admin)


def test_military_fiscal_year_cap(ctx):
    me = ctx["me"]
    days = shift_days("A", 45, 17)
    fy = days  # ~2 months of A-shift days — all inside one fiscal year (Oct 1 – Sep 30) unless run in late September
    r = post(me, leave_type="military", days=fy[:3], orders_note="")
    assert r.status_code == 400 and "orders" in r.json()["detail"]
    r = post(me, leave_type="military", days=fy[:16], orders_note="Annual training, orders attached")
    assert r.status_code == 400 and "15 workdays" in r.json()["detail"], r.text
    r = post(me, leave_type="military", days=fy[:2], orders_note="Annual training 2 days")
    assert r.status_code == 200, r.text
    mid = r.json()["id"]
    assert r.json()["orders_note"].startswith("Annual")
    requests.post(f"{API}/api/requests/{mid}/cancel", headers=me)


def test_maternity_and_invalid_type(ctx):
    me = ctx["me"]
    d = shift_days("A", 70, 1)
    assert post(me, leave_type="paternity", days=d).status_code == 400
    r = post(me, leave_type="maternity", days=d, notes="Due in June")
    assert r.status_code == 200, r.text
    requests.post(f"{API}/api/requests/{r.json()['id']}/cancel", headers=me)

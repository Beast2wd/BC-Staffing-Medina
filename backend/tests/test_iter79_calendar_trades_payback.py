"""Iter79: max-off setting + staffing annotations, trades/day for worksheet & rosters, payback tally toggle."""
import os
import uuid
from datetime import date, timedelta

import requests

API = (os.environ.get("REACT_APP_BACKEND_URL") or open("/app/frontend/.env").read().split("REACT_APP_BACKEND_URL=")[1].splitlines()[0].strip()).rstrip("/")
ADMIN = {}

def next_shift_day(shift, after_days=10):
    """First date at least `after_days` out on which `shift` (A/B/C) is working — trades must land on a scheduled day."""
    from auth import get_shift_for_date
    d = date.today() + timedelta(days=after_days)
    while get_shift_for_date(d.isoformat()) != shift:
        d += timedelta(days=1)
    return d.isoformat()

D1 = next_shift_day("A", 20)
D2 = next_shift_day("B", 26)


def login(payroll, pw):
    r = requests.post(f"{API}/api/auth/login", json={"payroll_number": payroll, "password": pw})
    r.raise_for_status()
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


def setup_module(_):
    ADMIN.update(login("100001", "admin123"))


def mk(name, rank, st, shift="A"):
    payroll = f"S{uuid.uuid4().hex[:6]}"
    p = requests.post(f"{API}/api/personnel", json={"payroll_number": payroll, "name": name, "rank": rank, "station_id": st["id"], "shift": shift, "battalion_id": st["battalion_id"]}, headers=ADMIN)
    assert p.status_code == 200, p.text
    return p.json()["id"], login(payroll, "changeme123")


def test_settings_and_staffing_annotation():
    st = requests.get(f"{API}/api/stations", headers=ADMIN).json()[0]
    orig = requests.get(f"{API}/api/tenants/me", headers=ADMIN).json().get("settings", {})
    a_id, a = mk("Cap One", "Firefighter", st)
    b_id, b = mk("Cap Two", "Firefighter", st)
    lr = None
    try:
        assert requests.put(f"{API}/api/tenants/settings", json={"max_off_per_shift": -1}, headers=ADMIN).status_code == 400
        t = requests.put(f"{API}/api/tenants/settings", json={"max_off_per_shift": 1, "trade_payback_tracking": True}, headers=ADMIN).json()
        assert t["settings"]["max_off_per_shift"] == 1 and t["settings"]["trade_payback_tracking"] is True
        # one approved vacation on D1 for A shift → B's request on D1 is at max
        lr = requests.post(f"{API}/api/leave-records", json={"personnel_id": a_id, "leave_type": "vacation", "start_date": D1, "end_date": D1, "hours": 24, "status": "approved"}, headers=ADMIN).json()["id"]
        rb = requests.post(f"{API}/api/requests/leave", json={"leave_type": "vacation", "start_date": D1, "end_date": D1, "hours": 24}, headers=b).json()
        rows = requests.get(f"{API}/api/requests", params={"type": "leave", "status": "pending"}, headers=ADMIN).json()["requests"]
        mine = next(r for r in rows if r["id"] == rb["id"])
        assert mine["shift"] == "A" and mine["off_count"] == 1 and mine["max_off"] == 1 and mine["over_max"] is True and mine["pending_count"] == 0
        requests.post(f"{API}/api/requests/{rb['id']}/cancel", headers=b)
    finally:
        if lr:
            requests.delete(f"{API}/api/leave-records/{lr}", headers=ADMIN)
        requests.put(f"{API}/api/tenants/settings", json={"max_off_per_shift": orig.get("max_off_per_shift", 0), "trade_payback_tracking": bool(orig.get("trade_payback_tracking", False))}, headers=ADMIN)
        for pid in (a_id, b_id):
            requests.delete(f"{API}/api/personnel/{pid}", headers=ADMIN)


def test_trades_day_and_payback():
    sts = requests.get(f"{API}/api/stations", headers=ADMIN).json()
    st, st2 = sts[0], sts[1 % len(sts)]
    orig = requests.get(f"{API}/api/tenants/me", headers=ADMIN).json().get("settings", {})
    a_id, a = mk("Trader Ann", "Firefighter", st, "A")
    b_id, b = mk("Trader Bob", "Engineer", st2, "B")
    try:
        requests.put(f"{API}/api/tenants/settings", json={"trade_payback_tracking": False}, headers=ADMIN)
        assert requests.get(f"{API}/api/requests/payback", headers=a).json() == {"enabled": False, "members": []}
        r = requests.post(f"{API}/api/requests/trade", json={"partner_personnel_id": b_id, "my_date": D1, "partner_date": D2}, headers=a).json()
        requests.post(f"{API}/api/requests/{r['id']}/accept", headers=b).raise_for_status()
        requests.post(f"{API}/api/requests/{r['id']}/approve", json={}, headers=ADMIN).raise_for_status()
        # D1: Ann off at her station, Bob works there (any logged-in user may read)
        d1 = requests.get(f"{API}/api/requests/trades/day", params={"date": D1}, headers=b).json()
        t = next(x for x in d1 if x["trade_id"] == r["trade_id"] or x["off_personnel_id"] == a_id)
        assert t["off_personnel_id"] == a_id and t["working_personnel_id"] == b_id and t["station_id"] == st["id"] and t["shift"] == "A" and t["working_home_shift"] == "B"
        d2 = requests.get(f"{API}/api/requests/trades/day", params={"date": D2}, headers=a).json()
        t2 = next(x for x in d2 if x["off_personnel_id"] == b_id)
        assert t2["working_personnel_id"] == a_id and t2["station_id"] == st2["id"]
        assert requests.get(f"{API}/api/requests/trades/day", params={"date": "2031-01-01"}, headers=a).json() == []
        # payback on → each has 1 covered / 1 covering → even; member sees only self, officer sees both
        requests.put(f"{API}/api/tenants/settings", json={"trade_payback_tracking": True}, headers=ADMIN)
        pb = requests.get(f"{API}/api/requests/payback", headers=a).json()
        assert pb["enabled"] and [m["personnel_id"] for m in pb["members"]] == [a_id] and pb["members"][0]["balance"] == 0 and pb["members"][0]["covered_for_me"] == 1
        allp = requests.get(f"{API}/api/requests/payback", headers=ADMIN).json()["members"]
        assert {m["personnel_id"] for m in allp} >= {a_id, b_id}
        prof = requests.get(f"{API}/api/profile/me", headers=b).json()
        assert prof["payback"]["i_covered"] == 1 and prof["payback"]["history"][0]["other"] == "Firefighter Trader Ann"
        # reversed trade drops out of rosters and tally
        requests.post(f"{API}/api/requests/{r['id']}/reverse", json={}, headers=ADMIN).raise_for_status()
        assert not any(x["off_personnel_id"] == a_id for x in requests.get(f"{API}/api/requests/trades/day", params={"date": D1}, headers=a).json())
        assert requests.get(f"{API}/api/profile/me", headers=b).json()["payback"]["i_covered"] == 0
    finally:
        requests.put(f"{API}/api/tenants/settings", json={"trade_payback_tracking": bool(orig.get("trade_payback_tracking", False))}, headers=ADMIN)
        for pid in (a_id, b_id):
            requests.delete(f"{API}/api/personnel/{pid}", headers=ADMIN)

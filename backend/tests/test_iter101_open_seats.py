"""Iter101: tour carry-over follow-up — open seats (leave/trade on Day 2 drops the member, flags the seat), clear flag, station scope for company officers."""
import os
from datetime import date, timedelta

import pytest
import requests

API = (os.environ.get("REACT_APP_BACKEND_URL") or open("/app/frontend/.env").read().split("REACT_APP_BACKEND_URL=")[1].splitlines()[0].strip()).rstrip("/")
AJ = "b6846340-e112-43d9-a2be-c2ac43d41aae"  # Battalion Chief, C shift, Station 15


def login(payroll, pw):
    r = requests.post(f"{API}/api/auth/login", json={"payroll_number": payroll, "password": pw})
    r.raise_for_status()
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


def c_day1(skip_tours=1):
    ref = date(2026, 3, 24)
    d = date.today() + timedelta(days=6 * skip_tours)
    while (d - ref).days % 6 != 0:
        d += timedelta(days=1)
    return d.isoformat(), (d + timedelta(days=1)).isoformat()


@pytest.fixture(scope="module")
def ctx():
    admin = login("100001", "admin123")
    d1, d2 = c_day1(4)
    r = requests.post(f"{API}/api/apparatus-assignments", json={"date": d1, "station_id": "sta-15", "apparatus_name": "Engine 15", "battalion_id": "bat-8110", "shift": "C", "personnel_ids": [AJ], "position_assignments": {AJ: "A"}}, headers=admin)
    assert r.status_code == 200, r.text
    a1 = r.json()["id"]
    created = {"leave": [], "users": []}
    yield {"admin": admin, "d1": d1, "d2": d2, "a1": a1, "created": created}
    for lid in created["leave"]:
        requests.delete(f"{API}/api/leave-records/{lid}", headers=admin)
    for uid in created["users"]:
        requests.delete(f"{API}/api/users/{uid}/permanent", headers=admin)
    requests.delete(f"{API}/api/apparatus-assignments/{a1}", headers=admin)
    for a in requests.get(f"{API}/api/apparatus-assignments", params={"date": d2}, headers=admin).json():
        requests.delete(f"{API}/api/apparatus-assignments/{a['id']}", headers=admin)


def day2(ctx):
    rows = requests.get(f"{API}/api/apparatus-assignments", params={"date": ctx["d2"], "station_id": "sta-15"}, headers=ctx["admin"]).json()
    return next(a for a in rows if a["apparatus_name"] == "Engine 15")


def test_leave_on_day2_opens_seat_and_cancel_restores(ctx):
    admin = ctx["admin"]
    a2 = day2(ctx)
    assert a2["personnel_ids"] == [AJ] and a2["carried_from"] == ctx["a1"] and a2.get("open_seats", []) == []
    r = requests.post(f"{API}/api/leave-records", json={"personnel_id": AJ, "leave_type": "vacation", "start_date": ctx["d2"], "end_date": ctx["d2"], "hours": 24, "status": "approved", "notes": "TEST_ open seat"}, headers=admin)
    assert r.status_code == 200, r.text
    lid = r.json()["id"]
    ctx["created"]["leave"].append(lid)
    a2 = day2(ctx)
    assert a2["personnel_ids"] == [] and a2["position_assignments"] == {}
    assert len(a2["open_seats"]) == 1
    seat = a2["open_seats"][0]
    assert seat["personnel_id"] == AJ and seat["position"] == "A" and seat["reason"] == "Vacation" and seat["name"] == "Aj Castillo"
    # Day 1 untouched
    d1 = next(a for a in requests.get(f"{API}/api/apparatus-assignments", params={"date": ctx["d1"], "station_id": "sta-15"}, headers=admin).json() if a["apparatus_name"] == "Engine 15")
    assert d1["personnel_ids"] == [AJ] and d1.get("open_seats", []) == []
    # leave cancelled → back on the rig in seat A
    assert requests.delete(f"{API}/api/leave-records/{lid}", headers=admin).status_code == 200
    ctx["created"]["leave"].remove(lid)
    a2 = day2(ctx)
    assert a2["personnel_ids"] == [AJ] and a2["position_assignments"] == {AJ: "A"} and a2["open_seats"] == []


def test_clear_open_seat_flag(ctx):
    admin = ctx["admin"]
    r = requests.post(f"{API}/api/leave-records", json={"personnel_id": AJ, "leave_type": "sick", "start_date": ctx["d2"], "end_date": ctx["d2"], "hours": 24, "status": "approved", "notes": "TEST_ open seat"}, headers=admin)
    lid = r.json()["id"]
    ctx["created"]["leave"].append(lid)
    a2 = day2(ctx)
    assert a2["open_seats"][0]["reason"] == "Sick"
    r = requests.delete(f"{API}/api/apparatus-assignments/{a2['id']}/open-seats/{AJ}", headers=admin)
    assert r.status_code == 200 and r.json()["open_seats"] == []
    a2 = day2(ctx)
    assert a2["open_seats"] == [] and a2["personnel_ids"] == []  # flag stays cleared while still on leave
    assert requests.delete(f"{API}/api/apparatus-assignments/{a2['id']}/open-seats/{AJ}", headers=admin).status_code == 404


def test_company_officer_station_scope(ctx):
    admin = ctx["admin"]
    r = requests.post(f"{API}/api/users", json={"payroll_number": "TESTLT1", "password": "testpass1", "name": "TEST Lt Scope", "rank": "Lieutenant", "role": "lieutenant", "station_id": "sta-10", "shift": "C"}, headers=admin)
    assert r.status_code == 200, r.text
    ctx["created"]["users"].append(r.json()["id"])
    lt = login("TESTLT1", "testpass1")
    a2 = day2(ctx)
    # Station 15 is not the Lt's station
    r = requests.put(f"{API}/api/apparatus-assignments/{a2['id']}", json={"personnel_ids": [AJ], "position_assignments": {AJ: "B"}}, headers=lt)
    assert r.status_code == 403, r.text
    assert requests.delete(f"{API}/api/apparatus-assignments/{a2['id']}", headers=lt).status_code == 403
    r = requests.post(f"{API}/api/apparatus-assignments", json={"date": ctx["d2"], "station_id": "sta-15", "apparatus_name": "Battalion 15", "battalion_id": "bat-8110", "shift": "C", "personnel_ids": [], "position_assignments": {}}, headers=lt)
    assert r.status_code == 403
    # own station works, and the Lt can remove the rig again (delete no longer BC-only)
    r = requests.post(f"{API}/api/apparatus-assignments", json={"date": ctx["d2"], "station_id": "sta-10", "apparatus_name": "Ladder 10", "battalion_id": "bat-8110", "shift": "C", "personnel_ids": [], "position_assignments": {}}, headers=lt)
    assert r.status_code == 200, r.text
    assert requests.delete(f"{API}/api/apparatus-assignments/{r.json()['id']}", headers=lt).status_code == 200

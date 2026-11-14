# Station Log role/station gating: plain FF denied; FF with can_ride_officer limited to own station
import os
import uuid
import pytest
import requests

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL", "").rstrip("/")
if not BASE_URL:
    with open("/app/frontend/.env") as f:
        for line in f:
            if line.startswith("REACT_APP_BACKEND_URL="):
                BASE_URL = line.split("=", 1)[1].strip().rstrip("/")
API = f"{BASE_URL}/api"


def _login(pn, pw):
    r = requests.post(f"{API}/auth/login", json={"payroll_number": pn, "password": pw})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


@pytest.fixture(scope="module")
def ctx():
    admin = _login("100001", "admin123")
    pn = "9" + uuid.uuid4().hex[:6]
    r = requests.post(f"{API}/users", headers=admin, json={
        "payroll_number": pn, "password": "TestFF123!", "name": "TEST_QA RideOfficer", "rank": "Firefighter",
        "role": "firefighter", "station_id": "sta-10", "shift": "A", "must_change_password": False})
    assert r.status_code == 200, r.text
    user_id = r.json()["id"]
    pers = [p for p in requests.get(f"{API}/personnel", headers=admin).json() if p["payroll_number"] == pn]
    state = {"admin": admin, "pn": pn, "user_id": user_id, "pers_id": pers[0]["id"] if pers else None, "entries": []}
    yield state
    for eid in state["entries"]:
        requests.delete(f"{API}/station-log/entries/{eid}", headers=admin)
    requests.delete(f"{API}/users/{user_id}/permanent", headers=admin)


def test_personnel_created(ctx):
    assert ctx["pers_id"], "personnel auto-create failed"


def test_plain_ff_denied(ctx):
    ff = _login(ctx["pn"], "TestFF123!")
    acc = requests.get(f"{API}/station-log/access", headers=ff).json()
    assert acc["can_view"] is False
    r = requests.post(f"{API}/station-log/entries", headers=ff, json={"station_id": "sta-10", "date": "2025-04-01", "category": "event", "text": "TEST QA deny"})
    assert r.status_code == 403
    lst = requests.get(f"{API}/station-log/entries", headers=ff, params={"station_id": "sta-10", "date": "2025-04-01"}).json()
    assert lst["can_write"] is False


def test_set_can_ride_officer_persists(ctx):
    r = requests.put(f"{API}/personnel/{ctx['pers_id']}", headers=ctx["admin"], json={"can_ride_officer": True})
    assert r.status_code == 200, r.text
    assert r.json().get("can_ride_officer") is True, f"PUT response can_ride_officer={r.json().get('can_ride_officer')}"
    g = requests.get(f"{API}/personnel/{ctx['pers_id']}", headers=ctx["admin"]).json()
    assert g.get("can_ride_officer") is True


def test_approved_ff_own_station_only(ctx):
    ff = _login(ctx["pn"], "TestFF123!")
    acc = requests.get(f"{API}/station-log/access", headers=ff).json()
    assert acc["can_view"] is True
    assert acc["all_stations"] is False
    assert "sta-10" in acc["station_ids"]
    assert [s["id"] for s in acc["stations"]] == ["sta-10"]
    r = requests.post(f"{API}/station-log/entries", headers=ff, json={"station_id": "sta-10", "date": "2025-04-01", "category": "equipment", "text": "TEST QA ff own", "time": "07:15"})
    assert r.status_code == 200, r.text
    ctx["entries"].append(r.json()["id"])
    assert r.json()["resolved"] is False and r.json()["time"] == "07:15"
    r2 = requests.post(f"{API}/station-log/entries", headers=ff, json={"station_id": "sta-11", "date": "2025-04-01", "category": "event", "text": "TEST QA ff other"})
    assert r2.status_code == 403
    if r2.status_code == 200:
        ctx["entries"].append(r2.json()["id"])


def test_validation(ctx):
    a = ctx["admin"]
    assert requests.post(f"{API}/station-log/entries", headers=a, json={"station_id": "sta-10", "date": "2025-04-01", "category": "bogus", "text": "x"}).status_code == 400
    assert requests.post(f"{API}/station-log/entries", headers=a, json={"station_id": "sta-10", "date": "2025/04/01", "text": "x"}).status_code == 400
    assert requests.post(f"{API}/station-log/entries", headers=a, json={"station_id": "sta-10", "date": "2025-04-01", "text": "x", "time": "25:99"}).status_code == 400
    assert requests.post(f"{API}/station-log/entries", headers=a, json={"station_id": "sta-10", "date": "2025-04-01", "text": "   "}).status_code == 400


def test_pdf_api(ctx):
    r = requests.get(f"{API}/station-log/pdf", headers=ctx["admin"], params={"station_id": "sta-10", "start": "2025-04-01"})
    assert r.status_code == 200
    assert r.headers["content-type"].startswith("application/pdf")
    assert r.content[:4] == b"%PDF"
    r = requests.get(f"{API}/station-log/pdf", headers=ctx["admin"], params={"station_id": "sta-10", "start": "2025-04-01", "end": "2025-04-05"})
    assert r.status_code == 200 and r.content[:4] == b"%PDF"
    assert requests.get(f"{API}/station-log/pdf", headers=ctx["admin"], params={"station_id": "sta-10", "start": "2025-04-05", "end": "2025-04-01"}).status_code == 400

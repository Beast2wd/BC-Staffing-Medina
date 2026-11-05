"""Iter97: PAR run from another device — any signed-in member may mark / complete an OPEN PAR (accountability officer), start stays officer-only;
marks record who tapped them, completion records completed_by."""
import os
import uuid
from datetime import date

import pytest
import requests

API = (os.environ.get("REACT_APP_BACKEND_URL") or open("/app/frontend/.env").read().split("REACT_APP_BACKEND_URL=")[1].splitlines()[0].strip()).rstrip("/")


def login(payroll, pw):
    r = requests.post(f"{API}/api/auth/login", json={"payroll_number": payroll, "password": pw})
    r.raise_for_status()
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


@pytest.fixture(scope="module")
def ctx():
    admin = login("100001", "admin123")
    st = requests.get(f"{API}/api/stations", headers=admin).json()[0]
    payroll = f"T{uuid.uuid4().hex[:6]}"
    p = requests.post(f"{API}/api/personnel", json={"payroll_number": payroll, "name": "TEST_Accountability FF", "rank": "Firefighter", "station_id": st["id"], "shift": "A", "battalion_id": st["battalion_id"]}, headers=admin)
    assert p.status_code == 200, p.text
    pid = p.json()["id"]
    r = requests.post(f"{API}/api/tactical/incidents", json={"date": date.today().isoformat(), "address": "TEST_ 5 PAR Pl", "incident_type": "Structure Fire", "template": "standard", "start_timer": False}, headers=admin)
    assert r.status_code == 200, r.text
    iid = r.json()["id"]
    i = requests.post(f"{API}/api/tactical/incidents/{iid}/units", json={"name": "Engine 9", "crew_count": 3}, headers=admin).json()
    u = next(x for x in i["units"] if x["name"] == "Engine 9")
    staging = next(g["id"] for g in i["groups"] if g["name"] == "Staging")
    requests.post(f"{API}/api/tactical/incidents/{iid}/units/{u['id']}/assign", json={"group_id": staging}, headers=admin)
    yield {"admin": admin, "ff": login(payroll, "changeme123"), "iid": iid, "uid": u["id"]}
    requests.delete(f"{API}/api/tactical/incidents/{iid}", headers=admin)
    requests.delete(f"{API}/api/personnel/{pid}", headers=admin)
    for usr in requests.get(f"{API}/api/users", headers=admin).json():
        if usr.get("payroll_number") == payroll:
            requests.delete(f"{API}/api/users/{usr['id']}/permanent", headers=admin)


def test_firefighter_cannot_start_but_can_run_open_par(ctx):
    admin, ff, iid, uid = ctx["admin"], ctx["ff"], ctx["iid"], ctx["uid"]
    assert requests.post(f"{API}/api/tactical/incidents/{iid}/par/start", headers=ff).status_code == 403
    i = requests.post(f"{API}/api/tactical/incidents/{iid}/par/start", headers=admin).json()
    run = next(r for r in i["par_runs"] if not r["completed_at"])
    assert any(x["unit_id"] == uid for x in run["units"])
    r = requests.post(f"{API}/api/tactical/incidents/{iid}/par/{run['id']}/unit/{uid}", json={"status": "ok"}, headers=ff)
    assert r.status_code == 200, r.text
    pu = next(x for x in next(rr for rr in r.json()["par_runs"] if rr["id"] == run["id"])["units"] if x["unit_id"] == uid)
    assert pu["status"] == "ok" and pu["by"] == "TEST_Accountability FF"
    r = requests.post(f"{API}/api/tactical/incidents/{iid}/par/{run['id']}/complete", headers=ff)
    assert r.status_code == 200, r.text
    done = next(rr for rr in r.json()["par_runs"] if rr["id"] == run["id"])
    assert done["result"] == "complete" and done["completed_by"] == "TEST_Accountability FF"
    assert any(e["type"] == "par" and e["by"] == "TEST_Accountability FF" and "PAR COMPLETE" in e["text"] for e in r.json()["timeline"])
    # no open run → nothing to mark
    assert requests.post(f"{API}/api/tactical/incidents/{iid}/par/{run['id']}/unit/{uid}", json={"status": "ok"}, headers=ff).status_code == 404


def test_division_officer_answers_for_own_companies(ctx):
    admin, ff, iid = ctx["admin"], ctx["ff"], ctx["iid"]
    inc = requests.get(f"{API}/api/tactical/incidents/{iid}", headers=admin).json()
    gid = {g["name"]: g["id"] for g in inc["groups"]}
    div_a, div_b, search = gid["Division A"], gid["Division B"], gid["Search & Rescue"]
    requests.patch(f"{API}/api/tactical/incidents/{iid}/groups/{search}", json={"parent_id": div_a}, headers=admin)  # nest S&R under Division A
    units = {}
    for name, grp in (("Engine 1", div_a), ("Truck 1", search), ("Engine 2", div_b)):
        i = requests.post(f"{API}/api/tactical/incidents/{iid}/units", json={"name": name, "crew_count": 3}, headers=admin).json()
        units[name] = next(u["id"] for u in i["units"] if u["name"] == name)
        requests.post(f"{API}/api/tactical/incidents/{iid}/units/{units[name]}/assign", json={"group_id": grp}, headers=admin)
    i = requests.post(f"{API}/api/tactical/incidents/{iid}/par/start", headers=admin).json()
    run = next(r for r in i["par_runs"] if not r["completed_at"])
    pu = {x["name"]: x for x in run["units"]}
    assert pu["Engine 1"]["group_id"] == div_a and pu["Engine 1"]["division_id"] is None
    assert pu["Truck 1"]["group_id"] == search and pu["Truck 1"]["division_id"] == div_a
    # Division A officer (a firefighter on their own device) answers for Division A → Engine 1 + nested Truck 1 only
    r = requests.post(f"{API}/api/tactical/incidents/{iid}/par/{run['id']}/group/{div_a}", json={"status": "ok"}, headers=ff)
    assert r.status_code == 200, r.text
    st = {x["name"]: x["status"] for x in next(rr for rr in r.json()["par_runs"] if rr["id"] == run["id"])["units"]}
    assert st["Engine 1"] == "ok" and st["Truck 1"] == "ok" and st["Engine 2"] == "pending" and st["Engine 9"] == "pending"
    assert any(e["type"] == "par" and e["text"] == "PAR — Division A: 2/2 accounted" and e["by"] == "TEST_Accountability FF" for e in r.json()["timeline"])
    assert requests.post(f"{API}/api/tactical/incidents/{iid}/par/{run['id']}/group/{gid['Division C']}", json={"status": "ok"}, headers=ff).status_code == 400
    assert requests.post(f"{API}/api/tactical/incidents/{iid}/par/{run['id']}/group/nope", json={"status": "ok"}, headers=ff).status_code == 404
    r = requests.post(f"{API}/api/tactical/incidents/{iid}/par/{run['id']}/complete", headers=admin)
    assert sorted(next(rr for rr in r.json()["par_runs"] if rr["id"] == run["id"])["missed"]) == ["Engine 2", "Engine 9"]

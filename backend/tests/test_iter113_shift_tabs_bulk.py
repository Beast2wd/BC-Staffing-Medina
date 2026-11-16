"""Iter113: overview shift tabs data (shifts, tour, contributors, recurring) + admin bulk recurring compartment."""
import os
from datetime import datetime, timezone

import requests

API = (os.environ.get("REACT_APP_BACKEND_URL") or open("/app/frontend/.env").read().split("REACT_APP_BACKEND_URL=")[1].splitlines()[0].strip()).rstrip("/")


def login(payroll, pw):
    r = requests.post(f"{API}/api/auth/login", json={"payroll_number": payroll, "password": pw})
    r.raise_for_status()
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


def test_overview_shift_fields():
    a = login("100001", "admin123")
    d = requests.get(f"{API}/api/truck-checks/overview", headers=a).json()
    assert d["shift"] in d["shifts"] and len(d["shifts"]) >= 2
    assert d["tour_day"] >= 1 and d["tour_length"] >= d["tour_day"]
    assert isinstance(d["recurring"], list)
    rig = next(r for s in d["stations"] for r in s["rigs"])
    assert "contributors" in rig and isinstance(rig["contributors"], list)


def test_bulk_recurring_compartment_and_contributors():
    a = login("100001", "admin123")
    d = requests.get(f"{API}/api/truck-checks/overview", headers=a).json()
    engines = [(s["id"], r["apparatus_name"]) for s in d["stations"] for r in s["rigs"] if r["type"] == "engine"]
    assert engines
    body = {"name": "TEST Monthly ladder inspection", "cadence": "monthly", "items": [{"name": "Rungs & beams", "kind": "check"}, {"name": "Halyard", "kind": "check"}, {"name": "", "kind": "check"}], "types": ["engine"]}
    r = requests.post(f"{API}/api/truck-checks/bulk-compartment", json=body, headers=a)
    assert r.status_code == 200 and len(r.json()["created"]) == len(engines) and r.json()["skipped"] == 0
    # second run skips
    r = requests.post(f"{API}/api/truck-checks/bulk-compartment", json=body, headers=a)
    assert r.json()["created"] == [] and r.json()["skipped"] == len(engines)
    assert requests.post(f"{API}/api/truck-checks/bulk-compartment", json={**body, "cadence": "yearly"}, headers=a).status_code == 400
    d = requests.get(f"{API}/api/truck-checks/overview", headers=a).json()
    rec = next(x for x in d["recurring"] if x["name"] == body["name"])
    assert rec["cadence"] == "monthly" and rec["rigs"] == len(engines) and rec["done"] == 0
    sid, name = engines[0]
    rig = requests.get(f"{API}/api/truck-checks/rig", params={"station_id": sid, "apparatus_name": name}, headers=a).json()
    comp = next(c for c in rig["compartments"] if c["name"] == body["name"])
    assert [i["name"] for i in comp["items"]] == ["Rungs & beams", "Halyard"]
    # complete it on one rig → done 1/n; contributors appear for shift checks
    today = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    r = requests.post(f"{API}/api/truck-checks/rig/checks", params={"station_id": sid, "apparatus_name": name}, json={"date": today, "cadence": "monthly", "results": {i["id"]: {"status": "pass"} for i in comp["items"]}}, headers=a)
    assert r.status_code == 200
    chk = r.json()["id"]
    d = requests.get(f"{API}/api/truck-checks/overview", params={"date": today}, headers=a).json()
    rec = next(x for x in d["recurring"] if x["name"] == body["name"])
    assert rec["done"] == 1
    shift_comp = next(c for c in rig["compartments"] if c["cadence"] == "shift")
    r2 = requests.post(f"{API}/api/truck-checks/rig/checks", params={"station_id": sid, "apparatus_name": name}, json={"date": today, "cadence": "shift", "results": {shift_comp["items"][0]["id"]: {"status": "pass"}}}, headers=a)
    assert r2.status_code == 200
    d = requests.get(f"{API}/api/truck-checks/overview", params={"date": today}, headers=a).json()
    mine = next(r for s in d["stations"] for r in s["rigs"] if s["id"] == sid and r["apparatus_name"] == name)
    assert mine["contributors"] == ["Chief Admin User"] and mine["due"]["shift"]["state"] == "partial"
    # cleanup
    for cid in (chk, r2.json()["id"]):
        assert requests.delete(f"{API}/api/truck-checks/rig/checks/{cid}", headers=a).status_code == 200
    for s_id, n in engines:
        rg = requests.get(f"{API}/api/truck-checks/rig", params={"station_id": s_id, "apparatus_name": n}, headers=a).json()
        for c in rg["compartments"]:
            if c["name"] == body["name"]:
                requests.delete(f"{API}/api/truck-checks/compartments/{c['id']}", headers=a)
    d = requests.get(f"{API}/api/truck-checks/overview", headers=a).json()
    assert not any(x["name"] == body["name"] for x in d["recurring"])

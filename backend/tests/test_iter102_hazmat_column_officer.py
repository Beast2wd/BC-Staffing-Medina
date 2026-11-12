"""Iter102: Hazmat Group position holders are mirrored as the officer of the matching board column (Decon Leader → Decon column …)."""
import os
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
    r = requests.post(f"{API}/api/tactical/incidents", json={"date": date.today().isoformat(), "address": "TEST_ 9 Column Way", "incident_type": "Hazmat", "template": "hazmat", "start_timer": False}, headers=admin)
    assert r.status_code == 200, r.text
    iid = r.json()["id"]
    requests.post(f"{API}/api/tactical/incidents/{iid}/units", json={"name": "Hazmat 1", "crew_count": 4}, headers=admin)
    i = requests.post(f"{API}/api/tactical/incidents/{iid}/units", json={"name": "Engine 7", "crew_count": 3}, headers=admin).json()
    units = {u["name"]: u for u in i["units"]}
    yield {"admin": admin, "iid": iid, "hz": units["Hazmat 1"], "e7": units["Engine 7"]}
    requests.delete(f"{API}/api/tactical/incidents/{iid}", headers=admin)


def col(inc, kw):
    return next(g for g in inc["groups"] if kw in g["name"].lower())


def test_unit_holder_becomes_column_officer_and_moves_in(ctx):
    admin, iid, hz = ctx["admin"], ctx["iid"], ctx["hz"]
    r = requests.post(f"{API}/api/tactical/incidents/{iid}/hazmat/positions/decon", json={"unit_id": hz["id"]}, headers=admin)
    assert r.status_code == 200, r.text
    inc = r.json()
    decon = col(inc, "decon")
    assert decon["supervisor_unit_id"] == hz["id"] and decon["supervisor"] == "Hazmat 1"
    u = next(u for u in inc["units"] if u["id"] == hz["id"])
    assert u["group_id"] == decon["id"] and u["status"] == "assigned"
    assert any(e["text"] == "HAZMAT DECON LEADER — Hazmat 1 assigned; Decon officer" for e in inc["timeline"])


def test_typed_name_and_clear(ctx):
    admin, iid = ctx["admin"], ctx["iid"]
    r = requests.post(f"{API}/api/tactical/incidents/{iid}/hazmat/positions/research", json={"name": "Capt Perez"}, headers=admin)
    research = col(r.json(), "research")
    assert research["supervisor"] == "Capt Perez" and research["supervisor_unit_id"] is None
    r = requests.post(f"{API}/api/tactical/incidents/{iid}/hazmat/positions/research", json={}, headers=admin)
    assert r.status_code == 200, r.text
    assert col(r.json(), "research")["supervisor"] is None
    assert any("RESEARCH / SCIENCE cleared — was Capt Perez; Research & Monitoring officer cleared" in e["text"] for e in r.json()["timeline"])


def test_hmgs_keeps_entry_column_over_entry_leader_and_safety_has_no_column(ctx):
    admin, iid, e7 = ctx["admin"], ctx["iid"], ctx["e7"]
    r = requests.post(f"{API}/api/tactical/incidents/{iid}/hazmat/positions/hmgs", json={"name": "BC Smith"}, headers=admin)
    entry_col = col(r.json(), "entry")
    assert entry_col["supervisor"] == "BC Smith"
    r = requests.post(f"{API}/api/tactical/incidents/{iid}/hazmat/positions/entry", json={"unit_id": e7["id"]}, headers=admin)
    inc = r.json()
    assert col(inc, "entry")["supervisor"] == "BC Smith"  # HMGS keeps the column
    assert inc["hazmat"]["positions"]["entry"]["name"] == "Engine 7"
    before = {g["id"]: (g.get("supervisor"), g.get("supervisor_unit_id")) for g in inc["groups"]}
    r = requests.post(f"{API}/api/tactical/incidents/{iid}/hazmat/positions/hmso", json={"name": "Lt Diaz"}, headers=admin)
    after = {g["id"]: (g.get("supervisor"), g.get("supervisor_unit_id")) for g in r.json()["groups"]}
    assert before == after
    # …but it fills the ICS Safety Officer slot beside Operations
    assert r.json()["ics_positions"]["safety"]["name"] == "Lt Diaz"
    assert any(e["text"] == "HAZMAT HAZMAT SAFETY OFFICER — Lt Diaz assigned; ICS Safety Officer" for e in r.json()["timeline"])
    r = requests.post(f"{API}/api/tactical/incidents/{iid}/hazmat/positions/hmso", json={}, headers=admin)
    assert "safety" not in r.json().get("ics_positions", {})

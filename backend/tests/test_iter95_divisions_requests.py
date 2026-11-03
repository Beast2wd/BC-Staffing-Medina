"""Iter95: tactical board — assignment groups placed under divisions (one level) and outside-agency requests
(law enforcement traffic control / fire marshal / Red Cross) with requested → on scene → clear steps."""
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
def inc():
    admin = login("100001", "admin123")
    r = requests.post(f"{API}/api/tactical/incidents", json={"date": date.today().isoformat(), "address": "TEST_ 1 Main St", "incident_type": "Structure Fire", "template": "standard", "start_timer": False}, headers=admin)
    assert r.status_code == 200, r.text
    i = r.json()
    yield {"admin": admin, "id": i["id"], "inc": i}
    requests.delete(f"{API}/api/tactical/incidents/{i['id']}", headers=admin)


def gid(inc, name):
    return next(g["id"] for g in inc["groups"] if g["name"] == name)


def test_place_groups_under_division(inc):
    admin, iid, i = inc["admin"], inc["id"], inc["inc"]
    div_a, attack, search, staging, div_b = gid(i, "Division A"), gid(i, "Fire Attack"), gid(i, "Search & Rescue"), gid(i, "Staging"), gid(i, "Division B")
    r = requests.patch(f"{API}/api/tactical/incidents/{iid}/groups/{attack}", json={"parent_id": div_a}, headers=admin)
    assert r.status_code == 200, r.text
    i = r.json()
    assert next(g for g in i["groups"] if g["id"] == attack)["parent_id"] == div_a
    assert any("Fire Attack placed under Division A" in e["text"] for e in i["timeline"])
    r = requests.patch(f"{API}/api/tactical/incidents/{iid}/groups/{search}", json={"parent_id": div_a}, headers=admin)
    assert r.status_code == 200
    # one level deep: Division A (has children) can't go under Division B; nothing goes under Fire Attack (a child)
    assert requests.patch(f"{API}/api/tactical/incidents/{iid}/groups/{div_a}", json={"parent_id": div_b}, headers=admin).status_code == 400
    assert requests.patch(f"{API}/api/tactical/incidents/{iid}/groups/{div_b}", json={"parent_id": attack}, headers=admin).status_code == 400
    # staging never nests
    assert requests.patch(f"{API}/api/tactical/incidents/{iid}/groups/{staging}", json={"parent_id": div_a}, headers=admin).status_code == 400
    # stand alone again
    r = requests.patch(f"{API}/api/tactical/incidents/{iid}/groups/{search}", json={"clear_parent": True}, headers=admin)
    assert r.status_code == 200 and next(g for g in r.json()["groups"] if g["id"] == search).get("parent_id") is None
    # deleting the division frees its children
    r = requests.delete(f"{API}/api/tactical/incidents/{iid}/groups/{div_a}", headers=admin)
    assert r.status_code == 200 and next(g for g in r.json()["groups"] if g["id"] == attack).get("parent_id") is None


def test_agency_requests_steps(inc):
    admin, iid = inc["admin"], inc["id"]
    assert requests.post(f"{API}/api/tactical/incidents/{iid}/requests/bogus/toggle", headers=admin).status_code == 404
    r = requests.post(f"{API}/api/tactical/incidents/{iid}/requests/le_traffic/toggle", headers=admin)
    assert r.status_code == 200, r.text
    st = r.json()["agency_requests"]["le_traffic"]
    assert st["step"] == "requested" and st["requested_at"] and st["by"]
    assert any("REQUESTED — Law Enforcement — Traffic Control" in e["text"] for e in r.json()["timeline"])
    r = requests.post(f"{API}/api/tactical/incidents/{iid}/requests/le_traffic/toggle", headers=admin)
    assert r.json()["agency_requests"]["le_traffic"]["step"] == "on_scene"
    assert any("ON SCENE — Law Enforcement" in e["text"] for e in r.json()["timeline"])
    r = requests.post(f"{API}/api/tactical/incidents/{iid}/requests/le_traffic/toggle", headers=admin)
    assert "le_traffic" not in r.json().get("agency_requests", {})
    for k in ("fire_marshal", "red_cross"):
        assert requests.post(f"{API}/api/tactical/incidents/{iid}/requests/{k}/toggle", headers=admin).json()["agency_requests"][k]["step"] == "requested"


def test_reorder_columns(inc):
    admin, iid = inc["admin"], inc["id"]
    i = requests.get(f"{API}/api/tactical/incidents/{iid}", headers=admin).json()
    order = sorted(i["groups"], key=lambda g: g["order"])
    names = [g["name"] for g in order]
    rit, rehab = next(g for g in order if g["name"] == "RIT"), next(g for g in order if g["name"] == "Rehab")
    # swap RIT and Rehab only; everything else (incl. Staging first) keeps its slot
    r = requests.post(f"{API}/api/tactical/incidents/{iid}/groups/reorder", json={"order": [rehab["id"], rit["id"]]}, headers=admin)
    assert r.status_code == 200, r.text
    after = [g["name"] for g in sorted(r.json()["groups"], key=lambda g: g["order"])]
    expect = names[:]; a, b = names.index("RIT"), names.index("Rehab"); expect[a], expect[b] = "Rehab", "RIT"
    assert after == expect and after[0] == "Staging"
    assert any("Board columns rearranged" in e["text"] for e in r.json()["timeline"])
    # cross-level reorder refused
    attack, div_b = next(g for g in order if g["name"] == "Fire Attack"), next(g for g in order if g["name"] == "Division B")
    assert requests.patch(f"{API}/api/tactical/incidents/{iid}/groups/{attack['id']}", json={"parent_id": div_b["id"]}, headers=admin).status_code == 200
    assert requests.post(f"{API}/api/tactical/incidents/{iid}/groups/reorder", json={"order": [attack["id"], rit["id"]]}, headers=admin).status_code == 400
    assert requests.post(f"{API}/api/tactical/incidents/{iid}/groups/reorder", json={"order": [rit["id"]]}, headers=admin).status_code == 400

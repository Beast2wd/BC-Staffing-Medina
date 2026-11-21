"""Iter118: SCBA packs inventory, seat positions per rig, crew pack/cylinder swaps, spares, checklist item sync, station-first overview."""
import os

import pytest
import requests

API = (os.environ.get("REACT_APP_BACKEND_URL") or open("/app/frontend/.env").read().split("REACT_APP_BACKEND_URL=")[1].splitlines()[0].strip()).rstrip("/")


def login(payroll, pw):
    r = requests.post(f"{API}/api/auth/login", json={"payroll_number": payroll, "password": pw})
    r.raise_for_status()
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


@pytest.fixture(scope="module")
def ctx():
    a = login("100001", "admin123")
    rig = requests.get(f"{API}/api/truck-checks/cylinders", headers=a).json()["rigs"][0]
    q = {"station_id": rig["station_id"], "apparatus_name": rig["apparatus_name"]}
    before = requests.get(f"{API}/api/truck-checks/rig-scba", params=q, headers=a).json()
    p = requests.post(f"{API}/api/truck-checks/packs", json={"serial": "TEST-PK1", "asset_number": "P1", "flow_test_due": "2027-01-01"}, headers=a).json()
    c = requests.post(f"{API}/api/truck-checks/cylinders", json={"serial": "TEST-SEATCYL"}, headers=a).json()
    yield {"a": a, "q": q, "p": p, "c": c, "before": before}
    requests.delete(f"{API}/api/truck-checks/packs/{p['id']}", headers=a)
    requests.delete(f"{API}/api/truck-checks/cylinders/{c['id']}", headers=a)
    requests.put(f"{API}/api/truck-checks/rig-scba", json={**q, "seats": [{"id": s["id"], "name": s["name"]} for s in before["seats"]], "spare_count": before["spare_count"]}, headers=a)


def test_pack_inventory(ctx):
    a, p = ctx["a"], ctx["p"]
    assert p["serial"] == "TEST-PK1" and p["status"] == "in_service" and p["flow_test_due"] == "2027-01-01"
    assert requests.post(f"{API}/api/truck-checks/packs", json={"serial": "TEST-PK1"}, headers=a).status_code == 400
    lst = requests.get(f"{API}/api/truck-checks/packs", headers=a).json()
    mine = next(x for x in lst["packs"] if x["id"] == p["id"])
    assert mine["flow_days"] is not None and "rigs" in lst
    r = requests.put(f"{API}/api/truck-checks/packs/{p['id']}", json={"status": "out_of_service", "asset_number": "P1b"}, headers=a)
    assert r.status_code == 200 and r.json()["status"] == "out_of_service" and r.json()["asset_number"] == "P1b"
    requests.put(f"{API}/api/truck-checks/packs/{p['id']}", json={"status": "in_service"}, headers=a)


def test_default_seats_and_overview(ctx):
    a, q = ctx["a"], ctx["q"]
    d = requests.get(f"{API}/api/truck-checks/rig-scba", params=q, headers=a).json()
    assert len(d["seats"]) >= 2 and d["seats"][0]["name"] == "Driver SCBA" and d["can_assign"] is True and "packs_available" in d and "cylinders_available" in d
    ov = requests.get(f"{API}/api/truck-checks/overview", headers=a).json()
    assert "my_station_id" in ov


def test_assign_seat_pack_cylinder_and_items(ctx):
    a, q, p, c = ctx["a"], ctx["q"], ctx["p"], ctx["c"]
    d = requests.get(f"{API}/api/truck-checks/rig-scba", params=q, headers=a).json()
    seat = d["seats"][0]
    r = requests.post(f"{API}/api/truck-checks/rig-scba/assign", json={**q, "seat_id": seat["id"], "pack_id": p["id"], "cylinder_id": c["id"]}, headers=a)
    assert r.status_code == 200, r.text
    s0 = r.json()["seats"][0]
    assert s0["pack"]["id"] == p["id"] and s0["cylinder"]["id"] == c["id"] and s0["pack"]["seat"] == seat["name"]
    rig = requests.get(f"{API}/api/truck-checks/rig", params=q, headers=a).json()
    scba = next(cp for cp in rig["compartments"] if cp["name"].lower() == "scba")
    names = [i["name"] for i in scba["items"]]
    assert any(n == f"{seat['name']} — pack SN TEST-PK1" for n in names) and any(n.startswith(f"{seat['name']} — cylinder SN TEST-SEATCYL") for n in names)
    pack_item = next(i for i in scba["items"] if i.get("pack_id") == p["id"])
    assert pack_item["kind"] == "scba" and pack_item["cylinder_template_id"] == "none"
    # persists on the next load (last checked pack/cylinder comes back up)
    again = requests.get(f"{API}/api/truck-checks/rig-scba", params=q, headers=a).json()
    assert again["seats"][0]["pack"]["id"] == p["id"]
    # move the cylinder to spares: seat empties, item moves to Spare Cylinders
    r = requests.post(f"{API}/api/truck-checks/rig-scba/assign", json={**q, "seat_id": seat["id"], "clear_cylinder": True}, headers=a).json()
    assert r["seats"][0]["cylinder"] is None and any(x["id"] == c["id"] for x in r["spares"])
    rig = requests.get(f"{API}/api/truck-checks/rig", params=q, headers=a).json()
    spare = next(cp for cp in rig["compartments"] if cp["name"] == "Spare Cylinders")
    assert any(i.get("cylinder_id") == c["id"] for i in spare["items"])
    # remove from spares entirely → unassigned, item gone
    spare_ids = [x["id"] for x in r["spares"] if x["id"] != c["id"]]
    r = requests.post(f"{API}/api/truck-checks/rig-scba/assign", json={**q, "spare_cylinder_ids": spare_ids}, headers=a).json()
    assert not any(x["id"] == c["id"] for x in r["spares"])
    inv = requests.get(f"{API}/api/truck-checks/cylinders", headers=a).json()
    assert next(x for x in inv["cylinders"] if x["id"] == c["id"])["apparatus_name"] is None


def test_seat_config_rename_remove(ctx):
    a, q, p = ctx["a"], ctx["q"], ctx["p"]
    d = requests.get(f"{API}/api/truck-checks/rig-scba", params=q, headers=a).json()
    seats = [{"id": s["id"], "name": s["name"]} for s in d["seats"]]
    seats[0]["name"] = "Chauffeur SCBA"
    r = requests.put(f"{API}/api/truck-checks/rig-scba", json={**q, "seats": seats + [{"name": "RIT Pack"}], "spare_count": 3}, headers=a)
    assert r.status_code == 200 and r.json()["spare_count"] == 3 and len(r.json()["seats"]) == len(seats) + 1
    d = requests.get(f"{API}/api/truck-checks/rig-scba", params=q, headers=a).json()
    assert d["seats"][0]["name"] == "Chauffeur SCBA" and d["seats"][0]["pack"]["id"] == p["id"]   # renamed seat keeps its pack
    assert requests.put(f"{API}/api/truck-checks/rig-scba", json={**q, "seats": [{"name": "A"}, {"name": "a"}]}, headers=a).status_code == 400
    # removing the seat → pack becomes a spare (no seat) and its checklist item disappears
    r = requests.put(f"{API}/api/truck-checks/rig-scba", json={**q, "seats": seats[1:]}, headers=a)
    assert r.status_code == 200
    pk = next(x for x in requests.get(f"{API}/api/truck-checks/packs", headers=a).json()["packs"] if x["id"] == p["id"])
    assert pk["seat"] is None and pk["apparatus_name"] == q["apparatus_name"]
    rig = requests.get(f"{API}/api/truck-checks/rig", params=q, headers=a).json()
    assert not any(i.get("pack_id") == p["id"] for cp in rig["compartments"] for i in cp["items"])

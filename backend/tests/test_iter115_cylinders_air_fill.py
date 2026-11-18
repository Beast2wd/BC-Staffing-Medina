"""Iter115: SCBA cylinder inventory (admin CRUD + bulk) and air fill log (rig history + cylinder last_fill)."""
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
    inv = requests.get(f"{API}/api/truck-checks/cylinders", headers=a).json()
    rig = inv["rigs"][0]
    c = {"a": a, "rig": rig, "ids": []}
    yield c
    for cid in c["ids"]:
        requests.delete(f"{API}/api/truck-checks/cylinders/{cid}", headers=a)
    # fills reference deleted cylinders — remove test fills too
    import subprocess
    subprocess.run(["python", "-c", """
import asyncio,os
from dotenv import load_dotenv; load_dotenv('/app/backend/.env')
from motor.motor_asyncio import AsyncIOMotorClient
async def go():
    db=AsyncIOMotorClient(os.environ['MONGO_URL'])[os.environ['DB_NAME']]
    r=await db.scba_air_fills.delete_many({'serial':{'$regex':'^TEST-'}}); print('fills cleaned',r.deleted_count)
asyncio.run(go())"""], cwd="/app/backend")


def test_cylinder_crud_and_bulk(ctx):
    a, rig = ctx["a"], ctx["rig"]
    r = requests.post(f"{API}/api/truck-checks/cylinders", json={"serial": "TEST-C1", "asset_number": "A-77", "station_id": rig["station_id"], "apparatus_name": rig["apparatus_name"]}, headers=a)
    assert r.status_code == 200 and r.json()["status"] == "in_service" and r.json()["equip_type"] == "cylinder"
    c1 = r.json(); ctx["ids"].append(c1["id"])
    assert requests.post(f"{API}/api/truck-checks/cylinders", json={"serial": "TEST-C1"}, headers=a).status_code == 409
    assert requests.post(f"{API}/api/truck-checks/cylinders", json={"serial": " "}, headers=a).status_code == 400
    assert requests.post(f"{API}/api/truck-checks/cylinders", json={"serial": "TEST-X", "status": "lost"}, headers=a).status_code == 400
    r = requests.post(f"{API}/api/truck-checks/cylinders/bulk", json={"serials": ["TEST-C2", "TEST-C3", "TEST-C1", "", "TEST-C2"]}, headers=a)
    assert r.status_code == 200 and r.json()["added"] == ["TEST-C2", "TEST-C3"] and r.json()["skipped"] == 1
    inv = requests.get(f"{API}/api/truck-checks/cylinders", headers=a).json()
    mine = {c["serial"]: c for c in inv["cylinders"] if c["serial"].startswith("TEST-")}
    ctx["ids"] += [mine["TEST-C2"]["id"], mine["TEST-C3"]["id"]]
    assert mine["TEST-C1"]["station_number"] == rig["station_number"] and mine["TEST-C2"]["station_id"] is None
    r = requests.put(f"{API}/api/truck-checks/cylinders/{mine['TEST-C3']['id']}", json={"status": "out_of_service", "asset_number": "A-78"}, headers=a)
    assert r.status_code == 200 and r.json()["status"] == "out_of_service" and r.json()["asset_number"] == "A-78"
    assert requests.put(f"{API}/api/truck-checks/cylinders/{mine['TEST-C3']['id']}", json={"serial": "TEST-C1"}, headers=a).status_code == 409
    r = requests.put(f"{API}/api/truck-checks/cylinders/{mine['TEST-C2']['id']}", json={"station_id": rig["station_id"], "apparatus_name": rig["apparatus_name"]}, headers=a)
    assert r.json()["apparatus_name"] == rig["apparatus_name"]
    r = requests.put(f"{API}/api/truck-checks/cylinders/{mine['TEST-C2']['id']}", json={"unassign": True}, headers=a)
    assert r.json()["apparatus_name"] is None
    ctx["c1"], ctx["c3"] = c1, mine["TEST-C3"]


def test_air_fill_logs_to_rig_and_inventory(ctx):
    a, rig, c1 = ctx["a"], ctx["rig"], ctx["c1"]
    assert requests.post(f"{API}/api/truck-checks/air-fills", json={"cylinder_id": c1["id"], "psi_band": "<4000"}, headers=a).status_code == 400
    assert requests.post(f"{API}/api/truck-checks/air-fills", json={"cylinder_id": "nope"}, headers=a).status_code == 404
    r = requests.post(f"{API}/api/truck-checks/air-fills", json={"cylinder_id": c1["id"], "psi_band": "4500-4300", "note": "after drill"}, headers=a)
    assert r.status_code == 200, r.text
    f = r.json()
    assert f["serial"] == "TEST-C1" and f["apparatus_name"] == rig["apparatus_name"] and f["station_id"] == rig["station_id"] and f["shift"]
    rg = requests.get(f"{API}/api/truck-checks/rig", params={"station_id": rig["station_id"], "apparatus_name": rig["apparatus_name"]}, headers=a).json()
    assert any(x["id"] == f["id"] for x in rg["air_fills"]) and any(c["id"] == c1["id"] for c in rg["cylinders"])
    inv = requests.get(f"{API}/api/truck-checks/cylinders", headers=a).json()
    cyl = next(c for c in inv["cylinders"] if c["id"] == c1["id"])
    assert cyl["last_fill"]["psi_band"] == "4500-4300" and cyl["last_fill"]["by"] == f["by"] and cyl["last_fill"]["note"] == "after drill"
    # spare cylinder filled at a station (no rig) still logs
    r = requests.post(f"{API}/api/truck-checks/air-fills", json={"cylinder_id": ctx["c3"]["id"], "psi_band": "4200-4000"}, headers=a)
    assert r.status_code == 200 and r.json()["apparatus_name"] is None
    lst = requests.get(f"{API}/api/truck-checks/air-fills", params={"cylinder_id": c1["id"]}, headers=a).json()["fills"]
    assert len(lst) == 1 and lst[0]["id"] == f["id"]


def test_hydro_due_flagging(ctx):
    from datetime import datetime, timedelta, timezone
    a = ctx["a"]
    soon = (datetime.now(timezone.utc) + timedelta(days=45)).strftime("%Y-%m-%d")
    far = (datetime.now(timezone.utc) + timedelta(days=400)).strftime("%Y-%m-%d")
    r = requests.post(f"{API}/api/truck-checks/cylinders", json={"serial": "TEST-H1", "hydro_due": soon}, headers=a)
    assert r.status_code == 200 and r.json()["hydro_due"] == soon
    ctx["ids"].append(r.json()["id"])
    assert requests.post(f"{API}/api/truck-checks/cylinders", json={"serial": "TEST-H2", "hydro_due": "soonish"}, headers=a).status_code == 400
    inv = requests.get(f"{API}/api/truck-checks/cylinders", headers=a).json()
    h1 = next(c for c in inv["cylinders"] if c["serial"] == "TEST-H1")
    assert h1["hydro_flag"] is True and 40 <= h1["hydro_days"] <= 46 and inv["hydro_due_count"] >= 1 and inv["hydro_warn_days"] == 90
    r = requests.put(f"{API}/api/truck-checks/cylinders/{h1['id']}", json={"hydro_due": far}, headers=a)
    assert r.status_code == 200
    h1 = next(c for c in requests.get(f"{API}/api/truck-checks/cylinders", headers=a).json()["cylinders"] if c["id"] == h1["id"])
    assert h1["hydro_flag"] is False
    r = requests.put(f"{API}/api/truck-checks/cylinders/{h1['id']}", json={"clear_hydro": True}, headers=a)
    assert r.json()["hydro_due"] is None


def test_assigned_cylinder_appears_on_rig_checklist(ctx):
    a, rig = ctx["a"], ctx["rig"]
    r = requests.post(f"{API}/api/truck-checks/cylinders", json={"serial": "TEST-SYNC-1", "station_id": rig["station_id"], "apparatus_name": rig["apparatus_name"]}, headers=a)
    assert r.status_code == 200
    cyl = r.json(); ctx["ids"].append(cyl["id"])
    rg = requests.get(f"{API}/api/truck-checks/rig", params={"station_id": rig["station_id"], "apparatus_name": rig["apparatus_name"]}, headers=a).json()
    comp = next(c for c in rg["compartments"] if c["name"] == "Spare Cylinders")
    item = next(i for i in comp["items"] if i.get("cylinder_id") == cyl["id"])
    assert item["kind"] == "scba" and "TEST-SYNC-1" in item["name"] and item["inspection_template_id"] == "none" and comp.get("managed") == "cylinders"
    # out of service → removed from checklist; back in service → returns
    requests.put(f"{API}/api/truck-checks/cylinders/{cyl['id']}", json={"status": "out_of_service"}, headers=a)
    rg = requests.get(f"{API}/api/truck-checks/rig", params={"station_id": rig["station_id"], "apparatus_name": rig["apparatus_name"]}, headers=a).json()
    assert not any(i.get("cylinder_id") == cyl["id"] for c in rg["compartments"] for i in c["items"])
    requests.put(f"{API}/api/truck-checks/cylinders/{cyl['id']}", json={"status": "in_service"}, headers=a)
    # move to another rig → item moves
    other = next((x for x in requests.get(f"{API}/api/truck-checks/cylinders", headers=a).json()["rigs"] if x["apparatus_name"] != rig["apparatus_name"]), None)
    if other:
        requests.put(f"{API}/api/truck-checks/cylinders/{cyl['id']}", json={"station_id": other["station_id"], "apparatus_name": other["apparatus_name"]}, headers=a)
        rg2 = requests.get(f"{API}/api/truck-checks/rig", params={"station_id": other["station_id"], "apparatus_name": other["apparatus_name"]}, headers=a).json()
        assert any(i.get("cylinder_id") == cyl["id"] for c in rg2["compartments"] for i in c["items"])
        rg = requests.get(f"{API}/api/truck-checks/rig", params={"station_id": rig["station_id"], "apparatus_name": rig["apparatus_name"]}, headers=a).json()
        assert not any(i.get("cylinder_id") == cyl["id"] for c in rg["compartments"] for i in c["items"])
    # delete cylinder → item gone everywhere
    requests.delete(f"{API}/api/truck-checks/cylinders/{cyl['id']}", headers=a)
    ctx["ids"].remove(cyl["id"])
    for x in ([rig] + ([other] if other else [])):
        rg = requests.get(f"{API}/api/truck-checks/rig", params={"station_id": x["station_id"], "apparatus_name": x["apparatus_name"]}, headers=a).json()
        assert not any(i.get("cylinder_id") == cyl["id"] for c in rg["compartments"] for i in c["items"])


def test_spare_split_and_reorder(ctx):
    a = ctx["a"]
    # a seeded rig (Ladder 10 / Engine 11 etc.) gets 'Spare Cylinders' right under 'SCBA' once opened
    inv = requests.get(f"{API}/api/truck-checks/cylinders", headers=a).json()
    for r in inv["rigs"]:
        rg = requests.get(f"{API}/api/truck-checks/rig", params={"station_id": r["station_id"], "apparatus_name": r["apparatus_name"]}, headers=a).json()
        names = [c["name"] for c in rg["compartments"]]
        if "SCBA" in names:
            assert "Spare Cylinders" in names and names.index("Spare Cylinders") == names.index("SCBA") + 1
            scba = next(c for c in rg["compartments"] if c["name"] == "SCBA")
            spare = next(c for c in rg["compartments"] if c["name"] == "Spare Cylinders")
            assert not any("spare" in i["name"].lower() for i in scba["items"]) and spare["id"]   # spare items may have been removed by the department
            # reorder: reverse then restore
            ids = [c["id"] for c in rg["compartments"]]
            rr = requests.put(f"{API}/api/truck-checks/rig/compartments/order", params={"station_id": r["station_id"], "apparatus_name": r["apparatus_name"]}, json={"ids": ids[::-1]}, headers=a)
            assert rr.status_code == 200
            rg2 = requests.get(f"{API}/api/truck-checks/rig", params={"station_id": r["station_id"], "apparatus_name": r["apparatus_name"]}, headers=a).json()
            assert [c["id"] for c in rg2["compartments"]] == ids[::-1]
            assert requests.put(f"{API}/api/truck-checks/rig/compartments/order", params={"station_id": r["station_id"], "apparatus_name": r["apparatus_name"]}, json={"ids": ids[:-1]}, headers=a).status_code == 400
            requests.put(f"{API}/api/truck-checks/rig/compartments/order", params={"station_id": r["station_id"], "apparatus_name": r["apparatus_name"]}, json={"ids": ids}, headers=a)
            rg3 = requests.get(f"{API}/api/truck-checks/rig", params={"station_id": r["station_id"], "apparatus_name": r["apparatus_name"]}, headers=a).json()
            assert [c["id"] for c in rg3["compartments"]] == ids
            break
    else:
        pytest.skip("no seeded SCBA rig")

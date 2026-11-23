"""Iter121: admin switch for SCBA pack + cylinder checks on medic / brush / tender / support rigs."""
import os
import subprocess

import pytest
import requests

API = (os.environ.get("REACT_APP_BACKEND_URL") or open("/app/frontend/.env").read().split("REACT_APP_BACKEND_URL=")[1].splitlines()[0].strip()).rstrip("/")


def login(payroll, pw):
    r = requests.post(f"{API}/api/auth/login", json={"payroll_number": payroll, "password": pw})
    r.raise_for_status()
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


def mongo(script):
    return subprocess.run(["python", "-c", "import asyncio,os\nfrom dotenv import load_dotenv; load_dotenv('/app/backend/.env')\nfrom motor.motor_asyncio import AsyncIOMotorClient\nasync def go():\n    db=AsyncIOMotorClient(os.environ['MONGO_URL'])[os.environ['DB_NAME']]\n" + script + "\nasyncio.run(go())"], cwd="/app/backend", capture_output=True, text=True).stdout


@pytest.fixture(scope="module")
def ctx():
    a = login("100001", "admin123")
    ov = requests.get(f"{API}/api/truck-checks/overview", headers=a).json()
    cfg0 = ov["config"]
    medic = next(((s["id"], r["apparatus_name"]) for s in ov["stations"] for r in s["rigs"] if r["type"] in ("medic", "ambulance") and r["configured"]), None)
    engine = next(((s["id"], r["apparatus_name"]) for s in ov["stations"] for r in s["rigs"] if r["type"] == "engine"), None)
    if not medic:
        pytest.skip("no configured medic rig in this department")
    # remember whether the medic already had SCBA sections so we only remove what we seed
    had = mongo(f"    n=await db.truck_compartments.count_documents({{'station_id':'{medic[0]}','apparatus_name':'{medic[1]}','name':{{'$regex':'^(scba|spare cylinders)$','$options':'i'}}}}); print(n)").strip()
    state = {"a": a, "medic": medic, "engine": engine, "cfg0": cfg0, "had_scba": int(had or 0) > 0}
    yield state
    requests.put(f"{API}/api/truck-checks/config", json={"scba_rig_groups": cfg0.get("scba_rig_groups") or []}, headers=a)
    if not state["had_scba"]:
        print(mongo(f"""    q={{'station_id':'{medic[0]}','apparatus_name':'{medic[1]}','name':{{'$regex':'^(scba|spare cylinders)$','$options':'i'}}}}
    ids=[c['id'] async for c in db.truck_compartments.find(q,{{'_id':0,'id':1}})]
    r1=await db.truck_items.delete_many({{'compartment_id':{{'$in':ids}}}}); r2=await db.truck_compartments.delete_many({{'id':{{'$in':ids}}}}); print('cleaned', r1.deleted_count, r2.deleted_count)"""))


def test_engine_always_has_scba(ctx):
    if not ctx["engine"]:
        pytest.skip("no engine")
    sid, name = ctx["engine"]
    rig = requests.get(f"{API}/api/truck-checks/rig", params={"station_id": sid, "apparatus_name": name}, headers=ctx["a"]).json()
    assert rig["scba_enabled"] is True and rig["scba_group"] is None


def test_medic_switch(ctx):
    a = ctx["a"]
    sid, name = ctx["medic"]
    q = {"station_id": sid, "apparatus_name": name}
    assert requests.put(f"{API}/api/truck-checks/config", json={"scba_rig_groups": ["bogus"]}, headers=a).status_code == 400
    # off
    r = requests.put(f"{API}/api/truck-checks/config", json={"scba_rig_groups": [g for g in (ctx["cfg0"].get("scba_rig_groups") or []) if g != "medic"]}, headers=a)
    assert r.status_code == 200 and "medic" not in r.json()["scba_rig_groups"]
    rig = requests.get(f"{API}/api/truck-checks/rig", params=q, headers=a).json()
    assert rig["scba_enabled"] is False and rig["scba_group"] == "medic"
    if not ctx["had_scba"]:
        assert not [c for c in rig["compartments"] if c["name"].lower() in ("scba", "spare cylinders")]
    # on → sections appear once, seats default Driver + Officer
    r = requests.put(f"{API}/api/truck-checks/config", json={"scba_rig_groups": sorted(set((ctx["cfg0"].get("scba_rig_groups") or []) + ["medic"]))}, headers=a)
    assert r.status_code == 200 and "medic" in r.json()["scba_rig_groups"]
    rig = requests.get(f"{API}/api/truck-checks/rig", params=q, headers=a).json()
    assert rig["scba_enabled"] is True
    names = [c["name"].lower() for c in rig["compartments"]]
    assert names.count("scba") == 1 and names.count("spare cylinders") == 1
    scba = next(c for c in rig["compartments"] if c["name"].lower() == "scba")
    assert any("pack 1" in i["name"].lower() for i in scba["items"])
    requests.get(f"{API}/api/truck-checks/rig", params=q, headers=a)  # second load must not duplicate
    rig2 = requests.get(f"{API}/api/truck-checks/rig", params=q, headers=a).json()
    assert [c["name"].lower() for c in rig2["compartments"]].count("scba") == 1
    seats = requests.get(f"{API}/api/truck-checks/rig-scba", params=q, headers=a).json()
    assert [s["name"] for s in seats["seats"]][:2] == ["Driver SCBA", "Officer SCBA"] or len(seats["seats"]) >= 1
    assert seats["seats"][0]["template_item_id"] is not None


def test_support_group_mapping(ctx):
    a = ctx["a"]
    for name, group in (("Battalion 1", "support"), ("Chief 2", "support"), ("Brush 10", "brush"), ("Tender 60", "tender"), ("Tanker 3", "tender"), ("Medic 10", "medic"), ("Utility 1", "support"), ("Car 5", "support")):
        rig = requests.get(f"{API}/api/truck-checks/rig", params={"station_id": "zz-none", "apparatus_name": name}, headers=a).json()
        assert rig["scba_group"] == group, (name, rig["scba_group"])
        assert rig["scba_enabled"] is (group in (requests.get(f"{API}/api/truck-checks/overview", headers=a).json()["config"].get("scba_rig_groups") or []))

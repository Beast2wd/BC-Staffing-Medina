"""Iter116: Air fill log (admin only) — filters, per-cylinder totals, PDF, 5/7/10-year retention setting + purge; hydro due surfaced on rig cylinders."""
import os
import subprocess

import pytest
import requests

API = (os.environ.get("REACT_APP_BACKEND_URL") or open("/app/frontend/.env").read().split("REACT_APP_BACKEND_URL=")[1].splitlines()[0].strip()).rstrip("/")
CRON_SECRET = open("/app/backend/.env").read().split("WEBHOOK_CRON_SECRET=")[1].splitlines()[0].strip().strip('"')


def login(payroll, pw):
    r = requests.post(f"{API}/api/auth/login", json={"payroll_number": payroll, "password": pw})
    r.raise_for_status()
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


def mongo(script):
    return subprocess.run(["python", "-c", "import asyncio,os\nfrom dotenv import load_dotenv; load_dotenv('/app/backend/.env')\nfrom motor.motor_asyncio import AsyncIOMotorClient\nasync def go():\n    db=AsyncIOMotorClient(os.environ['MONGO_URL'])[os.environ['DB_NAME']]\n" + script + "\nasyncio.run(go())"], cwd="/app/backend", capture_output=True, text=True).stdout


@pytest.fixture(scope="module")
def ctx():
    a = login("100001", "admin123")
    requests.post(f"{API}/api/users", json={"payroll_number": "900116", "password": "Test-ff-116!", "name": "Test FF 116", "rank": "Firefighter", "role": "firefighter"}, headers=a)
    ff = login("900116", "Test-ff-116!")
    inv = requests.get(f"{API}/api/truck-checks/cylinders", headers=a).json()
    rig = inv["rigs"][0]
    r = requests.post(f"{API}/api/truck-checks/cylinders", json={"serial": "TEST-LOG1", "asset_number": "L1", "station_id": rig["station_id"], "apparatus_name": rig["apparatus_name"], "hydro_due": "2030-06-01"}, headers=a)
    assert r.status_code == 200, r.text
    cyl = r.json()
    c = {"a": a, "ff": ff, "rig": rig, "cyl": cyl}
    yield c
    requests.put(f"{API}/api/truck-checks/config", json={"fill_retention_years": 5}, headers=a)
    requests.delete(f"{API}/api/truck-checks/cylinders/{cyl['id']}", headers=a)
    print(mongo("    r=await db.scba_air_fills.delete_many({'serial':{'$regex':'^TEST-'}}); print('fills cleaned',r.deleted_count)\n    r=await db.users.delete_many({'payroll_number':'900116'}); print('users cleaned',r.deleted_count)"))


def test_crew_logs_fill_but_cannot_open_log(ctx):
    ff, cyl = ctx["ff"], ctx["cyl"]
    r = requests.post(f"{API}/api/truck-checks/air-fills", json={"cylinder_id": cyl["id"], "psi_band": "4500-4300"}, headers=ff)
    assert r.status_code == 200 and r.json()["serial"] == "TEST-LOG1" and r.json()["by"]
    ctx["fill_by"] = r.json()["by"]
    assert requests.get(f"{API}/api/truck-checks/air-fills/log", headers=ff).status_code == 403
    assert requests.get(f"{API}/api/truck-checks/air-fills/pdf", params={"start": "2020-01-01", "end": "2030-01-01"}, headers=ff).status_code == 403


def test_admin_log_filters_and_per_cylinder(ctx):
    a, cyl = ctx["a"], ctx["cyl"]
    requests.post(f"{API}/api/truck-checks/air-fills", json={"cylinder_id": cyl["id"], "psi_band": "4200-4000", "note": "after drill"}, headers=a)
    r = requests.get(f"{API}/api/truck-checks/air-fills/log", params={"cylinder_id": cyl["id"], "start": "2020-01-01", "end": "2099-12-31"}, headers=a)
    assert r.status_code == 200, r.text
    d = r.json()
    assert d["total"] == 2 and len(d["fills"]) == 2 and d["fill_retention_years"] in (5, 7, 10)
    assert d["fills"][0]["date"] >= d["fills"][1]["date"]
    assert {f["by"] for f in d["fills"]} >= {ctx["fill_by"]}
    bc = [c for c in d["by_cylinder"] if c["cylinder_id"] == cyl["id"]]
    assert bc and bc[0]["fills"] == 2 and bc[0]["serial"] == "TEST-LOG1" and bc[0]["last"]["psi_band"] in ("4500-4300", "4200-4000")
    mine = next(c for c in d["cylinders"] if c["id"] == cyl["id"])
    assert mine["hydro_due"] == "2030-06-01" and mine["hydro_days"] > 90
    assert requests.get(f"{API}/api/truck-checks/air-fills/log", params={"start": "bad"}, headers=a).status_code == 400
    assert requests.get(f"{API}/api/truck-checks/air-fills/log", params={"start": "2024-02-01", "end": "2024-01-01"}, headers=a).status_code == 400
    # rig filter narrows to the assigned rig
    r = requests.get(f"{API}/api/truck-checks/air-fills/log", params={"station_id": ctx["rig"]["station_id"], "apparatus_name": ctx["rig"]["apparatus_name"], "cylinder_id": cyl["id"]}, headers=a).json()
    assert r["total"] == 2


def test_admin_pdf(ctx):
    a, cyl = ctx["a"], ctx["cyl"]
    r = requests.get(f"{API}/api/truck-checks/air-fills/pdf", params={"start": "2020-01-01", "end": "2029-12-31", "cylinder_id": cyl["id"]}, headers=a)
    assert r.status_code == 200 and r.headers["content-type"].startswith("application/pdf") and r.content[:4] == b"%PDF" and len(r.content) > 1500
    r = requests.get(f"{API}/api/truck-checks/air-fills/pdf", params={"start": "2020-01-01", "end": "2029-12-31"}, headers=a)
    assert r.status_code == 200 and r.content[:4] == b"%PDF"
    assert requests.get(f"{API}/api/truck-checks/air-fills/pdf", params={"start": "2000-01-01", "end": "2029-12-31"}, headers=a).status_code == 400
    assert requests.get(f"{API}/api/truck-checks/air-fills/pdf", params={"start": "2020-01-01"}, headers=a).status_code == 422


def test_fill_retention_setting_and_purge(ctx):
    a = ctx["a"]
    cfg = requests.get(f"{API}/api/truck-checks/config", headers=a).json()
    assert cfg["fill_retention_years"] in (5, 7, 10)
    assert requests.put(f"{API}/api/truck-checks/config", json={"fill_retention_years": 3}, headers=a).status_code == 400
    assert requests.put(f"{API}/api/truck-checks/config", json={"fill_retention_years": 0}, headers=a).status_code == 400
    r = requests.put(f"{API}/api/truck-checks/config", json={"fill_retention_years": 7}, headers=a)
    assert r.status_code == 200 and r.json()["fill_retention_years"] == 7
    assert requests.put(f"{API}/api/truck-checks/config", json={"fill_retention_years": 7}, headers=ctx["ff"]).status_code == 403
    # an 8-year-old fill is purged under a 7-year window; a 6-year-old one survives
    tid = mongo("    c=await db.scba_cylinders.find_one({'serial':'TEST-LOG1'},{'_id':0,'tenant_id':1}); print(c['tenant_id'])").strip()
    mongo(f"    await db.scba_air_fills.insert_many([{{'id':'test-old-8','tenant_id':'{tid}','cylinder_id':'{ctx['cyl']['id']}','serial':'TEST-LOG1','psi_band':'4500-4300','date':'2018-01-01','at':'2018-01-01T00:00:00+00:00','by':'Old'}},{{'id':'test-old-6','tenant_id':'{tid}','cylinder_id':'{ctx['cyl']['id']}','serial':'TEST-LOG1','psi_band':'4500-4300','date':'2020-07-01','at':'2020-07-01T00:00:00+00:00','by':'Old'}}])")
    r = requests.post(f"{API}/api/cron/truck-check-retention/run-now", headers={"Authorization": f"Bearer {CRON_SECRET}"})
    assert r.status_code == 200, r.text
    assert r.json()["fills_total"] >= 1
    left = mongo("    print(sorted([f['id'] async for f in db.scba_air_fills.find({'id':{'$in':['test-old-8','test-old-6']}})]))").strip()
    assert left == "['test-old-6']", left


def test_exact_psi_fill(ctx):
    a, cyl = ctx["a"], ctx["cyl"]
    r = requests.post(f"{API}/api/truck-checks/air-fills", json={"cylinder_id": cyl["id"], "psi": 4350}, headers=a)
    assert r.status_code == 200 and r.json()["psi"] == 4350 and r.json()["psi_band"] == "4500-4300"
    r = requests.post(f"{API}/api/truck-checks/air-fills", json={"cylinder_id": cyl["id"], "psi": 4100, "psi_band": "4500-4300"}, headers=a)
    assert r.json()["psi_band"] == "4200-4000"   # exact PSI wins over the band
    assert requests.post(f"{API}/api/truck-checks/air-fills", json={"cylinder_id": cyl["id"], "psi": 3800}, headers=a).json()["psi_band"] == "<4000"
    assert requests.post(f"{API}/api/truck-checks/air-fills", json={"cylinder_id": cyl["id"], "psi": 0}, headers=a).status_code == 400
    assert requests.post(f"{API}/api/truck-checks/air-fills", json={"cylinder_id": cyl["id"], "psi": 7000}, headers=a).status_code == 400
    assert requests.post(f"{API}/api/truck-checks/air-fills", json={"cylinder_id": cyl["id"], "psi_band": "bogus"}, headers=a).status_code == 400
    inv = requests.get(f"{API}/api/truck-checks/cylinders", headers=a).json()
    assert next(c for c in inv["cylinders"] if c["id"] == cyl["id"])["last_fill"]["psi"] == 3800
    r = requests.get(f"{API}/api/truck-checks/air-fills/pdf", params={"start": "2020-01-01", "end": "2029-12-31", "cylinder_id": cyl["id"]}, headers=a)
    assert r.status_code == 200 and r.content[:4] == b"%PDF"


def test_admin_deletes_fill_and_last_fill_recomputed(ctx):
    a, ff, cyl = ctx["a"], ctx["ff"], ctx["cyl"]
    first = requests.post(f"{API}/api/truck-checks/air-fills", json={"cylinder_id": cyl["id"], "psi": 4100}, headers=a).json()
    second = requests.post(f"{API}/api/truck-checks/air-fills", json={"cylinder_id": cyl["id"], "psi": 4400}, headers=a).json()
    assert requests.delete(f"{API}/api/truck-checks/air-fills/{second['id']}", headers=ff).status_code == 403
    assert requests.delete(f"{API}/api/truck-checks/air-fills/nope", headers=a).status_code == 404
    r = requests.delete(f"{API}/api/truck-checks/air-fills/{second['id']}", headers=a)
    assert r.status_code == 200 and r.json()["deleted"] == second["id"]
    inv = requests.get(f"{API}/api/truck-checks/cylinders", headers=a).json()
    lf = next(c for c in inv["cylinders"] if c["id"] == cyl["id"])["last_fill"]
    assert lf["psi"] == first["psi"] and lf["at"] == first["at"]
    log = requests.get(f"{API}/api/truck-checks/air-fills/log", params={"cylinder_id": cyl["id"], "start": "2020-01-01", "end": "2099-12-31"}, headers=a).json()
    assert all(f["id"] != second["id"] for f in log["fills"])


def test_cylinder_durations_setting_and_size(ctx):
    a, ff, cyl = ctx["a"], ctx["ff"], ctx["cyl"]
    before = requests.get(f"{API}/api/truck-checks/config", headers=a).json()["cylinder_durations"]
    assert all(d in (30, 45, 60) for d in before)
    assert requests.put(f"{API}/api/truck-checks/config", json={"cylinder_durations": [30, 90]}, headers=a).status_code == 400
    assert requests.put(f"{API}/api/truck-checks/config", json={"cylinder_durations": [45]}, headers=ff).status_code == 403
    r = requests.put(f"{API}/api/truck-checks/config", json={"cylinder_durations": [60, 45, 45]}, headers=a)
    assert r.status_code == 200 and r.json()["cylinder_durations"] == [45, 60]
    assert requests.get(f"{API}/api/truck-checks/cylinders", headers=a).json()["cylinder_durations"] == [45, 60]
    assert requests.put(f"{API}/api/truck-checks/cylinders/{cyl['id']}", json={"duration_min": 50}, headers=a).status_code == 400
    r = requests.put(f"{API}/api/truck-checks/cylinders/{cyl['id']}", json={"duration_min": 45}, headers=a)
    assert r.status_code == 200 and r.json()["duration_min"] == 45
    rig = requests.get(f"{API}/api/truck-checks/rig", params={"station_id": ctx["rig"]["station_id"], "apparatus_name": ctx["rig"]["apparatus_name"]}, headers=a).json()
    item = next(i for c in rig["compartments"] for i in c["items"] if i.get("cylinder_id") == cyl["id"])
    assert "45 min" in item["name"]
    r = requests.post(f"{API}/api/truck-checks/cylinders", json={"serial": "TEST-LOG2", "duration_min": 60}, headers=a)
    assert r.status_code == 200 and r.json()["duration_min"] == 60
    requests.delete(f"{API}/api/truck-checks/cylinders/{r.json()['id']}", headers=a)
    r = requests.put(f"{API}/api/truck-checks/cylinders/{cyl['id']}", json={"clear_duration": True}, headers=a)
    assert r.json()["duration_min"] is None
    requests.put(f"{API}/api/truck-checks/config", json={"cylinder_durations": before}, headers=a)


def test_rig_exposes_cylinder_hydro_due(ctx):
    a, rig, cyl = ctx["a"], ctx["rig"], ctx["cyl"]
    r = requests.get(f"{API}/api/truck-checks/rig", params={"station_id": rig["station_id"], "apparatus_name": rig["apparatus_name"]}, headers=a).json()
    mine = next(c for c in r["cylinders"] if c["id"] == cyl["id"])
    assert mine["hydro_due"] == "2030-06-01"
    assert any(i.get("cylinder_id") == cyl["id"] for c in r["compartments"] for i in c["items"])


def test_batch_fill_start_psi_and_issue_alert(ctx):
    a, cyl = ctx["a"], ctx["cyl"]
    r = requests.post(f"{API}/api/truck-checks/cylinders", json={"serial": "TEST-LOG3"}, headers=a)
    c2 = r.json()
    try:
        body = {"lines": [{"cylinder_id": cyl["id"], "start_psi": 3900}, {"cylinder_id": c2["id"], "start_psi": 4100}], "psi": 4500, "note": "batch"}
        r = requests.post(f"{API}/api/truck-checks/air-fills/batch", json=body, headers=a)
        assert r.status_code == 200, r.text
        fills = r.json()["fills"]
        assert r.json()["count"] == 2 and fills[0]["start_psi"] == 3900 and fills[1]["start_psi"] == 4100 and all(f["psi"] == 4500 and f["issue"] is False for f in fills)
        assert requests.post(f"{API}/api/truck-checks/air-fills/batch", json={"lines": [{"cylinder_id": cyl["id"], "start_psi": 4600}], "psi": 4500}, headers=a).status_code == 400   # start > end
        assert requests.post(f"{API}/api/truck-checks/air-fills/batch", json={"lines": [], "psi": 4500}, headers=a).status_code == 400
        assert requests.post(f"{API}/api/truck-checks/air-fills/batch", json={"lines": [{"cylinder_id": cyl["id"]}], "psi": 4500, "issue": True}, headers=a).status_code == 400   # issue needs a note
        r = requests.post(f"{API}/api/truck-checks/air-fills/batch", json={"lines": [{"cylinder_id": c2["id"], "start_psi": 2000}], "psi": 4400, "issue": True, "issue_note": "valve leaking"}, headers=a)
        assert r.status_code == 200, r.text
        f = r.json()["fills"][0]
        assert f["issue"] is True and f["issue_note"] == "valve leaking" and f["log_entry_id"] and "alert" in f
        entry = mongo(f"    e=await db.station_log_entries.find_one({{'id':'{f['log_entry_id']}'}},{{'_id':0,'text':1,'category':1,'source':1,'resolved':1}}); print(e)").strip()
        assert "valve leaking" in entry and "'air_fill'" in entry and "TEST-LOG3" in entry
        inv = requests.get(f"{API}/api/truck-checks/cylinders", headers=a).json()
        me = next(c for c in inv["cylinders"] if c["id"] == c2["id"])
        assert me["last_fill"]["start_psi"] == 2000 and me["last_fill"]["issue"] is True and me["issue_flag"]["note"] == "valve leaking"
        log = requests.get(f"{API}/api/truck-checks/air-fills/log", params={"cylinder_id": c2["id"], "start": "2020-01-01", "end": "2029-12-31"}, headers=a).json()
        assert log["fills"][0]["issue"] is True
        pdf = requests.get(f"{API}/api/truck-checks/air-fills/pdf", params={"start": "2020-01-01", "end": "2029-12-31", "cylinder_id": c2["id"]}, headers=a)
        assert pdf.status_code == 200 and pdf.content[:4] == b"%PDF"
    finally:
        requests.delete(f"{API}/api/truck-checks/cylinders/{c2['id']}", headers=a)
        mongo("    r=await db.station_log_entries.delete_many({'source.type':'air_fill','source.serial':{'$regex':'^TEST-'}}); print('log entries cleaned', r.deleted_count)")

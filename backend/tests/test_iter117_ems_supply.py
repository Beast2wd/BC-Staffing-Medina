"""Iter117: EMS Supply & Expiration Board — CRUD, adjust/sign-out log, CSV import/export, starter catalog, alerts digest, rig banner summary."""
import os
import subprocess
from datetime import date, timedelta

import pytest
import requests

API = (os.environ.get("REACT_APP_BACKEND_URL") or open("/app/frontend/.env").read().split("REACT_APP_BACKEND_URL=")[1].splitlines()[0].strip()).rstrip("/")
CRON_SECRET = open("/app/backend/.env").read().split("WEBHOOK_CRON_SECRET=")[1].splitlines()[0].strip().strip('"')
PFX = "ZZTEST "


def login(payroll, pw):
    r = requests.post(f"{API}/api/auth/login", json={"payroll_number": payroll, "password": pw})
    r.raise_for_status()
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


def mongo(script):
    return subprocess.run(["python", "-c", "import asyncio,os\nfrom dotenv import load_dotenv; load_dotenv('/app/backend/.env')\nfrom motor.motor_asyncio import AsyncIOMotorClient\nasync def go():\n    db=AsyncIOMotorClient(os.environ['MONGO_URL'])[os.environ['DB_NAME']]\n" + script + "\nasyncio.run(go())"], cwd="/app/backend", capture_output=True, text=True).stdout


@pytest.fixture(scope="module")
def ctx():
    a = login("100001", "admin123")
    requests.post(f"{API}/api/users", json={"payroll_number": "900117", "password": "Test-ff-117!", "name": "Test FF 117", "rank": "Firefighter", "role": "firefighter"}, headers=a)
    ff = login("900117", "Test-ff-117!")
    c = {"a": a, "ff": ff}
    yield c
    print(mongo(f"    r=await db.ems_supply_items.delete_many({{'name':{{'$regex':'^{PFX}'}}}}); print('items cleaned',r.deleted_count)\n    r=await db.ems_supply_log.delete_many({{'item_name':{{'$regex':'^{PFX}'}}}}); print('log cleaned',r.deleted_count)\n    r=await db.users.delete_many({{'payroll_number':'900117'}}); print('users cleaned',r.deleted_count)\n    r=await db.ems_station_stock.delete_many({{'item_name':{{'$regex':'^{PFX}'}}}}); print('stock cleaned',r.deleted_count)\n    r=await db.ems_issues.delete_many({{'lines.item_name':{{'$regex':'^{PFX}'}}}}); print('issues cleaned',r.deleted_count)\n    r=await db.ems_requests.delete_many({{'lines.item_name':{{'$regex':'^{PFX}'}}}}); print('requests cleaned',r.deleted_count)"))


def test_board_loads_and_permissions(ctx):
    a, ff = ctx["a"], ctx["ff"]
    r = requests.get(f"{API}/api/ems-supply/board", headers=a)
    assert r.status_code == 200 and r.json()["can_edit"] is True and r.json()["is_admin"] is True and "Controlled Substance" in r.json()["categories"]
    # main board is limited to Battalion Chief & above (admins can add EMS Supervisor / Captain / Lieutenant); station stock stays open
    assert requests.get(f"{API}/api/ems-supply/board", headers=ff).status_code == 403
    assert requests.get(f"{API}/api/ems-supply/stations", headers=ff).status_code == 200
    assert requests.post(f"{API}/api/ems-supply/items", json={"name": PFX + "Nope"}, headers=ff).status_code == 403
    assert requests.get(f"{API}/api/ems-supply/log", headers=ff).status_code == 403


def test_item_crud_and_bands(ctx):
    a = ctx["a"]
    soon = (date.today() + timedelta(days=20)).isoformat()
    r = requests.post(f"{API}/api/ems-supply/items", json={"name": PFX + "Epi", "category": "Medication", "unit": "amp", "par_level": 4, "on_hand": 2, "expiration": soon, "lot_number": "L1"}, headers=a)
    assert r.status_code == 200, r.text
    it = r.json()
    assert it["expiry_level"] == "30" and it["low"] is True and it["short_by"] == 2 and 0 <= it["days_to_expiry"] <= 30
    ctx["epi"] = it
    assert requests.post(f"{API}/api/ems-supply/items", json={"name": PFX + "epi"}, headers=a).status_code == 400   # duplicate (case-insensitive)
    r = requests.post(f"{API}/api/ems-supply/items", json={"name": PFX + "Old", "expiration": "2020-01-01", "par_level": 1, "on_hand": 1}, headers=a)
    assert r.json()["expiry_level"] == "expired"
    ctx["old"] = r.json()
    r = requests.post(f"{API}/api/ems-supply/items", json={"name": PFX + "Fent", "category": "Controlled Substance", "par_level": 4, "on_hand": 4, "expiration": (date.today() + timedelta(days=75)).isoformat()}, headers=a)
    assert r.json()["controlled"] is True and r.json()["expiry_level"] == "90"
    ctx["fent"] = r.json()
    r = requests.put(f"{API}/api/ems-supply/items/{it['id']}", json={"par_level": 6, "expiration": "12/31/2030"}, headers=a)
    assert r.status_code == 200 and r.json()["par_level"] == 6 and r.json()["expiration"] == "2030-12-31" and r.json()["expiry_level"] == "ok"
    assert requests.put(f"{API}/api/ems-supply/items/{it['id']}", json={"expiration": "soon"}, headers=a).status_code == 400
    board = requests.get(f"{API}/api/ems-supply/board", headers=a).json()
    mine = [i for i in board["items"] if i["name"].startswith(PFX)]
    assert len(mine) == 3 and board["summary"]["expired"] >= 1


def test_adjust_and_controlled_signout(ctx):
    a, epi, fent = ctx["a"], ctx["epi"], ctx["fent"]
    r = requests.post(f"{API}/api/ems-supply/items/{epi['id']}/adjust", json={"kind": "restock", "qty": 5, "expiration": "2031-01-31", "lot_number": "L2"}, headers=a)
    assert r.status_code == 200 and r.json()["item"]["on_hand"] == 7 and r.json()["item"]["lot_number"] == "L2" and r.json()["log"]["change"] == 5
    assert r.json()["item"]["expiration"] == "2030-12-31" and r.json()["item"]["next_expiration"] == "2031-01-31"   # older stock still on the shelf keeps the earlier date
    r = requests.post(f"{API}/api/ems-supply/items/{epi['id']}/adjust", json={"kind": "restock", "qty": 1, "expiration": "2029-01-01"}, headers=a)
    assert r.json()["item"]["expiration"] == "2029-01-01" and r.json()["item"]["on_hand"] == 8   # an earlier lot moves the date up
    r = requests.post(f"{API}/api/ems-supply/items/{epi['id']}/adjust", json={"kind": "use", "qty": 1}, headers=a)
    assert r.json()["item"]["on_hand"] == 7
    r = requests.post(f"{API}/api/ems-supply/items/{epi['id']}/adjust", json={"kind": "use", "qty": 2, "note": "Run 123"}, headers=a)
    assert r.json()["item"]["on_hand"] == 5
    r = requests.post(f"{API}/api/ems-supply/items/{epi['id']}/adjust", json={"kind": "adjust", "set_on_hand": 3}, headers=a)
    assert r.json()["item"]["on_hand"] == 3 and r.json()["log"]["change"] == -2
    assert requests.post(f"{API}/api/ems-supply/items/{epi['id']}/adjust", json={"kind": "use", "qty": 0}, headers=a).status_code == 400
    assert requests.post(f"{API}/api/ems-supply/items/{epi['id']}/adjust", json={"kind": "use", "qty": 99}, headers=a).status_code == 400   # cannot remove more than on hand
    # controlled: witness required
    assert requests.post(f"{API}/api/ems-supply/items/{fent['id']}/adjust", json={"kind": "signout", "qty": 1}, headers=a).status_code == 400
    SIG = "data:image/png;base64," + "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==" * 4
    r = requests.post(f"{API}/api/ems-supply/items/{fent['id']}/adjust", json={"kind": "signout", "qty": 1, "witness": "Medic Jones", "note": "Run 555", "issued_by_name": "Al Castillo", "signature": SIG, "witness_signature": SIG}, headers=a)
    assert r.status_code == 200 and r.json()["item"]["on_hand"] == 3 and r.json()["log"]["witness"] == "Medic Jones" and r.json()["log"]["controlled"] is True
    log = requests.get(f"{API}/api/ems-supply/log", params={"item_id": epi["id"]}, headers=a).json()["entries"]
    assert [e["kind"] for e in log][:3] == ["adjust", "use", "use"] and all(e["by"] for e in log)
    clog = requests.get(f"{API}/api/ems-supply/log", params={"controlled_only": "true"}, headers=a).json()["entries"]
    assert any(e["item_id"] == fent["id"] and e["kind"] == "signout" for e in clog) and all(e["controlled"] for e in clog)


def test_csv_import_export(ctx):
    a = ctx["a"]
    csv_text = "name,category,unit,par_level,on_hand,expiration,lot_number,controlled\n" + f"{PFX}Epi,Medication,amp,8,9,2029-06-30,L9,\n{PFX}Saline 1000,IV / Fluids,bag,6,2,06/30/2027,,\n{PFX}Midaz,Controlled Substance,vial,2,2,2027-01,M1,yes\n{PFX}Bad,Other,,1,1,notadate,,\n"
    r = requests.post(f"{API}/api/ems-supply/import", json={"csv": csv_text}, headers=a)
    assert r.status_code == 200, r.text
    d = r.json()
    assert d["updated"] == 1 and d["added"] == 2 and len(d["errors"]) == 1 and "Bad" in d["errors"][0]
    board = requests.get(f"{API}/api/ems-supply/board", headers=a).json()
    by = {i["name"]: i for i in board["items"] if i["name"].startswith(PFX)}
    assert by[PFX + "Epi"]["on_hand"] == 9 and by[PFX + "Epi"]["par_level"] == 8
    assert by[PFX + "Saline 1000"]["expiration"] == "2027-06-30" and by[PFX + "Saline 1000"]["low"]
    assert by[PFX + "Midaz"]["controlled"] and by[PFX + "Midaz"]["expiration"] == "2027-01-31"
    assert requests.post(f"{API}/api/ems-supply/import", json={"csv": "foo,bar\n1,2"}, headers=a).status_code == 400
    r = requests.get(f"{API}/api/ems-supply/export", headers=a)
    assert r.status_code == 200 and r.headers["content-type"].startswith("text/csv") and PFX + "Midaz" in r.text and r.text.splitlines()[0].startswith("name,category")


def test_alert_digest_and_rig_banner(ctx):
    a = ctx["a"]
    r = requests.post(f"{API}/api/cron/ems-supply-alerts/run-now", headers={"Authorization": f"Bearer {CRON_SECRET}"})
    assert r.status_code == 200, r.text
    assert any(v["items"] >= 1 for v in r.json().values())
    # second run: nothing new → no re-alert for the same expiration / count
    r2 = requests.post(f"{API}/api/cron/ems-supply-alerts/run-now", headers={"Authorization": f"Bearer {CRON_SECRET}"})
    assert r2.status_code == 200
    tid = mongo(f"    c=await db.ems_supply_items.find_one({{'name':'{PFX}Old'}},{{'_id':0,'tenant_id':1}}); print(c['tenant_id'])").strip()
    assert tid not in r2.json() or r2.json()[tid]["items"] == 0
    notes = mongo(f"    n=await db.user_notifications.count_documents({{'tenant_id':'{tid}','type':'ems_supply'}}); print(n)").strip()
    assert notes.isdigit() and int(notes) >= 1
    inv = requests.get(f"{API}/api/truck-checks/cylinders", headers=a).json()
    rig = inv["rigs"][0]
    r = requests.get(f"{API}/api/truck-checks/rig", params={"station_id": rig["station_id"], "apparatus_name": rig["apparatus_name"]}, headers=a).json()
    assert r["ems_supply"]["expired"] >= 1 and r["ems_supply"]["low"] >= 1 and any(i["name"] == PFX + "Old" for i in r["ems_supply"]["items"])


def test_issue_station_stock_and_requests(ctx):
    a, ff, epi = ctx["a"], ctx["ff"], ctx["epi"]
    st = requests.get(f"{API}/api/ems-supply/stations", headers=a).json()
    assert st["can_issue"] is True and st["stations"]
    sid = st["stations"][0]["station_id"]
    oh = next(i for i in requests.get(f"{API}/api/ems-supply/board", headers=a).json()["items"] if i["id"] == epi["id"])["on_hand"]
    r = requests.post(f"{API}/api/ems-supply/requests", json={"station_id": sid, "lines": [{"item_id": epi["id"], "qty": 2}], "note": "Medic low"}, headers=ff)
    assert r.status_code == 200 and r.json()["status"] == "open"
    req = r.json()
    assert requests.get(f"{API}/api/ems-supply/board", headers=a).json()["open_requests"] >= 1
    assert requests.post(f"{API}/api/ems-supply/issues", json={"station_id": sid, "lines": [{"item_id": epi["id"], "qty": 1}]}, headers=ff).status_code == 403
    assert requests.post(f"{API}/api/ems-supply/issues", json={"station_id": sid, "lines": [{"item_id": epi["id"], "qty": oh + 50}]}, headers=a).status_code == 400
    assert requests.post(f"{API}/api/ems-supply/issues", json={"station_id": sid, "lines": []}, headers=a).status_code == 400
    r = requests.post(f"{API}/api/ems-supply/issues", json={"station_id": sid, "lines": [{"item_id": epi["id"], "qty": 2}], "note": "fill", "request_id": req["id"]}, headers=a)
    assert r.status_code == 200, r.text
    slip = r.json()
    assert slip["lines"][0]["qty"] == 2 and slip["lines"][0]["board_after"] == oh - 2
    assert next(i for i in requests.get(f"{API}/api/ems-supply/board", headers=a).json()["items"] if i["id"] == epi["id"])["on_hand"] == oh - 2
    assert requests.get(f"{API}/api/ems-supply/requests", params={"status": "filled"}, headers=a).json()["requests"][0]["issue_id"] == slip["id"]
    stock = requests.get(f"{API}/api/ems-supply/stations/{sid}/stock", headers=ff).json()
    row = next(x for x in stock["rows"] if x["item_id"] == epi["id"])
    assert row["on_hand"] == 2 and stock["issues"][0]["id"] == slip["id"]
    r = requests.put(f"{API}/api/ems-supply/stations/{sid}/stock/{epi['id']}", json={"par": 4}, headers=a)
    assert r.json()["low"] and r.json()["short_by"] == 2
    rigs = requests.get(f"{API}/api/truck-checks/cylinders", headers=a).json()["rigs"]
    rig = next(x for x in rigs if x["station_id"] == sid)
    rr = requests.get(f"{API}/api/truck-checks/rig", params={"station_id": sid, "apparatus_name": rig["apparatus_name"]}, headers=a).json()
    assert any(l["item_name"] == epi["name"] and l["on_hand"] == 2 for l in rr["ems_supply"]["station"]["low"])
    assert requests.post(f"{API}/api/ems-supply/stations/{sid}/use", json={"item_id": epi["id"], "qty": 5}, headers=ff).status_code == 400
    r = requests.post(f"{API}/api/ems-supply/stations/{sid}/use", json={"item_id": epi["id"], "qty": 1, "note": "Run 9"}, headers=ff)
    assert r.status_code == 200 and r.json()["on_hand"] == 1
    log = requests.get(f"{API}/api/ems-supply/log", params={"item_id": epi["id"]}, headers=a).json()["entries"]
    assert log[0]["kind"] == "station_use" and log[1]["kind"] == "issue" and "Issued to Station" in log[1]["note"]
    r2 = requests.post(f"{API}/api/ems-supply/requests", json={"station_id": sid, "lines": [{"item_id": epi["id"], "qty": 1}]}, headers=ff).json()
    assert requests.put(f"{API}/api/ems-supply/requests/{r2['id']}/decline", headers=ff).status_code == 403
    assert requests.put(f"{API}/api/ems-supply/requests/{r2['id']}/decline", headers=a).status_code == 200


def test_delete_admin_only(ctx):
    a, ff, old = ctx["a"], ctx["ff"], ctx["old"]
    assert requests.delete(f"{API}/api/ems-supply/items/{old['id']}", headers=ff).status_code == 403
    assert requests.delete(f"{API}/api/ems-supply/items/{old['id']}", headers=a).status_code == 200
    assert requests.delete(f"{API}/api/ems-supply/items/{old['id']}", headers=a).status_code == 404

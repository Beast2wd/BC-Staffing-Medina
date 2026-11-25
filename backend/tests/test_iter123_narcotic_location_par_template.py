"""Iter123: controlled-substance location (apparatus | station safe | none, per-station override) and the department station par template."""
import os
import subprocess

import pytest
import requests

API = (os.environ.get("REACT_APP_BACKEND_URL") or open("/app/frontend/.env").read().split("REACT_APP_BACKEND_URL=")[1].splitlines()[0].strip()).rstrip("/")
SIG = "data:image/png;base64," + "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==" * 4
STATION_UNIT = "EMS Station Supply"


def login(payroll, pw):
    r = requests.post(f"{API}/api/auth/login", json={"payroll_number": payroll, "password": pw})
    r.raise_for_status()
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


def mongo(script):
    return subprocess.run(["python", "-c", "import asyncio,os\nfrom dotenv import load_dotenv; load_dotenv('/app/backend/.env')\nfrom motor.motor_asyncio import AsyncIOMotorClient\nasync def go():\n    db=AsyncIOMotorClient(os.environ['MONGO_URL'])[os.environ['DB_NAME']]\n" + script + "\nasyncio.run(go())"], cwd="/app/backend", capture_output=True, text=True).stdout


def cfg_put(a, body):
    r = requests.put(f"{API}/api/truck-checks/config", json=body, headers=a)
    assert r.status_code == 200, r.text
    return r.json()


@pytest.fixture(scope="module")
def ctx():
    a = login("100001", "admin123")
    cfg0 = requests.get(f"{API}/api/truck-checks/config", headers=a).json()
    drug = requests.post(f"{API}/api/ems-supply/items", json={"name": "zzTest Fentanyl 100 mcg", "category": "Controlled Substance", "unit": "vial", "par_level": 2, "on_hand": 20, "controlled": True, "control_number": "CN-123", "lot_number": "L-9"}, headers=a).json()
    plain = requests.post(f"{API}/api/ems-supply/items", json={"name": "zzTest 4x4 gauze", "category": "Bandaging", "unit": "pack", "par_level": 10, "on_hand": 100}, headers=a).json()
    ov = requests.get(f"{API}/api/truck-checks/overview", headers=a).json()
    sts = [s for s in ov["stations"] if s["rigs"]]
    st_a, st_b = sts[0], sts[1]
    rig_a = st_a["rigs"][0]["apparatus_name"]
    requests.put(f"{API}/api/truck-checks/config", json={"narcotic_handoff": "oncoming"}, headers=a)
    state = {"a": a, "drug": drug, "plain": plain, "cfg0": cfg0, "st_a": st_a, "st_b": st_b, "rig_a": rig_a, "checks": []}
    yield state
    requests.put(f"{API}/api/truck-checks/config", json={"narcotic_handoff": cfg0.get("narcotic_handoff") or "both"}, headers=a)
    for cid in state["checks"]:
        requests.delete(f"{API}/api/truck-checks/narcotics/checks/{cid}", headers=a)
    for it in (drug, plain):
        requests.delete(f"{API}/api/ems-supply/items/{it['id']}", headers=a)
    cfg_put(a, {"narcotic_enabled": bool(cfg0.get("narcotic_enabled")), "narcotic_location": cfg0.get("narcotic_location") or "apparatus",
                "narcotic_station_modes": {st_a["id"]: cfg0.get("narcotic_station_modes", {}).get(st_a["id"], "default"), st_b["id"]: cfg0.get("narcotic_station_modes", {}).get(st_b["id"], "default")}})
    print(mongo(f"""    ids=['{drug['id']}','{plain['id']}']
    r1=await db.ems_supply_log.delete_many({{'item_id':{{'$in':ids}}}}); r2=await db.narcotic_rig_items.delete_many({{'station_id':'{st_a['id']}','apparatus_name':'{rig_a}', 'items.{drug['id']}':{{'$exists':True}}}})
    r3=await db.ems_issues.delete_many({{'lines.item_id':{{'$in':ids}}}}); r4=await db.ems_station_stock.delete_many({{'item_id':{{'$in':ids}}}}); print('cleaned',r1.deleted_count,r2.deleted_count,r3.deleted_count,r4.deleted_count)"""))


def test_location_config_and_overrides(ctx):
    a, sa, sb = ctx["a"], ctx["st_a"], ctx["st_b"]
    c = cfg_put(a, {"narcotic_enabled": True, "narcotic_location": "station"})
    assert c["narcotic_location"] == "station"
    assert requests.put(f"{API}/api/truck-checks/config", json={"narcotic_location": "garage"}, headers=a).status_code == 400
    c = cfg_put(a, {"narcotic_station_modes": {sb["id"]: "none"}})
    assert c["narcotic_station_modes"][sb["id"]] == "none"
    c = cfg_put(a, {"narcotic_station_modes": {sb["id"]: "default"}})
    assert sb["id"] not in c["narcotic_station_modes"]
    assert requests.put(f"{API}/api/truck-checks/config", json={"narcotic_station_modes": {sb["id"]: "bogus"}}, headers=a).status_code == 400
    ov = requests.get(f"{API}/api/ems-supply/stations", headers=a).json()["stations"]
    assert all(s["narcotic_mode"] == "station" and s["narcotic"]["enabled"] for s in ov)
    cfg_put(a, {"narcotic_station_modes": {sb["id"]: "none"}})
    ov = {s["station_id"]: s for s in requests.get(f"{API}/api/ems-supply/stations", headers=a).json()["stations"]}
    assert ov[sb["id"]]["narcotic_mode"] == "none" and ov[sb["id"]]["narcotic"]["enabled"] is False
    assert ov[sa["id"]]["narcotic_mode"] == "station"


def test_station_mode_rig_only_when_issued_drugs(ctx):
    a, sa, rig = ctx["a"], ctx["st_a"], ctx["rig_a"]
    cfg_put(a, {"narcotic_enabled": True, "narcotic_location": "station"})
    r = requests.get(f"{API}/api/truck-checks/rig", params={"station_id": sa["id"], "apparatus_name": rig}, headers=a).json()
    carries = bool(mongo(f"    d=await db.narcotic_rig_items.find_one({{'station_id':'{sa['id']}','apparatus_name':'{rig}'}}); print(any(v.get('carried') for v in ((d or {{}}).get('items') or {{}}).values()))").strip() == "True")
    assert r["narcotic"]["enabled"] is carries and r["narcotic"]["mode"] == "station"
    # issue the drug to that rig -> it now carries drugs -> its check-off turns on
    r = requests.post(f"{API}/api/ems-supply/issues", json={"station_id": sa["id"], "apparatus_name": rig, "lines": [{"item_id": ctx["drug"]["id"], "qty": 2, "control_number": "CN-A"}], "issued_by_name": "Chief", "signature": SIG, "witness": "Medic Two", "witness_signature": SIG}, headers=a)
    assert r.status_code == 200, r.text
    r = requests.get(f"{API}/api/truck-checks/rig", params={"station_id": sa["id"], "apparatus_name": rig}, headers=a).json()
    assert r["narcotic"]["enabled"] is True
    # none -> rig check-off off, station safe off, logging rejected
    cfg_put(a, {"narcotic_station_modes": {sa["id"]: "none"}})
    r = requests.get(f"{API}/api/truck-checks/rig", params={"station_id": sa["id"], "apparatus_name": rig}, headers=a).json()
    assert r["narcotic"]["enabled"] is False
    r = requests.post(f"{API}/api/truck-checks/narcotics/checks", json={"station_id": sa["id"], "apparatus_name": STATION_UNIT, "items": [], "oncoming_name": "X", "oncoming_signature": SIG}, headers=a)
    assert r.status_code == 400 and "not kept" in r.json()["detail"]
    cfg_put(a, {"narcotic_station_modes": {sa["id"]: "default"}})


def test_station_safe_counts_station_stock(ctx):
    a, sa, drug = ctx["a"], ctx["st_a"], ctx["drug"]
    cfg_put(a, {"narcotic_enabled": True, "narcotic_location": "station"})
    r = requests.post(f"{API}/api/ems-supply/issues", json={"station_id": sa["id"], "lines": [{"item_id": drug["id"], "qty": 3}], "issued_by_name": "Chief", "signature": SIG, "witness": "Medic Two", "witness_signature": SIG}, headers=a)
    assert r.status_code == 200, r.text
    d = requests.get(f"{API}/api/truck-checks/narcotics/rig", params={"station_id": sa["id"], "apparatus_name": STATION_UNIT}, headers=a).json()
    assert d["enabled"] and d["station"] is True and d["mode"] == "station"
    row = next(i for i in d["items"] if i["id"] == drug["id"])
    assert row["carried"] is True and row["expected"] == 3 and row["unit_control_number"] == "CN-123" and row["unit_lot"] == "L-9"
    others = [i for i in d["items"] if i["id"] != drug["id"] and i["carried"]]
    stock_ids = {r["item_id"] for r in requests.get(f"{API}/api/ems-supply/stations/{sa['id']}/stock", headers=a).json()["rows"] if r["controlled"] and not r.get("template_only")}
    assert all(i["id"] in stock_ids for i in others)
    # admin cannot hand-edit the safe's assignment
    assert requests.put(f"{API}/api/truck-checks/narcotics/rig-items", json={"station_id": sa["id"], "apparatus_name": STATION_UNIT, "items": {}}, headers=a).status_code == 400
    # wrong count rejected, right count logged
    items = [{"item_id": i["id"], "count": i["expected"], "accounted": True} for i in d["items"] if i["carried"]]
    bad = [{**x, "count": x["count"] + 1} if x["item_id"] == drug["id"] else x for x in items]
    r = requests.post(f"{API}/api/truck-checks/narcotics/checks", json={"station_id": sa["id"], "apparatus_name": STATION_UNIT, "items": bad, "oncoming_name": "Lt. Test", "oncoming_signature": SIG}, headers=a)
    assert r.status_code == 400 and "must match" in r.json()["detail"]
    r = requests.post(f"{API}/api/truck-checks/narcotics/checks", json={"station_id": sa["id"], "apparatus_name": STATION_UNIT, "items": items, "oncoming_name": "Lt. Test", "oncoming_signature": SIG}, headers=a)
    assert r.status_code == 200, r.text
    ctx["checks"].append(r.json()["id"])
    row = next(x for x in r.json()["items"] if x["item_id"] == drug["id"])
    assert row["count"] == 3 and row["control_number"] == "CN-123" and row["lot"] == "L-9"
    ov = {s["station_id"]: s for s in requests.get(f"{API}/api/ems-supply/stations", headers=a).json()["stations"]}
    assert ov[sa["id"]]["narcotic"]["due"] is False and ov[sa["id"]]["narcotic"]["covered_by"]["oncoming_name"] == "Lt. Test"
    # station stock row says it lives in the safe (no apparatus assignment)
    st = requests.get(f"{API}/api/ems-supply/stations/{sa['id']}/stock", headers=a).json()
    assert st["station"]["narcotic_mode"] == "station"


def test_par_template_applies_everywhere(ctx):
    a, sa, sb, drug, plain = ctx["a"], ctx["st_a"], ctx["st_b"], ctx["drug"], ctx["plain"]
    cfg_put(a, {"narcotic_enabled": True, "narcotic_location": "station", "narcotic_station_modes": {sb["id"]: "apparatus"}})
    t = requests.get(f"{API}/api/ems-supply/par-template", headers=a).json()
    assert t["is_admin"] and any(i["id"] == plain["id"] and i["station_par"] == 0 for i in t["items"])
    r = requests.put(f"{API}/api/ems-supply/par-template", json={"pars": {plain["id"]: 6, drug["id"]: 2}}, headers=a)
    assert r.status_code == 200 and r.json()["updated"] == 2
    # station B (apparatus mode): gauze appears from the template, controlled drug does not
    rows = {r["item_id"]: r for r in requests.get(f"{API}/api/ems-supply/stations/{sb['id']}/stock", headers=a).json()["rows"]}
    g = rows[plain["id"]]
    assert g["template_only"] and g["par_from_template"] and g["par"] == 6 and g["on_hand"] == 0 and g["out"] and g["low"] and g["short_by"] == 6
    assert drug["id"] not in rows
    # station A (station safe): both appear; the drug already has 3 on hand from the issue, par 2 from the template -> not low
    rows = {r["item_id"]: r for r in requests.get(f"{API}/api/ems-supply/stations/{sa['id']}/stock", headers=a).json()["rows"]}
    assert rows[plain["id"]]["par"] == 6 and rows[drug["id"]]["par"] == 2 and rows[drug["id"]]["par_from_template"] and rows[drug["id"]]["low"] is False
    # a station's own par wins over the template
    r = requests.put(f"{API}/api/ems-supply/stations/{sb['id']}/stock/{plain['id']}", json={"par": 10}, headers=a)
    assert r.status_code == 200
    rows = {r["item_id"]: r for r in requests.get(f"{API}/api/ems-supply/stations/{sb['id']}/stock", headers=a).json()["rows"]}
    assert rows[plain["id"]]["par"] == 10 and not rows[plain["id"]].get("par_from_template")
    # overview counts template shortages as low/out, items = stocked only
    ov = {s["station_id"]: s for s in requests.get(f"{API}/api/ems-supply/stations", headers=a).json()["stations"]}
    assert ov[sb["id"]]["low"] >= 1 and ov[sb["id"]]["out"] >= 1
    # clear template
    assert requests.put(f"{API}/api/ems-supply/par-template", json={"pars": {plain["id"]: 0, drug["id"]: 0}}, headers=a).status_code == 200
    rows = {r["item_id"]: r for r in requests.get(f"{API}/api/ems-supply/stations/{sa['id']}/stock", headers=a).json()["rows"]}
    assert plain["id"] not in rows


def test_witness_picker_and_safe_to_apparatus(ctx):
    a, sa, drug, rig = ctx["a"], ctx["st_a"], ctx["drug"], ctx["rig_a"]
    cfg_put(a, {"narcotic_enabled": True, "narcotic_location": "station", "narcotic_station_modes": {sa["id"]: "default"}})
    w = requests.get(f"{API}/api/ems-supply/witnesses", headers=a).json()
    assert w["date"] and isinstance(w["people"], list) and all("name" in p and "on_duty" in p for p in w["people"])
    # put 4 in the safe
    r = requests.post(f"{API}/api/ems-supply/issues", json={"station_id": sa["id"], "lines": [{"item_id": drug["id"], "qty": 4}], "issued_by_name": "Chief", "signature": SIG, "witness": "Medic Two", "witness_signature": SIG}, headers=a)
    assert r.status_code == 200, r.text
    d = requests.get(f"{API}/api/truck-checks/narcotics/rig", params={"station_id": sa["id"], "apparatus_name": STATION_UNIT}, headers=a).json()
    before = next(i for i in d["items"] if i["id"] == drug["id"])
    rig_before = (requests.get(f"{API}/api/truck-checks/narcotics/rig", params={"station_id": sa["id"], "apparatus_name": rig}, headers=a).json())
    rig_exp_before = next((i.get("expected") or 0 for i in rig_before["items"] if i["id"] == drug["id"]), 0)
    base = {"item_id": drug["id"], "qty": 2, "apparatus_name": rig, "issued_by_name": "Lt. Mover", "signature": SIG, "witness": "FF Witness"}
    assert requests.post(f"{API}/api/ems-supply/stations/{sa['id']}/safe-to-apparatus", json=base, headers=a).status_code == 400  # no witness signature
    assert requests.post(f"{API}/api/ems-supply/stations/{sa['id']}/safe-to-apparatus", json={**base, "witness_signature": SIG, "qty": before["expected"] + 1}, headers=a).status_code == 400  # more than the safe holds
    assert requests.post(f"{API}/api/ems-supply/stations/{sa['id']}/safe-to-apparatus", json={**base, "witness_signature": SIG, "apparatus_name": "Nope 1"}, headers=a).status_code == 400
    r = requests.post(f"{API}/api/ems-supply/stations/{sa['id']}/safe-to-apparatus", json={**base, "witness_signature": SIG}, headers=a)
    assert r.status_code == 200, r.text
    slip = r.json()
    assert slip["kind"] == "safe_to_rig" and slip["apparatus_name"] == rig and slip["lines"][0]["control_number"] == "CN-123" and slip["lines"][0]["lot_number"] == "L-9" and slip["lines"][0]["unit_assigned"] == rig_exp_before + 2
    assert slip["witness_signature"].startswith("data:image/") and slip["signature"].startswith("data:image/")
    d = requests.get(f"{API}/api/truck-checks/narcotics/rig", params={"station_id": sa["id"], "apparatus_name": STATION_UNIT}, headers=a).json()
    after = next(i for i in d["items"] if i["id"] == drug["id"])
    assert after["expected"] == before["expected"] - 2 and after["on_rigs"] == (before.get("on_rigs") or 0) + 2
    rg = requests.get(f"{API}/api/truck-checks/narcotics/rig", params={"station_id": sa["id"], "apparatus_name": rig}, headers=a).json()
    ri = next(i for i in rg["items"] if i["id"] == drug["id"])
    assert ri["carried"] and ri["expected"] == rig_exp_before + 2 and ri["unit_control_number"] == "CN-123" and ri["unit_lot"] == "L-9"
    log = requests.get(f"{API}/api/ems-supply/log", params={"item_id": drug["id"]}, headers=a).json()["entries"]
    e = next(x for x in log if x["kind"] == "safe_to_rig")
    assert e["issued_by"] == "Lt. Mover" and e["witness"] == "FF Witness" and e["signature"] and e["witness_signature"] and e["control_number"] == "CN-123"
    # printable custody PDF carries the issue slips section
    today = d["date"]
    pdf = requests.get(f"{API}/api/truck-checks/narcotics/pdf", params={"start": today, "end": today, "station_id": sa["id"]}, headers=a)
    assert pdf.status_code == 200 and pdf.headers["content-type"].startswith("application/pdf") and len(pdf.content) > 2000


def test_controlled_use_only_by_custody_holder_with_incident(ctx):
    a, sa, drug, rig = ctx["a"], ctx["st_a"], ctx["drug"], ctx["rig_a"]
    cfg_put(a, {"narcotic_enabled": True, "narcotic_location": "station", "narcotic_station_modes": {sa["id"]: "default"}})
    # station "Used" button path is refused for controlled stock
    r = requests.post(f"{API}/api/ems-supply/stations/{sa['id']}/use", json={"item_id": drug["id"], "qty": 1}, headers=a)
    assert r.status_code == 400 and "custody" in r.json()["detail"]
    d = requests.get(f"{API}/api/truck-checks/narcotics/rig", params={"station_id": sa["id"], "apparatus_name": STATION_UNIT}, headers=a).json()
    before = next(i for i in d["items"] if i["id"] == drug["id"])["expected"]
    assert before >= 1
    # a firefighter who never signed cannot log use
    requests.post(f"{API}/api/users", json={"payroll_number": "900123", "password": "Test-ff-123!", "name": "Test FF 123", "rank": "Firefighter", "role": "firefighter"}, headers=a)
    ff = login("900123", "Test-ff-123!")
    use = {"station_id": sa["id"], "apparatus_name": STATION_UNIT, "item_id": drug["id"], "qty": 1, "incident_number": "26-004512"}
    r = requests.post(f"{API}/api/truck-checks/narcotics/use", json=use, headers=ff)
    assert r.status_code in (400, 403)
    # admin takes custody via count & sign (name must match the logged-in user)
    me = requests.get(f"{API}/api/auth/me", headers=a).json()
    items = [{"item_id": i["id"], "count": i["expected"], "accounted": True} for i in d["items"] if i["carried"]]
    r = requests.post(f"{API}/api/truck-checks/narcotics/checks", json={"station_id": sa["id"], "apparatus_name": STATION_UNIT, "items": items, "oncoming_name": me["name"], "oncoming_signature": SIG}, headers=a)
    assert r.status_code == 200, r.text
    ctx["checks"].append(r.json()["id"])
    r = requests.post(f"{API}/api/truck-checks/narcotics/use", json=use, headers=ff)
    assert r.status_code == 403 and me["name"] in r.json()["detail"]
    assert requests.post(f"{API}/api/truck-checks/narcotics/use", json={**use, "incident_number": " "}, headers=a).status_code == 400
    assert requests.post(f"{API}/api/truck-checks/narcotics/use", json={**use, "qty": before + 5}, headers=a).status_code == 400
    r = requests.post(f"{API}/api/truck-checks/narcotics/use", json=use, headers=a)
    assert r.status_code == 200, r.text
    assert r.json()["expected"] == before - 1 and r.json()["incident_number"] == "26-004512" and r.json()["custody_holder"] == me["name"]
    d = requests.get(f"{API}/api/truck-checks/narcotics/rig", params={"station_id": sa["id"], "apparatus_name": STATION_UNIT}, headers=a).json()
    assert next(i for i in d["items"] if i["id"] == drug["id"])["expected"] == before - 1 and d["custody_holder"] == me["name"]
    log = requests.get(f"{API}/api/ems-supply/log", params={"item_id": drug["id"]}, headers=a).json()["entries"]
    e = next(x for x in log if x["kind"] == "custody_use")
    assert e["incident_number"] == "26-004512" and e["change"] == -1 and e["custody_holder"] == me["name"]
    # partial-dose waste at patient side: needs witness + signature, logged on the same incident
    if before - 1 >= 1:
        w = {**use, "incident_number": "26-004513", "waste_amount": "50 mcg", "waste_witness": "FF Witness"}
        assert requests.post(f"{API}/api/truck-checks/narcotics/use", json=w, headers=a).status_code == 400
        assert requests.post(f"{API}/api/truck-checks/narcotics/use", json={**w, "waste_witness": ""}, headers=a).status_code == 400
        r = requests.post(f"{API}/api/truck-checks/narcotics/use", json={**w, "waste_witness_signature": SIG}, headers=a)
        assert r.status_code == 200, r.text
        assert r.json()["waste_amount"] == "50 mcg" and r.json()["expected"] == before - 2
        log = requests.get(f"{API}/api/ems-supply/log", params={"item_id": drug["id"]}, headers=a).json()["entries"]
        ww = next(x for x in log if x["kind"] == "custody_waste")
        assert ww["waste_amount"] == "50 mcg" and ww["incident_number"] == "26-004513" and ww["witness"] == "FF Witness" and ww["witness_signature"].startswith("data:image/") and ww["change"] == 0 and ww["custody_holder"] == me["name"]
    print(mongo("    r=await db.users.delete_many({'payroll_number':'900123'}); print('ff removed', r.deleted_count)"))

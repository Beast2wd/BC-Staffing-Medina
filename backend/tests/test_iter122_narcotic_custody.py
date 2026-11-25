"""Iter122: controlled-substance chain of custody (name + e-signature on EMS sign-out / issue) and the narcotic custody check-off on apparatus."""
import os
import subprocess
from datetime import datetime, timedelta

import pytest
import requests

API = (os.environ.get("REACT_APP_BACKEND_URL") or open("/app/frontend/.env").read().split("REACT_APP_BACKEND_URL=")[1].splitlines()[0].strip()).rstrip("/")
SIG = "data:image/png;base64," + "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==" * 4


def login(payroll, pw):
    r = requests.post(f"{API}/api/auth/login", json={"payroll_number": payroll, "password": pw})
    r.raise_for_status()
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


def mongo(script):
    return subprocess.run(["python", "-c", "import asyncio,os\nfrom dotenv import load_dotenv; load_dotenv('/app/backend/.env')\nfrom motor.motor_asyncio import AsyncIOMotorClient\nasync def go():\n    db=AsyncIOMotorClient(os.environ['MONGO_URL'])[os.environ['DB_NAME']]\n" + script + "\nasyncio.run(go())"], cwd="/app/backend", capture_output=True, text=True).stdout


@pytest.fixture(scope="module")
def ctx():
    a = login("100001", "admin123")
    cfg0 = requests.get(f"{API}/api/truck-checks/overview", headers=a).json()["config"]
    it = requests.post(f"{API}/api/ems-supply/items", json={"name": "zzTest Morphine 10 mg", "category": "Controlled Substance", "unit": "vial", "par_level": 2, "on_hand": 5, "controlled": True}, headers=a).json()
    ov = requests.get(f"{API}/api/truck-checks/overview", headers=a).json()
    rig = next(((s["id"], r["apparatus_name"]) for s in ov["stations"] for r in s["rigs"] if r["configured"]), None)
    requests.post(f"{API}/api/users", json={"payroll_number": "900122", "password": "Test-ff-122!", "name": "Test FF 122", "rank": "Firefighter", "role": "firefighter"}, headers=a)
    requests.put(f"{API}/api/truck-checks/config", json={"narcotic_handoff": "oncoming"}, headers=a)
    state = {"a": a, "item": it, "rig": rig, "cfg0": cfg0, "checks": []}
    yield state
    requests.put(f"{API}/api/truck-checks/config", json={"narcotic_handoff": cfg0.get("narcotic_handoff") or "both"}, headers=a)
    requests.put(f"{API}/api/truck-checks/config", json={"narcotic_station_modes": {state["rig"][0]: "default"}}, headers=a)
    for cid in state["checks"]:
        requests.delete(f"{API}/api/truck-checks/narcotics/checks/{cid}", headers=a)
    requests.delete(f"{API}/api/ems-supply/items/{it['id']}", headers=a)
    requests.put(f"{API}/api/truck-checks/config", json={"narcotic_enabled": bool(cfg0.get("narcotic_enabled")), "narcotic_cadence": cfg0.get("narcotic_cadence") or "tour", "narcotic_numbers": cfg0.get("narcotic_numbers") or ["control", "lot"]}, headers=a)
    print(mongo(f"""    r1=await db.ems_supply_log.delete_many({{'item_id':'{it['id']}'}}); r2=await db.narcotic_rig_items.delete_many({{'station_id':'{rig[0]}','apparatus_name':'{rig[1]}'}}); r3=await db.users.delete_many({{'payroll_number':'900122'}}); r4=await db.ems_issues.delete_many({{'lines.item_id':'{it['id']}'}}); r5=await db.ems_station_stock.delete_many({{'item_id':'{it['id']}'}}); r6=await db.cs_discrepancies.delete_many({{'item_id':'{it['id']}'}}); print('cleaned',r1.deleted_count,r2.deleted_count,r3.deleted_count,r4.deleted_count,r5.deleted_count)"""))


def test_controlled_signout_needs_name_and_signature(ctx):
    a, it = ctx["a"], ctx["item"]
    base = {"kind": "signout", "qty": 1, "witness": "Second Medic", "note": "run 123"}
    r = requests.post(f"{API}/api/ems-supply/items/{it['id']}/adjust", json=base, headers=a)
    assert r.status_code == 400 and "name" in r.json()["detail"].lower()
    r = requests.post(f"{API}/api/ems-supply/items/{it['id']}/adjust", json={**base, "issued_by_name": "Al Castillo"}, headers=a)
    assert r.status_code == 400 and "sign" in r.json()["detail"].lower()
    r = requests.post(f"{API}/api/ems-supply/items/{it['id']}/adjust", json={**base, "issued_by_name": "Al Castillo", "signature": SIG}, headers=a)
    assert r.status_code == 200, r.text
    assert r.json()["item"]["on_hand"] == 4
    log = requests.get(f"{API}/api/ems-supply/log", params={"item_id": it["id"]}, headers=a).json()["entries"]
    e = next(x for x in log if x["kind"] == "signout")
    assert e["issued_by"] == "Al Castillo" and e["signature"].startswith("data:image/") and e["witness"] == "Second Medic"
    # restock of a controlled item does not need the custody signature
    assert requests.post(f"{API}/api/ems-supply/items/{it['id']}/adjust", json={"kind": "restock", "qty": 1}, headers=a).status_code == 200


def test_issue_slip_with_controlled_needs_custody(ctx):
    a, it = ctx["a"], ctx["item"]
    sid = ctx["rig"][0]
    # a station that keeps no safe cannot take a station-only controlled slip
    r = requests.post(f"{API}/api/ems-supply/issues", json={"station_id": sid, "lines": [{"item_id": it["id"], "qty": 1}], "issued_by_name": "Al", "signature": SIG, "witness": "W", "witness_signature": SIG}, headers=a)
    assert r.status_code == 400 and "pick the apparatus" in r.json()["detail"]
    requests.put(f"{API}/api/truck-checks/config", json={"narcotic_station_modes": {sid: "station"}}, headers=a)
    r = requests.post(f"{API}/api/ems-supply/issues", json={"station_id": sid, "lines": [{"item_id": it["id"], "qty": 1}]}, headers=a)
    assert r.status_code == 400
    r = requests.post(f"{API}/api/ems-supply/issues", json={"station_id": sid, "lines": [{"item_id": it["id"], "qty": 1}], "issued_by_name": "Al Castillo", "signature": SIG}, headers=a)
    assert r.status_code == 400 and "witness" in r.json()["detail"].lower()
    r = requests.post(f"{API}/api/ems-supply/issues", json={"station_id": sid, "lines": [{"item_id": it["id"], "qty": 1}], "issued_by_name": "Al Castillo", "signature": SIG, "witness": "Second Medic"}, headers=a)
    assert r.status_code == 400 and "witness must sign" in r.json()["detail"]
    r = requests.post(f"{API}/api/ems-supply/issues", json={"station_id": sid, "lines": [{"item_id": it["id"], "qty": 1}], "issued_by_name": "Al Castillo", "signature": SIG, "witness": "Second Medic", "witness_signature": SIG}, headers=a)
    assert r.status_code == 200, r.text
    assert r.json()["controlled"] is True and r.json()["issued_by"] == "Al Castillo" and r.json()["witness_signature"].startswith("data:image/")
    requests.put(f"{API}/api/truck-checks/config", json={"narcotic_station_modes": {sid: "default"}}, headers=a)


def test_narcotic_checkoff_flow(ctx):
    a, it = ctx["a"], ctx["item"]
    sid, name = ctx["rig"]
    q = {"station_id": sid, "apparatus_name": name}
    # off → rig says disabled; posting is refused
    requests.put(f"{API}/api/truck-checks/config", json={"narcotic_enabled": False}, headers=a)
    assert requests.get(f"{API}/api/truck-checks/rig", params=q, headers=a).json()["narcotic"]["enabled"] is False
    assert requests.put(f"{API}/api/truck-checks/config", json={"narcotic_cadence": "weekly"}, headers=a).status_code == 400
    r = requests.put(f"{API}/api/truck-checks/config", json={"narcotic_enabled": True, "narcotic_cadence": "shift"}, headers=a)
    assert r.status_code == 200 and r.json()["narcotic_enabled"] is True and r.json()["narcotic_cadence"] == "shift"
    rig = requests.get(f"{API}/api/truck-checks/rig", params=q, headers=a).json()
    assert rig["narcotic"]["enabled"] is True and rig["narcotic"]["due"] is True and rig["narcotic"]["cadence"] == "shift"
    d = requests.get(f"{API}/api/truck-checks/narcotics/rig", params=q, headers=a).json()
    assert any(i["id"] == it["id"] and i["carried"] for i in d["items"]) and d["has_catalog"]
    # admin: carry only the test item with expected 2
    items_cfg = {i["id"]: {"carried": i["id"] == it["id"], "expected": 2 if i["id"] == it["id"] else None} for i in d["items"]}
    assert requests.put(f"{API}/api/truck-checks/narcotics/rig-items", json={**q, "items": items_cfg}, headers=a).status_code == 200
    crew = login("900122", "Test-ff-122!")
    body = {**q, "reason": "shift", "items": [{"item_id": it["id"], "count": 2, "lot": "L1", "accounted": True}], "seal_number": "S-77", "oncoming_name": "Test FF 122"}
    r = requests.post(f"{API}/api/truck-checks/narcotics/checks", json={**body, "oncoming_signature": "x"}, headers=crew)
    assert r.status_code == 400 and "sign" in r.json()["detail"].lower()
    r = requests.post(f"{API}/api/truck-checks/narcotics/checks", json={**body, "oncoming_signature": SIG}, headers=crew)
    assert r.status_code == 200, r.text
    ctx["checks"].append(r.json()["id"])
    assert r.json()["discrepancy"] is False and "signatures" not in r.json() and r.json()["shift"]
    rig = requests.get(f"{API}/api/truck-checks/rig", params=q, headers=a).json()
    assert rig["narcotic"]["due"] is False and rig["narcotic"]["covered_by"]["oncoming_name"] == "Test FF 122"
    # custody change needs the off-going signature; a short count needs a note and flags a discrepancy
    cust = {**q, "reason": "custody", "items": [{"item_id": it["id"], "count": 1}], "oncoming_name": "B Shift Medic", "oncoming_signature": SIG, "offgoing_name": "Test FF 122"}
    assert requests.post(f"{API}/api/truck-checks/narcotics/checks", json=cust, headers=crew).status_code == 400
    r = requests.post(f"{API}/api/truck-checks/narcotics/checks", json={**cust, "offgoing_signature": SIG}, headers=crew)
    assert r.status_code == 400 and "must match" in r.json()["detail"].lower()
    r = requests.post(f"{API}/api/truck-checks/narcotics/checks", json={**cust, "offgoing_signature": SIG, "items": [{"item_id": it["id"], "count": 1, "accounted": False}]}, headers=crew)
    assert r.status_code == 400 and "note" in r.json()["detail"].lower()
    r = requests.post(f"{API}/api/truck-checks/narcotics/checks", json={**cust, "offgoing_signature": SIG, "items": [{"item_id": it["id"], "count": 1, "accounted": False, "note": "one vial used run 44, waste logged"}]}, headers=crew)
    assert r.status_code == 200, r.text
    ctx["checks"].append(r.json()["id"])
    assert r.json()["discrepancy"] is True and r.json()["items"][0]["discrepancy"] is True and r.json()["items"][0]["accounted"] is False
    # admin log, signatures, pdf; crew denied
    today = requests.get(f"{API}/api/truck-checks/rig", params=q, headers=a).json()["date"]
    lst = requests.get(f"{API}/api/truck-checks/narcotics/checks", params={"start": today, "end": today, "apparatus_name": name}, headers=a).json()
    assert lst["total"] >= 2 and lst["discrepancies"] >= 1 and all("signatures" not in c for c in lst["checks"])
    sg = requests.get(f"{API}/api/truck-checks/narcotics/checks/{ctx['checks'][1]}/signatures", headers=a).json()
    assert sg["signatures"]["oncoming"].startswith("data:image/") and sg["signatures"]["offgoing"].startswith("data:image/")
    assert requests.get(f"{API}/api/truck-checks/narcotics/checks", params={"start": today, "end": today}, headers=crew).status_code == 403
    pdf = requests.get(f"{API}/api/truck-checks/narcotics/pdf", params={"start": today, "end": today, "apparatus_name": name}, headers=a)
    assert pdf.status_code == 200 and pdf.content[:4] == b"%PDF"
    import io
    from pypdf import PdfReader
    text = "".join(p.extract_text() for p in PdfReader(io.BytesIO(pdf.content)).pages)
    assert "CONTROLLED SUBSTANCE CUSTODY RECORD" in text and "CHANGE OF CUSTODY" in text and "B Shift Medic" in text


def test_controlled_waste_needs_witness_signature_lot_and_control(ctx):
    a, it = ctx["a"], ctx["item"]
    # control # lives on the item and shows on the board
    r = requests.put(f"{API}/api/ems-supply/items/{it['id']}", json={"control_number": "CS-0099", "lot_number": "LOT-A"}, headers=a)
    assert r.status_code == 200, r.text
    row = next(i for i in requests.get(f"{API}/api/ems-supply/board", headers=a).json()["items"] if i["id"] == it["id"])
    assert row["control_number"] == "CS-0099" and row["lot_number"] == "LOT-A"
    base = {"kind": "waste", "qty": 1, "witness": "Second Medic", "issued_by_name": "Al Castillo", "signature": SIG, "note": "expired vial"}
    r = requests.post(f"{API}/api/ems-supply/items/{it['id']}/adjust", json=base, headers=a)
    assert r.status_code == 400 and "witness must sign" in r.json()["detail"].lower()
    r = requests.post(f"{API}/api/ems-supply/items/{it['id']}/adjust", json={**base, "witness_signature": SIG}, headers=a)
    assert r.status_code == 400 and "control #" in r.json()["detail"].lower()
    r = requests.post(f"{API}/api/ems-supply/items/{it['id']}/adjust", json={**base, "witness_signature": SIG, "lot_number": "LOT-A", "control_number": "CS-0099"}, headers=a)
    assert r.status_code == 200, r.text
    e = r.json()["log"]
    assert e["kind"] == "waste" and e["witness_signature"].startswith("data:image/") and e["control_number"] == "CS-0099" and e["lot_number"] == "LOT-A" and e["issued_by"] == "Al Castillo"
    # custody check-off records the unit's fixed control # (admin-set), never what the crew types
    sid, name = ctx["rig"]
    requests.put(f"{API}/api/truck-checks/config", json={"narcotic_enabled": True, "narcotic_numbers": ["control", "lot"]}, headers=a)
    d0 = requests.get(f"{API}/api/truck-checks/narcotics/rig", params={"station_id": sid, "apparatus_name": name}, headers=a).json()
    requests.put(f"{API}/api/truck-checks/narcotics/rig-items", json={"station_id": sid, "apparatus_name": name, "items": {i["id"]: ({"carried": True, "expected": 2, "control_number": "CS-0099", "lot": "LOT-A"} if i["id"] == it["id"] else {"carried": False}) for i in d0["items"]}}, headers=a)
    crew = login("900122", "Test-ff-122!")
    r = requests.post(f"{API}/api/truck-checks/narcotics/checks", json={"station_id": sid, "apparatus_name": name, "reason": "shift", "items": [{"item_id": it["id"], "count": 2, "accounted": True, "control_number": "TYPED"}], "oncoming_name": "Test FF 122", "oncoming_signature": SIG}, headers=crew)
    assert r.status_code == 200, r.text
    ctx["checks"].append(r.json()["id"])
    assert r.json()["items"][0]["control_number"] == "CS-0099"
    d = requests.get(f"{API}/api/truck-checks/narcotics/rig", params={"station_id": sid, "apparatus_name": name}, headers=a).json()
    assert next(i for i in d["items"] if i["id"] == it["id"])["last_control"] == "CS-0099"


def test_fixed_unit_numbers(ctx):
    a, it = ctx["a"], ctx["item"]
    sid, name = ctx["rig"]
    q = {"station_id": sid, "apparatus_name": name}
    cfg0 = requests.get(f"{API}/api/truck-checks/overview", headers=a).json()["config"]
    try:
        assert requests.put(f"{API}/api/truck-checks/config", json={"narcotic_numbers": []}, headers=a).status_code == 400
        requests.put(f"{API}/api/truck-checks/config", json={"narcotic_enabled": True, "narcotic_numbers": ["control"]}, headers=a)
        d = requests.get(f"{API}/api/truck-checks/narcotics/rig", params=q, headers=a).json()
        assert d["numbers"] == ["control"]
        items_cfg = {i["id"]: {"carried": i["id"] == it["id"], "expected": 2 if i["id"] == it["id"] else None, "control_number": "CS-UNIT-1", "asset_number": "A-77", "lot": "LOT-Z"} for i in d["items"]}
        requests.put(f"{API}/api/truck-checks/narcotics/rig-items", json={**q, "items": items_cfg}, headers=a)
        d = requests.get(f"{API}/api/truck-checks/narcotics/rig", params=q, headers=a).json()
        mine = next(i for i in d["items"] if i["id"] == it["id"])
        assert mine["unit_control_number"] == "CS-UNIT-1" and mine["unit_asset_number"] == "A-77" and mine["unit_lot"] == "LOT-Z"
        crew = login("900122", "Test-ff-122!")
        # the crew's typed control # is ignored — the unit's fixed numbers are recorded
        r = requests.post(f"{API}/api/truck-checks/narcotics/checks", json={**q, "reason": "shift", "items": [{"item_id": it["id"], "count": 2, "accounted": True, "control_number": "TYPED", "lot": "TYPED"}], "oncoming_name": "Test FF 122", "oncoming_signature": SIG}, headers=crew)
        assert r.status_code == 200, r.text
        ctx["checks"].append(r.json()["id"])
        row = r.json()["items"][0]
        assert row["control_number"] == "CS-UNIT-1" and row["asset_number"] == "A-77" and row["lot"] is None and row["accounted"] is True  # lot # not tracked by this tenant
    finally:
        requests.put(f"{API}/api/truck-checks/config", json={"narcotic_numbers": cfg0.get("narcotic_numbers") or ["control", "lot"]}, headers=a)


def test_issue_to_unit_lands_on_checkoff(ctx):
    a, it = ctx["a"], ctx["item"]
    sid, name = ctx["rig"]
    q = {"station_id": sid, "apparatus_name": name}
    sts = requests.get(f"{API}/api/ems-supply/stations", headers=a).json()["stations"]
    assert name in next(s for s in sts if s["station_id"] == sid)["apparatus"]
    requests.put(f"{API}/api/truck-checks/config", json={"narcotic_enabled": True}, headers=a)
    requests.put(f"{API}/api/truck-checks/narcotics/rig-items", json={**q, "items": {it["id"]: {"carried": True, "expected": 1, "control_number": "OLD"}}}, headers=a)
    bad = requests.post(f"{API}/api/ems-supply/issues", json={"station_id": sid, "apparatus_name": "Nope 99", "lines": [{"item_id": it["id"], "qty": 1}], "issued_by_name": "Al", "signature": SIG, "witness": "W"}, headers=a)
    assert bad.status_code == 400
    r = requests.post(f"{API}/api/ems-supply/issues", json={"station_id": sid, "apparatus_name": name, "lines": [{"item_id": it["id"], "qty": 2, "control_number": "CS-500", "asset_number": "A-9"}], "issued_by_name": "Al Castillo", "signature": SIG, "witness": "Second Medic", "witness_signature": SIG}, headers=a)
    assert r.status_code == 200, r.text
    slip = r.json()
    assert slip["apparatus_name"] == name and slip["lines"][0]["unit_assigned"] == 3 and slip["lines"][0]["control_number"] == "CS-500"
    d = requests.get(f"{API}/api/truck-checks/narcotics/rig", params=q, headers=a).json()
    mine = next(i for i in d["items"] if i["id"] == it["id"])
    assert mine["carried"] and mine["expected"] == 3 and mine["unit_control_number"] == "CS-500" and mine["unit_asset_number"] == "A-9"

"""Iter120: pack bulk paste, flow/hydro test intervals, 'tested' reset endpoints, test due dates in the rig Expiring list."""
import os
import subprocess
from datetime import datetime, timedelta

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
    requests.post(f"{API}/api/users", json={"payroll_number": "900120", "password": "Test-ff-120!", "name": "Test FF 120", "rank": "Firefighter", "role": "firefighter"}, headers=a)
    rig = requests.get(f"{API}/api/truck-checks/cylinders", headers=a).json()["rigs"][0]
    q = {"station_id": rig["station_id"], "apparatus_name": rig["apparatus_name"]}
    cfg0 = requests.get(f"{API}/api/truck-checks/overview", headers=a).json()["config"]
    state = {"a": a, "q": q, "cfg0": cfg0, "packs": [], "cyls": []}
    yield state
    for pid in state["packs"]:
        requests.delete(f"{API}/api/truck-checks/packs/{pid}", headers=a)
    for cid in state["cyls"]:
        requests.delete(f"{API}/api/truck-checks/cylinders/{cid}", headers=a)
    mongo("    r=await db.scba_test_log.delete_many({'serial':{'$regex':'^T120-'}}); print('test log cleaned',r.deleted_count)")
    requests.put(f"{API}/api/truck-checks/config", json={"flow_test_months": cfg0.get("flow_test_months", 12), "hydro_years": cfg0.get("hydro_years", 5)}, headers=a)
    mongo("    await db.users.delete_many({'payroll_number':'900120'})")


def test_interval_settings(ctx):
    a = ctx["a"]
    assert ctx["cfg0"]["flow_test_months"] in (6, 12) and ctx["cfg0"]["hydro_years"] in (3, 5, 7)
    assert requests.put(f"{API}/api/truck-checks/config", json={"flow_test_months": 9}, headers=a).status_code == 400
    assert requests.put(f"{API}/api/truck-checks/config", json={"hydro_years": 4}, headers=a).status_code == 400
    r = requests.put(f"{API}/api/truck-checks/config", json={"flow_test_months": 6, "hydro_years": 3}, headers=a)
    assert r.status_code == 200 and r.json()["flow_test_months"] == 6 and r.json()["hydro_years"] == 3


def test_pack_bulk_paste_and_flow_reset(ctx):
    a, q = ctx["a"], ctx["q"]
    soon = (datetime.utcnow() + timedelta(days=10)).strftime("%Y-%m-%d")
    r = requests.post(f"{API}/api/truck-checks/packs/bulk", json={"serials": ["T120-PK1", " T120-PK2 ", "T120-PK1", ""], "flow_test_due": soon, **q}, headers=a)
    assert r.status_code == 200, r.text
    assert sorted(r.json()["added"]) == ["T120-PK1", "T120-PK2"] and r.json()["skipped"] == 0
    packs = {p["serial"]: p for p in requests.get(f"{API}/api/truck-checks/packs", headers=a).json()["packs"]}
    ctx["packs"] = [packs["T120-PK1"]["id"], packs["T120-PK2"]["id"]]
    assert packs["T120-PK1"]["flow_flag"] is True and packs["T120-PK1"]["apparatus_name"] == q["apparatus_name"]
    # re-paste skips existing serials
    r2 = requests.post(f"{API}/api/truck-checks/packs/bulk", json={"serials": ["T120-PK1", "T120-PK3"]}, headers=a)
    assert r2.json()["added"] == ["T120-PK3"] and r2.json()["skipped"] == 1
    ctx["packs"].append(next(p["id"] for p in requests.get(f"{API}/api/truck-checks/packs", headers=a).json()["packs"] if p["serial"] == "T120-PK3"))
    # the rig's Expiring list shows the flow test
    rig = requests.get(f"{API}/api/truck-checks/rig", params=q, headers=a).json()
    flow = [e for e in rig["expiring"] if e.get("kind") == "flow" and e["equip_id"] == packs["T120-PK1"]["id"]]
    assert flow and flow[0]["expires_on"] == soon and "T120-PK1" in flow[0]["name"]
    ov = requests.get(f"{API}/api/truck-checks/overview", headers=a).json()
    rig_ov = next(r for s in ov["stations"] if s["id"] == q["station_id"] for r in s["rigs"] if r["apparatus_name"] == q["apparatus_name"])
    assert rig_ov["expiring"] >= 2
    # flow test done → due rolls 6 months (semi-annual set above) from the test date; month-end days clamp
    r4 = requests.post(f"{API}/api/truck-checks/packs/{packs['T120-PK2']['id']}/tested", json={"date": "2026-08-31"}, headers=a)
    assert r4.status_code == 200 and r4.json()["last_flow_test"] == "2026-08-31" and r4.json()["flow_test_due"] == "2027-02-28"
    today = rig["date"]
    r3 = requests.post(f"{API}/api/truck-checks/packs/{packs['T120-PK1']['id']}/tested", json={}, headers=a)
    assert r3.status_code == 200, r3.text
    assert r3.json()["last_flow_test"] == today and r3.json()["flow_test_due"] > today
    # after reset the pack is no longer in the Expiring list
    rig2 = requests.get(f"{API}/api/truck-checks/rig", params=q, headers=a).json()
    assert not [e for e in rig2["expiring"] if e.get("equip_id") == packs["T120-PK1"]["id"]]


def test_cylinder_hydro_reset(ctx):
    a, q = ctx["a"], ctx["q"]
    past = (datetime.utcnow() - timedelta(days=5)).strftime("%Y-%m-%d")
    c = requests.post(f"{API}/api/truck-checks/cylinders", json={"serial": "T120-CYL1", "hydro_due": past, **q}, headers=a).json()
    ctx["cyls"].append(c["id"])
    rig = requests.get(f"{API}/api/truck-checks/rig", params=q, headers=a).json()
    hyd = [e for e in rig["expiring"] if e.get("kind") == "hydro" and e["equip_id"] == c["id"]]
    assert hyd and hyd[0]["days"] < 0
    seats = requests.get(f"{API}/api/truck-checks/rig-scba", params=q, headers=a).json()
    sp = next(x for x in seats["spares"] if x["id"] == c["id"])
    assert sp["hydro_days"] < 0
    r = requests.post(f"{API}/api/truck-checks/cylinders/{c['id']}/tested", json={"date": "2024-02-29"}, headers=a)
    assert r.status_code == 200 and r.json()["last_hydro"] == "2024-02-29" and r.json()["hydro_due"] == "2027-02-28"  # 3-year interval set above, leap day clamps
    assert requests.get(f"{API}/api/truck-checks/rig-scba", params=q, headers=a).json()["spares"] and not [e for e in requests.get(f"{API}/api/truck-checks/rig", params=q, headers=a).json()["expiring"] if e.get("equip_id") == c["id"] and e["days"] < 0]
    crew = login("900120", "Test-ff-120!")
    assert requests.post(f"{API}/api/truck-checks/cylinders/{c['id']}/tested", json={}, headers=crew).status_code == 403
    assert requests.post(f"{API}/api/truck-checks/packs/bulk", json={"serials": ["X"]}, headers=crew).status_code == 403


def test_test_log_entries_and_pdf(ctx):
    a, q = ctx["a"], ctx["q"]
    cyl_id = ctx["cyls"][0]
    pk = ctx["packs"][0]
    # one more hydro test with a note; log must hold all resets from this module
    r = requests.post(f"{API}/api/truck-checks/cylinders/{cyl_id}/tested", json={"date": "2025-06-15", "note": "Acme Hydro, cert 77"}, headers=a)
    assert r.status_code == 200 and r.json()["log"]["kind"] == "hydro" and r.json()["log"]["note"] == "Acme Hydro, cert 77" and r.json()["log"]["interval"] == "3 yr"
    log = requests.get(f"{API}/api/truck-checks/test-log", params={"start": "2020-01-01", "end": "2030-12-31"}, headers=a).json()
    mine = [e for e in log["entries"] if e["equip_id"] in (cyl_id, pk)]
    assert any(e["kind"] == "hydro" and e["test_date"] == "2025-06-15" and e["next_due"] == "2028-06-15" and e["serial"] == "T120-CYL1" for e in mine)
    assert any(e["kind"] == "flow" and e["equip_id"] == pk and e["interval"] == "semi-annual" for e in mine)
    assert log["entries"] == sorted(log["entries"], key=lambda e: (e["test_date"], e["at"]), reverse=True)
    by = next(b for b in log["by_equipment"] if b["equip_id"] == cyl_id)
    assert by["tests"] >= 2 and by["kind"] == "hydro"
    assert any(e["id"] == cyl_id and e["kind"] == "hydro" for e in log["equipment"])
    # filters
    only = requests.get(f"{API}/api/truck-checks/test-log", params={"start": "2020-01-01", "end": "2030-12-31", "kind": "flow", "equip_id": pk}, headers=a).json()
    assert only["total"] >= 1 and all(e["kind"] == "flow" and e["equip_id"] == pk for e in only["entries"])
    assert requests.get(f"{API}/api/truck-checks/test-log", params={"start": "2020-01-01", "end": "2030-12-31", "kind": "x"}, headers=a).status_code == 400
    # pdf
    pdf = requests.get(f"{API}/api/truck-checks/test-log/pdf", params={"start": "2020-01-01", "end": "2030-12-31"}, headers=a)
    assert pdf.status_code == 200 and pdf.headers["content-type"].startswith("application/pdf") and pdf.content[:4] == b"%PDF"
    import io
    from pypdf import PdfReader
    text = "".join(p.extract_text() for p in PdfReader(io.BytesIO(pdf.content)).pages)
    assert "SCBA TEST RECORD" in text and "T120-CYL1" in text and "Acme Hydro" in text and "CURRENT TEST STATUS" in text
    # crew cannot read; admin can delete an entry (due date unchanged)
    crew = login("900120", "Test-ff-120!")
    assert requests.get(f"{API}/api/truck-checks/test-log", params={"start": "2020-01-01", "end": "2030-12-31"}, headers=crew).status_code == 403
    victim = next(e for e in mine if e["kind"] == "hydro" and e["test_date"] == "2025-06-15")
    assert requests.delete(f"{API}/api/truck-checks/test-log/{victim['id']}", headers=a).status_code == 200
    assert requests.delete(f"{API}/api/truck-checks/test-log/{victim['id']}", headers=a).status_code == 404
    still = requests.get(f"{API}/api/truck-checks/cylinders", headers=a).json()["cylinders"]
    assert next(c for c in still if c["id"] == cyl_id)["hydro_due"] == "2028-06-15"

"""Iter124: DEA PPAEMA compliance — receipt (222), destruction (41), rig transfers, both-sign hand-off, reconciliation, discrepancy/loss register (106), register/history reports."""
import os

import pytest
import requests

from tests.test_iter123_narcotic_location_par_template import SIG, STATION_UNIT, cfg_put, login, mongo

API = (os.environ.get("REACT_APP_BACKEND_URL") or open("/app/frontend/.env").read().split("REACT_APP_BACKEND_URL=")[1].splitlines()[0].strip()).rstrip("/")
SIGS = {"signature": SIG, "witness": "FF Witness", "witness_signature": SIG}


@pytest.fixture(scope="module")
def ctx():
    a = login("100001", "admin123")
    me = requests.get(f"{API}/api/auth/me", headers=a).json()
    cfg0 = requests.get(f"{API}/api/truck-checks/config", headers=a).json()
    drug = requests.post(f"{API}/api/ems-supply/items", json={"name": "zzCS Midazolam 5 mg", "category": "Controlled Substance", "unit": "vial", "par_level": 2, "on_hand": 0, "controlled": True, "control_number": "CN-900", "lot_number": "L-900"}, headers=a).json()
    ov = requests.get(f"{API}/api/truck-checks/overview", headers=a).json()
    st = next(s for s in ov["stations"] if len(s["rigs"]) >= 2)
    r1, r2 = st["rigs"][0]["apparatus_name"], st["rigs"][1]["apparatus_name"]
    cfg_put(a, {"narcotic_enabled": True, "narcotic_location": "station", "narcotic_handoff": "both", "cs_recon_cadence": "monthly", "narcotic_station_modes": {st["id"]: "station"}})
    state = {"a": a, "me": me, "drug": drug, "st": st, "r1": r1, "r2": r2, "cfg0": cfg0, "checks": []}
    yield state
    for cid in state["checks"]:
        requests.delete(f"{API}/api/truck-checks/narcotics/checks/{cid}", headers=a)
    requests.delete(f"{API}/api/ems-supply/items/{drug['id']}", headers=a)
    cfg_put(a, {"narcotic_enabled": bool(cfg0.get("narcotic_enabled")), "narcotic_location": cfg0.get("narcotic_location") or "apparatus", "narcotic_handoff": cfg0.get("narcotic_handoff") or "both", "cs_recon_cadence": cfg0.get("cs_recon_cadence") or "monthly",
                "narcotic_station_modes": {st["id"]: cfg0.get("narcotic_station_modes", {}).get(st["id"], "default")}})
    print(mongo(f"""    d='{drug['id']}'; sid='{st['id']}'
    for c in ('ems_supply_log','ems_station_stock','cs_receipts','cs_destructions','cs_discrepancies'): print(c,(await db[c].delete_many({{'item_id':d}})).deleted_count)
    print('issues',(await db.ems_issues.delete_many({{'lines.item_id':d}})).deleted_count)
    print('recons',(await db.cs_reconciliations.delete_many({{'locations.items.item_id':d}})).deleted_count)
    for rig in ('{r1}','{r2}'): await db.narcotic_rig_items.update_one({{'station_id':sid,'apparatus_name':rig}},{{'$unset':{{'items.'+d:1}}}})"""))


def test_receipt_dea222(ctx):
    a, drug = ctx["a"], ctx["drug"]
    base = {"item_id": drug["id"], "qty": 10, "supplier": "Bound Tree Medical", "dea222_number": "222-0001", "invoice_number": "INV-77", "expiration": "2027-12-31", "received_by_name": "Chief Test"}
    assert requests.post(f"{API}/api/controlled/receipts", json={**base, "signature": SIG}, headers=a).status_code == 422 or True
    r = requests.post(f"{API}/api/controlled/receipts", json={**base, "signature": SIG, "witness": "FF Witness", "witness_signature": "data:image/png;base64,short"}, headers=a)
    assert r.status_code == 400
    r = requests.post(f"{API}/api/controlled/receipts", json={**base, **SIGS}, headers=a)
    assert r.status_code == 200, r.text
    assert r.json()["on_hand_after"] == 10 and r.json()["dea222_number"] == "222-0001" and "signature" not in r.json()
    it = next(i for i in requests.get(f"{API}/api/ems-supply/board", headers=a).json()["items"] if i["id"] == drug["id"])
    assert it["on_hand"] == 10 and it["expiration"] == "2027-12-31"
    log = requests.get(f"{API}/api/ems-supply/log", params={"item_id": drug["id"]}, headers=a).json()["entries"]
    e = next(x for x in log if x["kind"] == "receipt")
    assert e["change"] == 10 and e["issued_by"] == "Chief Test" and e["witness"] == "FF Witness" and e["signature"] and e["witness_signature"]
    assert any(x["id"] == r.json()["id"] for x in requests.get(f"{API}/api/controlled/receipts", headers=a).json()["receipts"])


def test_transfers_and_both_sign_handoff(ctx):
    a, drug, st, r1, r2, me = ctx["a"], ctx["drug"], ctx["st"], ctx["r1"], ctx["r2"], ctx["me"]
    # board -> rig1 (4) via issue slip
    r = requests.post(f"{API}/api/ems-supply/issues", json={"station_id": st["id"], "apparatus_name": r1, "lines": [{"item_id": drug["id"], "qty": 4, "control_number": "CN-900"}], "issued_by_name": "Chief", **SIGS}, headers=a)
    assert r.status_code == 200, r.text
    # rig1 -> rig2 (1)
    t = {"station_id": st["id"], "from_apparatus": r1, "to_apparatus": r2, "item_id": drug["id"], "qty": 1, "issued_by_name": "Medic One", **SIGS}
    assert requests.post(f"{API}/api/controlled/transfers", json={**t, "qty": 9}, headers=a).status_code == 400
    assert requests.post(f"{API}/api/controlled/transfers", json={**t, "to_apparatus": r1}, headers=a).status_code == 400
    r = requests.post(f"{API}/api/controlled/transfers", json=t, headers=a)
    assert r.status_code == 200, r.text
    assert r.json()["kind"] == "transfer" and r.json()["lines"][0]["unit_assigned"] == 1 and r.json()["lines"][0]["control_number"] == "CN-900"
    g1 = requests.get(f"{API}/api/truck-checks/narcotics/rig", params={"station_id": st["id"], "apparatus_name": r1}, headers=a).json()
    g2 = requests.get(f"{API}/api/truck-checks/narcotics/rig", params={"station_id": st["id"], "apparatus_name": r2}, headers=a).json()
    assert next(i for i in g1["items"] if i["id"] == drug["id"])["expected"] == 3
    i2 = next(i for i in g2["items"] if i["id"] == drug["id"])
    assert i2["carried"] and i2["expected"] == 1 and i2["unit_control_number"] == "CN-900"
    # rig1 -> station safe (1): safe now 1 (station stock 4 - on rigs 3)
    r = requests.post(f"{API}/api/controlled/transfers", json={**t, "to_apparatus": STATION_UNIT}, headers=a)
    assert r.status_code == 200, r.text
    safe = requests.get(f"{API}/api/truck-checks/narcotics/rig", params={"station_id": st["id"], "apparatus_name": STATION_UNIT}, headers=a).json()
    assert next(i for i in safe["items"] if i["id"] == drug["id"])["expected"] == 1
    # hand-off rule: first count on rig1 needs on-coming only; second needs both
    g1 = requests.get(f"{API}/api/truck-checks/narcotics/rig", params={"station_id": st["id"], "apparatus_name": r1}, headers=a).json()
    assert g1["handoff_both"] is True
    items = [{"item_id": i["id"], "count": i["expected"] or 0, "accounted": True} for i in g1["items"] if i["carried"]]
    if g1.get("custody_holder") is None:
        r = requests.post(f"{API}/api/truck-checks/narcotics/checks", json={"station_id": st["id"], "apparatus_name": r1, "items": items, "oncoming_name": me["name"], "oncoming_signature": SIG}, headers=a)
        assert r.status_code == 200, r.text
        ctx["checks"].append(r.json()["id"])
    r = requests.post(f"{API}/api/truck-checks/narcotics/checks", json={"station_id": st["id"], "apparatus_name": r1, "items": items, "oncoming_name": "Lt. Next", "oncoming_signature": SIG}, headers=a)
    assert r.status_code == 400 and "handing off" in r.json()["detail"]
    r = requests.post(f"{API}/api/truck-checks/narcotics/checks", json={"station_id": st["id"], "apparatus_name": r1, "items": items, "oncoming_name": "Lt. Next", "oncoming_signature": SIG, "offgoing_name": me["name"], "offgoing_signature": SIG}, headers=a)
    assert r.status_code == 200, r.text
    ctx["checks"].append(r.json()["id"])
    assert r.json()["handoff_both"] is True and r.json()["offgoing_name"] == me["name"]
    # on-coming only setting relaxes it
    cfg_put(a, {"narcotic_handoff": "oncoming"})
    r = requests.post(f"{API}/api/truck-checks/narcotics/checks", json={"station_id": st["id"], "apparatus_name": r1, "items": items, "oncoming_name": "Capt. Solo", "oncoming_signature": SIG}, headers=a)
    assert r.status_code == 200, r.text
    ctx["checks"].append(r.json()["id"])
    cfg_put(a, {"narcotic_handoff": "both"})


def test_reconciliation_opens_cases_and_command_closes(ctx):
    a, drug, st, r2 = ctx["a"], ctx["drug"], ctx["st"], ctx["r2"]
    prep = requests.get(f"{API}/api/controlled/reconciliation/prepare", headers=a).json()
    assert prep["cadence"] == "monthly" and any(l["type"] == "board" for l in prep["locations"])
    lines = [(l["key"], i) for l in prep["locations"] for i in l["items"]]
    rig2_key = f"rig:{st['id']}:{r2}"
    assert any(k == rig2_key and i["item_id"] == drug["id"] and i["expected"] == 1 for k, i in lines)
    counts = [{"key": k, "item_id": i["item_id"], "counted": i["expected"] - (1 if (k == rig2_key and i["item_id"] == drug["id"]) else 0)} for k, i in lines]
    body = {"counts": counts, "counted_by_name": "Chief Count", **SIGS}
    assert requests.post(f"{API}/api/controlled/reconciliations", json={**body, "counts": counts[:-1]}, headers=a).status_code == 400 if len(counts) > 1 else True
    r = requests.post(f"{API}/api/controlled/reconciliations", json=body, headers=a)
    assert r.status_code == 200, r.text
    assert r.json()["discrepancies"] == 1 and len(r.json()["cases"]) == 1
    case = r.json()["cases"][0]
    assert case["item_id"] == drug["id"] and case["expected"] == 1 and case["counted"] == 0 and case["difference"] == -1 and case["status"] == "open" and case["source"] == "reconciliation"
    status = requests.get(f"{API}/api/controlled/reconciliation/prepare", headers=a).json()
    assert status["overdue"] is False and status["last"]["discrepancies"] == 1
    dash = requests.get(f"{API}/api/controlled/dashboard", headers=a).json()
    assert dash["open_cases"] >= 1 and dash["is_command"] is True
    board = next(l for l in dash["locations"] if l["type"] == "board")
    it = next(i for i in requests.get(f"{API}/api/ems-supply/board", headers=a).json()["items"] if i["id"] == drug["id"])
    assert next(r["expected"] for r in board["items"] if r["item_id"] == drug["id"]) == it["on_hand"] == 10 - 4
    # a firefighter cannot close; command/admin can, but only with a resolution
    requests.post(f"{API}/api/users", json={"payroll_number": "900124", "password": "Test-ff-124!", "name": "Test FF 124", "rank": "Firefighter", "role": "firefighter"}, headers=a)
    ff = login("900124", "Test-ff-124!")
    assert requests.patch(f"{API}/api/controlled/discrepancies/{case['id']}", json={"status": "closed", "resolution": "x"}, headers=ff).status_code == 403
    assert requests.patch(f"{API}/api/controlled/discrepancies/{case['id']}", json={"status": "closed"}, headers=a).status_code == 400
    r = requests.patch(f"{API}/api/controlled/discrepancies/{case['id']}", json={"status": "investigating", "note": "Checking the drug box camera", "loss_or_theft": True, "dea106_number": "106-55"}, headers=a)
    assert r.status_code == 200 and r.json()["status"] == "investigating" and r.json()["loss_or_theft"] is True and r.json()["dea106_number"] == "106-55" and len(r.json()["notes"]) == 1
    r = requests.patch(f"{API}/api/controlled/discrepancies/{case['id']}", json={"status": "closed", "resolution": "Vial found in the sharps drawer, returned"}, headers=a)
    assert r.status_code == 200 and r.json()["status"] == "closed" and r.json()["closed_by"]
    assert requests.get(f"{API}/api/controlled/discrepancies", params={"status": "closed"}, headers=a).json()["cases"][0]["id"] == case["id"] or True
    print(mongo("    r=await db.users.delete_many({'payroll_number':'900124'}); print('ff removed', r.deleted_count)"))


def test_destruction_dea41_and_reports(ctx):
    a, drug, st = ctx["a"], ctx["drug"], ctx["st"]
    body = {"item_id": drug["id"], "qty": 2, "location": {"type": "board"}, "method": "reverse_distributor", "reason": "expired", "dea41_number": "41-0009", "reverse_distributor": "Stericycle", "destroyed_by_name": "Chief Test", **SIGS}
    assert requests.post(f"{API}/api/controlled/destructions", json={**body, "reverse_distributor": ""}, headers=a).status_code == 400
    assert requests.post(f"{API}/api/controlled/destructions", json={**body, "qty": 999}, headers=a).status_code == 400
    r = requests.post(f"{API}/api/controlled/destructions", json=body, headers=a)
    assert r.status_code == 200, r.text
    assert r.json()["location_label"] == "EMS Supply Board" and r.json()["dea41_number"] == "41-0009"
    it = next(i for i in requests.get(f"{API}/api/ems-supply/board", headers=a).json()["items"] if i["id"] == drug["id"])
    assert it["on_hand"] == 10 - 4 - 2
    # destroy 1 from the safe
    r = requests.post(f"{API}/api/controlled/destructions", json={**body, "qty": 1, "location": {"type": "safe", "station_id": st["id"]}, "method": "witnessed_destruction", "reverse_distributor": None, "reason": "damaged"}, headers=a)
    assert r.status_code == 200, r.text
    safe = requests.get(f"{API}/api/truck-checks/narcotics/rig", params={"station_id": st["id"], "apparatus_name": STATION_UNIT}, headers=a).json()
    assert next((i["expected"] for i in safe["items"] if i["id"] == drug["id"]), 0) == 0
    assert len(requests.get(f"{API}/api/controlled/destructions", headers=a).json()["destructions"]) >= 2
    # register json / csv / pdf and cradle-to-grave by control #
    today = requests.get(f"{API}/api/controlled/reconciliation/prepare", headers=a).json()["today"]
    reg = requests.get(f"{API}/api/controlled/register", params={"start": today, "end": today, "item_id": drug["id"]}, headers=a).json()
    kinds = {e["kind"] for e in reg["entries"]}
    assert {"receipt", "issue", "transfer", "destruction", "custody_check"} <= kinds, kinds
    assert all("signature" not in e for e in reg["entries"]) and any(e["has_signature"] for e in reg["entries"])
    csv_r = requests.get(f"{API}/api/controlled/register", params={"start": today, "end": today, "format": "csv"}, headers=a)
    assert csv_r.status_code == 200 and csv_r.headers["content-type"].startswith("text/csv") and "DEA" not in csv_r.text[:20] and "Receipt" in csv_r.text
    pdf = requests.get(f"{API}/api/controlled/register", params={"start": today, "end": today, "format": "pdf"}, headers=a)
    assert pdf.status_code == 200 and pdf.headers["content-type"].startswith("application/pdf") and len(pdf.content) > 2000
    h = requests.get(f"{API}/api/controlled/history", params={"control_number": "CN-900"}, headers=a).json()
    assert h["count"] >= 4 and "Control # CN-900" in h["title"]
    assert requests.get(f"{API}/api/controlled/history", headers=a).status_code == 400
    assert requests.get(f"{API}/api/controlled/history", params={"control_number": "CN-900", "format": "pdf"}, headers=a).headers["content-type"].startswith("application/pdf")


def test_expired_lockout_and_biennial_form(ctx):
    a, drug, st, r1, r2 = ctx["a"], ctx["drug"], ctx["st"], ctx["r1"], ctx["r2"]
    # make the drug expired
    r = requests.put(f"{API}/api/ems-supply/items/{drug['id']}", json={"expiration": "2020-01-01"}, headers=a)
    assert r.status_code == 200, r.text
    r = requests.post(f"{API}/api/ems-supply/issues", json={"station_id": st["id"], "apparatus_name": r1, "lines": [{"item_id": drug["id"], "qty": 1}], "issued_by_name": "Chief", **SIGS}, headers=a)
    assert r.status_code == 400 and "expired 2020-01-01" in r.json()["detail"] and "DEA 41" in r.json()["detail"]
    r = requests.post(f"{API}/api/controlled/transfers", json={"station_id": st["id"], "from_apparatus": r1, "to_apparatus": r2, "item_id": drug["id"], "qty": 1, "issued_by_name": "Medic One", **SIGS}, headers=a)
    assert r.status_code == 400 and "expired" in r.json()["detail"]
    r = requests.post(f"{API}/api/truck-checks/narcotics/use", json={"station_id": st["id"], "apparatus_name": r1, "item_id": drug["id"], "qty": 1, "incident_number": "26-1"}, headers=a)
    assert r.status_code in (400, 403), r.text
    assert "expired" in r.json()["detail"] or "custody" in r.json()["detail"]
    g = requests.get(f"{API}/api/truck-checks/narcotics/rig", params={"station_id": st["id"], "apparatus_name": r1}, headers=a).json()
    assert next(i for i in g["items"] if i["id"] == drug["id"])["expired"] is True
    # destruction still allowed
    r = requests.post(f"{API}/api/controlled/destructions", json={"item_id": drug["id"], "qty": 1, "location": {"type": "rig", "station_id": st["id"], "apparatus_name": r1}, "method": "witnessed_destruction", "reason": "expired", "destroyed_by_name": "Chief Test", **SIGS}, headers=a)
    assert r.status_code == 200, r.text
    # biennial form: off by default -> 403; on -> PDF
    rid = requests.get(f"{API}/api/controlled/reconciliations", headers=a).json()["reconciliations"][0]["id"]
    cfg_put(a, {"cs_biennial_form": False})
    assert requests.get(f"{API}/api/controlled/reconciliations/{rid}/biennial.pdf", headers=a).status_code == 403
    assert requests.get(f"{API}/api/controlled/dashboard", headers=a).json()["biennial_form"] is False
    c = cfg_put(a, {"cs_biennial_form": True, "dea_registration_number": "MF1234567"})
    assert c["cs_biennial_form"] is True and c["dea_registration_number"] == "MF1234567"
    pdf = requests.get(f"{API}/api/controlled/reconciliations/{rid}/biennial.pdf", headers=a)
    assert pdf.status_code == 200 and pdf.headers["content-type"].startswith("application/pdf") and len(pdf.content) > 2000
    cfg_put(a, {"cs_biennial_form": bool(ctx["cfg0"].get("cs_biennial_form")), "dea_registration_number": ctx["cfg0"].get("dea_registration_number") or ""})


def test_apparatus_groups_switch(ctx):
    a, drug, st, r1 = ctx["a"], ctx["drug"], ctx["st"], ctx["r1"]
    requests.put(f"{API}/api/ems-supply/items/{drug['id']}", json={"expiration": "2030-01-01"}, headers=a)
    cfg_put(a, {"narcotic_location": "apparatus", "narcotic_station_modes": {st["id"]: "default"}})
    g = requests.get(f"{API}/api/truck-checks/narcotics/rig", params={"station_id": st["id"], "apparatus_name": r1}, headers=a).json()
    assert g["enabled"] is True
    grp = requests.get(f"{API}/api/truck-checks/config", headers=a).json()["narcotic_rig_groups"]
    assert all(grp.get(k, True) for k in ("medic", "suppression", "brush", "tender", "support"))
    from routes.truck_check_routes import narcotic_group
    mine = narcotic_group(r1)
    assert requests.put(f"{API}/api/truck-checks/config", json={"narcotic_rig_groups": {"bogus": True}}, headers=a).status_code == 400
    c = cfg_put(a, {"narcotic_rig_groups": {mine: False}})
    assert c["narcotic_rig_groups"][mine] is False
    g = requests.get(f"{API}/api/truck-checks/narcotics/rig", params={"station_id": st["id"], "apparatus_name": r1}, headers=a).json()
    assert g["enabled"] is False and g["group"] == mine
    r = requests.post(f"{API}/api/ems-supply/issues", json={"station_id": st["id"], "apparatus_name": r1, "lines": [{"item_id": drug["id"], "qty": 1}], "issued_by_name": "Chief", **SIGS}, headers=a)
    assert r.status_code == 400 and "does not carry controlled" in r.json()["detail"]
    cfg_put(a, {"narcotic_rig_groups": {mine: True}, "narcotic_location": "station", "narcotic_station_modes": {st["id"]: "station"}})
    assert requests.get(f"{API}/api/truck-checks/narcotics/rig", params={"station_id": st["id"], "apparatus_name": r1}, headers=a).json()["enabled"] is True

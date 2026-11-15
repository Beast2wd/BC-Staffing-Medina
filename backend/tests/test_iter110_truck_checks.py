"""Iter110: Truck Checks — config, seed, rig setup CRUD, check submission (quantity/expiration/SCBA logic), failures → Officer Log, due states, feature switches."""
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
    admin = login("100001", "admin123")
    tid = requests.get(f"{API}/api/tenants/me", headers=admin).json()["id"]
    ov = requests.get(f"{API}/api/truck-checks/overview", headers=admin).json()
    st = next(s for s in ov["stations"] if s["rigs"])
    name = "TEST Rig 999"
    # temp rig = temp compartment on an existing station with a name no real rig has
    rig = {"station_id": st["id"], "apparatus_name": name}
    c = requests.post(f"{API}/api/truck-checks/rig/compartments", params=rig, json={"name": "Test compartment", "cadence": "shift"}, headers=admin).json()
    yield {"admin": admin, "tid": tid, "rig": rig, "cid": c["id"], "log_ids": []}
    requests.delete(f"{API}/api/truck-checks/compartments/{c['id']}", headers=admin)
    for lid in ctx_log_ids:
        requests.delete(f"{API}/api/station-log/entries/{lid}", headers=admin)
    requests.put(f"{API}/api/truck-checks/config", json={"who": "anyone", "shift_cadence": "tour"}, headers=admin)
    requests.put(f"{API}/api/tenants/{tid}/features", json={"features": {"truck_checks": True, "truck_checks_templates": True}}, headers=admin)


ctx_log_ids = []


def item(ctx, **body):
    r = requests.post(f"{API}/api/truck-checks/compartments/{ctx['cid']}/items", json=body, headers=ctx["admin"])
    assert r.status_code == 200, r.text
    return r.json()


def test_config_roundtrip(ctx):
    r = requests.put(f"{API}/api/truck-checks/config", json={"who": "assigned", "shift_cadence": "daily", "scba_psi_min": 4200}, headers=ctx["admin"])
    assert r.status_code == 200 and r.json()["who"] == "assigned" and r.json()["shift_cadence"] == "daily" and r.json()["scba_psi_min"] == 4200
    assert requests.put(f"{API}/api/truck-checks/config", json={"who": "everyone"}, headers=ctx["admin"]).status_code == 400
    requests.put(f"{API}/api/truck-checks/config", json={"who": "anyone", "shift_cadence": "tour", "scba_psi_min": 4000}, headers=ctx["admin"])


def test_setup_and_check_logic(ctx):
    a = ctx["admin"]
    chk = item(ctx, name="Scene light", kind="check")
    qty = item(ctx, name="Epi 1mg", kind="quantity", quantity=4, min_quantity=2, unit="ea")
    exp = item(ctx, name="Nitro spray", kind="expiration", expires_on="2030-01-01")
    scba = item(ctx, name="SCBA Pack 1 + cylinder", kind="scba", asset_number="P-101", cylinder_asset="C-101")
    assert requests.post(f"{API}/api/truck-checks/compartments/{ctx['cid']}/items", json={"name": "x", "kind": "weird"}, headers=a).status_code == 400
    rig = requests.get(f"{API}/api/truck-checks/rig", params=ctx["rig"], headers=a).json()
    assert len(rig["compartments"][0]["items"]) == 4 and rig["can_check"] and rig["is_admin"]
    # fail without note rejected
    r = requests.post(f"{API}/api/truck-checks/rig/checks", params=ctx["rig"], json={"cadence": "shift", "results": {chk["id"]: {"status": "fail"}}}, headers=a)
    assert r.status_code == 400
    r = requests.post(f"{API}/api/truck-checks/rig/checks", params=ctx["rig"], json={"cadence": "shift", "date": "2025-06-02", "results": {
        chk["id"]: {"status": "fail", "note": "TEST iter110 lens cracked"},
        qty["id"]: {"value": 1},                                   # below minimum → auto fail + note
        exp["id"]: {"status": "pass", "expires_on": "2025-06-20"},   # 18 days → warning, pass
        scba["id"]: {"psi_band": "<4000"},                            # → fail
    }}, headers=a)
    assert r.status_code == 200, r.text
    d = r.json()
    ctx_log_ids.extend(d["log_entry_ids"])
    assert d["fail_count"] == 3 and d["pass_count"] == 1 and len(d["log_entry_ids"]) == 3
    assert "Short: 1" in d["results"][qty["id"]]["note"] and "Expires in 18" in d["results"][exp["id"]]["warning"] and "below department minimum" in d["results"][scba["id"]]["note"]
    # inventory updated + officer log items created (equipment category) and visible as rig alerts
    rig = requests.get(f"{API}/api/truck-checks/rig", params=ctx["rig"], headers=a).json()
    assert next(i for i in rig["compartments"][0]["items"] if i["id"] == qty["id"])["quantity"] == 1
    assert len(rig["open_alerts"]) == 3 and all(x["source"]["type"] == "truck_check" for x in rig["open_alerts"])
    log = requests.get(f"{API}/api/station-log/entries", params={"station_id": ctx["rig"]["station_id"], "date": "2025-06-02"}, headers=a).json()
    mine = [e for e in log["entries"] if e["id"] in d["log_entry_ids"]]
    assert len(mine) == 3 and all(e["category"] in ("equipment", "apparatus") and e["resolved"] is False for e in mine)
    # resolving in the officer log clears the rig alert
    requests.post(f"{API}/api/station-log/entries/{mine[0]['id']}/resolve", json={"resolved": True}, headers=a)
    rig = requests.get(f"{API}/api/truck-checks/rig", params=ctx["rig"], headers=a).json()
    assert len(rig["open_alerts"]) == 2
    # department minimums: 4200-4000 band fails when scba_psi_min is 4300; O2 psi reading fails below o2_psi_min; mileage lands in readings
    requests.put(f"{API}/api/truck-checks/config", json={"scba_psi_min": 4300, "o2_psi_min": 500}, headers=a)
    o2 = item(ctx, name="O2 main cylinder PSI", kind="number", unit="psi")
    mi = item(ctx, name="Mileage", kind="number", unit="miles")
    r = requests.post(f"{API}/api/truck-checks/rig/checks", params=ctx["rig"], json={"cadence": "asneeded", "date": "2025-06-03", "results": {scba["id"]: {"psi_band": "4200-4000"}, o2["id"]: {"value": 300}, mi["id"]: {"value": 61234}}}, headers=a)
    assert r.status_code == 200, r.text
    d2 = r.json(); ctx_log_ids.extend(d2["log_entry_ids"])
    assert d2["fail_count"] == 2 and "4300" in d2["results"][scba["id"]]["note"] and "below department minimum of 500" in d2["results"][o2["id"]]["note"] and d2["readings"] == {"mileage": 61234.0}
    requests.put(f"{API}/api/truck-checks/config", json={"scba_psi_min": 4000}, headers=a)
    # scba band validation
    r = requests.post(f"{API}/api/truck-checks/rig/checks", params=ctx["rig"], json={"cadence": "asneeded", "results": {scba["id"]: {"psi_band": "9000"}}}, headers=a)
    assert r.status_code == 400


def test_due_states_and_overview(ctx):
    a = ctx["admin"]
    ov = requests.get(f"{API}/api/truck-checks/overview", params={"date": "2025-06-02"}, headers=a).json()
    st = next(s for s in ov["stations"] if s["id"] == ctx["rig"]["station_id"])
    # our temp rig isn't in station.apparatus so it won't be listed; real rigs show due states with the right keys
    for r in st["rigs"]:
        assert set(r) >= {"apparatus_name", "type", "configured", "due", "alerts", "last_check"}
        for v in r["due"].values():
            assert v["state"] in ("due", "done", "asneeded")


def test_feature_switch_blocks_writes(ctx):
    a = ctx["admin"]
    requests.put(f"{API}/api/tenants/{ctx['tid']}/features", json={"features": {"truck_checks": False}}, headers=a)
    r = requests.post(f"{API}/api/truck-checks/rig/compartments", params=ctx["rig"], json={"name": "blocked", "cadence": "shift"}, headers=a)
    assert r.status_code == 403
    requests.put(f"{API}/api/tenants/{ctx['tid']}/features", json={"features": {"truck_checks": True, "truck_checks_templates": False}}, headers=a)
    assert requests.post(f"{API}/api/truck-checks/seed", headers=a).status_code == 403
    requests.put(f"{API}/api/tenants/{ctx['tid']}/features", json={"features": {"truck_checks_templates": True}}, headers=a)
    assert requests.get(f"{API}/api/truck-checks/overview").status_code in (401, 403)

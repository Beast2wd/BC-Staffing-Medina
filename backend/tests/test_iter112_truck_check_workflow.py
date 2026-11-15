"""Iter112: per-compartment saves + partial/done coverage, inspection templates (starter seed, steps eval), delete check, mark fixed, expiring items."""
import os
from datetime import datetime, timedelta, timezone

import pytest
import requests

API = (os.environ.get("REACT_APP_BACKEND_URL") or open("/app/frontend/.env").read().split("REACT_APP_BACKEND_URL=")[1].splitlines()[0].strip()).rstrip("/")
RIG_NAME = "TEST Iter112 Rig"


def login(payroll, pw):
    r = requests.post(f"{API}/api/auth/login", json={"payroll_number": payroll, "password": pw})
    r.raise_for_status()
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


@pytest.fixture(scope="module")
def ctx():
    a = login("100001", "admin123")
    ov = requests.get(f"{API}/api/truck-checks/overview", headers=a).json()
    st = next(s for s in ov["stations"] if s["rigs"])
    rig = {"station_id": st["id"], "apparatus_name": RIG_NAME}
    c1 = requests.post(f"{API}/api/truck-checks/rig/compartments", params=rig, json={"name": "Cab", "cadence": "shift"}, headers=a).json()
    c2 = requests.post(f"{API}/api/truck-checks/rig/compartments", params=rig, json={"name": "SCBA", "cadence": "shift"}, headers=a).json()
    today = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    mk = lambda cid, **b: requests.post(f"{API}/api/truck-checks/compartments/{cid}/items", json=b, headers=a).json()  # noqa: E731
    c = {"a": a, "rig": rig, "c1": c1, "c2": c2, "today": today,
         "light": mk(c1["id"], name="Scene light", kind="check"),
         "med": mk(c1["id"], name="Epi", kind="expiration", expires_on=(datetime.now(timezone.utc) + timedelta(days=10)).strftime("%Y-%m-%d")),
         "pack": mk(c2["id"], name="SCBA Pack 1 + cylinder", kind="scba"), "checks": []}
    yield c
    for cid in (c1["id"], c2["id"]):
        requests.delete(f"{API}/api/truck-checks/compartments/{cid}", headers=a)
    for ch in c["checks"]:
        requests.delete(f"{API}/api/truck-checks/rig/checks/{ch}", headers=a)


def submit(ctx, results, date=None):
    r = requests.post(f"{API}/api/truck-checks/rig/checks", params=ctx["rig"], json={"date": date or ctx["today"], "cadence": "shift", "results": results}, headers=ctx["a"])
    assert r.status_code == 200, r.text
    ctx["checks"].append(r.json()["id"])
    return r.json()


def rig(ctx):
    return requests.get(f"{API}/api/truck-checks/rig", params={**ctx["rig"], "date": ctx["today"]}, headers=ctx["a"]).json()


def my_rig(ctx):
    r = rig(ctx)
    return {"due": r["due"], "expiring": len(r["expiring"])}


def test_starter_inspections_seeded_and_defaults(ctx):
    d = requests.get(f"{API}/api/truck-checks/inspections", headers=ctx["a"]).json()
    names = {t["name"] for t in d["templates"]}
    assert any("Pack" in n for n in names) and any("Cylinder" in n for n in names)
    assert d["defaults"]["pack"] and d["defaults"]["cylinder"]
    r = rig(ctx)
    assert r["inspection_defaults"]["pack"] == d["defaults"]["pack"] and len(r["inspections"]) >= 2


def test_expiring_listed_in_rig_and_overview(ctx):
    r = rig(ctx)
    assert [e["item_id"] for e in r["expiring"]] == [ctx["med"]["id"]] and r["expiring"][0]["days"] == 10 and r["expiring"][0]["compartment"] == "Cab"
    assert my_rig(ctx)["expiring"] == 1


def test_partial_then_done_coverage(ctx):
    # The due overview must treat our rig as a 2-compartment shift check
    assert my_rig(ctx)["due"]["shift"]["state"] == "due"
    d1 = submit(ctx, {ctx["light"]["id"]: {"status": "pass"}})
    assert d1["compartment_ids"] == [ctx["c1"]["id"]]
    due = my_rig(ctx)["due"]["shift"]
    assert due["state"] == "partial" and due["done_count"] == 1 and due["total"] == 2
    prog = rig(ctx)["progress"]["shift"]
    assert ctx["c1"]["id"] in prog and ctx["c2"]["id"] not in prog and prog[ctx["c1"]["id"]]["check_id"] == d1["id"]
    # SCBA with steps: cylinder psi step < min fails with auto note, pack steps pass
    tm = requests.get(f"{API}/api/truck-checks/inspections", headers=ctx["a"]).json()
    pack = next(t for t in tm["templates"] if t["id"] == tm["defaults"]["pack"])
    cyl = next(t for t in tm["templates"] if t["id"] == tm["defaults"]["cylinder"])
    psi_step = next(s for s in cyl["steps"] if s["kind"] == "psi")
    date_step = next(s for s in cyl["steps"] if s["kind"] == "date")
    steps = {s["id"]: {"status": "pass"} for s in pack["steps"]}
    steps[psi_step["id"]] = {"psi_band": "<4000"}
    steps[date_step["id"]] = {"date": "2030-01-01"}
    # failed step without note → 400
    bad = dict(steps)
    bad[pack["steps"][0]["id"]] = {"status": "fail"}
    r = requests.post(f"{API}/api/truck-checks/rig/checks", params=ctx["rig"], json={"date": ctx["today"], "cadence": "shift", "results": {ctx["pack"]["id"]: {"steps": bad}}}, headers=ctx["a"])
    assert r.status_code == 400 and "failed step" in r.json()["detail"]
    d2 = submit(ctx, {ctx["pack"]["id"]: {"steps": steps}})
    res = d2["results"][ctx["pack"]["id"]]
    assert res["status"] == "fail" and "below department minimum" in res["note"] and res["psi_band"] == "<4000"
    assert res["steps"][psi_step["id"]]["status"] == "fail" and res["steps"][pack["steps"][0]["id"]]["status"] == "pass"
    assert d2["fail_count"] == 1 and len(d2["log_entry_ids"]) == 1
    assert my_rig(ctx)["due"]["shift"]["state"] == "done"
    det = requests.get(f"{API}/api/truck-checks/rig/checks/{d2['id']}", headers=ctx["a"]).json()
    item = det["groups"][0]["items"][0]
    assert len(item["steps"]) == len(steps) and det["can_delete"] is True
    ctx["d2"] = d2


def test_mark_fixed_closes_log_item(ctx):
    lid = ctx["d2"]["log_entry_ids"][0]
    r = requests.post(f"{API}/api/truck-checks/alerts/{lid}/fix", json={"note": "swapped cylinder"}, headers=ctx["a"])
    assert r.status_code == 200 and r.json()["resolved"] is True and "FIXED" in r.json()["text"] and "swapped cylinder" in r.json()["text"]
    assert rig(ctx)["open_alerts"] == []
    det = requests.get(f"{API}/api/truck-checks/rig/checks/{ctx['d2']['id']}", headers=ctx["a"]).json()
    assert det["log_entries"][0]["resolved"] is True
    assert requests.post(f"{API}/api/truck-checks/alerts/nope/fix", json={}, headers=ctx["a"]).status_code == 404


def test_delete_check_removes_log_items_and_makes_due_again(ctx):
    d3 = submit(ctx, {ctx["light"]["id"]: {"status": "fail", "note": "cracked"}})
    lid = d3["log_entry_ids"][0]
    r = requests.delete(f"{API}/api/truck-checks/rig/checks/{d3['id']}", headers=ctx["a"])
    assert r.status_code == 200 and r.json()["log_entries_removed"] == 1
    ctx["checks"].remove(d3["id"])
    assert requests.get(f"{API}/api/truck-checks/rig/checks/{d3['id']}", headers=ctx["a"]).status_code == 404
    assert requests.get(f"{API}/api/station-log/entries", params={"station_id": ctx["rig"]["station_id"], "date": ctx["today"]}, headers=ctx["a"]).json()["entries"] == [e for e in requests.get(f"{API}/api/station-log/entries", params={"station_id": ctx["rig"]["station_id"], "date": ctx["today"]}, headers=ctx["a"]).json()["entries"] if e["id"] != lid]
    # delete the whole set → due again
    for ch in list(ctx["checks"]):
        assert requests.delete(f"{API}/api/truck-checks/rig/checks/{ch}", headers=ctx["a"]).status_code == 200
        ctx["checks"].remove(ch)
    assert my_rig(ctx)["due"]["shift"]["state"] == "due"
    assert requests.delete(f"{API}/api/truck-checks/rig/checks/nope", headers=ctx["a"]).status_code == 404


def test_inspection_crud(ctx):
    a = ctx["a"]
    r = requests.post(f"{API}/api/truck-checks/inspections", json={"name": "TEST TIC", "applies_to": "any", "steps": [{"text": "Powers on", "kind": "check"}, {"text": "", "kind": "check"}, {"text": "Battery %", "kind": "number"}]}, headers=a)
    assert r.status_code == 200 and len(r.json()["steps"]) == 2
    tid = r.json()["id"]
    assert requests.post(f"{API}/api/truck-checks/inspections", json={"name": "x", "applies_to": "weird"}, headers=a).status_code == 400
    r = requests.put(f"{API}/api/truck-checks/inspections/{tid}", json={"name": "TEST TIC 2", "applies_to": "any", "steps": [{"text": "Powers on", "kind": "check", "requires_note": True}]}, headers=a)
    assert r.status_code == 200 and r.json()["steps"][0]["requires_note"] is True
    # attach to a check item and submit a step
    it = requests.put(f"{API}/api/truck-checks/items/{ctx['light']['id']}", json={"name": "Scene light", "kind": "check", "inspection_template_id": tid}, headers=a).json()
    assert it["inspection_template_id"] == tid
    sid = r.json()["steps"][0]["id"]
    d = submit(ctx, {ctx["light"]["id"]: {"steps": {sid: {"status": "pass", "note": "ok"}}}})
    assert d["results"][ctx["light"]["id"]]["status"] == "pass" and d["results"][ctx["light"]["id"]]["steps"][sid]["note"] == "ok"
    assert requests.delete(f"{API}/api/truck-checks/inspections/{tid}", headers=a).status_code == 200

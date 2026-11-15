"""Iter111: Truck Check history — result snapshots, history list/filters, detail grouping, single + range PDFs, retention setting + nightly purge cron."""
import os
from datetime import datetime, timedelta, timezone

import pytest
import requests

API = (os.environ.get("REACT_APP_BACKEND_URL") or open("/app/frontend/.env").read().split("REACT_APP_BACKEND_URL=")[1].splitlines()[0].strip()).rstrip("/")
SECRET = [l.split("=", 1)[1].strip().strip('"') for l in open("/app/backend/.env").read().splitlines() if l.startswith("WEBHOOK_CRON_SECRET=")][0]


def login(payroll, pw):
    r = requests.post(f"{API}/api/auth/login", json={"payroll_number": payroll, "password": pw})
    r.raise_for_status()
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


@pytest.fixture(scope="module")
def ctx():
    admin = login("100001", "admin123")
    ov = requests.get(f"{API}/api/truck-checks/overview", headers=admin).json()
    st = next(s for s in ov["stations"] if s["rigs"])
    rig = {"station_id": st["id"], "apparatus_name": "TEST Hist Rig 998"}
    comp = requests.post(f"{API}/api/truck-checks/rig/compartments", params=rig, json={"name": "Hist compartment", "cadence": "shift"}, headers=admin).json()
    chk = requests.post(f"{API}/api/truck-checks/compartments/{comp['id']}/items", json={"name": "Scene light", "kind": "check"}, headers=admin).json()
    mil = requests.post(f"{API}/api/truck-checks/compartments/{comp['id']}/items", json={"name": "Mileage", "kind": "number", "unit": "miles"}, headers=admin).json()
    c = {"admin": admin, "rig": rig, "cid": comp["id"], "chk": chk, "mil": mil, "checks": [], "log_ids": []}
    yield c
    for lid in c["log_ids"]:
        requests.delete(f"{API}/api/station-log/entries/{lid}", headers=admin)
    requests.delete(f"{API}/api/truck-checks/compartments/{comp['id']}", headers=admin)
    requests.put(f"{API}/api/truck-checks/config", json={"retention_years": 0}, headers=admin)
    # purge our test checks via mongo (no delete API for checks by design)
    import subprocess
    subprocess.run(["python", "-c", f"""
import asyncio,os
from dotenv import load_dotenv; load_dotenv('/app/backend/.env')
from motor.motor_asyncio import AsyncIOMotorClient
async def go():
    db=AsyncIOMotorClient(os.environ['MONGO_URL'])[os.environ['DB_NAME']]
    r=await db.truck_checks.delete_many({{'apparatus_name':'TEST Hist Rig 998'}}); print('cleaned',r.deleted_count)
asyncio.run(go())"""], cwd="/app/backend")


def submit(ctx, date, results):
    r = requests.post(f"{API}/api/truck-checks/rig/checks", params=ctx["rig"], json={"date": date, "cadence": "shift", "results": results}, headers=ctx["admin"])
    assert r.status_code == 200, r.text
    d = r.json()
    ctx["checks"].append(d)
    ctx["log_ids"] += d["log_entry_ids"]
    return d


def test_results_snapshot_item_names(ctx):
    today = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    d = submit(ctx, today, {ctx["chk"]["id"]: {"status": "pass"}, ctx["mil"]["id"]: {"value": 12345}})
    r = d["results"][ctx["chk"]["id"]]
    assert r["item_name"] == "Scene light" and r["compartment"] == "Hist compartment" and r["kind"] == "check"
    assert d["readings"]["mileage"] == 12345


def test_history_list_and_filters(ctx):
    a = ctx["admin"]
    yesterday = (datetime.now(timezone.utc) - timedelta(days=1)).strftime("%Y-%m-%d")
    submit(ctx, yesterday, {ctx["chk"]["id"]: {"status": "fail", "note": "lens cracked"}})
    h = requests.get(f"{API}/api/truck-checks/history", params=ctx["rig"], headers=a).json()
    assert h["total"] == 2 and h["checks"][0]["date"] >= h["checks"][1]["date"] and "results" not in h["checks"][0]
    assert isinstance(h["stations"], list) and "retention_years" in h
    h = requests.get(f"{API}/api/truck-checks/history", params={**ctx["rig"], "fails_only": "true"}, headers=a).json()
    assert h["total"] == 1 and h["checks"][0]["fail_count"] == 1
    h = requests.get(f"{API}/api/truck-checks/history", params={**ctx["rig"], "cadence": "weekly"}, headers=a).json()
    assert h["total"] == 0
    assert requests.get(f"{API}/api/truck-checks/history", params={"cadence": "bogus"}, headers=a).status_code == 400
    assert requests.get(f"{API}/api/truck-checks/history", params={"start": "nope"}, headers=a).status_code == 400
    h = requests.get(f"{API}/api/truck-checks/history", params={**ctx["rig"], "start": yesterday, "end": yesterday}, headers=a).json()
    assert h["total"] == 1


def test_detail_groups_and_log_links(ctx):
    a = ctx["admin"]
    failed = ctx["checks"][1]
    d = requests.get(f"{API}/api/truck-checks/rig/checks/{failed['id']}", headers=a).json()
    assert d["groups"][0]["compartment"] == "Hist compartment"
    it = d["groups"][0]["items"][0]
    assert it["name"] == "Scene light" and it["status"] == "fail" and it["note"] == "lens cracked"
    assert len(d["log_entries"]) == 1 and d["log_entries"][0]["resolved"] is False
    assert requests.get(f"{API}/api/truck-checks/rig/checks/nope", headers=a).status_code == 404


def test_pdfs(ctx):
    a = ctx["admin"]
    r = requests.get(f"{API}/api/truck-checks/pdf", params={"check_id": ctx["checks"][0]["id"]}, headers=a)
    assert r.status_code == 200 and r.headers["content-type"] == "application/pdf" and r.content[:4] == b"%PDF"
    start = (datetime.now(timezone.utc) - timedelta(days=3)).strftime("%Y-%m-%d")
    end = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    r = requests.get(f"{API}/api/truck-checks/pdf", params={**ctx["rig"], "start": start, "end": end}, headers=a)
    assert r.status_code == 200 and r.content[:4] == b"%PDF" and len(r.content) > 1500
    assert requests.get(f"{API}/api/truck-checks/pdf", params={"start": start}, headers=a).status_code == 400
    assert requests.get(f"{API}/api/truck-checks/pdf", params={"start": "2020-01-01", "end": "2022-01-01"}, headers=a).status_code == 400
    assert requests.get(f"{API}/api/truck-checks/pdf", params={"check_id": "nope"}, headers=a).status_code == 404


def test_retention_setting_and_purge(ctx):
    a = ctx["admin"]
    assert requests.put(f"{API}/api/truck-checks/config", json={"retention_years": 2}, headers=a).status_code == 400
    r = requests.put(f"{API}/api/truck-checks/config", json={"retention_years": 1}, headers=a)
    assert r.status_code == 200 and r.json()["retention_years"] == 1
    old = (datetime.now(timezone.utc) - timedelta(days=400)).strftime("%Y-%m-%d")
    submit(ctx, old, {ctx["chk"]["id"]: {"status": "pass"}})
    before = requests.get(f"{API}/api/truck-checks/history", params=ctx["rig"], headers=a).json()["total"]
    assert before == 3
    assert requests.post(f"{API}/api/cron/truck-check-retention/run-now").status_code == 401
    r = requests.post(f"{API}/api/cron/truck-check-retention/run-now", headers={"Authorization": f"Bearer {SECRET}"})
    assert r.status_code == 200 and r.json()["total"] >= 1
    after = requests.get(f"{API}/api/truck-checks/history", params=ctx["rig"], headers=a).json()["total"]
    assert after == 2
    # forever = nothing purged
    requests.put(f"{API}/api/truck-checks/config", json={"retention_years": 0}, headers=a)
    submit(ctx, old, {ctx["chk"]["id"]: {"status": "pass"}})
    requests.post(f"{API}/api/cron/truck-check-retention/run-now", headers={"Authorization": f"Bearer {SECRET}"})
    assert requests.get(f"{API}/api/truck-checks/history", params=ctx["rig"], headers=a).json()["total"] == 3
    r = requests.post(f"{API}/api/cron/truck-check-retention", headers={"Authorization": f"Bearer {SECRET}", "X-Webhook-Id": "test-tcr-1"}, json={"run_id": "test-tcr-1"})
    assert r.status_code == 200 and r.json()["status"] in ("accepted", "duplicate")

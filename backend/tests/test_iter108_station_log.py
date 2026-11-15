"""Iter108: Daily Officer Log — officer access, CRUD, equipment roll-forward, PDF, feature switches."""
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
    acc = requests.get(f"{API}/api/station-log/access", headers=admin).json()
    sid = acc["stations"][0]["id"]
    made = []
    yield {"admin": admin, "tid": tid, "sid": sid, "made": made}
    for eid in made:
        requests.delete(f"{API}/api/station-log/entries/{eid}", headers=admin)
    requests.put(f"{API}/api/tenants/{tid}/features", json={"features": {"station_log": True, "station_log_carry": True}}, headers=admin)


def post(ctx, **body):
    r = requests.post(f"{API}/api/station-log/entries", json={"station_id": ctx["sid"], **body}, headers=ctx["admin"])
    assert r.status_code == 200, r.text
    ctx["made"].append(r.json()["id"])
    return r.json()


def test_access_admin_sees_all_stations(ctx):
    acc = requests.get(f"{API}/api/station-log/access", headers=ctx["admin"]).json()
    assert acc["can_view"] and acc["all_stations"] and len(acc["stations"]) >= 1


def test_entry_lifecycle_and_rollforward(ctx):
    eq = post(ctx, date="2025-02-01", category="equipment", text="TEST iter108 — thermal camera battery won't hold charge", time="07:45")
    assert eq["resolved"] is False and eq["shift"] in "ABCDEF" and eq["time"] == "07:45"
    ev = post(ctx, date="2025-02-02", category="visitor", text="TEST iter108 — inspector visit")
    assert ev["resolved"] is None and len(ev["time"]) == 5
    day2 = requests.get(f"{API}/api/station-log/entries", params={"station_id": ctx["sid"], "date": "2025-02-02"}, headers=ctx["admin"]).json()
    assert any(e["id"] == ev["id"] for e in day2["entries"]) and any(o["id"] == eq["id"] for o in day2["open_items"]) and day2["can_write"]
    r = requests.put(f"{API}/api/station-log/entries/{ev['id']}", json={"text": "TEST iter108 — inspector visit, passed", "time": "09:10"}, headers=ctx["admin"])
    assert r.status_code == 200 and r.json()["edited_by"] and r.json()["time"] == "09:10"
    r = requests.post(f"{API}/api/station-log/entries/{ev['id']}/resolve", json={"resolved": True}, headers=ctx["admin"])
    assert r.status_code == 400  # only equipment resolves
    r = requests.post(f"{API}/api/station-log/entries/{eq['id']}/resolve", json={"resolved": True}, headers=ctx["admin"])
    assert r.status_code == 200 and r.json()["resolved_by"]
    day2 = requests.get(f"{API}/api/station-log/entries", params={"station_id": ctx["sid"], "date": "2025-02-02"}, headers=ctx["admin"]).json()
    assert not any(o["id"] == eq["id"] for o in day2["open_items"])


def test_carry_switch_off_hides_open_items(ctx):
    eq = post(ctx, date="2025-03-01", category="equipment", text="TEST iter108 — open item for switch test")
    requests.put(f"{API}/api/tenants/{ctx['tid']}/features", json={"features": {"station_log_carry": False}}, headers=ctx["admin"])
    d = requests.get(f"{API}/api/station-log/entries", params={"station_id": ctx["sid"], "date": "2025-03-02"}, headers=ctx["admin"]).json()
    assert d["carry_forward"] is False and d["open_items"] == []
    requests.put(f"{API}/api/tenants/{ctx['tid']}/features", json={"features": {"station_log_carry": True}}, headers=ctx["admin"])
    d = requests.get(f"{API}/api/station-log/entries", params={"station_id": ctx["sid"], "date": "2025-03-02"}, headers=ctx["admin"]).json()
    assert any(o["id"] == eq["id"] for o in d["open_items"])


def test_station_log_switch_off_blocks_writes(ctx):
    requests.put(f"{API}/api/tenants/{ctx['tid']}/features", json={"features": {"station_log": False}}, headers=ctx["admin"])
    r = requests.post(f"{API}/api/station-log/entries", json={"station_id": ctx["sid"], "date": "2025-03-03", "category": "event", "text": "blocked"}, headers=ctx["admin"])
    assert r.status_code == 403
    requests.put(f"{API}/api/tenants/{ctx['tid']}/features", json={"features": {"station_log": True}}, headers=ctx["admin"])


def test_validation(ctx):
    r = requests.post(f"{API}/api/station-log/entries", json={"station_id": ctx["sid"], "date": "2025-02-01", "category": "nope", "text": "x"}, headers=ctx["admin"])
    assert r.status_code == 400
    r = requests.post(f"{API}/api/station-log/entries", json={"station_id": ctx["sid"], "date": "2025-02-01", "category": "event", "text": "  "}, headers=ctx["admin"])
    assert r.status_code == 400
    r = requests.post(f"{API}/api/station-log/entries", json={"station_id": ctx["sid"], "date": "2025-02-01", "category": "event", "text": "x", "time": "25:99"}, headers=ctx["admin"])
    assert r.status_code == 400


def test_pdf_day_and_range(ctx):
    r = requests.get(f"{API}/api/station-log/pdf", params={"station_id": ctx["sid"], "start": "2025-02-01"}, headers=ctx["admin"])
    assert r.status_code == 200 and r.headers["content-type"].startswith("application/pdf") and r.content[:4] == b"%PDF"
    r = requests.get(f"{API}/api/station-log/pdf", params={"station_id": ctx["sid"], "start": "2025-02-01", "end": "2025-03-02"}, headers=ctx["admin"])
    assert r.status_code == 200 and r.content[:4] == b"%PDF"
    r = requests.get(f"{API}/api/station-log/pdf", params={"station_id": ctx["sid"], "start": "2025-02-01", "end": "2026-02-01"}, headers=ctx["admin"])
    assert r.status_code == 400


def test_unauthenticated_denied(ctx):
    assert requests.get(f"{API}/api/station-log/access").status_code in (401, 403)


def test_batch_add_skips_blank_lines_and_validates(ctx):
    r = requests.post(f"{API}/api/station-log/entries/batch", json={"station_id": ctx["sid"], "date": "2025-02-03", "entries": [
        {"category": "event", "text": "TEST iter108 batch a", "time": "06:00"}, {"text": "   "}, {"category": "equipment", "text": "TEST iter108 batch b"}]}, headers=ctx["admin"])
    assert r.status_code == 200, r.text
    created = r.json()["created"]
    ctx["made"].extend(e["id"] for e in created)
    assert [e["category"] for e in created] == ["event", "equipment"] and created[0]["time"] == "06:00" and created[1]["resolved"] is False
    r = requests.post(f"{API}/api/station-log/entries/batch", json={"station_id": ctx["sid"], "date": "2025-02-03", "entries": [{"text": " "}]}, headers=ctx["admin"])
    assert r.status_code == 400
    r = requests.post(f"{API}/api/station-log/entries/batch", json={"station_id": ctx["sid"], "date": "2025-02-03", "entries": [{"text": "x", "category": "nope"}]}, headers=ctx["admin"])
    assert r.status_code == 400

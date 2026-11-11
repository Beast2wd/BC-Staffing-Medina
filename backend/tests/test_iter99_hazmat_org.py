"""Iter99: Hazmat Group organization — FOG-style positions (unit or typed name) + per-position checklists (any signed-in member ticks; Admin-editable wording), printed on the worksheet."""
import os
from datetime import date

import fitz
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
    r = requests.post(f"{API}/api/tactical/incidents", json={"date": date.today().isoformat(), "address": "TEST_ 4 FOG Way", "incident_type": "Hazmat", "template": "hazmat", "start_timer": False}, headers=admin)
    assert r.status_code == 200, r.text
    iid = r.json()["id"]
    i = requests.post(f"{API}/api/tactical/incidents/{iid}/units", json={"name": "Hazmat 1", "crew_count": 4}, headers=admin).json()
    yield {"admin": admin, "iid": iid, "unit": next(u for u in i["units"] if u["name"] == "Hazmat 1")}
    requests.put(f"{API}/api/tactical/settings", json={"hazmat_checklists": {}}, headers=admin)
    requests.delete(f"{API}/api/tactical/incidents/{iid}", headers=admin)


def test_checklists_endpoint_and_positions(ctx):
    admin, iid, u = ctx["admin"], ctx["iid"], ctx["unit"]
    c = requests.get(f"{API}/api/tactical/hazmat/checklists", headers=admin).json()
    assert set(c["positions"]) == {"hmgs", "entry", "backup", "decon", "research", "hmso", "access"}
    assert all(len(c["checklists"][k]) >= 5 for k in c["positions"])
    r = requests.post(f"{API}/api/tactical/incidents/{iid}/hazmat/positions/hmgs", json={"unit_id": u["id"]}, headers=admin)
    assert r.status_code == 200, r.text
    h = r.json()["hazmat"]
    assert h["positions"]["hmgs"]["name"] == "Hazmat 1" and h["positions"]["hmgs"]["unit_id"] == u["id"]
    assert any(e["text"].startswith("HAZMAT HAZMAT GROUP SUPERVISOR — Hazmat 1 assigned") for e in r.json()["timeline"])
    r = requests.post(f"{API}/api/tactical/incidents/{iid}/hazmat/positions/entry", json={"name": "Capt Perez"}, headers=admin)
    assert r.json()["hazmat"]["positions"]["entry"]["name"] == "Capt Perez"
    assert requests.post(f"{API}/api/tactical/incidents/{iid}/hazmat/positions/bogus", json={"name": "x"}, headers=admin).status_code == 404
    # ICS slots untouched by hazmat positions
    assert "ics_positions" not in r.json() or not r.json()["ics_positions"].get("hmgs")


def test_checks_tick_untick_and_print(ctx):
    admin, iid = ctx["admin"], ctx["iid"]
    items = requests.get(f"{API}/api/tactical/hazmat/checklists", headers=admin).json()["checklists"]["entry"]
    r = requests.post(f"{API}/api/tactical/incidents/{iid}/hazmat/checks/entry/0", json={"done": True}, headers=admin)
    assert r.status_code == 200, r.text
    assert r.json()["hazmat"]["checks"]["entry"]["0"]["by"] == "Admin User"
    assert any(e["type"] == "hazmat" and e["text"] == f"Entry Team Leader: ✓ {items[0]}" for e in r.json()["timeline"])
    requests.post(f"{API}/api/tactical/incidents/{iid}/hazmat/checks/entry/2", json={"done": True}, headers=admin)
    r = requests.post(f"{API}/api/tactical/incidents/{iid}/hazmat/checks/entry/0", json={"done": False}, headers=admin)
    assert "0" not in r.json()["hazmat"]["checks"]["entry"] and "2" in r.json()["hazmat"]["checks"]["entry"]
    assert requests.post(f"{API}/api/tactical/incidents/{iid}/hazmat/checks/entry/99", json={"done": True}, headers=admin).status_code == 404
    pdf = requests.get(f"{API}/api/tactical/incidents/{iid}/hazmat/worksheet.pdf", headers=admin)
    assert pdf.status_code == 200
    text = " ".join("".join(p.get_text() for p in fitz.open(stream=pdf.content, filetype="pdf")).split())
    assert "HAZMAT GROUP" in text and "Hazmat 1" in text and "Capt Perez" in text and "1 checklist items done" in text


def test_admin_custom_wording(ctx):
    admin, iid = ctx["admin"], ctx["iid"]
    r = requests.put(f"{API}/api/tactical/settings", json={"hazmat_checklists": {"decon": ["Set corridor", " Stage emergency decon ", "", "Runoff contained"]}}, headers=admin)
    assert r.status_code == 200, r.text
    c = requests.get(f"{API}/api/tactical/hazmat/checklists", headers=admin).json()
    assert c["checklists"]["decon"] == ["Set corridor", "Stage emergency decon", "Runoff contained"]
    assert c["checklists"]["entry"] == c["defaults"]["entry"]
    r = requests.post(f"{API}/api/tactical/incidents/{iid}/hazmat/checks/decon/2", json={"done": True}, headers=admin)
    assert any(e["text"] == "Decon Leader: ✓ Runoff contained" for e in r.json()["timeline"])
    assert requests.post(f"{API}/api/tactical/incidents/{iid}/hazmat/checks/decon/3", json={"done": True}, headers=admin).status_code == 404
    assert requests.put(f"{API}/api/tactical/settings", json={"hazmat_checklists": {"nope": ["x"]}}, headers=admin).status_code == 400

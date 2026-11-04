"""Iter96: ICS expansion positions beside the IC (Operations / Safety / Accountability / PIO) — pick a unit on the board or type a name; timeline stamped."""
import os
from datetime import date

import pytest
import requests

API = (os.environ.get("REACT_APP_BACKEND_URL") or open("/app/frontend/.env").read().split("REACT_APP_BACKEND_URL=")[1].splitlines()[0].strip()).rstrip("/")


def login(payroll, pw):
    r = requests.post(f"{API}/api/auth/login", json={"payroll_number": payroll, "password": pw})
    r.raise_for_status()
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


@pytest.fixture(scope="module")
def inc():
    admin = login("100001", "admin123")
    r = requests.post(f"{API}/api/tactical/incidents", json={"date": date.today().isoformat(), "address": "TEST_ 9 Ops Ln", "incident_type": "Structure Fire", "template": "standard", "start_timer": False}, headers=admin)
    assert r.status_code == 200, r.text
    i = r.json()
    r = requests.post(f"{API}/api/tactical/incidents/{i['id']}/units", json={"name": "Battalion 2", "crew_count": 1}, headers=admin)
    assert r.status_code == 200, r.text
    yield {"admin": admin, "id": i["id"], "unit": next(u for u in r.json()["units"] if u["name"] == "Battalion 2")}
    requests.delete(f"{API}/api/tactical/incidents/{i['id']}", headers=admin)


def test_operations_from_unit_then_typed_then_clear(inc):
    admin, iid, u = inc["admin"], inc["id"], inc["unit"]
    r = requests.post(f"{API}/api/tactical/incidents/{iid}/positions/operations", json={"unit_id": u["id"]}, headers=admin)
    assert r.status_code == 200, r.text
    i = r.json()
    assert i["ics_positions"]["operations"]["name"] == "Battalion 2" and i["ics_positions"]["operations"]["unit_id"] == u["id"]
    assert any(e["type"] == "command" and e["text"] == "OPERATIONS — Battalion 2 assigned" for e in i["timeline"])
    r = requests.post(f"{API}/api/tactical/incidents/{iid}/positions/operations", json={"name": "Chief Smith"}, headers=admin)
    i = r.json()
    assert i["ics_positions"]["operations"]["name"] == "Chief Smith" and i["ics_positions"]["operations"]["unit_id"] is None
    assert any(e["text"] == "OPERATIONS — Battalion 2 to Chief Smith" for e in i["timeline"])
    r = requests.post(f"{API}/api/tactical/incidents/{iid}/positions/operations", json={}, headers=admin)
    i = r.json()
    assert "operations" not in i["ics_positions"]
    assert any(e["text"] == "OPERATIONS cleared — was Chief Smith" for e in i["timeline"])


def test_other_positions_and_validation(inc):
    admin, iid = inc["admin"], inc["id"]
    for key, label in (("safety", "SAFETY OFFICER"), ("accountability", "ACCOUNTABILITY"), ("pio", "PUBLIC INFORMATION / LIAISON")):
        r = requests.post(f"{API}/api/tactical/incidents/{iid}/positions/{key}", json={"name": f"FF {key}"}, headers=admin)
        assert r.status_code == 200, r.text
        assert any(e["text"] == f"{label} — FF {key} assigned" for e in r.json()["timeline"])
    assert requests.post(f"{API}/api/tactical/incidents/{iid}/positions/bogus", json={"name": "x"}, headers=admin).status_code == 404
    assert requests.post(f"{API}/api/tactical/incidents/{iid}/positions/safety", json={"unit_id": "nope"}, headers=admin).status_code == 404
    assert requests.post(f"{API}/api/tactical/incidents/{iid}/positions/operations", json={}, headers=admin).status_code == 400


def test_positions_print_on_worksheet_and_ics_201(inc):
    admin, iid, u = inc["admin"], inc["id"], inc["unit"]
    requests.post(f"{API}/api/tactical/incidents/{iid}/positions/operations", json={"unit_id": u["id"]}, headers=admin)
    r = requests.get(f"{API}/api/tactical/incidents/{iid}/structure/worksheet.pdf", headers=admin)
    assert r.status_code == 200 and r.headers["content-type"].startswith("application/pdf")
    import fitz
    text = " ".join("".join(p.get_text() for p in fitz.open(stream=r.content, filetype="pdf")).split())
    assert "Ops: Battalion 2" in text and "Safety: FF safety" in text and "Accountability: FF accountability" in text and "PIO/Liaison: FF pio" in text
    r = requests.get(f"{API}/api/tactical/incidents/{iid}/ics-forms/201", headers=admin)
    assert r.status_code == 200, r.text
    v = r.json()["values"]
    assert v["Operations Section Chief_2"] == "Battalion 2" and v["Safety Officer"] == "FF safety" and v["Public Information Officer"] == "FF pio" and v["Liaison Officer"] == "FF pio"
    assert any(k.startswith("9 Current Organization") and val == "Accountability: FF accountability" for k, val in v.items())
    # saved form: typed values win, blank org boxes still come from the board
    r = requests.put(f"{API}/api/tactical/incidents/{iid}/ics-forms/201", json={"values": {"Safety Officer": "Capt Typed"}}, headers=admin)
    assert r.status_code == 200, r.text
    v = requests.get(f"{API}/api/tactical/incidents/{iid}/ics-forms/201", headers=admin).json()["values"]
    assert v["Safety Officer"] == "Capt Typed" and v["Operations Section Chief_2"] == "Battalion 2"
    r = requests.get(f"{API}/api/tactical/incidents/{iid}/ics-forms/201/filled.pdf", headers=admin)
    assert r.status_code == 200 and r.headers["content-type"].startswith("application/pdf")

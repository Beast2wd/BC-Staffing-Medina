"""Iter98: division officer auto-landing — GET /api/tactical/my-division returns the active board + division whose officer unit the member is riding."""
import os
import sys
import uuid
from datetime import date

import pytest
import requests

sys.path.insert(0, "/app/backend")
from auth import get_shift_for_date  # noqa: E402

API = (os.environ.get("REACT_APP_BACKEND_URL") or open("/app/frontend/.env").read().split("REACT_APP_BACKEND_URL=")[1].splitlines()[0].strip()).rstrip("/")


def login(payroll, pw):
    r = requests.post(f"{API}/api/auth/login", json={"payroll_number": payroll, "password": pw})
    r.raise_for_status()
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


@pytest.fixture(scope="module")
def ctx():
    admin = login("100001", "admin123")
    today = date.today().isoformat()
    st = requests.get(f"{API}/api/stations", headers=admin).json()[0]
    payroll = f"T{uuid.uuid4().hex[:6]}"
    p = requests.post(f"{API}/api/personnel", json={"payroll_number": payroll, "name": "TEST_Div Officer", "rank": "Captain", "station_id": st["id"], "shift": get_shift_for_date(today), "battalion_id": st["battalion_id"]}, headers=admin)
    assert p.status_code == 200, p.text
    pid = p.json()["id"]
    r = requests.post(f"{API}/api/tactical/incidents", json={"date": today, "address": "TEST_ 7 Landing Way", "incident_type": "Structure Fire", "template": "standard", "start_timer": False}, headers=admin)
    assert r.status_code == 200, r.text
    inc = r.json()
    yield {"admin": admin, "member": login(payroll, "changeme123"), "pid": pid, "inc": inc, "payroll": payroll}
    requests.delete(f"{API}/api/tactical/incidents/{inc['id']}", headers=admin)
    requests.delete(f"{API}/api/personnel/{pid}", headers=admin)
    for usr in requests.get(f"{API}/api/users", headers=admin).json():
        if usr.get("payroll_number") == payroll:
            requests.delete(f"{API}/api/users/{usr['id']}/permanent", headers=admin)


def test_my_division_follows_officer_unit(ctx):
    admin, member, pid, inc = ctx["admin"], ctx["member"], ctx["pid"], ctx["inc"]
    iid = inc["id"]
    unit = next((u for u in inc["units"] if any(c.get("id") == pid for c in u.get("crew", []))), None)
    assert unit, "today's roster should seat the new member on their station's rig"
    div_a = next(g["id"] for g in inc["groups"] if g["name"] == "Division A")
    assert requests.get(f"{API}/api/tactical/my-division", headers=member).json() is None
    requests.post(f"{API}/api/tactical/incidents/{iid}/units/{unit['id']}/assign", json={"group_id": div_a}, headers=admin)
    assert requests.get(f"{API}/api/tactical/my-division", headers=member).json() is None  # in the division but not its officer
    r = requests.patch(f"{API}/api/tactical/incidents/{iid}/groups/{div_a}", json={"supervisor_unit_id": unit["id"]}, headers=admin)
    assert r.status_code == 200, r.text
    mine = requests.get(f"{API}/api/tactical/my-division", headers=member).json()
    assert mine and mine["incident_id"] == iid and mine["group_id"] == div_a and mine["group_name"] == "Division A"
    assert requests.get(f"{API}/api/tactical/my-division", headers=admin).json() is None  # admin isn't riding that rig
    requests.patch(f"{API}/api/tactical/incidents/{iid}/groups/{div_a}", json={"clear_supervisor": True}, headers=admin)
    assert requests.get(f"{API}/api/tactical/my-division", headers=member).json() is None

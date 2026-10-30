"""Iter88: members edit days on a pending leave request; projection settings (hour, captains/lieutenants)."""
import os
import uuid
from datetime import date, timedelta

import pytest
import requests

API = (os.environ.get("REACT_APP_BACKEND_URL") or open("/app/frontend/.env").read().split("REACT_APP_BACKEND_URL=")[1].splitlines()[0].strip()).rstrip("/")
SECRET = open("/app/backend/.env").read().split("WEBHOOK_CRON_SECRET=")[1].splitlines()[0].strip()


def shift_days(shift, after_days, n):
    from auth import get_shift_for_date
    d, out = date.today() + timedelta(days=after_days), []
    while len(out) < n:
        if get_shift_for_date(d.isoformat()) == shift:
            out.append(d.isoformat())
        d += timedelta(days=1)
    return out


def login(payroll, pw):
    r = requests.post(f"{API}/api/auth/login", json={"payroll_number": payroll, "password": pw})
    r.raise_for_status()
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


@pytest.fixture(scope="module")
def ctx():
    admin = login("100001", "admin123")
    st = requests.get(f"{API}/api/stations", headers=admin).json()[0]
    made = []

    def mk(name, rank):
        payroll = f"T{uuid.uuid4().hex[:6]}"
        p = requests.post(f"{API}/api/personnel", json={"payroll_number": payroll, "name": name, "rank": rank, "station_id": st["id"], "shift": "A", "battalion_id": st["battalion_id"]}, headers=admin)
        assert p.status_code == 200, p.text
        made.append((p.json()["id"], payroll))
        return login(payroll, "changeme123")

    me, other, capt = mk("TEST_EditMe", "Firefighter"), mk("TEST_EditOther", "Firefighter"), mk("TEST_ProjCapt", "Captain")
    prev = requests.get(f"{API}/api/tenants/me", headers=admin).json().get("settings") or {}
    yield {"admin": admin, "me": me, "other": other, "capt": capt}
    requests.put(f"{API}/api/tenants/settings", json={"leave_projection_hour": prev.get("leave_projection_hour", 7), "leave_projection_captains": bool(prev.get("leave_projection_captains")), "leave_projection_lieutenants": bool(prev.get("leave_projection_lieutenants"))}, headers=admin)
    for pid, payroll in made:
        requests.delete(f"{API}/api/personnel/{pid}", headers=admin)
        for u in requests.get(f"{API}/api/users", headers=admin).json():
            if u.get("payroll_number") == payroll:
                requests.delete(f"{API}/api/users/{u['id']}", headers=admin)


def test_edit_pending_leave_days(ctx):
    days = shift_days("A", 30, 3)
    r = requests.post(f"{API}/api/requests/leave", json={"leave_type": "vacation", "days": days[:2], "hours": 24}, headers=ctx["me"]).json()
    assert requests.put(f"{API}/api/requests/{r['id']}/leave", json={"days": days}, headers=ctx["other"]).status_code == 403
    ed = requests.put(f"{API}/api/requests/{r['id']}/leave", json={"days": [days[0], days[2]], "notes": "swapped a day"}, headers=ctx["me"])
    assert ed.status_code == 200, ed.text
    b = ed.json()
    assert b["days"] == [days[0], days[2]] and b["hours"] == 48 and b["start_date"] == days[0] and b["end_date"] == days[2] and b["notes"] == "swapped a day" and b["status"] == "pending"
    from auth import get_shift_for_date
    b_day = next(d for d in (date.today() + timedelta(days=i) for i in range(30, 60)) if get_shift_for_date(d.isoformat()) == "B").isoformat()
    assert requests.put(f"{API}/api/requests/{r['id']}/leave", json={"days": [b_day]}, headers=ctx["me"]).status_code == 400
    assert requests.put(f"{API}/api/requests/{r['id']}/leave", json={"days": []}, headers=ctx["me"]).status_code == 400
    requests.post(f"{API}/api/requests/{r['id']}/approve", json={"note": ""}, headers=ctx["admin"])
    assert requests.put(f"{API}/api/requests/{r['id']}/leave", json={"days": days}, headers=ctx["me"]).status_code == 400
    requests.post(f"{API}/api/requests/{r['id']}/reverse", json={"note": "cleanup"}, headers=ctx["admin"])


def test_projection_settings_and_captain_recipient(ctx):
    assert requests.put(f"{API}/api/tenants/settings", json={"leave_projection_hour": 30}, headers=ctx["admin"]).status_code == 400
    ok = requests.put(f"{API}/api/tenants/settings", json={"leave_projection_hour": 6, "leave_projection_captains": True, "leave_projection_lieutenants": False}, headers=ctx["admin"])
    assert ok.status_code == 200, ok.text
    s = requests.get(f"{API}/api/tenants/me", headers=ctx["admin"]).json()["settings"]
    assert s["leave_projection_hour"] == 6 and s["leave_projection_captains"] is True
    requests.post(f"{API}/api/cron/leave-projections/run-now", params={"date": "2026-12-03"}, headers={"Authorization": f"Bearer {SECRET}"})
    notes = requests.get(f"{API}/api/user-notifications", headers=ctx["capt"]).json()
    notes = notes if isinstance(notes, list) else notes.get("notifications", notes)
    assert any("A Shift leave projection" in x["title"] for x in notes)
    # a firefighter on the shift still does not get it
    notes = requests.get(f"{API}/api/user-notifications", headers=ctx["me"]).json()
    notes = notes if isinstance(notes, list) else notes.get("notifications", notes)
    assert not any("leave projection" in x["title"] for x in notes)

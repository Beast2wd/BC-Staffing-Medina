"""Iter87: leave projections to working-shift BCs + Deputy Chiefs for the next two tours."""
import os
from datetime import date, timedelta

import requests

API = (os.environ.get("REACT_APP_BACKEND_URL") or open("/app/frontend/.env").read().split("REACT_APP_BACKEND_URL=")[1].splitlines()[0].strip()).rstrip("/")
SECRET = open("/app/backend/.env").read().split("WEBHOOK_CRON_SECRET=")[1].splitlines()[0].strip()


def test_tours_skip_current_tour():
    from routes.cron_routes import _tours
    from auth import get_shift_for_date
    today = date(2026, 12, 3)  # A tour day 1 (12/03–12/04)
    tours = _tours("A", today, get_shift_for_date, 2)
    assert tours == [["2026-12-09", "2026-12-10"], ["2026-12-15", "2026-12-16"]]
    # starting on day 2 of the tour gives the same answer
    assert _tours("A", today + timedelta(days=1), get_shift_for_date, 2) == tours


def test_run_now_sends_to_shift_bc():
    assert requests.post(f"{API}/api/cron/leave-projections").status_code == 401
    r = requests.post(f"{API}/api/cron/leave-projections/run-now", params={"date": "2026-12-03"}, headers={"Authorization": f"Bearer {SECRET}"})
    assert r.status_code == 200 and r.json()["sent"] >= 1
    bc = requests.post(f"{API}/api/auth/login", json={"payroll_number": "UIBC1", "password": "changeme123"}).json()["access_token"]
    notes = requests.get(f"{API}/api/user-notifications", headers={"Authorization": f"Bearer {bc}"}).json()
    notes = notes if isinstance(notes, list) else notes.get("notifications", notes)
    n = next(x for x in notes if "A Shift leave projection" in x["title"])
    assert "Next tour (12/09–12/10)" in n["message"] and "Tour after (12/15–12/16)" in n["message"]
    # a firefighter must not receive it
    ff = requests.post(f"{API}/api/auth/login", json={"payroll_number": "UIREQ1", "password": "testpass1"}).json()["access_token"]
    notes = requests.get(f"{API}/api/user-notifications", headers={"Authorization": f"Bearer {ff}"}).json()
    notes = notes if isinstance(notes, list) else notes.get("notifications", notes)
    assert not any("leave projection" in x["title"] for x in notes)

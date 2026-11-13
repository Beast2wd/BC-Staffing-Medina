"""Iter107: deleting a leave record that was floored at 0 must restore only the hours actually deducted (custom bank, allow_negative=false)."""
import os

import pytest
import requests

API = os.environ.get("REACT_APP_BACKEND_URL", "").rstrip("/") or open("/app/frontend/.env").read().split("REACT_APP_BACKEND_URL=")[1].splitlines()[0].strip().rstrip("/")
TID = "tenant-medina-county"


@pytest.fixture(scope="module")
def ctx():
    h = {"Authorization": "Bearer " + requests.post(f"{API}/api/auth/login", json={"payroll_number": "100001", "password": "admin123"}).json()["access_token"]}
    aj = requests.get(f"{API}/api/personnel/b6846340-e112-43d9-a2be-c2ac43d41aae", headers=h).json()
    p = requests.post(f"{API}/api/personnel", json={"payroll_number": "990107", "name": "TEST_ Restore", "rank": "Firefighter", "station_id": "sta-10", "shift": "A", "battalion_id": aj["battalion_id"]}, headers=h).json()
    requests.put(f"{API}/api/tenants/{TID}/leave-types", json={"types": [{"label": "Kelly Day", "annual_hours": 48, "allow_negative": False}]}, headers=h)
    yield h, p["id"]
    requests.put(f"{API}/api/tenants/{TID}/leave-types", json={"types": []}, headers=h)
    for u in requests.get(f"{API}/api/users", headers=h).json():
        if u.get("payroll_number") == "990107":
            requests.delete(f"{API}/api/users/{u['id']}/permanent", headers=h)
    requests.delete(f"{API}/api/personnel/{p['id']}", headers=h)


def test_floored_record_delete_restores_actual_deduction(ctx):
    h, pid = ctx
    bal = lambda: requests.get(f"{API}/api/personnel/{pid}", headers=h).json()["custom_balances"].get("custom_kelly_day", 48)
    start = bal()
    mk = lambda d, hrs: requests.post(f"{API}/api/leave-records", json={"personnel_id": pid, "leave_type": "custom_kelly_day", "start_date": d, "end_date": d, "hours": hrs, "status": "approved", "notes": "TEST_ restore"}, headers=h).json()["id"]
    r1 = mk("2027-03-02", 24)
    r2 = mk("2027-03-08", 48)  # only 24 can actually be deducted (floors at 0)
    requests.delete(f"{API}/api/leave-records/{r2}", headers=h)
    requests.delete(f"{API}/api/leave-records/{r1}", headers=h)
    assert bal() == start, "balance inflated: delete credits full record hours instead of hours actually deducted"

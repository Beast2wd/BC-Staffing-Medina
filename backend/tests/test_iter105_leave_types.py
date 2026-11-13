"""Iter105: benefit-time switches (vacation / holiday / sick) and custom leave types with their own balances."""
import os

import pytest
import requests

API = (os.environ.get("REACT_APP_BACKEND_URL") or open("/app/frontend/.env").read().split("REACT_APP_BACKEND_URL=")[1].splitlines()[0].strip()).rstrip("/")
TID = "tenant-medina-county"
AJ = "b6846340-e112-43d9-a2be-c2ac43d41aae"


def login(payroll, pw):
    r = requests.post(f"{API}/api/auth/login", json={"payroll_number": payroll, "password": pw})
    r.raise_for_status()
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


@pytest.fixture(scope="module")
def admin():
    h = login("100001", "admin123")
    original = requests.get(f"{API}/api/tenants/{TID}/features", headers=h).json()
    yield h
    requests.put(f"{API}/api/tenants/{TID}/features", json={"features": {k: True for k in original["features"]}}, headers=h)
    requests.put(f"{API}/api/tenants/{TID}/leave-types", json={"types": original["custom_leave_types"]}, headers=h)
    for r in requests.get(f"{API}/api/leave-records", params={"personnel_id": AJ}, headers=h).json():
        if "TEST_ kelly" in (r.get("notes") or ""):
            requests.delete(f"{API}/api/leave-records/{r['id']}", headers=h)


def test_benefit_switch_blocks_vacation_requests(admin):
    requests.put(f"{API}/api/tenants/{TID}/features", json={"features": {"leave_vacation": False}}, headers=admin)
    r = requests.post(f"{API}/api/requests/leave/on-behalf", json={"personnel_id": AJ, "leave_type": "vacation", "days": ["2027-03-02"], "hours": 24}, headers=admin)
    assert r.status_code == 403 and "Vacation time" in r.json()["detail"], r.text
    requests.put(f"{API}/api/tenants/{TID}/features", json={"features": {"leave_vacation": True}}, headers=admin)


def test_custom_leave_type_lifecycle(admin):
    r = requests.put(f"{API}/api/tenants/{TID}/leave-types", json={"types": [{"label": "Kelly Day", "annual_hours": 48, "allow_negative": False}]}, headers=admin)
    assert r.status_code == 200, r.text
    kt = r.json()["custom_leave_types"][0]
    assert kt["key"] == "custom_kelly_day" and kt["annual_hours"] == 48
    # visible to the department and seeded on personnel
    mine = requests.get(f"{API}/api/tenants/features", headers=admin).json()
    assert any(c["key"] == "custom_kelly_day" for c in mine["custom_leave_types"])
    aj = requests.get(f"{API}/api/personnel/{AJ}", headers=admin).json()
    assert aj["custom_balances"]["custom_kelly_day"] == 48
    # reserved / duplicate names are rejected
    assert requests.put(f"{API}/api/tenants/{TID}/leave-types", json={"types": [{"label": "Sick"}]}, headers=admin).status_code == 400
    # BC-entered leave of the custom type deducts from its own bank
    r = requests.post(f"{API}/api/leave-records", json={"personnel_id": AJ, "leave_type": "custom_kelly_day", "start_date": "2027-03-02", "end_date": "2027-03-02", "hours": 24, "status": "approved", "notes": "TEST_ kelly"}, headers=admin)
    assert r.status_code == 200, r.text
    rid = r.json()["id"]
    aj = requests.get(f"{API}/api/personnel/{AJ}", headers=admin).json()
    assert aj["custom_balances"]["custom_kelly_day"] == 24
    # cannot go negative → floors at 0
    r2 = requests.post(f"{API}/api/leave-records", json={"personnel_id": AJ, "leave_type": "custom_kelly_day", "start_date": "2027-03-08", "end_date": "2027-03-08", "hours": 48, "status": "approved", "notes": "TEST_ kelly"}, headers=admin)
    assert r2.status_code == 200
    assert requests.get(f"{API}/api/personnel/{AJ}", headers=admin).json()["custom_balances"]["custom_kelly_day"] == 0
    # delete credits back only what was actually deducted (24 of the 48 requested), then the first record's 24
    assert r2.json()["deducted_hours"] == 24
    assert requests.delete(f"{API}/api/leave-records/{r2.json()['id']}", headers=admin).status_code == 200
    assert requests.get(f"{API}/api/personnel/{AJ}", headers=admin).json()["custom_balances"]["custom_kelly_day"] == 24
    assert requests.delete(f"{API}/api/leave-records/{rid}", headers=admin).status_code == 200
    assert requests.get(f"{API}/api/personnel/{AJ}", headers=admin).json()["custom_balances"]["custom_kelly_day"] == 48
    # unknown custom type is rejected as a request
    r = requests.post(f"{API}/api/requests/leave/on-behalf", json={"personnel_id": AJ, "leave_type": "custom_nope", "days": ["2027-03-02"], "hours": 24}, headers=admin)
    assert r.status_code == 400
    # existing key survives a rename
    r = requests.put(f"{API}/api/tenants/{TID}/leave-types", json={"types": [{"key": "custom_kelly_day", "label": "Kelly Days", "annual_hours": 48}]}, headers=admin)
    assert r.json()["custom_leave_types"][0]["key"] == "custom_kelly_day" and r.json()["custom_leave_types"][0]["label"] == "Kelly Days"
    # removing the type clears members' balances for it
    requests.put(f"{API}/api/tenants/{TID}/leave-types", json={"types": []}, headers=admin)
    assert "custom_kelly_day" not in requests.get(f"{API}/api/personnel/{AJ}", headers=admin).json().get("custom_balances", {})

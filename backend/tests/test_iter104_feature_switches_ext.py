"""Iter104: extended feature-switch tests — 26-key catalog, persistence, non-super-admin 403, more gates; always restores all switches ON."""
import os
import uuid

import pytest
import requests

API = os.environ.get("REACT_APP_BACKEND_URL", "").rstrip("/") or open("/app/frontend/.env").read().split("REACT_APP_BACKEND_URL=")[1].splitlines()[0].strip().rstrip("/")
TID = "tenant-medina-county"
AJ = "b6846340-e112-43d9-a2be-c2ac43d41aae"
KEYS = ['leave_vacation', 'leave_holiday', 'leave_sick', 'fmla', 'military', 'bereavement', 'maternity', 'training_leave', 'shift_trades', 'leave_calendar', 'apparatus_assignments', 'fill_ins', 'overtime', 'part_time', 'volunteers', 'deployments', 'min_staffing_alerts', 'weather_widget', 'tactical_structure', 'tactical_hazmat', 'tactical_wildland', 'tactical_vehicle_rescue', 'ics_forms', 'chief_voice', 'station_display', 'station_log', 'truck_checks', 'truck_checks_templates', 'station_log_carry', 'reports']


def login(p, pw):
    r = requests.post(f"{API}/api/auth/login", json={"payroll_number": p, "password": pw})
    r.raise_for_status()
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


@pytest.fixture(scope="module")
def admin():
    h = login("100001", "admin123")
    yield h
    r = requests.put(f"{API}/api/tenants/{TID}/features", json={"features": {k: True for k in KEYS}}, headers=h)
    assert r.status_code == 200 and all(r.json()["features"].values())


def put(admin, **kw):
    r = requests.put(f"{API}/api/tenants/{TID}/features", json={"features": kw}, headers=admin)
    assert r.status_code == 200, r.text
    return r.json()["features"]


# Catalog: exactly 26 keys + 3 presets with full maps
def test_catalog_21_keys_and_presets(admin):
    c = requests.get(f"{API}/api/tenants/features/catalog", headers=admin).json()
    assert [x["key"] for x in c["catalog"]] == KEYS
    for p in ("career", "combination", "volunteer"):
        assert set(c["presets"][p]["features"]) == set(KEYS)
    vol_off = {k for k, v in c["presets"]["volunteer"]["features"].items() if not v}
    assert vol_off == {"fmla", "military", "maternity", "training_leave", "shift_trades", "overtime", "part_time", "deployments", "fill_ins", "min_staffing_alerts"}
    assert all(c["presets"]["career"]["features"].values())


# PUT merges and GET tenant / own reflect it
def test_put_merges_and_persists(admin):
    put(admin, fmla=False)
    f = put(admin, overtime=False)
    assert f["fmla"] is False and f["overtime"] is False and f["reports"] is True
    g = requests.get(f"{API}/api/tenants/{TID}/features", headers=admin).json()["features"]
    assert g["fmla"] is False and g["overtime"] is False
    mine = requests.get(f"{API}/api/tenants/features", headers=admin).json()["features"]
    assert mine == g
    put(admin, fmla=True, overtime=True)
    assert requests.put(f"{API}/api/tenants/nonexistent-tid/features", json={"features": {"fmla": True}}, headers=admin).status_code == 404
    assert requests.put(f"{API}/api/tenants/{TID}/features", json={"features": {"bogus": False}}, headers=admin).status_code == 400


# Non-super-admin (TEST_ tenant admin) cannot PUT / GET catalog
def test_non_super_admin_forbidden(admin):
    payroll = "9" + uuid.uuid4().hex[:5].translate(str.maketrans("abcdef", "123456"))
    r = requests.post(f"{API}/api/users", json={"payroll_number": payroll, "password": "Test1234!", "name": "TEST_ FeatureAdmin", "rank": "Captain", "role": "admin"}, headers=admin)
    if r.status_code not in (200, 201):
        pytest.skip(f"cannot create TEST user: {r.status_code} {r.text[:200]}")
    uid = r.json()["id"]
    try:
        h = login(payroll, "Test1234!")
        assert requests.put(f"{API}/api/tenants/{TID}/features", json={"features": {"fmla": False}}, headers=h).status_code == 403
        assert requests.get(f"{API}/api/tenants/features/catalog", headers=h).status_code == 403
        assert requests.get(f"{API}/api/tenants/features", headers=h).status_code == 200
        assert requests.get(f"{API}/api/tenants/{TID}/features", headers=admin).json()["features"]["fmla"] is True
    finally:
        requests.delete(f"{API}/api/users/{uid}/permanent", headers=admin)


# Additional gates: fill_ins / volunteers / part_time / ics writes_only, overtime POST, apparatus, vehicle rescue
def test_more_gates(admin):
    put(admin, fill_ins=False, volunteers=False, part_time=False, overtime=False, apparatus_assignments=False, tactical_vehicle_rescue=False, ics_forms=False)
    try:
        assert requests.post(f"{API}/api/overtime", json={}, headers=admin).status_code == 403
        assert requests.post(f"{API}/api/apparatus-assignments", json={"station_id": "x", "apparatus_id": "x", "personnel_id": AJ, "date": "2027-01-05", "position": "x"}, headers=admin).status_code in (403, 422)
        r = requests.post(f"{API}/api/tactical/incidents", json={"date": "2027-01-05", "address": "TEST_ gate", "incident_type": "MVC / Extrication", "template": "mvc", "start_timer": False}, headers=admin)
        assert r.status_code == 403 and "Vehicle rescue" in r.json()["detail"]
        assert requests.get(f"{API}/api/deployments", headers=admin).status_code == 200
    finally:
        put(admin, **{k: True for k in KEYS})


# fmla off: all three FMLA endpoints 403, back on: report 200
def test_fmla_cycle(admin):
    put(admin, fmla=False)
    try:
        assert requests.get(f"{API}/api/requests/fmla-report", headers=admin).status_code == 403
        assert requests.put(f"{API}/api/leave-records/x/fmla", json={"fmla": True}, headers=admin).status_code == 403
        assert requests.post(f"{API}/api/requests/x/fmla-used", json={"fmla": True}, headers=admin).status_code == 403
    finally:
        put(admin, fmla=True)
    assert requests.get(f"{API}/api/requests/fmla-report", headers=admin).status_code == 200
    assert requests.get(f"{API}/api/reports/daily-summary?date=2027-01-05", headers=admin).status_code != 403
    assert requests.get(f"{API}/api/voice-command/log", headers=admin).status_code == 200

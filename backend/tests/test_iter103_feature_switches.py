"""Iter103: per-tenant feature switches — catalog/presets, super-admin PUT, gates on FMLA / leave types / trades / boards / routers, onboarding preset."""
import os

import pytest
import requests

API = (os.environ.get("REACT_APP_BACKEND_URL") or open("/app/frontend/.env").read().split("REACT_APP_BACKEND_URL=")[1].splitlines()[0].strip()).rstrip("/")
AJ = "b6846340-e112-43d9-a2be-c2ac43d41aae"


def login(payroll, pw):
    r = requests.post(f"{API}/api/auth/login", json={"payroll_number": payroll, "password": pw})
    r.raise_for_status()
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


@pytest.fixture(scope="module")
def ctx():
    admin = login("100001", "admin123")
    me = requests.get(f"{API}/api/tenants/me", headers=admin).json()
    tid = me["id"]
    original = requests.get(f"{API}/api/tenants/{tid}/features", headers=admin).json()["features"]
    yield {"admin": admin, "tid": tid}
    requests.put(f"{API}/api/tenants/{tid}/features", json={"features": original}, headers=admin)


def set_features(ctx, **kw):
    r = requests.put(f"{API}/api/tenants/{ctx['tid']}/features", json={"features": kw}, headers=ctx["admin"])
    assert r.status_code == 200, r.text
    return r.json()["features"]


def test_catalog_presets_and_defaults(ctx):
    c = requests.get(f"{API}/api/tenants/features/catalog", headers=ctx["admin"]).json()
    keys = {x["key"] for x in c["catalog"]}
    assert {"fmla", "military", "shift_trades", "deployments", "tactical_hazmat", "tactical_wildland", "chief_voice", "reports"} <= keys
    assert c["presets"]["career"]["features"]["fmla"] is True
    assert c["presets"]["volunteer"]["features"]["fmla"] is False and c["presets"]["volunteer"]["features"]["volunteers"] is True
    assert c["presets"]["combination"]["features"]["deployments"] is False
    mine = requests.get(f"{API}/api/tenants/features", headers=ctx["admin"]).json()["features"]
    assert set(mine) == keys
    r = requests.put(f"{API}/api/tenants/{ctx['tid']}/features", json={"features": {"nope": True}}, headers=ctx["admin"])
    assert r.status_code == 400


def test_fmla_off_blocks_fmla_endpoints_and_strips_flag(ctx):
    admin = ctx["admin"]
    set_features(ctx, fmla=False)
    assert requests.get(f"{API}/api/tenants/features", headers=admin).json()["features"]["fmla"] is False
    r = requests.get(f"{API}/api/requests/fmla-report", headers=admin)
    assert r.status_code == 403 and "FMLA" in r.json()["detail"]
    r = requests.put(f"{API}/api/leave-records/anything/fmla", json={"fmla": True}, headers=admin)
    assert r.status_code == 403
    r = requests.post(f"{API}/api/requests/anything/fmla-used", json={"fmla_used": True}, headers=admin)
    assert r.status_code == 403
    set_features(ctx, fmla=True)
    assert requests.get(f"{API}/api/requests/fmla-report", headers=admin).status_code == 200


def test_leave_type_trade_and_board_gates(ctx):
    admin = ctx["admin"]
    set_features(ctx, military=False, shift_trades=False, tactical_hazmat=False, tactical_wildland=False)
    r = requests.post(f"{API}/api/requests/leave/on-behalf", json={"personnel_id": AJ, "leave_type": "military", "days": ["2027-01-05"], "hours": 24, "service_date": "2027-01-05", "orders_note": "x"}, headers=admin)
    assert r.status_code == 403 and "Military" in r.json()["detail"], r.text
    r = requests.post(f"{API}/api/requests/trade", json={"partner_personnel_id": AJ, "my_date": "2027-01-05", "partner_date": "2027-01-06"}, headers=admin)
    assert r.status_code == 403 and "Shift trades" in r.json()["detail"], r.text
    r = requests.post(f"{API}/api/tactical/incidents", json={"date": "2027-01-05", "address": "TEST_ gate", "incident_type": "Hazmat", "template": "hazmat", "start_timer": False}, headers=admin)
    assert r.status_code == 403 and "Hazmat" in r.json()["detail"], r.text
    r = requests.post(f"{API}/api/tactical/incidents", json={"date": "2027-01-05", "address": "TEST_ gate", "incident_type": "Brush / Grass Fire", "template": "brush", "start_timer": False}, headers=admin)
    assert r.status_code == 403 and "Wildland" in r.json()["detail"], r.text
    set_features(ctx, military=True, shift_trades=True, tactical_hazmat=True, tactical_wildland=True)


def test_router_gates_block_writes_but_allow_reads(ctx):
    admin = ctx["admin"]
    set_features(ctx, deployments=False, reports=False, chief_voice=False)
    # writes_only routers: GET still works so shared screens load, POST is blocked
    assert requests.get(f"{API}/api/deployments", headers=admin).status_code in (200, 404)
    r = requests.post(f"{API}/api/deployments", json={}, headers=admin)
    assert r.status_code == 403, r.text
    # full gates
    assert requests.get(f"{API}/api/reports/daily-summary?date=2027-01-05", headers=admin).status_code == 403
    assert requests.get(f"{API}/api/voice-command/log", headers=admin).status_code == 403
    set_features(ctx, deployments=True, reports=True, chief_voice=True)
    assert requests.get(f"{API}/api/voice-command/log", headers=admin).status_code == 200

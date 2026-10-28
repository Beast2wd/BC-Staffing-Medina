"""Iter82: Battalion Chiefs may accept & approve trades they are part of; other ranks cannot."""
import os
import uuid
from datetime import date, timedelta

import pytest
import requests

API = (os.environ.get("REACT_APP_BACKEND_URL") or open("/app/frontend/.env").read().split("REACT_APP_BACKEND_URL=")[1].splitlines()[0].strip()).rstrip("/")


def next_shift_day(shift, after_days=10):
    from auth import get_shift_for_date
    d = date.today() + timedelta(days=after_days)
    while get_shift_for_date(d.isoformat()) != shift:
        d += timedelta(days=1)
    return d.isoformat()


D1, D2, D3, D4 = next_shift_day("A", 30), next_shift_day("A", 36), next_shift_day("A", 42), next_shift_day("A", 48)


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
        return p.json()["id"], login(payroll, "changeme123")

    ff_id, ff = mk("TEST_SelfFF", "Firefighter")
    bc_id, bc = mk("TEST_SelfBC", "Battalion Chief")
    yield {"admin": admin, "ff_id": ff_id, "ff": ff, "bc_id": bc_id, "bc": bc}
    for rid in requests.get(f"{API}/api/requests", params={"type": "trade"}, headers=admin).json()["requests"]:
        if rid["requester_personnel_id"] in (ff_id, bc_id) and rid["status"] == "approved":
            requests.post(f"{API}/api/requests/{rid['id']}/reverse", json={"note": "cleanup"}, headers=admin)
    for pid, payroll in made:
        requests.delete(f"{API}/api/personnel/{pid}", headers=admin)
        for u in requests.get(f"{API}/api/users", headers=admin).json():
            if u.get("payroll_number") == payroll:
                requests.delete(f"{API}/api/users/{u['id']}", headers=admin)


def test_profile_flag(ctx):
    assert requests.get(f"{API}/api/profile/me", params={"today": date.today().isoformat()}, headers=ctx["bc"]).json()["can_self_approve_trades"] is True
    assert requests.get(f"{API}/api/profile/me", params={"today": date.today().isoformat()}, headers=ctx["ff"]).json()["can_self_approve_trades"] is False


def test_bc_partner_accept_and_approve(ctx):
    r = requests.post(f"{API}/api/requests/trade", json={"partner_personnel_id": ctx["bc_id"], "my_date": D1, "partner_date": D2}, headers=ctx["ff"]).json()
    out = requests.post(f"{API}/api/requests/{r['id']}/accept", json={"approve": True}, headers=ctx["bc"])
    assert out.status_code == 200, out.text
    assert out.json()["status"] == "approved" and out.json()["trade_id"] and out.json()["decided_by"] == "TEST_SelfBC"


def test_ff_partner_cannot_accept_and_approve_but_bc_self_approves(ctx):
    r = requests.post(f"{API}/api/requests/trade", json={"partner_personnel_id": ctx["ff_id"], "my_date": D3, "partner_date": D4}, headers=ctx["bc"]).json()
    denied = requests.post(f"{API}/api/requests/{r['id']}/accept", json={"approve": True}, headers=ctx["ff"])
    assert denied.status_code == 403
    assert requests.get(f"{API}/api/requests/mine", headers=ctx["bc"]).json()["requests"][0]["status"] == "pending_coworker"
    assert requests.post(f"{API}/api/requests/{r['id']}/accept", json={}, headers=ctx["ff"]).json()["status"] == "pending"
    ok = requests.post(f"{API}/api/requests/{r['id']}/approve", json={"note": "own"}, headers=ctx["bc"])
    assert ok.status_code == 200 and ok.json()["status"] == "approved" and ok.json()["decided_by"] == "TEST_SelfBC"

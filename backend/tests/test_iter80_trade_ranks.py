"""Iter80: shift-trade rank labels across requests/mine/list/trades-day/profile/payback endpoints."""
import os
import uuid

import pytest
import requests

API = (os.environ.get("REACT_APP_BACKEND_URL") or open("/app/frontend/.env").read().split("REACT_APP_BACKEND_URL=")[1].splitlines()[0].strip()).rstrip("/")
from datetime import date, timedelta

def next_shift_day(shift, after_days=10):
    """First date at least `after_days` out on which `shift` (A/B/C) is working — trades must land on a scheduled day."""
    from auth import get_shift_for_date
    d = date.today() + timedelta(days=after_days)
    while get_shift_for_date(d.isoformat()) != shift:
        d += timedelta(days=1)
    return d.isoformat()

D1, D2 = next_shift_day("A", 20), next_shift_day("A", 26)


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
        made.append(p.json()["id"])
        return p.json()["id"], login(payroll, "changeme123")

    a_id, a = mk("TEST_Alpha80", "Firefighter")
    b_id, b = mk("TEST_Bravo80", "Engineer")
    tenant = requests.get(f"{API}/api/tenants/me", headers=admin).json()
    prev_pb = bool((tenant.get("settings") or {}).get("trade_payback_tracking"))
    requests.put(f"{API}/api/tenants/settings", json={"trade_payback_tracking": True}, headers=admin).raise_for_status()
    yield {"admin": admin, "a_id": a_id, "a": a, "b_id": b_id, "b": b, "st": st, "state": {}}
    rid = ctx_state.get("rid")
    if rid:
        requests.post(f"{API}/api/requests/{rid}/reverse", json={}, headers=admin)
    requests.put(f"{API}/api/tenants/settings", json={"trade_payback_tracking": prev_pb}, headers=admin)
    for pid in made:
        requests.delete(f"{API}/api/personnel/{pid}", headers=admin)


ctx_state = {}


# Trade request carries ranks; partner sees incoming with rank; coworker list includes rank
def test_create_trade_has_ranks(ctx):
    cw = requests.get(f"{API}/api/requests/coworkers", headers=ctx["a"]).json()
    bb = next(c for c in cw if c["id"] == ctx["b_id"])
    assert bb["rank"] == "Engineer" and bb["shift"] == "A"
    r = requests.post(f"{API}/api/requests/trade", json={"partner_personnel_id": ctx["b_id"], "my_date": D1, "partner_date": D2, "notes": "TEST"}, headers=ctx["a"])
    assert r.status_code == 200, r.text
    d = r.json()
    assert d["requester_rank"] == "Firefighter" and d["partner_rank"] == "Engineer" and d["status"] == "pending_coworker"
    ctx_state["rid"] = d["id"]
    mine = requests.get(f"{API}/api/requests/mine", headers=ctx["b"]).json()
    inc = [x for x in mine["incoming_trades"] if x["id"] == d["id"]]
    assert inc and inc[0]["requester_rank"] == "Firefighter"
    prof = requests.get(f"{API}/api/profile/me", headers=ctx["b"]).json()
    assert prof["incoming_trades"][0]["requester_rank"] == "Firefighter"
    prof_a = requests.get(f"{API}/api/profile/me", headers=ctx["a"]).json()
    assert prof_a["requests"][0]["partner_rank"] == "Engineer"


# Past date rejected
def test_past_date_rejected(ctx):
    r = requests.post(f"{API}/api/requests/trade", json={"partner_personnel_id": ctx["b_id"], "my_date": "2026-01-01", "partner_date": D2}, headers=ctx["a"])
    assert r.status_code == 400


# Accept + approve; officer list has ranks
def test_accept_approve_and_list(ctx):
    rid = ctx_state["rid"]
    acc = requests.post(f"{API}/api/requests/{rid}/accept", headers=ctx["b"])
    assert acc.status_code == 200 and acc.json()["status"] == "pending"
    ap = requests.post(f"{API}/api/requests/{rid}/approve", json={"note": "ok"}, headers=ctx["admin"])
    assert ap.status_code == 200 and ap.json()["status"] == "approved" and ap.json()["trade_id"]
    rows = requests.get(f"{API}/api/requests", params={"type": "trade"}, headers=ctx["admin"]).json()["requests"]
    row = next(x for x in rows if x["id"] == rid)
    assert row["requester_rank"] == "Firefighter" and row["partner_rank"] == "Engineer"


# trades/day returns off/working rank, both directions
def test_trades_day(ctx):
    d1 = requests.get(f"{API}/api/requests/trades/day", params={"date": D1}, headers=ctx["a"]).json()
    t = next(x for x in d1 if x["off_personnel_id"] == ctx["a_id"])
    assert t["off_rank"] == "Firefighter" and t["working_rank"] == "Engineer" and t["working_personnel_id"] == ctx["b_id"]
    assert t["station_id"] == ctx["st"]["id"] and t["shift"] == "A"
    d2 = requests.get(f"{API}/api/requests/trades/day", params={"date": D2}, headers=ctx["a"]).json()
    t2 = next(x for x in d2 if x["off_personnel_id"] == ctx["b_id"])
    assert t2["off_rank"] == "Engineer" and t2["working_rank"] == "Firefighter"


# Profile upcoming trades "other" label carries rank
def test_profile_upcoming(ctx):
    pa = requests.get(f"{API}/api/profile/me", headers=ctx["a"]).json()
    tr = {t["date"]: t for t in pa["upcoming"]["trades"]}
    assert tr[D1]["other"] == "Engineer TEST_Bravo80" and tr[D1]["i_work"] is False and tr[D2]["i_work"] is True
    pb = requests.get(f"{API}/api/profile/me", headers=ctx["b"]).json()
    trb = {t["date"]: t for t in pb["upcoming"]["trades"]}
    assert trb[D1]["other"] == "Firefighter TEST_Alpha80"


# Payback ledger names + history include rank
def test_payback(ctx):
    pb = requests.get(f"{API}/api/requests/payback", headers=ctx["admin"]).json()
    assert pb["enabled"] is True
    m = next(x for x in pb["members"] if x["personnel_id"] == ctx["a_id"])
    assert m["name"] == "Firefighter TEST_Alpha80"
    assert all(h["other"] == "Engineer TEST_Bravo80" for h in m["history"])
    mine = requests.get(f"{API}/api/requests/payback", headers=ctx["b"]).json()
    assert [x["name"] for x in mine["members"]] == ["Engineer TEST_Bravo80"]

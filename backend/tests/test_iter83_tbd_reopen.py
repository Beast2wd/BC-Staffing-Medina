"""Iter83: TBD payback day (propose/confirm) and reopening/editing trade requests (incl. approved)."""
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


D1, D2, D3 = next_shift_day("A", 60), next_shift_day("A", 66), next_shift_day("A", 72)
TODAY = date.today().isoformat()


def login(payroll, pw):
    r = requests.post(f"{API}/api/auth/login", json={"payroll_number": payroll, "password": pw})
    r.raise_for_status()
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


def me(h):
    return requests.get(f"{API}/api/profile/me", params={"today": TODAY}, headers=h).json()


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

    a_id, a = mk("TEST_TbdAnn", "Firefighter")
    b_id, b = mk("TEST_TbdBob", "Engineer")
    c_id, c = mk("TEST_TbdCal", "Firefighter")
    prev = (requests.get(f"{API}/api/tenants/me", headers=admin).json().get("settings") or {}).get("trade_payback_tracking", False)
    requests.put(f"{API}/api/tenants/settings", json={"trade_payback_tracking": True}, headers=admin)
    yield {"admin": admin, "a_id": a_id, "a": a, "b_id": b_id, "b": b, "c_id": c_id, "c": c, "st": st}
    requests.put(f"{API}/api/tenants/settings", json={"trade_payback_tracking": bool(prev)}, headers=admin)
    for r in requests.get(f"{API}/api/requests", params={"type": "trade"}, headers=admin).json()["requests"]:
        if r["requester_personnel_id"] in (a_id, b_id, c_id) and r["status"] == "approved":
            requests.post(f"{API}/api/requests/{r['id']}/reverse", json={"note": "cleanup"}, headers=admin)
    for pid, payroll in made:
        requests.delete(f"{API}/api/personnel/{pid}", headers=admin)
        for u in requests.get(f"{API}/api/users", headers=admin).json():
            if u.get("payroll_number") == payroll:
                requests.delete(f"{API}/api/users/{u['id']}", headers=admin)


def test_tbd_trade_then_propose_and_confirm(ctx):
    r = requests.post(f"{API}/api/requests/trade", json={"partner_personnel_id": ctx["b_id"], "my_date": D1, "partner_date": None}, headers=ctx["a"])
    assert r.status_code == 200, r.text
    rid = r.json()["id"]
    assert r.json()["partner_date"] is None
    assert requests.post(f"{API}/api/requests/{rid}/accept", json={}, headers=ctx["b"]).json()["status"] == "pending"
    ap = requests.post(f"{API}/api/requests/{rid}/approve", json={"note": ""}, headers=ctx["admin"]).json()
    assert ap["status"] == "approved"
    # payback tally: Ann owes 1 (covered_for_me) and has repaid nothing
    pb = me(ctx["a"])
    assert pb["payback"]["covered_for_me"] == 1 and pb["payback"]["i_covered"] == 0
    tbd = pb["tbd_trades"]
    assert len(tbd) == 1 and tbd[0]["id"] == rid and tbd[0]["partner_shift"] == "A" and tbd[0]["i_requested"] is True
    assert any(t["date"] is None for t in pb["upcoming"]["trades"])
    # Bob proposes a day; Bob cannot confirm his own proposal; Ann confirms
    bad = requests.post(f"{API}/api/requests/{rid}/payback-date", json={"date": next_shift_day("B", 60)}, headers=ctx["b"])
    assert bad.status_code == 400 and "Shift day" in bad.text
    prop = requests.post(f"{API}/api/requests/{rid}/payback-date", json={"date": D2}, headers=ctx["b"]).json()
    assert prop["payback_proposal"]["date"] == D2
    assert requests.post(f"{API}/api/requests/{rid}/payback-date/confirm", headers=ctx["b"]).status_code == 400
    done = requests.post(f"{API}/api/requests/{rid}/payback-date/confirm", headers=ctx["a"]).json()
    assert done["partner_date"] == D2 and done["payback_proposal"] is None
    day = requests.get(f"{API}/api/requests/trades/day", params={"date": D2}, headers=ctx["admin"]).json()
    assert any(t["off_personnel_id"] == ctx["b_id"] and t["working_personnel_id"] == ctx["a_id"] for t in day)
    pb = me(ctx["a"])
    assert pb["payback"]["i_covered"] == 1 and pb["tbd_trades"] == []


def test_edit_pending_and_reopen_approved(ctx):
    r = requests.post(f"{API}/api/requests/trade", json={"partner_personnel_id": ctx["b_id"], "my_date": D3, "partner_date": D2, "notes": "v1"}, headers=ctx["c"]).json()
    rid = r["id"]
    # Bob accepts → pending; Cal edits → back to pending_coworker with new notes
    requests.post(f"{API}/api/requests/{rid}/accept", json={}, headers=ctx["b"])
    not_mine = requests.put(f"{API}/api/requests/{rid}", json={"partner_personnel_id": ctx["b_id"], "my_date": D3, "partner_date": None, "notes": "x"}, headers=ctx["a"])
    assert not_mine.status_code == 403
    ed = requests.put(f"{API}/api/requests/{rid}", json={"partner_personnel_id": ctx["b_id"], "my_date": D3, "partner_date": None, "notes": "v2"}, headers=ctx["c"]).json()
    assert ed["status"] == "pending_coworker" and ed["notes"] == "v2" and ed["partner_date"] is None and ed["partner_accepted_at"] is None
    # approve it, then reopen the approved trade → off the roster, back to coworker
    requests.post(f"{API}/api/requests/{rid}/accept", json={}, headers=ctx["b"])
    assert requests.post(f"{API}/api/requests/{rid}/approve", json={"note": ""}, headers=ctx["admin"]).json()["status"] == "approved"
    assert any(t["off_personnel_id"] == ctx["c_id"] for t in requests.get(f"{API}/api/requests/trades/day", params={"date": D3}, headers=ctx["admin"]).json())
    prof = me(ctx["c"])
    assert any(t.get("edit") and t["edit"]["id"] == rid and t["edit"]["status"] == "approved" for t in prof["upcoming"]["trades"])
    re = requests.put(f"{API}/api/requests/{rid}", json={"partner_personnel_id": ctx["b_id"], "my_date": D3, "partner_date": D2, "notes": "v3"}, headers=ctx["c"]).json()
    assert re["status"] == "pending_coworker" and re["trade_id"] is None and re["reopened_from"] == "approved"
    assert not any(t["off_personnel_id"] == ctx["c_id"] for t in requests.get(f"{API}/api/requests/trades/day", params={"date": D3}, headers=ctx["admin"]).json())
    # deny, then the requester can reopen & resubmit; denied shows in profile requests
    requests.post(f"{API}/api/requests/{rid}/accept", json={}, headers=ctx["b"])
    assert requests.post(f"{API}/api/requests/{rid}/deny", json={"note": "no"}, headers=ctx["admin"]).json()["status"] == "denied"
    assert any(x["id"] == rid and x["status"] == "denied" for x in me(ctx["c"])["requests"])
    again = requests.put(f"{API}/api/requests/{rid}", json={"partner_personnel_id": ctx["b_id"], "my_date": D3, "partner_date": D2, "notes": "v4"}, headers=ctx["c"]).json()
    assert again["status"] == "pending_coworker" and again["decision_note"] == ""
    requests.post(f"{API}/api/requests/{rid}/cancel", headers=ctx["c"])

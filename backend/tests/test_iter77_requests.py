"""Iter77: member leave requests + shift trades (coworker accept → officer approve → reverse), approver flags, profile PDF."""
import os
import uuid
from datetime import date, timedelta

import requests

API = (os.environ.get("REACT_APP_BACKEND_URL") or open("/app/frontend/.env").read().split("REACT_APP_BACKEND_URL=")[1].splitlines()[0].strip()).rstrip("/")
ADMIN = {}

def next_shift_day(shift, after_days=10):
    """First date at least `after_days` out on which `shift` (A/B/C) is working — trades must land on a scheduled day."""
    from auth import get_shift_for_date
    d = date.today() + timedelta(days=after_days)
    while get_shift_for_date(d.isoformat()) != shift:
        d += timedelta(days=1)
    return d.isoformat()

D1 = next_shift_day("A", 12)
D2 = next_shift_day("A", 18)


def login(payroll, pw):
    r = requests.post(f"{API}/api/auth/login", json={"payroll_number": payroll, "password": pw})
    r.raise_for_status()
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


def setup_module(_):
    ADMIN.update(login("100001", "admin123"))


def mk_person(name, rank, st):
    payroll = f"R{uuid.uuid4().hex[:6]}"
    p = requests.post(f"{API}/api/personnel", json={"payroll_number": payroll, "name": name, "rank": rank, "station_id": st["id"], "shift": "A", "battalion_id": st["battalion_id"]}, headers=ADMIN)
    assert p.status_code == 200, p.text
    return p.json()["id"], payroll, login(payroll, "changeme123")


def test_leave_request_lifecycle_and_reversal():
    st = requests.get(f"{API}/api/stations", headers=ADMIN).json()[0]
    pid, payroll, me = mk_person("Req Member", "Firefighter", st)
    try:
        before = requests.get(f"{API}/api/profile/me", headers=me).json()["balances"]["vacation"]
        r = requests.post(f"{API}/api/requests/leave", json={"leave_type": "vacation", "start_date": D1, "end_date": D1, "hours": 24, "notes": "family"}, headers=me)
        assert r.status_code == 200, r.text
        rid = r.json()["id"]
        prof = requests.get(f"{API}/api/profile/me", headers=me).json()
        assert [x["id"] for x in prof["requests"]] == [rid] and prof["balances"]["vacation"]["used"] == before["used"]  # nothing deducted yet
        assert prof["upcoming"]["leave"] == []  # not on the books until approved
        # admin sees it pending and approves
        lst = requests.get(f"{API}/api/requests", params={"type": "leave", "status": "pending"}, headers=ADMIN).json()
        assert any(x["id"] == rid for x in lst["requests"]) and lst["can_approve_leave"] is True
        ap = requests.post(f"{API}/api/requests/{rid}/approve", json={"note": "ok"}, headers=ADMIN).json()
        assert ap["status"] == "approved" and ap["leave_record_id"]
        prof = requests.get(f"{API}/api/profile/me", headers=me).json()
        assert prof["balances"]["vacation"]["used"] == before["used"] + 1 and prof["balances"]["vacation"]["hours_balance"] == before["hours_balance"] - 24
        assert prof["upcoming"]["leave"][0]["start_date"] == D1 and prof["requests"] == []
        # reverse → leave record gone, balance restored
        rv = requests.post(f"{API}/api/requests/{rid}/reverse", json={"note": "staffing"}, headers=ADMIN).json()
        assert rv["status"] == "reversed"
        prof = requests.get(f"{API}/api/profile/me", headers=me).json()
        assert prof["balances"]["vacation"]["used"] == before["used"] and prof["balances"]["vacation"]["hours_balance"] == before["hours_balance"] and prof["upcoming"]["leave"] == []
        assert requests.get(f"{API}/api/leave-records/{ap['leave_record_id']}", headers=ADMIN).status_code in (404, 405)
        # member got notifications
        notes = requests.get(f"{API}/api/user-notifications", headers=me).json()
        texts = " ".join(n.get("title", "") for n in (notes if isinstance(notes, list) else notes.get("notifications", [])))
        assert "approved" in texts.lower() and "reversed" in texts.lower()
        # validation + cancel
        assert requests.post(f"{API}/api/requests/leave", json={"leave_type": "bogus", "start_date": D1, "end_date": D1}, headers=me).status_code == 400
        rid2 = requests.post(f"{API}/api/requests/leave", json={"leave_type": "holiday", "start_date": D2, "end_date": D2, "hours": 24}, headers=me).json()["id"]
        assert requests.post(f"{API}/api/requests/{rid2}/cancel", headers=me).json()["status"] == "cancelled"
        assert requests.post(f"{API}/api/requests/{rid2}/approve", json={}, headers=ADMIN).status_code == 400
    finally:
        requests.delete(f"{API}/api/personnel/{pid}", headers=ADMIN)


def test_trade_needs_coworker_then_lieutenant_and_leave_needs_bc_flag():
    st = requests.get(f"{API}/api/stations", headers=ADMIN).json()[0]
    a_id, _, a = mk_person("Trade Alpha", "Firefighter", st)
    b_id, _, b = mk_person("Trade Bravo", "Firefighter", st)
    lt_id, lt_payroll, lt = mk_person("Lt Charlie", "Lieutenant", st)
    try:
        lt_user = requests.get(f"{API}/api/auth/me", headers=lt).json()
        assert lt_user["role"] == "lieutenant"
        cw = requests.get(f"{API}/api/requests/coworkers", headers=a).json()
        assert any(c["id"] == b_id for c in cw) and not any(c["id"] == a_id for c in cw)
        r = requests.post(f"{API}/api/requests/trade", json={"partner_personnel_id": b_id, "my_date": D1, "partner_date": D2, "notes": "wedding"}, headers=a).json()
        assert r["status"] == "pending_coworker"
        # officer cannot approve before coworker accepts
        assert requests.post(f"{API}/api/requests/{r['id']}/approve", json={}, headers=lt).status_code == 400
        # partner sees it incoming and accepts
        pb = requests.get(f"{API}/api/profile/me", headers=b).json()
        assert [x["id"] for x in pb["incoming_trades"]] == [r["id"]]
        assert requests.post(f"{API}/api/requests/{r['id']}/accept", headers=a).status_code == 400  # requester can't accept own
        acc = requests.post(f"{API}/api/requests/{r['id']}/accept", headers=b).json()
        assert acc["status"] == "pending" and acc["partner_accepted_at"]
        # lieutenant approves trades
        ap = requests.post(f"{API}/api/requests/{r['id']}/approve", json={"note": "fine"}, headers=lt).json()
        assert ap["status"] == "approved" and ap["trade_id"]
        pa = requests.get(f"{API}/api/profile/me", headers=a).json()
        tr = {t["date"]: t for t in pa["upcoming"]["trades"]}
        assert tr[D1]["i_work"] is False and tr[D1]["other"] == "Firefighter Trade Bravo" and tr[D2]["i_work"] is True
        pb = requests.get(f"{API}/api/profile/me", headers=b).json()
        trb = {t["date"]: t for t in pb["upcoming"]["trades"]}
        assert trb[D1]["i_work"] is True and trb[D2]["i_work"] is False
        assert any(t["request_id"] == r["id"] for t in requests.get(f"{API}/api/requests/trades", headers=lt).json())
        # lieutenant cannot approve benefit time until flagged as ride-up approver
        lr = requests.post(f"{API}/api/requests/leave", json={"leave_type": "vacation", "start_date": D2, "end_date": D2, "hours": 24}, headers=a).json()
        assert requests.post(f"{API}/api/requests/{lr['id']}/approve", json={}, headers=lt).status_code == 403
        assert requests.get(f"{API}/api/requests", params={"type": "leave"}, headers=lt).json()["can_approve_leave"] is False
        aps = requests.get(f"{API}/api/requests/approvers", headers=ADMIN).json()
        assert any(u["id"] == lt_user["id"] and u["can_approve_leave"] is False for u in aps)
        requests.put(f"{API}/api/requests/approvers/{lt_user['id']}", json={"can_approve_leave": True}, headers=ADMIN).raise_for_status()
        lt = login(lt_payroll, "changeme123")
        assert requests.post(f"{API}/api/requests/{lr['id']}/approve", json={}, headers=lt).json()["status"] == "approved"
        # reverse the trade
        rv = requests.post(f"{API}/api/requests/{r['id']}/reverse", json={}, headers=lt).json()
        assert rv["status"] == "reversed" and requests.get(f"{API}/api/profile/me", headers=a).json()["upcoming"]["trades"] == []
        # firefighter cannot list requests or approve
        assert requests.get(f"{API}/api/requests", headers=a).status_code == 403
        # pdf for member
        pdf = requests.get(f"{API}/api/profile/me/summary.pdf", headers=a)
        assert pdf.status_code == 200 and pdf.headers["content-type"].startswith("application/pdf")
        import fitz
        text = "".join(p.get_text() for p in fitz.open(stream=pdf.content, filetype="pdf"))
        assert "Trade Alpha" in text and "BENEFIT TIME" in text and "Vacation" in text
    finally:
        for pid in (a_id, b_id, lt_id):
            requests.delete(f"{API}/api/personnel/{pid}", headers=ADMIN)

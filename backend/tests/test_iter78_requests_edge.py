"""Iter78: edge cases for /api/requests + /api/profile (validation, authz, no-personnel login, deny/decline/cancel paths)."""
import os
from datetime import date, timedelta

import pytest
import requests

API = os.environ.get("REACT_APP_BACKEND_URL", "").rstrip("/") or open("/app/frontend/.env").read().split("REACT_APP_BACKEND_URL=")[1].splitlines()[0].strip().rstrip("/")
F1 = (date.today() + timedelta(days=200)).isoformat()
F2 = (date.today() + timedelta(days=203)).isoformat()
PAST = (date.today() - timedelta(days=30)).isoformat()


def login(payroll, pw):
    r = requests.post(f"{API}/api/auth/login", json={"payroll_number": payroll, "password": pw})
    if r.status_code != 200:
        pytest.skip(f"login {payroll} failed: {r.status_code}")
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


@pytest.fixture(scope="module")
def admin():
    return login("100001", "admin123")


@pytest.fixture(scope="module")
def ff():
    return login("1234", "firefighter123")


@pytest.fixture(scope="module")
def m1():
    return login("UIREQ1", "testpass1")


@pytest.fixture(scope="module")
def m2():
    return login("UIREQ2", "testpass1")


@pytest.fixture(scope="module")
def lt():
    return login("UIREQ3", "testpass1")


@pytest.fixture(scope="module")
def m2_pid(m1):
    cw = requests.get(f"{API}/api/requests/coworkers", headers=m1).json()
    mc = [c for c in cw if c["name"] == "Mike Chen"]
    assert mc, "Mike Chen not in coworkers"
    return mc[0]["id"]


# profile for login without personnel record
def test_profile_no_personnel(ff):
    r = requests.get(f"{API}/api/profile/me", headers=ff)
    assert r.status_code == 200
    d = r.json()
    assert d["has_personnel_record"] is False
    assert d["upcoming"] == {"leave": [], "overtime": [], "fill_ins": [], "trades": []}
    assert d["requests"] == [] and d["incoming_trades"] == []


def test_pdf_no_personnel(ff):
    r = requests.get(f"{API}/api/profile/me/summary.pdf", headers=ff)
    assert r.status_code == 200 and r.headers["content-type"].startswith("application/pdf")
    assert r.content[:4] == b"%PDF"


def test_no_personnel_cannot_request(ff):
    r = requests.post(f"{API}/api/requests/leave", json={"leave_type": "vacation", "start_date": F1, "end_date": F1}, headers=ff)
    assert r.status_code == 400
    assert requests.get(f"{API}/api/requests/mine", headers=ff).json() == {"requests": [], "incoming_trades": [], "trades": []}


def test_firefighter_forbidden_officer_endpoints(ff, m1):
    assert requests.get(f"{API}/api/requests", headers=ff).status_code == 403
    assert requests.get(f"{API}/api/requests", headers=m1).status_code == 403
    assert requests.get(f"{API}/api/requests/approvers", headers=m1).status_code == 403
    assert requests.post(f"{API}/api/requests/nonexistent/approve", json={}, headers=m1).status_code == 403


def test_lieutenant_cannot_manage_approvers(lt):
    assert requests.get(f"{API}/api/requests/approvers", headers=lt).status_code == 403


# leave validation
@pytest.mark.parametrize("payload", [
    {"leave_type": "bogus", "start_date": F1, "end_date": F1},
    {"leave_type": "vacation", "start_date": F2, "end_date": F1},
    {"leave_type": "vacation", "start_date": F1, "end_date": F1, "hours": 0},
])
def test_leave_validation(m1, payload):
    assert requests.post(f"{API}/api/requests/leave", json=payload, headers=m1).status_code == 400


def test_leave_missing_field_422(m1):
    assert requests.post(f"{API}/api/requests/leave", json={"leave_type": "vacation"}, headers=m1).status_code == 422


def test_unknown_request_404(admin):
    assert requests.post(f"{API}/api/requests/does-not-exist/approve", json={}, headers=admin).status_code == 404


# deny flow + cannot approve/reverse after deny; other user cannot cancel
def test_leave_deny_then_locked(admin, m1, m2):
    r = requests.post(f"{API}/api/requests/leave", json={"leave_type": "sick", "start_date": F1, "end_date": F1, "hours": 24, "notes": "TEST_deny"}, headers=m1)
    assert r.status_code == 200
    rid = r.json()["id"]
    assert requests.post(f"{API}/api/requests/{rid}/cancel", headers=m2).status_code == 400  # not mine
    d = requests.post(f"{API}/api/requests/{rid}/deny", json={"note": "TEST no"}, headers=admin)
    assert d.status_code == 200 and d.json()["status"] == "denied" and d.json()["decision_note"] == "TEST no"
    assert requests.post(f"{API}/api/requests/{rid}/approve", json={}, headers=admin).status_code == 400
    assert requests.post(f"{API}/api/requests/{rid}/reverse", json={}, headers=admin).status_code == 400
    assert requests.post(f"{API}/api/requests/{rid}/cancel", headers=m1).status_code == 400


# trade validation + decline path
def test_trade_self_and_unknown(m1):
    me = requests.get(f"{API}/api/requests/mine", headers=m1)
    assert me.status_code == 200
    assert requests.post(f"{API}/api/requests/trade", json={"partner_personnel_id": "nope", "my_date": F1, "partner_date": F2}, headers=m1).status_code == 404


def test_trade_decline(m1, m2, admin, m2_pid):
    r = requests.post(f"{API}/api/requests/trade", json={"partner_personnel_id": m2_pid, "my_date": F1, "partner_date": F2, "notes": "TEST_decline"}, headers=m1).json()
    assert r["status"] == "pending_coworker"
    assert requests.post(f"{API}/api/requests/{r['id']}/approve", json={}, headers=admin).status_code == 400
    assert requests.post(f"{API}/api/requests/{r['id']}/decline", json={"note": "busy"}, headers=m1).status_code == 400  # requester can't decline
    d = requests.post(f"{API}/api/requests/{r['id']}/decline", json={"note": "busy"}, headers=m2).json()
    assert d["status"] == "declined"
    assert requests.post(f"{API}/api/requests/{r['id']}/accept", headers=m2).status_code == 400


# validation gaps (expected to be rejected; reported if not)
def test_trade_past_date_rejected(m1, m2_pid):
    r = requests.post(f"{API}/api/requests/trade", json={"partner_personnel_id": m2_pid, "my_date": PAST, "partner_date": F2}, headers=m1)
    if r.status_code == 200:
        requests.post(f"{API}/api/requests/{r.json()['id']}/cancel", headers=m1)
    assert r.status_code == 400, "trade with past date accepted"


def test_leave_past_date_rejected(m1):
    r = requests.post(f"{API}/api/requests/leave", json={"leave_type": "vacation", "start_date": PAST, "end_date": PAST}, headers=m1)
    if r.status_code == 200:
        requests.post(f"{API}/api/requests/{r.json()['id']}/cancel", headers=m1)
    assert r.status_code == 400, "leave request for past date accepted"


def test_trade_bad_date_format_rejected(m1, m2_pid):
    r = requests.post(f"{API}/api/requests/trade", json={"partner_personnel_id": m2_pid, "my_date": "garbage", "partner_date": F2}, headers=m1)
    if r.status_code == 200:
        requests.post(f"{API}/api/requests/{r.json()['id']}/cancel", headers=m1)
    assert r.status_code in (400, 422), "trade with non-date string accepted"

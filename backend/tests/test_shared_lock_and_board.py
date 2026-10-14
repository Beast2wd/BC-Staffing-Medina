"""Tests for Board-Linked Shared ICS Forms + Lock/Unlock + board_locked (iteration 58).

Covers:
- POST shared with incident_id -> listed in GET /incidents/{id}/shared-ics-forms (officer-only)
- GET /shared-ics-forms?incident_id= filters
- Lock creator (BC) -> locked:true + lock.by/at; PUT -> 423; unlock -> PUT 200
- Firefighter POST lock on a BC-created form -> 403
- Admin (officer) can lock/unlock a form they didn't create -> 200
- Shared form tagged to a LOCKED tactical incident: GET.board_locked True; PUT -> 423
"""
import os
import time
import uuid
import pytest
import requests

BASE = os.environ["REACT_APP_BACKEND_URL"].rstrip("/")
API = f"{BASE}/api"
ACTIVE_INC = "008df573-5302-4f06-9dfc-458977edbfa9"


def login(payroll: str, password: str) -> str:
    r = requests.post(f"{API}/auth/login", json={"payroll_number": payroll, "password": password}, timeout=20)
    assert r.status_code == 200, f"login {payroll}: {r.status_code} {r.text}"
    return r.json()["access_token"]


def H(tok): return {"Authorization": f"Bearer {tok}"}


@pytest.fixture(scope="module")
def tokens():
    return {
        "bc": login("100002", "bc123"),
        "admin": login("100001", "admin123"),
        "ff": login("1234", "firefighter123"),
    }


@pytest.fixture
def shared_cleanup():
    created = []
    yield created
    admin = login("100001", "admin123")
    for sid in created:
        try:
            requests.delete(f"{API}/tactical/shared-ics-forms/{sid}", headers=H(admin), timeout=15)
        except Exception:
            pass


# ---------- Board-linked list + list filter ----------
def test_shared_tagged_to_incident_appears_in_board_list_and_filter(tokens, shared_cleanup):
    label = f"TEST_board_{uuid.uuid4().hex[:6]}"
    r = requests.post(f"{API}/tactical/shared-ics-forms", json={"code": "213", "incident_id": ACTIVE_INC, "incident_label": label}, headers=H(tokens["bc"]), timeout=20)
    assert r.status_code == 200, r.text
    sid = r.json()["id"]
    shared_cleanup.append(sid)
    assert r.json()["incident_id"] == ACTIVE_INC

    # officer board-list
    r2 = requests.get(f"{API}/tactical/incidents/{ACTIVE_INC}/shared-ics-forms", headers=H(tokens["bc"]), timeout=20)
    assert r2.status_code == 200
    ids = [d["id"] for d in r2.json()]
    assert sid in ids

    # list filter
    r3 = requests.get(f"{API}/tactical/shared-ics-forms", params={"incident_id": ACTIVE_INC}, headers=H(tokens["bc"]), timeout=20)
    assert r3.status_code == 200
    assert sid in [d["id"] for d in r3.json()]
    # all returned docs are for this incident
    for d in r3.json():
        assert d.get("incident_id") == ACTIVE_INC


def test_board_shared_list_firefighter_forbidden(tokens):
    r = requests.get(f"{API}/tactical/incidents/{ACTIVE_INC}/shared-ics-forms", headers=H(tokens["ff"]), timeout=20)
    assert r.status_code in (401, 403)


# ---------- Lock/Unlock ----------
def test_lock_creator_bc_then_put_423_then_unlock(tokens, shared_cleanup):
    r = requests.post(f"{API}/tactical/shared-ics-forms", json={"code": "213", "incident_label": f"TEST_lock_{uuid.uuid4().hex[:6]}"}, headers=H(tokens["bc"]), timeout=20)
    sid = r.json()["id"]
    shared_cleanup.append(sid)

    # before lock: can_lock true, locked absent/False
    g = requests.get(f"{API}/tactical/shared-ics-forms/{sid}", headers=H(tokens["bc"]), timeout=20).json()
    assert g["can_lock"] is True
    assert not g.get("locked")

    # lock
    L = requests.post(f"{API}/tactical/shared-ics-forms/{sid}/lock", json={"locked": True}, headers=H(tokens["bc"]), timeout=20)
    assert L.status_code == 200, L.text
    lj = L.json()
    assert lj["locked"] is True
    assert lj["lock"]["by"] and lj["lock"]["at"]

    # GET reflects
    g2 = requests.get(f"{API}/tactical/shared-ics-forms/{sid}", headers=H(tokens["bc"]), timeout=20).json()
    assert g2["locked"] is True
    assert g2["lock"]["by"]

    # PUT 423
    p = requests.put(f"{API}/tactical/shared-ics-forms/{sid}", json={"values": {"Subject": "x"}, "patch": True}, headers=H(tokens["bc"]), timeout=20)
    assert p.status_code == 423

    # unlock
    U = requests.post(f"{API}/tactical/shared-ics-forms/{sid}/lock", json={"locked": False}, headers=H(tokens["bc"]), timeout=20)
    assert U.status_code == 200
    assert U.json()["locked"] is False

    # PUT works again
    p2 = requests.put(f"{API}/tactical/shared-ics-forms/{sid}", json={"values": {"Subject": "x2"}, "patch": True}, headers=H(tokens["bc"]), timeout=20)
    assert p2.status_code == 200
    assert p2.json()["filled"] >= 1


def test_firefighter_cannot_lock_bc_form(tokens, shared_cleanup):
    r = requests.post(f"{API}/tactical/shared-ics-forms", json={"code": "213", "incident_label": f"TEST_ffNolock_{uuid.uuid4().hex[:6]}"}, headers=H(tokens["bc"]), timeout=20)
    sid = r.json()["id"]
    shared_cleanup.append(sid)

    # firefighter GET -> can_lock false
    g = requests.get(f"{API}/tactical/shared-ics-forms/{sid}", headers=H(tokens["ff"]), timeout=20).json()
    assert g["can_lock"] is False

    # firefighter lock attempt -> 403
    L = requests.post(f"{API}/tactical/shared-ics-forms/{sid}/lock", json={"locked": True}, headers=H(tokens["ff"]), timeout=20)
    assert L.status_code == 403


def test_admin_officer_can_lock_and_unlock_non_own(tokens, shared_cleanup):
    r = requests.post(f"{API}/tactical/shared-ics-forms", json={"code": "213", "incident_label": f"TEST_adminLock_{uuid.uuid4().hex[:6]}"}, headers=H(tokens["bc"]), timeout=20)
    sid = r.json()["id"]
    shared_cleanup.append(sid)

    L = requests.post(f"{API}/tactical/shared-ics-forms/{sid}/lock", json={"locked": True}, headers=H(tokens["admin"]), timeout=20)
    assert L.status_code == 200
    assert L.json()["locked"] is True

    U = requests.post(f"{API}/tactical/shared-ics-forms/{sid}/lock", json={"locked": False}, headers=H(tokens["admin"]), timeout=20)
    assert U.status_code == 200
    assert U.json()["locked"] is False


# ---------- board_locked (incident lock blocks edit) ----------
def test_board_locked_incident_sets_board_locked_and_returns_423(tokens, shared_cleanup):
    bc = tokens["bc"]
    # Create a throwaway incident
    inc = requests.post(f"{API}/tactical/incidents", json={"date": "2026-01-15", "address": f"TEST_lockBoard_{uuid.uuid4().hex[:6]}", "template": "minimal", "start_timer": True}, headers=H(bc), timeout=20)
    assert inc.status_code in (200, 201), inc.text
    inc_id = inc.json()["id"]

    try:
        # Share a 213 to it
        s = requests.post(f"{API}/tactical/shared-ics-forms", json={"code": "213", "incident_id": inc_id}, headers=H(bc), timeout=20)
        assert s.status_code == 200, s.text
        sid = s.json()["id"]
        shared_cleanup.append(sid)

        # terminate + lock the incident
        t = requests.post(f"{API}/tactical/incidents/{inc_id}/terminate", json={}, headers=H(bc), timeout=20)
        assert t.status_code in (200, 204), t.text
        lk = requests.post(f"{API}/tactical/incidents/{inc_id}/lock", json={"password": "test1234"}, headers=H(bc), timeout=20)
        assert lk.status_code == 200, lk.text

        # Shared form GET shows board_locked true
        g = requests.get(f"{API}/tactical/shared-ics-forms/{sid}", headers=H(bc), timeout=20).json()
        assert g.get("board_locked") is True

        # PUT -> 423
        p = requests.put(f"{API}/tactical/shared-ics-forms/{sid}", json={"values": {"Subject": "nope"}, "patch": True}, headers=H(bc), timeout=20)
        assert p.status_code == 423

        # unlock board -> PUT works
        uk = requests.post(f"{API}/tactical/incidents/{inc_id}/unlock", json={"password": "test1234"}, headers=H(bc), timeout=20)
        assert uk.status_code == 200
        g2 = requests.get(f"{API}/tactical/shared-ics-forms/{sid}", headers=H(bc), timeout=20).json()
        assert g2.get("board_locked") is False
    finally:
        # try cleanup incident
        try:
            requests.delete(f"{API}/tactical/incidents/{inc_id}", headers=H(bc), timeout=20)
        except Exception:
            pass

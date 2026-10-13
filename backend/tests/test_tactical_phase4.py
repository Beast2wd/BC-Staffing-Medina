"""Tactical Worksheet Phase 4 — Tap Out vs Terminate, Lock/Unlock, DELETE, voice parse."""
import os
import pytest
import requests
from datetime import date

BASE = os.environ.get('REACT_APP_BACKEND_URL').rstrip('/')
API = f"{BASE}/api"


# ---------- fixtures ----------
@pytest.fixture(scope="module")
def admin_token():
    r = requests.post(f"{API}/auth/login", json={"payroll_number": "100001", "password": "admin123"})
    assert r.status_code == 200, r.text
    return r.json()["access_token"]


@pytest.fixture(scope="module")
def bc_token():
    r = requests.post(f"{API}/auth/login", json={"payroll_number": "100002", "password": "bc123"})
    if r.status_code != 200:
        return None
    return r.json()["access_token"]


@pytest.fixture(scope="module")
def h(admin_token):
    return {"Authorization": f"Bearer {admin_token}", "Content-Type": "application/json"}


def _mk_incident(h, address="QA PHASE4"):
    today = date.today().isoformat()
    r = requests.post(f"{API}/tactical/incidents", json={
        "date": today, "address": address, "incident_type": "Structure Fire",
        "alarm_level": 1, "template": "standard", "start_timer": True
    }, headers=h)
    assert r.status_code == 200, r.text
    return r.json()


@pytest.fixture(scope="module", autouse=True)
def cleanup_at_end():
    yield
    from pymongo import MongoClient
    from dotenv import dotenv_values
    env = dotenv_values("/app/backend/.env")
    mongo_url = env.get("MONGO_URL") or os.environ.get("MONGO_URL")
    db_name = env.get("DB_NAME") or os.environ.get("DB_NAME")
    if not (mongo_url and db_name):
        print("[cleanup] skipped: no mongo config")
        return
    client = MongoClient(mongo_url)
    res = client[db_name].tactical_incidents.delete_many({"address": {"$regex": "^QA "}})
    print(f"[cleanup] deleted {res.deleted_count} QA incidents")
    client.close()


# ---------- helpers ----------
def _group(inc, name):
    return next(g for g in inc["groups"] if g["name"] == name)


def _avail(inc, prefer=None):
    avail = [u for u in inc["units"] if u.get("status") == "available"]
    if prefer:
        picked = next((u for u in avail if prefer in u["name"]), None)
        if picked:
            return picked
    return avail[0]


# ---------- A: Tap Out vs Terminate ----------
class TestTapOutVsTerminate:
    def test_tap_out_keeps_active_and_unit_assigned(self, h):
        inc = _mk_incident(h, "QA PHASE4 tapout")
        inc_id = inc["id"]
        fa = _group(inc, "Fire Attack")
        u = _avail(inc, "Engine 11")
        r = requests.post(f"{API}/tactical/incidents/{inc_id}/units/{u['id']}/assign",
                          json={"group_id": fa["id"]}, headers=h)
        assert r.status_code == 200
        r = requests.post(f"{API}/tactical/incidents/{inc_id}/tap-out", json={}, headers=h)
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["status"] == "active"
        assert d.get("tapped_out_at")
        cu = next(x for x in d["units"] if x["id"] == u["id"])
        assert cu["status"] == "assigned"
        assert cu["group_id"] == fa["id"]
        tl_count_before = sum(1 for t in d["timeline"] if "TAPPED OUT" in t.get("text", ""))
        assert tl_count_before >= 1

        # idempotent — second tap-out adds no new timeline entry
        r2 = requests.post(f"{API}/tactical/incidents/{inc_id}/tap-out", json={}, headers=h)
        assert r2.status_code == 200
        d2 = r2.json()
        tl_count_after = sum(1 for t in d2["timeline"] if "TAPPED OUT" in t.get("text", ""))
        assert tl_count_after == tl_count_before, "second tap-out should not add a new timeline entry"

    def test_terminate_closes_releases_units_sets_ended_at(self, h):
        inc = _mk_incident(h, "QA PHASE4 terminate")
        inc_id = inc["id"]
        fa = _group(inc, "Fire Attack")
        u = _avail(inc, "Engine 12")
        requests.post(f"{API}/tactical/incidents/{inc_id}/units/{u['id']}/assign",
                      json={"group_id": fa["id"]}, headers=h)
        # also assume command
        c = _avail(inc, "Battalion")
        if c:
            requests.post(f"{API}/tactical/incidents/{inc_id}/command",
                          json={"unit_id": c["id"]}, headers=h)
        r = requests.post(f"{API}/tactical/incidents/{inc_id}/terminate", json={}, headers=h)
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["status"] == "closed"
        assert d.get("ended_at")
        assert d.get("command_unit") is None
        cu = next(x for x in d["units"] if x["id"] == u["id"])
        assert cu["status"] == "released"


# ---------- B: Lock / Unlock ----------
class TestLockUnlock:
    def test_lock_requires_closed(self, h):
        inc = _mk_incident(h, "QA PHASE4 lock-active")
        inc_id = inc["id"]
        r = requests.post(f"{API}/tactical/incidents/{inc_id}/lock",
                          json={"password": "fire1234"}, headers=h)
        assert r.status_code == 400, r.text

    def test_lock_min_length_and_hash_hidden(self, h):
        inc = _mk_incident(h, "QA PHASE4 lock-good")
        inc_id = inc["id"]
        # terminate
        r = requests.post(f"{API}/tactical/incidents/{inc_id}/terminate", json={}, headers=h)
        assert r.status_code == 200
        # too short
        r = requests.post(f"{API}/tactical/incidents/{inc_id}/lock",
                          json={"password": "abc"}, headers=h)
        assert r.status_code == 400
        # good
        r = requests.post(f"{API}/tactical/incidents/{inc_id}/lock",
                          json={"password": "fire1234"}, headers=h)
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["locked"] is True
        assert "hash" not in (d.get("lock") or {})
        assert d["lock"]["by"]
        # GET also hides hash
        g = requests.get(f"{API}/tactical/incidents/{inc_id}", headers=h)
        assert g.status_code == 200
        assert "hash" not in (g.json().get("lock") or {})

        # already locked → 400
        r = requests.post(f"{API}/tactical/incidents/{inc_id}/lock",
                          json={"password": "fire1234"}, headers=h)
        assert r.status_code == 400

    def test_locked_mutations_return_423(self, h):
        inc = _mk_incident(h, "QA PHASE4 lock-mut")
        inc_id = inc["id"]
        requests.post(f"{API}/tactical/incidents/{inc_id}/terminate", json={}, headers=h)
        requests.post(f"{API}/tactical/incidents/{inc_id}/lock",
                      json={"password": "fire1234"}, headers=h)
        # notes
        r = requests.post(f"{API}/tactical/incidents/{inc_id}/notes",
                          json={"text": "nope"}, headers=h)
        assert r.status_code == 423, r.text
        # reopen
        r = requests.post(f"{API}/tactical/incidents/{inc_id}/reopen", json={}, headers=h)
        assert r.status_code == 423
        # patch
        r = requests.patch(f"{API}/tactical/incidents/{inc_id}",
                           json={"ic_name": "someone"}, headers=h)
        assert r.status_code == 423

    def test_unlock_wrong_password_403(self, h):
        inc = _mk_incident(h, "QA PHASE4 lock-wrong")
        inc_id = inc["id"]
        requests.post(f"{API}/tactical/incidents/{inc_id}/terminate", json={}, headers=h)
        requests.post(f"{API}/tactical/incidents/{inc_id}/lock",
                      json={"password": "fire1234"}, headers=h)
        r = requests.post(f"{API}/tactical/incidents/{inc_id}/unlock",
                         json={"password": "wrong"}, headers=h)
        assert r.status_code == 403

    def test_unlock_correct_password_200(self, h):
        inc = _mk_incident(h, "QA PHASE4 lock-correct")
        inc_id = inc["id"]
        requests.post(f"{API}/tactical/incidents/{inc_id}/terminate", json={}, headers=h)
        requests.post(f"{API}/tactical/incidents/{inc_id}/lock",
                      json={"password": "fire1234"}, headers=h)
        r = requests.post(f"{API}/tactical/incidents/{inc_id}/unlock",
                         json={"password": "fire1234"}, headers=h)
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["locked"] is False
        assert d.get("lock") is None

    def test_force_unlock_admin_ok(self, h):
        inc = _mk_incident(h, "QA PHASE4 force-admin")
        inc_id = inc["id"]
        requests.post(f"{API}/tactical/incidents/{inc_id}/terminate", json={}, headers=h)
        requests.post(f"{API}/tactical/incidents/{inc_id}/lock",
                      json={"password": "fire1234"}, headers=h)
        r = requests.post(f"{API}/tactical/incidents/{inc_id}/unlock",
                         json={"force": True}, headers=h)
        assert r.status_code == 200, r.text
        assert r.json()["locked"] is False

    def test_force_unlock_non_admin_forbidden(self, h, bc_token):
        if not bc_token:
            pytest.skip("BC token unavailable")
        inc = _mk_incident(h, "QA PHASE4 force-bc")
        inc_id = inc["id"]
        requests.post(f"{API}/tactical/incidents/{inc_id}/terminate", json={}, headers=h)
        requests.post(f"{API}/tactical/incidents/{inc_id}/lock",
                      json={"password": "fire1234"}, headers=h)
        bc_h = {"Authorization": f"Bearer {bc_token}", "Content-Type": "application/json"}
        r = requests.post(f"{API}/tactical/incidents/{inc_id}/unlock",
                         json={"force": True}, headers=bc_h)
        assert r.status_code == 403, r.text


# ---------- C: DELETE ----------
class TestDelete:
    def test_delete_closed_rejected(self, h):
        inc = _mk_incident(h, "QA PHASE4 del-closed")
        inc_id = inc["id"]
        requests.post(f"{API}/tactical/incidents/{inc_id}/terminate", json={}, headers=h)
        r = requests.delete(f"{API}/tactical/incidents/{inc_id}", headers=h)
        assert r.status_code == 400

    def test_delete_active_ok(self, h):
        inc = _mk_incident(h, "QA PHASE4 del-active")
        inc_id = inc["id"]
        r = requests.delete(f"{API}/tactical/incidents/{inc_id}", headers=h)
        assert r.status_code == 200
        assert r.json() == {"deleted": True, "id": inc_id}
        g = requests.get(f"{API}/tactical/incidents/{inc_id}", headers=h)
        assert g.status_code == 404

    def test_list_summary_includes_tapped_out_and_locked(self, h):
        inc = _mk_incident(h, "QA PHASE4 list-sum")
        inc_id = inc["id"]
        requests.post(f"{API}/tactical/incidents/{inc_id}/tap-out", json={}, headers=h)
        r = requests.get(f"{API}/tactical/incidents?status=active", headers=h)
        assert r.status_code == 200
        row = next(x for x in r.json() if x["id"] == inc_id)
        assert "tapped_out_at" in row
        assert "locked" in row
        assert row["tapped_out_at"]


# ---------- D: Voice parser ----------
class TestVoiceParse:
    def _parse(self, h, inc_id, transcript):
        files = {
            "date": (None, date.today().isoformat()),
            "page": (None, f"/command/tactical?id={inc_id}"),
            "incident_id": (None, inc_id),
            "transcript": (None, transcript),
        }
        # must NOT send json headers for multipart; strip Content-Type
        hh = {k: v for k, v in h.items() if k.lower() != "content-type"}
        return requests.post(f"{API}/voice-command/parse", files=files, headers=hh)

    def test_tapout_single_order(self, h):
        inc = _mk_incident(h, "QA PHASE4 voice-tap")
        r = self._parse(h, inc["id"], "tap out, fire is out")
        assert r.status_code == 200, r.text
        d = r.json()
        orders = d.get("orders", [])
        tap_orders = [o for o in orders if o.get("type") == "tactical_tapout"]
        assert len(tap_orders) == 1, f"expected 1 tactical_tapout, got {len(tap_orders)}: {orders}"

    def test_terminate_order(self, h):
        inc = _mk_incident(h, "QA PHASE4 voice-term")
        r = self._parse(h, inc["id"], "terminate command")
        assert r.status_code == 200, r.text
        d = r.json()
        orders = d.get("orders", [])
        term = [o for o in orders if o.get("type") == "tactical_terminate"]
        assert len(term) == 1, f"expected 1 tactical_terminate: {orders}"

    def test_close_out_is_unknown_no_orders(self, h):
        inc = _mk_incident(h, "QA PHASE4 voice-close")
        r = self._parse(h, inc["id"], "close out")
        assert r.status_code == 200, r.text
        d = r.json()
        orders = d.get("orders", [])
        assert all(o.get("type") not in ("tactical_terminate", "tactical_tapout") for o in orders), f"close out must not emit terminate/tapout order: {orders}"
        # intent unknown
        assert d.get("intent") in (None, "unknown", "", "none") or d.get("intent", "").lower() == "unknown"

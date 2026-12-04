# Security settings, sign-in email code, controlled-log deletion code, security activity events
import hashlib
import os
import time
import uuid

import pytest
import requests
from dotenv import load_dotenv
from pymongo import MongoClient

load_dotenv("/app/frontend/.env")
load_dotenv("/app/backend/.env")
BASE_URL = os.environ.get("REACT_APP_BACKEND_URL").rstrip("/")
API = f"{BASE_URL}/api"
TID = "tenant-medina-county"
db = MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]
H123 = hashlib.sha256(b"123456").hexdigest()


def login(p, pw, **kw):
    return requests.post(f"{API}/auth/login", json={"payroll_number": p, "password": pw, **kw}, timeout=30)


@pytest.fixture(scope="module")
def admin():
    r = login("100001", "admin123")
    assert r.status_code == 200, r.text
    s = requests.Session()
    s.headers["Authorization"] = f"Bearer {r.json()['access_token']}"
    return s


@pytest.fixture(scope="module", autouse=True)
def restore(admin):
    orig = db.tenants.find_one({"id": TID}, {"_id": 0, "settings.security": 1})
    yield
    sec = ((orig or {}).get("settings") or {}).get("security") or {}
    db.tenants.update_one({"id": TID}, {"$set": {"settings.security": {**sec, "email_code_allowed": True, "code_signin": False, "code_deletion": False, "alerts_enabled": False}}})
    db.users.update_one({"payroll_number": "TMPADM"}, {"$set": {"email": "info@bcstaffing360.com"}})
    db.login_failures.delete_many({})


# --- settings ---
class TestSettings:
    def test_get_and_toggle(self, admin):
        r = admin.get(f"{API}/security/settings")
        assert r.status_code == 200
        for k in ("page_enabled", "alerts_enabled", "email_code_allowed", "code_signin", "code_deletion"):
            assert k in r.json()
        r = admin.put(f"{API}/security/settings", json={"page_enabled": True, "alerts_enabled": False, "code_signin": False})
        assert r.status_code == 200 and r.json()["page_enabled"] is True and r.json()["code_signin"] is False
        assert admin.get(f"{API}/security/settings").json()["page_enabled"] is True

    def test_non_admin_limited(self):
        r = login("QAFF", "qapass123")
        assert r.status_code == 200, r.text
        h = {"Authorization": f"Bearer {r.json()['access_token']}"}
        g = requests.get(f"{API}/security/settings", headers=h).json()
        assert set(g.keys()) == {"page_enabled", "code_deletion"}
        assert requests.put(f"{API}/security/settings", json={"page_enabled": False}, headers=h).status_code == 403
        assert requests.get(f"{API}/security/events", headers=h).status_code == 403


# --- sign-in code ---
class TestSigninCode:
    def test_signin_code_flow(self, admin):
        assert admin.put(f"{API}/security/settings", json={"code_signin": True}).json()["code_signin"] is True
        r = login("TMPADM", "Temp123!")
        assert r.status_code == 200, r.text
        d = r.json()
        assert d.get("code_required") is True and d.get("code_id") and "access_token" not in d
        assert "@bcstaffing360.com" in d["email_hint"]
        cid = d["code_id"]
        db.email_codes.update_one({"id": cid}, {"$set": {"code_hash": H123}})
        w = requests.post(f"{API}/auth/verify-code", json={"code_id": cid, "code": "000000"})
        assert w.status_code == 400 and "Wrong code. 4 tries left." in w.json()["detail"]
        ok = requests.post(f"{API}/auth/verify-code", json={"code_id": cid, "code": "123456"})
        assert ok.status_code == 200 and ok.json()["access_token"]
        assert ok.json()["user"]["payroll_number"] == "TMPADM"
        again = requests.post(f"{API}/auth/verify-code", json={"code_id": cid, "code": "123456"})
        assert again.status_code == 400

    def test_relogin_within_30s_gets_usable_code(self):
        # previous test consumed a code < 30s ago; re-login must not hand back the used code
        r = login("TMPADM", "Temp123!")
        cid = r.json()["code_id"]
        rec = db.email_codes.find_one({"id": cid})
        assert not rec.get("used"), "login within 30s of a successful code returned the already-USED code_id (user can't sign in)"

    def test_resend_within_30s_returns_fresh_code(self):
        # wait out the previous code's 30s window then: login -> immediate resend
        time.sleep(31)
        cid = login("TMPADM", "Temp123!").json()["code_id"]
        r = requests.post(f"{API}/auth/resend-code", json={"code_id": cid})
        assert r.status_code == 200, r.text
        new = r.json()["code_id"]
        rec = db.email_codes.find_one({"id": new})
        assert new != cid and not rec.get("used"), "resend within 30s returns the code it just invalidated -> no email sent and user can never finish"

    def test_firefighter_and_superadmin_unaffected(self):
        r = login("QAFF", "qapass123")
        assert r.status_code == 200 and "access_token" in r.json()
        r = login("100001", "admin123")
        assert r.status_code == 200 and "access_token" in r.json()

    def test_no_email_blocked(self):
        db.users.update_one({"payroll_number": "TMPADM"}, {"$set": {"email": ""}})
        try:
            p = db.personnel.find_one({"tenant_id": TID, "payroll_number": "TMPADM"}, {"email": 1})
            if p and p.get("email"):
                pytest.skip("personnel record has email fallback")
            r = login("TMPADM", "Temp123!")
            assert r.status_code == 403 and "no email address on file" in r.json()["detail"]
        finally:
            db.users.update_one({"payroll_number": "TMPADM"}, {"$set": {"email": "info@bcstaffing360.com"}})

    def test_superadmin_disallow(self, admin):
        r = admin.put(f"{API}/security/tenants/{TID}", json={"email_code_allowed": False})
        assert r.status_code == 200
        d = r.json()
        assert d["email_code_allowed"] is False and d["code_signin"] is False and d["code_deletion"] is False
        r = admin.put(f"{API}/security/settings", json={"code_signin": True})
        assert r.status_code == 403
        r = admin.put(f"{API}/security/tenants/{TID}", json={"email_code_allowed": True})
        assert r.status_code == 200 and r.json()["email_code_allowed"] is True
        assert admin.get(f"{API}/security/tenants/{TID}").status_code == 200
        assert admin.put(f"{API}/security/tenants/nope-xyz", json={"email_code_allowed": True}).status_code == 404
        admin.put(f"{API}/security/settings", json={"code_signin": False})


# --- controlled log deletion code ---
class TestDeletionCode:
    def test_delete_requires_code(self, admin):
        eid = f"tmp-cs-{uuid.uuid4().hex[:8]}"
        db.ems_supply_log.insert_one({"id": eid, "tenant_id": TID, "controlled": True, "deleted_at": None, "kind": "issue", "date": "2026-12-01", "item_name": "Test Drug", "qty": 1})
        try:
            assert admin.put(f"{API}/security/settings", json={"code_deletion": True}).json()["code_deletion"] is True
            r = admin.delete(f"{API}/controlled/register/{eid}", json={"reason": "TEST_ cleanup"})
            assert r.status_code == 400, r.text
            c = admin.post(f"{API}/controlled/register/{eid}/delete-code")
            assert c.status_code == 200, c.text
            cid = c.json()["code_id"]
            db.email_codes.update_one({"id": cid}, {"$set": {"code_hash": H123}})
            w = admin.delete(f"{API}/controlled/register/{eid}", json={"reason": "TEST_ cleanup", "code_id": cid, "code": "111111"})
            assert w.status_code == 400 and "Wrong code" in w.json()["detail"]
            ok = admin.delete(f"{API}/controlled/register/{eid}", json={"reason": "TEST_ cleanup", "code_id": cid, "code": "123456"})
            assert ok.status_code == 200, ok.text
            assert db.cs_log_deletions.find_one({"entry_id": eid}) is not None
            assert db.ems_supply_log.find_one({"id": eid})["deleted_at"]
        finally:
            db.ems_supply_log.delete_one({"id": eid})
            db.cs_log_deletions.delete_many({"entry_id": eid})
            admin.put(f"{API}/security/settings", json={"code_deletion": False})


# --- activity events ---
class TestEvents:
    def test_lockout_and_events(self, admin):
        pid = f"TEST_LOCK{uuid.uuid4().hex[:5]}"
        codes = [login(pid, "bad", subdomain="medina").status_code for _ in range(5)]
        assert codes[:4] == [401] * 4 and codes[4] == 429
        r = admin.get(f"{API}/security/events", params={"days": 1})
        assert r.status_code == 200
        d = r.json()
        assert d["counts"].get("failed_login", 0) >= 5 and d["counts"].get("lockout", 0) >= 1
        assert any(e["login_id"] == pid and e["kind"] == "lockout" and e["label"] == "Account locked" for e in d["events"])
        f = admin.get(f"{API}/security/events", params={"days": 1, "kind": "lockout"}).json()
        assert all(e["kind"] == "lockout" for e in f["events"])
        db.login_failures.delete_many({"key": {"$regex": pid.lower()}})


# --- regression: idle lock/unlock ---
class TestLockUnlock:
    def test_lock_unlock(self):
        tok = login("100001", "admin123").json()["access_token"]
        h = {"Authorization": f"Bearer {tok}"}
        assert requests.post(f"{API}/auth/lock", headers=h).json()["locked"] is True
        assert requests.get(f"{API}/auth/me", headers=h).status_code == 401
        assert requests.post(f"{API}/auth/unlock", json={"password": "wrong"}, headers=h).status_code == 401
        u = requests.post(f"{API}/auth/unlock", json={"password": "admin123"}, headers=h)
        assert u.status_code == 200 and u.json()["access_token"]
        assert requests.get(f"{API}/auth/me", headers={"Authorization": f"Bearer {u.json()['access_token']}"}).status_code == 200
        db.login_failures.delete_many({})

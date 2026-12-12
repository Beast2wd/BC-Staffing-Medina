# SSO (OIDC) per-tenant: admin config API, status/discover, required-SSO password block, exchange
import os
import uuid
from urllib.parse import urlparse, parse_qs

import bcrypt
import pytest
import requests
from pymongo import MongoClient

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL").rstrip("/")
HOST = urlparse(BASE_URL).netloc
TID = "tenant-medina-county"
OKTA_CFG = {"enabled": True, "required": False, "provider": "okta", "issuer": "https://example.okta.com/oauth2/default",
            "client_id": "x", "email_domains": ["medinacountyesd1.org"]}


def _mongo():
    env = {}
    for line in open("/app/backend/.env"):
        if "=" in line:
            k, v = line.strip().split("=", 1)
            env[k] = v.strip('"')
    return MongoClient(env["MONGO_URL"])[env["DB_NAME"]]


db = _mongo()


@pytest.fixture(scope="module")
def admin_headers():
    r = requests.post(f"{BASE_URL}/api/auth/login", json={"payroll_number": "100001", "password": "admin123"})
    if r.status_code != 200:
        pytest.skip("admin login failed")
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


@pytest.fixture(scope="module")
def test_user():
    pn = f"TEST_SSO_{uuid.uuid4().hex[:6]}"
    pw = "TestPass!234"
    doc = {"id": str(uuid.uuid4()), "tenant_id": TID, "payroll_number": pn, "name": "TEST_SSO User", "role": "firefighter",
           "rank": "Firefighter", "is_active": True, "must_change_password": False, "email": "",
           "password_hash": bcrypt.hashpw(pw.encode(), bcrypt.gensalt()).decode()}
    db.users.insert_one(dict(doc))
    yield {"payroll_number": pn, "password": pw, "id": doc["id"]}
    db.users.delete_one({"id": doc["id"]})
    db.login_failures.delete_many({"key": {"$regex": pn}})


@pytest.fixture(autouse=True, scope="module")
def cleanup():
    yield
    db.tenants.update_one({"id": TID}, {"$unset": {"sso": ""}})
    db.sso_secrets.delete_many({"tenant_id": TID})
    db.sso_flows.delete_many({"tenant_id": TID})


def _ff_headers(test_user):
    r = requests.post(f"{BASE_URL}/api/auth/login", json=test_user)
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


class TestStatusAndAdminApi:
    def test_status_disabled(self):
        db.tenants.update_one({"id": TID}, {"$unset": {"sso": ""}})
        r = requests.get(f"{BASE_URL}/api/auth/sso/status")
        assert r.status_code == 200 and r.json()["enabled"] is False

    def test_get_sso_super_admin(self, admin_headers):
        r = requests.get(f"{BASE_URL}/api/tenants/{TID}/sso", headers=admin_headers)
        assert r.status_code == 200
        d = r.json()
        assert d["redirect_uri"].endswith("/api/auth/sso/callback")
        assert set(d["providers"]) == {"okta", "entra", "google", "oidc"}
        assert "client_secret" not in d["config"]

    def test_get_put_non_super_admin_403(self, test_user):
        h = _ff_headers(test_user)
        assert requests.get(f"{BASE_URL}/api/tenants/{TID}/sso", headers=h).status_code == 403
        assert requests.put(f"{BASE_URL}/api/tenants/{TID}/sso", headers=h, json={"enabled": False}).status_code == 403

    def test_unknown_tenant_404(self, admin_headers):
        assert requests.get(f"{BASE_URL}/api/tenants/nope-xyz/sso", headers=admin_headers).status_code == 404

    @pytest.mark.parametrize("body,msg", [
        ({"enabled": True, "provider": "okta", "client_id": "", "issuer": "https://a.okta.com", "email_domains": ["x.org"]}, "Client"),
        ({"enabled": True, "provider": "entra", "client_id": "c", "email_domains": ["x.org"]}, "Directory"),
        ({"enabled": True, "provider": "okta", "client_id": "c", "email_domains": ["x.org"]}, "issuer"),
        ({"enabled": True, "provider": "oidc", "client_id": "c", "issuer": "https://a.b", "email_domains": []}, "domain"),
        ({"enabled": True, "provider": "google", "client_id": "c", "email_domains": ["x.org"]}, "secret"),
        ({"enabled": False, "provider": "bogus"}, "provider"),
    ])
    def test_validation(self, admin_headers, body, msg):
        db.sso_secrets.delete_many({"tenant_id": TID})
        r = requests.put(f"{BASE_URL}/api/tenants/{TID}/sso", headers=admin_headers, json=body)
        assert r.status_code == 400 and msg.lower() in r.json()["detail"].lower(), r.text

    def test_http_issuer_rejected(self, admin_headers):
        r = requests.put(f"{BASE_URL}/api/tenants/{TID}/sso", headers=admin_headers, json={
            "enabled": True, "provider": "oidc", "client_id": "c", "issuer": "http://127.0.0.1:8001", "email_domains": ["x.org"], "client_secret": "s"})
        assert r.status_code == 400 and "https" in r.json()["detail"]
        r = requests.put(f"{BASE_URL}/api/tenants/{TID}/sso", headers=admin_headers, json={
            "enabled": True, "provider": "oidc", "client_id": "c", "issuer": "https://localhost", "email_domains": ["x.org"], "client_secret": "s"})
        assert r.status_code == 400, r.text
        assert db.sso_secrets.count_documents({"tenant_id": TID}) == 0

    def test_save_disabled_ok(self, admin_headers):
        r = requests.put(f"{BASE_URL}/api/tenants/{TID}/sso", headers=admin_headers, json={
            "enabled": False, "required": True, "provider": "entra", "client_id": "abc", "email_domains": ["@Medina.org", " "]})
        assert r.status_code == 200, r.text
        c = r.json()["config"]
        assert c["enabled"] is False and c["required"] is False and c["email_domains"] == ["medina.org"]
        assert requests.get(f"{BASE_URL}/api/auth/sso/status").json()["enabled"] is False

    def test_save_google_enabled_secret_write_only(self, admin_headers):
        r = requests.put(f"{BASE_URL}/api/tenants/{TID}/sso", headers=admin_headers, json={
            "enabled": True, "provider": "google", "client_id": "TEST_cid", "client_secret": "TEST_topsecret", "email_domains": ["medinacountyesd1.org"]})
        assert r.status_code == 200, r.text
        assert r.json()["secret_set"] is True
        g = requests.get(f"{BASE_URL}/api/tenants/{TID}/sso", headers=admin_headers)
        assert "TEST_topsecret" not in g.text and "client_secret" not in g.json()["config"]
        stored = db.sso_secrets.find_one({"tenant_id": TID})
        assert stored and "TEST_topsecret" not in stored["client_secret"]
        # save again without secret keeps it
        r2 = requests.put(f"{BASE_URL}/api/tenants/{TID}/sso", headers=admin_headers, json={
            "enabled": True, "provider": "google", "client_id": "TEST_cid", "email_domains": ["medinacountyesd1.org"]})
        assert r2.status_code == 200 and r2.json()["secret_set"] is True
        s = requests.get(f"{BASE_URL}/api/auth/sso/status", params={"subdomain": "medina"}).json()
        assert s == {"enabled": True, "required": False, "provider": "Google Workspace"}

    def test_discover_google_same_origin(self):
        r = requests.post(f"{BASE_URL}/api/auth/sso/discover", headers={"Origin": BASE_URL}, json={"email": "a@medinacountyesd1.org"})
        assert r.status_code == 200, r.text
        u = urlparse(r.json()["url"])
        q = parse_qs(u.query)
        assert u.netloc == "accounts.google.com"
        assert q["redirect_uri"][0] == f"{BASE_URL}/api/auth/sso/callback"
        assert q["code_challenge_method"][0] == "S256" and q["client_id"][0] == "TEST_cid"
        assert db.sso_flows.find_one({"state": q["state"][0]}) is not None


class TestDiscoverErrors:
    def test_cross_origin_400(self):
        db.tenants.update_one({"id": TID}, {"$set": {"sso": OKTA_CFG}})
        r = requests.post(f"{BASE_URL}/api/auth/sso/discover", headers={"Origin": "https://evil.example.com"}, json={"email": "a@medinacountyesd1.org"})
        assert r.status_code == 400

    def test_no_origin_400(self):
        r = requests.post(f"{BASE_URL}/api/auth/sso/discover", json={"email": "a@medinacountyesd1.org"})
        assert r.status_code == 400

    def test_unknown_domain_404(self):
        r = requests.post(f"{BASE_URL}/api/auth/sso/discover", headers={"Origin": BASE_URL}, json={"email": "a@unknown-dept.org"})
        assert r.status_code == 404 and "isn't set up" in r.json()["detail"]

    def test_bad_email_400(self):
        r = requests.post(f"{BASE_URL}/api/auth/sso/discover", headers={"Origin": BASE_URL}, json={"email": "nope"})
        assert r.status_code == 400

    def test_callback_bad_state_and_exchange_bad(self):
        r = requests.get(f"{BASE_URL}/api/auth/sso/callback", params={"state": "bad", "code": "x"}, allow_redirects=False)
        assert r.status_code == 400
        r = requests.post(f"{BASE_URL}/api/auth/sso/exchange", json={"code": "bad"})
        assert r.status_code == 400 and "expired" in r.json()["detail"]


class TestRequiredSso:
    def test_required_blocks_password(self, test_user):
        db.tenants.update_one({"id": TID}, {"$set": {"sso": {**OKTA_CFG, "required": True}}})
        r = requests.post(f"{BASE_URL}/api/auth/login", json=test_user)
        assert r.status_code == 403 and "single sign-on" in r.json()["detail"], r.text
        # wrong password still 401 (no info leak)
        r = requests.post(f"{BASE_URL}/api/auth/login", json={**test_user, "password": "wrong"})
        assert r.status_code == 401
        db.login_failures.delete_many({"key": {"$regex": test_user["payroll_number"]}})

    def test_required_super_admin_ok(self):
        r = requests.post(f"{BASE_URL}/api/auth/login", json={"payroll_number": "100001", "password": "admin123"})
        assert r.status_code == 200 and "access_token" in r.json()

    def test_not_required_allows_password(self, test_user):
        db.tenants.update_one({"id": TID}, {"$set": {"sso": OKTA_CFG}})
        r = requests.post(f"{BASE_URL}/api/auth/login", json=test_user)
        assert r.status_code == 200
        db.tenants.update_one({"id": TID}, {"$unset": {"sso": ""}})

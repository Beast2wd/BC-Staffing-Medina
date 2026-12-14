# Module hub: GET /api/modules, super admin CRUD /api/platform/modules, tenant restriction, link validation
import os
import uuid
import pytest
import requests

API = os.environ.get("REACT_APP_BACKEND_URL").rstrip("/")
DEFAULT_KEYS = ["staffing", "command", "apparatus_checks", "training", "preplans", "documents"]
LIVE = {"staffing": "/dashboard", "command": "/command/tactical", "apparatus_checks": "/personnel/truck-checks"}


def login(payroll, pw):
    r = requests.post(f"{API}/api/auth/login", json={"payroll_number": payroll, "password": pw}, timeout=30)
    assert r.status_code == 200, r.text
    d = r.json()
    if d.get("code_required"):
        pytest.skip("email code required")
    return {"Authorization": f"Bearer {d['access_token']}"}


@pytest.fixture(scope="module")
def admin():
    return login("100001", "admin123")


@pytest.fixture(scope="module")
def created():
    ids = []
    yield ids
    h = login("100001", "admin123")
    for i in ids:
        requests.delete(f"{API}/api/platform/modules/{i}", headers=h)


@pytest.fixture(scope="module")
def normal_user(admin):
    payroll = "8" + uuid.uuid4().hex[:5].translate(str.maketrans("abcdef", "123456"))
    r = requests.post(f"{API}/api/users", json={"payroll_number": payroll, "password": "Test1234!", "name": "TEST_ HubUser",
                                                "rank": "Firefighter", "role": "firefighter"}, headers=admin)
    if r.status_code not in (200, 201):
        pytest.skip(f"cannot create user {r.status_code} {r.text[:200]}")
    uid = r.json()["id"]
    yield login(payroll, "Test1234!"), r.json()
    requests.delete(f"{API}/api/users/{uid}/permanent", headers=admin)


# GET /api/modules defaults
def test_my_modules_defaults(admin):
    r = requests.get(f"{API}/api/modules", headers=admin)
    assert r.status_code == 200
    d = r.json()
    assert "department" in d and "name" in d["department"] and "logo" in d["department"]
    print("department", d["department"])
    mods = {m["key"]: m for m in d["modules"]}
    for k in DEFAULT_KEYS:
        assert k in mods
    for k, link in LIVE.items():
        assert mods[k]["can_open"] is True and mods[k]["link"] == link and mods[k]["locked_reason"] == ""
    for k in ["training", "preplans", "documents"]:
        assert mods[k]["can_open"] is False and mods[k]["locked_reason"] == "Coming soon"
    assert [m["key"] for m in d["modules"]][:6] == DEFAULT_KEYS


def test_modules_requires_auth():
    assert requests.get(f"{API}/api/modules").status_code in (401, 403)
    assert requests.get(f"{API}/api/platform/modules").status_code in (401, 403)


def test_normal_user_modules_and_forbidden(normal_user):
    h, _ = normal_user
    r = requests.get(f"{API}/api/modules", headers=h)
    assert r.status_code == 200
    d = r.json()
    assert d["department"]["name"] == "Medina County Fire/EMS", d["department"]
    mods = {m["key"]: m for m in d["modules"]}
    assert mods["staffing"]["can_open"] is True and mods["training"]["locked_reason"] == "Coming soon"
    assert requests.get(f"{API}/api/platform/modules", headers=h).status_code == 403
    assert requests.post(f"{API}/api/platform/modules", json={"name": "TEST_x"}, headers=h).status_code == 403
    assert requests.put(f"{API}/api/platform/modules/x", json={"name": "TEST_x"}, headers=h).status_code == 403
    assert requests.delete(f"{API}/api/platform/modules/x", headers=h).status_code == 403


def test_platform_list(admin):
    r = requests.get(f"{API}/api/platform/modules", headers=admin)
    assert r.status_code == 200
    lst = r.json()
    assert all("_id" not in m for m in lst)
    b = {m["key"]: m for m in lst}
    for k in DEFAULT_KEYS:
        assert b[k]["builtin"] is True


@pytest.mark.parametrize("link,ok", [("javascript:alert(1)", False), ("//evil.com", False), ("http://x.com", False),
                                     ("/dashboard", True), ("https://example.com", True), ("", True)])
def test_link_validation(admin, created, link, ok):
    r = requests.post(f"{API}/api/platform/modules", json={"name": "TEST_Link", "link": link}, headers=admin)
    if ok:
        assert r.status_code == 200, r.text
        created.append(r.json()["id"])
    else:
        assert r.status_code == 422, r.text


def test_crud_and_hub_visibility(admin, created):
    r = requests.post(f"{API}/api/platform/modules", json={"name": "TEST_Live", "description": "d", "icon": "map", "link": "/on-duty", "status": "live"}, headers=admin)
    assert r.status_code == 200
    m = r.json(); created.append(m["id"])
    assert m["key"].startswith("custom_") and m["builtin"] is False and "_id" not in m
    hub = {x["key"]: x for x in requests.get(f"{API}/api/modules", headers=admin).json()["modules"]}
    assert hub[m["key"]]["can_open"] is True
    # update
    u = requests.put(f"{API}/api/platform/modules/{m['id']}", json={"name": "TEST_Live2", "link": "/on-duty", "status": "coming_soon"}, headers=admin)
    assert u.status_code == 200 and u.json()["name"] == "TEST_Live2"
    hub = {x["key"]: x for x in requests.get(f"{API}/api/modules", headers=admin).json()["modules"]}
    assert hub[m["key"]]["locked_reason"] == "Coming soon"
    # delete
    assert requests.delete(f"{API}/api/platform/modules/{m['id']}", headers=admin).status_code == 200
    assert m["key"] not in [x["key"] for x in requests.get(f"{API}/api/modules", headers=admin).json()["modules"]]
    assert m["key"] not in [x["key"] for x in requests.get(f"{API}/api/platform/modules", headers=admin).json()]
    assert requests.put(f"{API}/api/platform/modules/nope", json={"name": "x"}, headers=admin).status_code == 404
    assert requests.delete(f"{API}/api/platform/modules/nope", headers=admin).status_code == 404


def test_builtin_delete_400(admin):
    b = {m["key"]: m for m in requests.get(f"{API}/api/platform/modules", headers=admin).json()}
    r = requests.delete(f"{API}/api/platform/modules/{b['training']['id']}", headers=admin)
    assert r.status_code == 400 and "Built-in" in r.json()["detail"]


def test_selected_departments_lock(admin, created, normal_user):
    h, _ = normal_user
    r = requests.post(f"{API}/api/platform/modules", json={"name": "TEST_Sel", "link": "/on-duty", "status": "live",
                                                           "available_to": "selected", "tenant_ids": ["tenant-other-xyz"]}, headers=admin)
    assert r.status_code == 200
    m = r.json(); created.append(m["id"])
    mine = {x["key"]: x for x in requests.get(f"{API}/api/modules", headers=h).json()["modules"]}
    assert mine[m["key"]]["can_open"] is False and mine[m["key"]]["locked_reason"] == "Not enabled for your department"
    sa = {x["key"]: x for x in requests.get(f"{API}/api/modules", headers=admin).json()["modules"]}
    assert sa[m["key"]]["can_open"] is True
    # include user's tenant -> unlocked
    u = requests.put(f"{API}/api/platform/modules/{m['id']}", json={"name": "TEST_Sel", "link": "/on-duty", "status": "live",
                                                                    "available_to": "selected", "tenant_ids": ["tenant-medina-county"]}, headers=admin)
    assert u.status_code == 200
    mine = {x["key"]: x for x in requests.get(f"{API}/api/modules", headers=h).json()["modules"]}
    assert mine[m["key"]]["can_open"] is True

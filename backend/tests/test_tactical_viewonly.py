# Tactical worksheet live view: all ranks can read, only officers mutate
import os
import pytest
import requests

BASE_URL = os.environ.get('REACT_APP_BACKEND_URL').rstrip('/')
API = f"{BASE_URL}/api"


def login(p, pw):
    r = requests.post(f"{API}/auth/login", json={"payroll_number": p, "password": pw})
    if r.status_code != 200:
        pytest.skip(f"login failed {p}: {r.status_code}")
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


@pytest.fixture(scope="module")
def admin():
    return login("100001", "admin123")


@pytest.fixture(scope="module")
def ff():
    return login("1234", "firefighter123")


@pytest.fixture(scope="module")
def inc(admin):
    r = requests.post(f"{API}/tactical/incidents", headers=admin, json={"date": "2026-06-10", "address": "TEST_ViewOnly Backend", "incident_type": "Structure Fire", "template": "standard", "start_timer": True})
    assert r.status_code == 200, r.text
    d = r.json()
    yield d
    requests.post(f"{API}/tactical/incidents/{d['id']}/terminate", headers=admin)
    requests.delete(f"{API}/tactical/incidents/{d['id']}", headers=admin)


# Read access for firefighter
class TestFirefighterRead:
    def test_list_active(self, ff, inc):
        r = requests.get(f"{API}/tactical/incidents", headers=ff, params={"status": "active"})
        assert r.status_code == 200
        assert any(i["id"] == inc["id"] for i in r.json())

    def test_list_closed(self, ff):
        r = requests.get(f"{API}/tactical/incidents", headers=ff, params={"status": "closed", "limit": 8})
        assert r.status_code == 200 and isinstance(r.json(), list)

    def test_read_incident(self, ff, inc):
        r = requests.get(f"{API}/tactical/incidents/{inc['id']}", headers=ff)
        assert r.status_code == 200
        d = r.json()
        assert d["id"] == inc["id"] and "groups" in d and "units" in d and "benchmarks" in d
        assert "_id" not in d

    def test_settings(self, ff):
        r = requests.get(f"{API}/tactical/settings", headers=ff)
        assert r.status_code == 200 and isinstance(r.json(), dict)

    def test_benchmark_keys(self, ff):
        r = requests.get(f"{API}/tactical/benchmark-keys", headers=ff)
        assert r.status_code == 200

    def test_ics_attachments(self, ff, inc):
        r = requests.get(f"{API}/tactical/ics-attachments/incident/{inc['id']}", headers=ff)
        assert r.status_code == 200, r.text

    def test_unauthenticated_blocked(self, inc):
        r = requests.get(f"{API}/tactical/incidents/{inc['id']}")
        assert r.status_code in (401, 403)


# Mutations forbidden for firefighter
class TestFirefighterWrite:
    def test_create(self, ff):
        r = requests.post(f"{API}/tactical/incidents", headers=ff, json={"date": "2026-06-10", "address": "TEST_ff", "incident_type": "Structure Fire", "template": "standard"})
        assert r.status_code == 403

    def test_toggle_benchmark(self, ff, inc):
        assert requests.post(f"{API}/tactical/incidents/{inc['id']}/benchmarks/360/toggle", headers=ff).status_code == 403

    def test_par_start(self, ff, inc):
        assert requests.post(f"{API}/tactical/incidents/{inc['id']}/par/start", headers=ff).status_code == 403

    def test_patch(self, ff, inc):
        assert requests.patch(f"{API}/tactical/incidents/{inc['id']}", headers=ff, json={"strategy": "offensive"}).status_code == 403

    def test_assign(self, ff, inc):
        u = inc["units"][0]["id"] if inc.get("units") else "x"
        g = inc["groups"][0]["id"]
        assert requests.post(f"{API}/tactical/incidents/{inc['id']}/units/{u}/assign", headers=ff, json={"group_id": g}).status_code == 403

    def test_delete(self, ff, inc):
        assert requests.delete(f"{API}/tactical/incidents/{inc['id']}", headers=ff).status_code == 403

    def test_ics_attach_upload(self, ff, inc):
        r = requests.post(f"{API}/tactical/ics-attachments/incident/{inc['id']}", headers=ff, files={"file": ("a.txt", b"x", "text/plain")})
        assert r.status_code == 403


# Officer still has full control
class TestOfficer:
    def test_toggle_and_verify(self, admin, ff, inc):
        d = requests.post(f"{API}/tactical/incidents/{inc['id']}/units", headers=admin, json={"name": "TEST_E9", "crew_count": 3}).json()
        u = [x for x in d["units"] if x["name"] == "TEST_E9"][0]
        g = [x for x in d["groups"] if x["name"].lower() != "staging"][0]
        a = requests.post(f"{API}/tactical/incidents/{inc['id']}/units/{u['id']}/assign", headers=admin, json={"group_id": g["id"]})
        assert a.status_code == 200, a.text
        r = requests.post(f"{API}/tactical/incidents/{inc['id']}/benchmarks/360/toggle", headers=admin)
        assert r.status_code == 200, r.text
        g = requests.get(f"{API}/tactical/incidents/{inc['id']}", headers=ff).json()
        assert any(b["key"] == "360" for b in g["benchmarks"])

    def test_patch(self, admin, inc):
        r = requests.patch(f"{API}/tactical/incidents/{inc['id']}", headers=admin, json={"strategy": "offensive"})
        assert r.status_code == 200 and r.json()["strategy"] == "offensive"

    def test_par_start(self, admin, inc):
        r = requests.post(f"{API}/tactical/incidents/{inc['id']}/par/start", headers=admin)
        assert r.status_code == 200, r.text

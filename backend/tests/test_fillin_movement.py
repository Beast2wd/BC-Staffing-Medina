"""Backend tests for Fill-In reroute/return/movement log (iteration 50)."""
import os
import pytest
import requests
from pathlib import Path


def _load_env():
    env_file = Path('/app/frontend/.env')
    for line in env_file.read_text().splitlines():
        if line.startswith('REACT_APP_BACKEND_URL='):
            return line.split('=', 1)[1].strip().strip('"').strip("'")
    return os.environ.get('REACT_APP_BACKEND_URL')


BASE_URL = _load_env().rstrip('/')
API = f"{BASE_URL}/api"

ADMIN = {"payroll_number": "100001", "password": "admin123"}
FF = {"payroll_number": "200003", "password": "firefighter123"}

PERSONNEL_ID = "b6846340-e112-43d9-a2be-c2ac43d41aae"
HOME_STATION = "sta-15"
STATION_A = "sta-10"
STATION_B = "sta-11"
BATTALION = "bat-8110"

D1 = "2030-09-20"
D2 = "2030-09-21"


def _login(creds):
    r = requests.post(f"{API}/auth/login", json=creds, timeout=15)
    assert r.status_code == 200, r.text
    data = r.json()
    return data.get("access_token") or data.get("token")


@pytest.fixture(scope="module")
def admin_headers():
    return {"Authorization": f"Bearer {_login(ADMIN)}", "Content-Type": "application/json"}


@pytest.fixture(scope="module")
def ff_headers():
    try:
        tok = _login(FF)
    except Exception:
        try:
            tok = _login({"payroll_number": "200001", "password": "changeme123"})
        except Exception:
            pytest.skip("No firefighter credentials available")
    return {"Authorization": f"Bearer {tok}", "Content-Type": "application/json"}


def _cleanup(headers):
    r = requests.get(f"{API}/fill-ins", params={"start_date": "2030-09-01", "end_date": "2030-09-30"}, headers=headers)
    if r.status_code == 200:
        for rec in r.json():
            requests.delete(f"{API}/fill-ins/{rec['id']}", headers=headers)


@pytest.fixture(scope="module", autouse=True)
def cleanup(admin_headers):
    _cleanup(admin_headers)
    yield
    _cleanup(admin_headers)


# -------------------- Create / chain_id / movement log --------------------
class TestFillInCreateChain:
    created_id = None

    def test_01_create_two_day_fillin(self, admin_headers):
        payload = {"personnel_id": PERSONNEL_ID, "to_station_id": STATION_A,
                   "start_date": D1, "end_date": D2, "reason": "Cover vacancy"}
        r = requests.post(f"{API}/fill-ins", json=payload, headers=admin_headers)
        assert r.status_code == 200, r.text
        data = r.json()
        assert data["id"]
        assert data["chain_id"] == data["id"], "chain_id must equal id for a brand-new fill-in"
        assert data["from_station_id"] == HOME_STATION
        assert data["to_station_id"] == STATION_A
        assert data["start_date"] == D1 and data["end_date"] == D2
        TestFillInCreateChain.created_id = data["id"]

    def test_02_movement_log_has_fill_in(self, admin_headers):
        r = requests.get(f"{API}/fill-ins/movements", params={"date": D1}, headers=admin_headers)
        assert r.status_code == 200, r.text
        mv = [m for m in r.json() if m["personnel_id"] == PERSONNEL_ID and m["action"] == "fill_in"]
        assert len(mv) >= 1, f"expected fill_in movement, got {r.json()}"
        last = mv[-1]
        assert last["from_station_id"] == HOME_STATION
        assert last["to_station_id"] == STATION_A
        assert last["home_station_id"] == HOME_STATION


# -------------------- Reroute --------------------
class TestReroute:
    def test_01_reroute_to_home_rejected(self, admin_headers):
        fid = TestFillInCreateChain.created_id
        r = requests.post(f"{API}/fill-ins/{fid}/reroute",
                          json={"to_station_id": HOME_STATION, "date": D2}, headers=admin_headers)
        assert r.status_code == 400, r.text

    def test_02_reroute_date_outside_rejected(self, admin_headers):
        fid = TestFillInCreateChain.created_id
        r = requests.post(f"{API}/fill-ins/{fid}/reroute",
                          json={"to_station_id": STATION_B, "date": "2030-09-25"}, headers=admin_headers)
        assert r.status_code == 400, r.text

    def test_03_reroute_same_station_rejected(self, admin_headers):
        fid = TestFillInCreateChain.created_id
        r = requests.post(f"{API}/fill-ins/{fid}/reroute",
                          json={"to_station_id": STATION_A, "date": D2}, headers=admin_headers)
        assert r.status_code == 400, r.text

    def test_04_reroute_success(self, admin_headers):
        fid = TestFillInCreateChain.created_id
        r = requests.post(f"{API}/fill-ins/{fid}/reroute",
                          json={"to_station_id": STATION_B, "date": D2, "reason": "Cover vacancy"},
                          headers=admin_headers)
        assert r.status_code == 200, r.text
        new = r.json()
        assert new["from_station_id"] == HOME_STATION
        assert new["to_station_id"] == STATION_B
        assert new["start_date"] == D2
        assert new["end_date"] == D2
        assert new["previous_station_id"] == STATION_A
        assert new["previous_fill_in_id"] == fid
        # chain_id must match original record id
        assert new["chain_id"] == fid
        TestReroute.new_id = new["id"]

        # Original record shortened to end D1
        r = requests.get(f"{API}/fill-ins", params={"start_date": "2030-09-01", "end_date": "2030-09-30"},
                         headers=admin_headers)
        assert r.status_code == 200
        orig = next((x for x in r.json() if x["id"] == fid), None)
        assert orig is not None, "original record missing"
        assert orig["end_date"] == D1, f"expected original end_date D1, got {orig['end_date']}"

    def test_05_staffing_day2_recounted(self, admin_headers):
        """Day D2: sta-10 plus=0, sta-11 plus=1, sta-15 minus=1."""
        r = requests.get(f"{API}/staffing", params={"date": D2, "battalion_id": BATTALION},
                         headers=admin_headers)
        assert r.status_code == 200, r.text
        by_sta = {rec["station_id"]: rec for rec in r.json()}
        cat_a = by_sta.get(STATION_A, {}).get("categories", {})
        assert cat_a.get("in_battalion_fill_in_plus", 0) + cat_a.get("out_of_battalion_fill_in_plus", 0) == 0
        cat_b = by_sta.get(STATION_B, {}).get("categories", {})
        assert cat_b.get("in_battalion_fill_in_plus", 0) + cat_b.get("out_of_battalion_fill_in_plus", 0) == 1
        cat_h = by_sta.get(HOME_STATION, {}).get("categories", {})
        assert cat_h.get("in_battalion_fill_in_minus", 0) + cat_h.get("out_of_battalion_fill_in_minus", 0) == 1

    def test_06_staffing_day1_unchanged(self, admin_headers):
        """Day D1: sta-10 plus=1, sta-15 minus=1 unchanged."""
        r = requests.get(f"{API}/staffing", params={"date": D1, "battalion_id": BATTALION},
                         headers=admin_headers)
        assert r.status_code == 200
        by_sta = {rec["station_id"]: rec for rec in r.json()}
        assert by_sta[STATION_A]["categories"].get("in_battalion_fill_in_plus", 0) == 1
        assert by_sta[HOME_STATION]["categories"].get("in_battalion_fill_in_minus", 0) == 1

    def test_07_reroute_movement_logged(self, admin_headers):
        r = requests.get(f"{API}/fill-ins/movements", params={"personnel_id": PERSONNEL_ID},
                         headers=admin_headers)
        assert r.status_code == 200
        mv = [m for m in r.json() if m["action"] == "reroute"]
        assert mv, f"expected reroute movement, got {r.json()}"
        last = mv[-1]
        assert last["from_station_id"] == STATION_A
        assert last["to_station_id"] == STATION_B
        assert last["date"] == D2


# -------------------- Return --------------------
class TestReturn:
    def test_01_return_removes_single_day(self, admin_headers):
        """New rerouted record starts on D2 only — return on D2 should remove it."""
        fid = TestReroute.new_id
        r = requests.post(f"{API}/fill-ins/{fid}/return",
                          json={"date": D2}, headers=admin_headers)
        assert r.status_code == 200, r.text
        data = r.json()
        assert data.get("removed") is True

        # staffing D2 counts reset
        r = requests.get(f"{API}/staffing", params={"date": D2, "battalion_id": BATTALION},
                         headers=admin_headers)
        by_sta = {rec["station_id"]: rec for rec in r.json()}
        assert by_sta.get(STATION_B, {}).get("categories", {}).get("in_battalion_fill_in_plus", 0) == 0
        assert by_sta.get(HOME_STATION, {}).get("categories", {}).get("in_battalion_fill_in_minus", 0) == 0

    def test_02_return_movement_logged(self, admin_headers):
        r = requests.get(f"{API}/fill-ins/movements", params={"personnel_id": PERSONNEL_ID},
                         headers=admin_headers)
        assert r.status_code == 200
        mv = [m for m in r.json() if m["action"] == "return"]
        assert mv, "expected a 'return' movement"
        last = mv[-1]
        assert last["from_station_id"] == STATION_B
        assert last["to_station_id"] == HOME_STATION

    def test_03_multi_day_return_shortens(self, admin_headers):
        """Create a fresh multi-day fill-in; return on day 2 should shorten (removed:false)."""
        _cleanup(admin_headers)
        payload = {"personnel_id": PERSONNEL_ID, "to_station_id": STATION_A,
                   "start_date": D1, "end_date": D2, "reason": "Shorten test"}
        r = requests.post(f"{API}/fill-ins", json=payload, headers=admin_headers)
        assert r.status_code == 200, r.text
        fid = r.json()["id"]
        r = requests.post(f"{API}/fill-ins/{fid}/return",
                          json={"date": D2}, headers=admin_headers)
        assert r.status_code == 200, r.text
        data = r.json()
        assert data.get("removed") is False, f"expected removed=false (shorten), got {data}"
        # Verify in DB that record exists with end_date=D1
        r = requests.get(f"{API}/fill-ins", params={"start_date": "2030-09-01", "end_date": "2030-09-30"},
                         headers=admin_headers)
        rec = next((x for x in r.json() if x["id"] == fid), None)
        assert rec is not None, "record should still exist"
        assert rec["end_date"] == D1
        # cleanup
        requests.delete(f"{API}/fill-ins/{fid}", headers=admin_headers)


# -------------------- Movements endpoint filters --------------------
class TestMovementsEndpoint:
    def test_01_filter_by_date(self, admin_headers):
        r = requests.get(f"{API}/fill-ins/movements", params={"date": D1}, headers=admin_headers)
        assert r.status_code == 200
        for m in r.json():
            assert m["date"] == D1

    def test_02_filter_by_range(self, admin_headers):
        r = requests.get(f"{API}/fill-ins/movements",
                         params={"start_date": "2030-09-01", "end_date": "2030-09-30"},
                         headers=admin_headers)
        assert r.status_code == 200
        for m in r.json():
            assert "2030-09-01" <= m["date"] <= "2030-09-30"

    def test_03_filter_by_personnel(self, admin_headers):
        r = requests.get(f"{API}/fill-ins/movements",
                         params={"personnel_id": PERSONNEL_ID}, headers=admin_headers)
        assert r.status_code == 200
        for m in r.json():
            assert m["personnel_id"] == PERSONNEL_ID


# -------------------- RBAC / Delete --------------------
class TestRBACAndDelete:
    def test_01_firefighter_cannot_reroute(self, ff_headers, admin_headers):
        # need a fill-in first
        _cleanup(admin_headers)
        payload = {"personnel_id": PERSONNEL_ID, "to_station_id": STATION_A, "start_date": D1}
        r = requests.post(f"{API}/fill-ins", json=payload, headers=admin_headers)
        assert r.status_code == 200, r.text
        fid = r.json()["id"]
        r = requests.post(f"{API}/fill-ins/{fid}/reroute",
                          json={"to_station_id": STATION_B, "date": D1}, headers=ff_headers)
        assert r.status_code == 403, r.text
        r = requests.post(f"{API}/fill-ins/{fid}/return", json={"date": D1}, headers=ff_headers)
        assert r.status_code == 403, r.text
        # cleanup
        requests.delete(f"{API}/fill-ins/{fid}", headers=admin_headers)

    def test_02_delete_recounts(self, admin_headers):
        _cleanup(admin_headers)
        payload = {"personnel_id": PERSONNEL_ID, "to_station_id": STATION_A,
                   "start_date": D1, "end_date": D2}
        r = requests.post(f"{API}/fill-ins", json=payload, headers=admin_headers)
        assert r.status_code == 200, r.text
        fid = r.json()["id"]
        r = requests.delete(f"{API}/fill-ins/{fid}", headers=admin_headers)
        assert r.status_code == 200
        for d in [D1, D2]:
            s = requests.get(f"{API}/staffing", params={"date": d, "battalion_id": BATTALION},
                             headers=admin_headers)
            by_sta = {rec["station_id"]: rec for rec in s.json()}
            assert by_sta.get(HOME_STATION, {}).get("categories", {}).get("in_battalion_fill_in_minus", 0) == 0
            assert by_sta.get(STATION_A, {}).get("categories", {}).get("in_battalion_fill_in_plus", 0) == 0

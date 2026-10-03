"""Backend tests for Fill-In / Detail workflow."""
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
AWAY_STATION = "sta-10"
BATTALION = "bat-8110"
DATE1 = "2030-08-06"
DATE2 = "2030-08-07"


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


@pytest.fixture(scope="module", autouse=True)
def cleanup(admin_headers):
    """Pre-clean fill-ins and apparatus assignments for test dates."""
    def _clean():
        for d in [DATE1, DATE2]:
            r = requests.get(f"{API}/fill-ins", params={"date": d}, headers=admin_headers)
            if r.status_code == 200:
                for rec in r.json():
                    requests.delete(f"{API}/fill-ins/{rec['id']}", headers=admin_headers)
            r = requests.get(f"{API}/apparatus-assignments", params={"date": d, "station_id": HOME_STATION}, headers=admin_headers)
            if r.status_code == 200:
                for a in r.json():
                    requests.delete(f"{API}/apparatus-assignments/{a['id']}", headers=admin_headers)
    _clean()
    yield
    _clean()


class TestFillInCRUD:
    created_id = None

    def test_01_create_fill_in_with_min_staffing_warning(self, admin_headers):
        payload = {"personnel_id": PERSONNEL_ID, "to_station_id": AWAY_STATION, "start_date": DATE1}
        r = requests.post(f"{API}/fill-ins", json=payload, headers=admin_headers)
        assert r.status_code == 200, r.text
        data = r.json()
        assert data["scope"] == "in_battalion"
        assert data["from_station_id"] == HOME_STATION
        assert data["to_station_id"] == AWAY_STATION
        assert data["end_date"] == DATE1
        assert data.get("warning"), f"Expected min-staffing warning, got: {data.get('warning')}"
        assert "15" in data["warning"] or "Station 15" in data["warning"] or "minimum" in data["warning"].lower()
        TestFillInCRUD.created_id = data["id"]

    def test_02_staffing_cells_recounted(self, admin_headers):
        r = requests.get(f"{API}/staffing", params={"date": DATE1, "battalion_id": BATTALION}, headers=admin_headers)
        assert r.status_code == 200, r.text
        records = r.json()
        by_sta = {rec["station_id"]: rec for rec in records}
        assert by_sta[HOME_STATION]["categories"]["in_battalion_fill_in_minus"] == 1
        assert by_sta[AWAY_STATION]["categories"]["in_battalion_fill_in_plus"] == 1

    def test_03_overlap_returns_409(self, admin_headers):
        payload = {"personnel_id": PERSONNEL_ID, "to_station_id": AWAY_STATION, "start_date": DATE1}
        r = requests.post(f"{API}/fill-ins", json=payload, headers=admin_headers)
        assert r.status_code == 409, r.text

    def test_04_to_station_equals_home_returns_400(self, admin_headers):
        payload = {"personnel_id": PERSONNEL_ID, "to_station_id": HOME_STATION, "start_date": DATE1}
        r = requests.post(f"{API}/fill-ins", json=payload, headers=admin_headers)
        assert r.status_code == 400, r.text

    def test_05_get_by_date(self, admin_headers):
        r = requests.get(f"{API}/fill-ins", params={"date": DATE1}, headers=admin_headers)
        assert r.status_code == 200
        ids = [x["id"] for x in r.json()]
        assert TestFillInCRUD.created_id in ids

    def test_06_get_by_date_range(self, admin_headers):
        r = requests.get(f"{API}/fill-ins", params={"start_date": "2030-08-01", "end_date": "2030-08-31"}, headers=admin_headers)
        assert r.status_code == 200
        ids = [x["id"] for x in r.json()]
        assert TestFillInCRUD.created_id in ids

    def test_07_firefighter_cannot_create(self, ff_headers):
        payload = {"personnel_id": PERSONNEL_ID, "to_station_id": AWAY_STATION, "start_date": "2030-08-08"}
        r = requests.post(f"{API}/fill-ins", json=payload, headers=ff_headers)
        assert r.status_code == 403, r.text

    def test_08_firefighter_can_list(self, ff_headers):
        r = requests.get(f"{API}/fill-ins", params={"date": DATE1}, headers=ff_headers)
        assert r.status_code == 200

    def test_09_update_fillin_extends_dates(self, admin_headers):
        # change to_station_id to another? Only sta-10 and sta-15 in battalion. Keep same to_station and extend end_date.
        payload = {"personnel_id": PERSONNEL_ID, "to_station_id": AWAY_STATION,
                   "start_date": DATE1, "end_date": DATE2}
        r = requests.put(f"{API}/fill-ins/{TestFillInCRUD.created_id}", json=payload, headers=admin_headers)
        assert r.status_code == 200, r.text
        data = r.json()
        assert data["end_date"] == DATE2
        # verify both days recounted
        for d in [DATE1, DATE2]:
            s = requests.get(f"{API}/staffing", params={"date": d, "battalion_id": BATTALION}, headers=admin_headers)
            by_sta = {rec["station_id"]: rec for rec in s.json()}
            assert by_sta[HOME_STATION]["categories"]["in_battalion_fill_in_minus"] == 1, f"date {d}"
            assert by_sta[AWAY_STATION]["categories"]["in_battalion_fill_in_plus"] == 1, f"date {d}"

    def test_10_delete_fillin_recounts_to_zero(self, admin_headers):
        r = requests.delete(f"{API}/fill-ins/{TestFillInCRUD.created_id}", headers=admin_headers)
        assert r.status_code == 200
        for d in [DATE1, DATE2]:
            s = requests.get(f"{API}/staffing", params={"date": d, "battalion_id": BATTALION}, headers=admin_headers)
            by_sta = {rec["station_id"]: rec for rec in s.json()}
            assert by_sta.get(HOME_STATION, {}).get("categories", {}).get("in_battalion_fill_in_minus", 0) == 0
            assert by_sta.get(AWAY_STATION, {}).get("categories", {}).get("in_battalion_fill_in_plus", 0) == 0


class TestRidingPositionDrop:
    apparatus_id = None
    fillin_id = None

    def test_01_create_apparatus_with_person(self, admin_headers):
        payload = {
            "date": DATE1, "station_id": HOME_STATION, "battalion_id": BATTALION,
            "apparatus_name": "Engine 15",
            "personnel_ids": [PERSONNEL_ID], "position_assignments": {PERSONNEL_ID: "Officer"},
            "shift": "C"
        }
        r = requests.post(f"{API}/apparatus-assignments", json=payload, headers=admin_headers)
        assert r.status_code in [200, 201], r.text
        TestRidingPositionDrop.apparatus_id = r.json()["id"]

    def test_02_create_fillin_drops_person(self, admin_headers):
        payload = {"personnel_id": PERSONNEL_ID, "to_station_id": AWAY_STATION, "start_date": DATE1}
        r = requests.post(f"{API}/fill-ins", json=payload, headers=admin_headers)
        assert r.status_code == 200, r.text
        TestRidingPositionDrop.fillin_id = r.json()["id"]
        # verify person removed
        r = requests.get(f"{API}/apparatus-assignments",
                         params={"date": DATE1, "station_id": HOME_STATION},
                         headers=admin_headers)
        assert r.status_code == 200
        for a in r.json():
            if a["id"] == TestRidingPositionDrop.apparatus_id:
                assert PERSONNEL_ID not in a.get("personnel_ids", [])
                assert PERSONNEL_ID not in (a.get("position_assignments") or {})

    def test_03_cleanup(self, admin_headers):
        if TestRidingPositionDrop.fillin_id:
            requests.delete(f"{API}/fill-ins/{TestRidingPositionDrop.fillin_id}", headers=admin_headers)
        if TestRidingPositionDrop.apparatus_id:
            requests.delete(f"{API}/apparatus-assignments/{TestRidingPositionDrop.apparatus_id}", headers=admin_headers)

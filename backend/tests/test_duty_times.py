# On-duty time tracking (duty_times) - API + fill-in/apparatus side effects
import os
import time
import uuid
import pytest
import requests
from pymongo import MongoClient
from dotenv import load_dotenv

load_dotenv('/app/frontend/.env')
load_dotenv('/app/backend/.env')
BASE_URL = os.environ.get('REACT_APP_BACKEND_URL').rstrip('/')
mdb = MongoClient(os.environ['MONGO_URL'])[os.environ['DB_NAME']]
TID = "tenant-medina-county"
FFC = "7bbb52d2-f2b6-4167-a82c-90ac388a0941"   # QA Firefighter C, home sta-10
JOHN = "33390e71-e5ab-4fec-9860-9ad3ba583b3d"  # John Doe, sta-10
REASON = f"TEST_DUTY_{uuid.uuid4().hex[:6]}"


def login(pn, pw):
    s = requests.Session()
    r = s.post(f"{BASE_URL}/api/auth/login", json={"payroll_number": pn, "password": pw})
    if r.status_code != 200 or "access_token" not in r.json() and "token" not in r.json():
        pytest.skip(f"login failed {pn}: {r.status_code} {r.text[:200]}")
    j = r.json()
    s.headers["Authorization"] = f"Bearer {j.get('access_token') or j.get('token')}"
    return s


@pytest.fixture(scope="module")
def admin():
    return login("100001", "admin123")


@pytest.fixture(scope="module")
def duty(admin):
    r = admin.get(f"{BASE_URL}/api/duty-times", params={"date": "2026-12-08"})
    assert r.status_code == 200, r.text
    return r.json()


@pytest.fixture(scope="module", autouse=True)
def cleanup():
    q = {"tenant_id": TID, "date": "2026-12-08"}
    snap_sr = {d["id"]: d.get("remarks") for d in mdb.staffing_records.find(q, {"id": 1, "remarks": 1})}
    snap_rm = {d["id"]: d.get("content") for d in mdb.remarks.find(q, {"id": 1, "content": 1})}
    yield
    mdb.duty_times.delete_many({"tenant_id": TID, "personnel_id": {"$in": [FFC, JOHN]}, "date": {"$in": ["2026-12-07", "2026-12-08", "2026-12-09"]}})
    for fi in mdb.fill_ins.find({"reason": REASON}, {"id": 1}):
        mdb.fill_ins.delete_one({"id": fi["id"]})
    mdb.fill_in_movements.delete_many({"personnel_id": FFC, "date": "2026-12-08"})
    for d in mdb.staffing_records.find(q, {"id": 1, "remarks": 1}):
        if d["id"] not in snap_sr:
            mdb.staffing_records.delete_one({"id": d["id"]})
        elif d.get("remarks") != snap_sr[d["id"]]:
            mdb.staffing_records.update_one({"id": d["id"]}, {"$set": {"remarks": snap_sr[d["id"]]}})
    for d in mdb.remarks.find(q, {"id": 1, "content": 1}):
        if d["id"] not in snap_rm:
            mdb.remarks.delete_one({"id": d["id"]})
        elif d.get("content") != snap_rm[d["id"]]:
            mdb.remarks.update_one({"id": d["id"]}, {"$set": {"content": snap_rm[d["id"]]}})


def recs(admin, pid, st=None, date="2026-12-08"):
    r = admin.get(f"{BASE_URL}/api/duty-times", params={"date": date}).json()["records"]
    return [x for x in r if x["personnel_id"] == pid and x["date"] == date and (st is None or x["station_id"] == st)]


class TestDutyTimesAPI:
    def test_00_no_preexisting(self):
        assert mdb.duty_times.count_documents({"personnel_id": {"$in": [FFC, JOHN]}, "date": {"$in": ["2026-12-07", "2026-12-08"]}}) == 0

    def test_get_structure(self, duty):
        assert duty["shift_start"] == "06:00"
        t = duty["tour"]
        assert set(["day", "length", "days", "ends"]) <= set(t)
        assert "2026-12-08" in t["days"]
        print("tour", t)

    def test_firefighter_forbidden(self):
        ff = login("QAFF", "qapass123")
        r = ff.put(f"{BASE_URL}/api/duty-times", json={"personnel_id": JOHN, "station_id": "sta-10", "days": [{"date": "2026-12-08", "on_time": "14:00"}]})
        assert r.status_code == 403, r.text
        assert ff.get(f"{BASE_URL}/api/duty-times", params={"date": "2026-12-08"}).status_code == 200

    def test_invalid_time(self, admin):
        r = admin.put(f"{BASE_URL}/api/duty-times", json={"personnel_id": JOHN, "station_id": "sta-10", "days": [{"date": "2026-12-08", "on_time": "25:00"}]})
        assert r.status_code == 400
        assert r.json()["detail"] == "Use 24-hour times like 0600 or 1430"
        r = admin.put(f"{BASE_URL}/api/duty-times", json={"personnel_id": JOHN, "station_id": "sta-10", "days": [{"date": "2026-12-08", "on_time": "06:00", "off_time": "11:75"}]})
        assert r.status_code == 400

    def test_save_and_no_by(self, admin, duty):
        days = [{"date": d, "on_time": "14:00" if d == "2026-12-08" else "06:00", "off_time": "11:30" if d == "2026-12-08" else None} for d in duty["tour"]["days"]]
        r = admin.put(f"{BASE_URL}/api/duty-times", json={"personnel_id": JOHN, "station_id": "sta-10", "days": days})
        assert r.status_code == 200, r.text
        rec = recs(admin, JOHN, "sta-10")[0]
        assert rec["on_time"] == "14:00" and rec["off_time"] == "11:30"
        assert "updated_by" not in rec and all("by" not in h for h in rec.get("history", []))
        assert any("1400" in h["text"] for h in rec["history"])
        # clear off
        days[duty["tour"]["days"].index("2026-12-08")]["off_time"] = None
        admin.put(f"{BASE_URL}/api/duty-times", json={"personnel_id": JOHN, "station_id": "sta-10", "days": days})
        rec = recs(admin, JOHN, "sta-10")[0]
        assert rec["off_time"] is None and rec["on_time"] == "14:00"

    def test_unknown_member_404(self, admin):
        r = admin.put(f"{BASE_URL}/api/duty-times", json={"personnel_id": "nope", "station_id": "sta-10", "days": []})
        assert r.status_code == 404


class TestApparatusChange:
    def test_same_station_moves(self, admin):
        before = recs(admin, JOHN, "sta-10")[0]["on_time"]  # 14:00 from previous test
        r = admin.post(f"{BASE_URL}/api/apparatus-assignments", json={"date": "2026-12-08", "station_id": "sta-10", "apparatus_name": "Medic 10", "battalion_id": "bat-8110", "shift": "C", "personnel_ids": [JOHN]})
        assert r.status_code == 200, r.text
        aid = r.json()["id"]
        try:
            time.sleep(1.5)
            rec = recs(admin, JOHN, "sta-10")[0]
            assert any(h["text"] == "On Medic 10" for h in rec["history"]), rec["history"]
            assert rec["on_time"] == before
            u = admin.put(f"{BASE_URL}/api/apparatus-assignments/{aid}", json={"personnel_ids": []})
            assert u.status_code == 200, u.text
            time.sleep(1.5)
            rec = recs(admin, JOHN, "sta-10")[0]
            assert any(h["text"] == "Off Medic 10" for h in rec["history"]), rec["history"]
            assert rec["on_time"] == before
        finally:
            admin.delete(f"{BASE_URL}/api/apparatus-assignments/{aid}")
            for m in mdb.apparatus_assignments.find({"carried_from": aid}, {"id": 1}):
                mdb.apparatus_assignments.delete_one({"id": m["id"]})


class TestFillInMoves:
    def test_fillin_and_return(self, admin, duty):
        r = admin.post(f"{BASE_URL}/api/fill-ins", json={"personnel_id": FFC, "to_station_id": "sta-11", "start_date": "2026-12-08", "reason": REASON})
        assert r.status_code == 200, r.text
        fid = r.json()["id"]
        try:
            home = recs(admin, FFC, "sta-10")
            new = recs(admin, FFC, "sta-11")
            print("home", home, "new", new)
            assert home and home[0]["off_time"] and home[0]["history"][-1]["text"].startswith("Left: fill-in")
            assert new and new[0]["on_time"] and new[0]["history"][-1]["text"].startswith("Arrived:")
            home_on_before = home[0].get("on_time")
            rr = admin.post(f"{BASE_URL}/api/fill-ins/{fid}/return", json={"date": "2026-12-08"})
            assert rr.status_code == 200, rr.text
            home = recs(admin, FFC, "sta-10")[0]
            new = recs(admin, FFC, "sta-11")[0]
            print("after return home", home, "new", new)
            assert new["off_time"]
            assert home["off_time"] is None
            # original on time kept (default shift start == no explicit on_time stored)
            assert home.get("on_time") == home_on_before, f"home on_time overwritten: {home_on_before} -> {home.get('on_time')}"
        finally:
            admin.delete(f"{BASE_URL}/api/fill-ins/{fid}")

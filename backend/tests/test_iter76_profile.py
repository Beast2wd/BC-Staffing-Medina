"""Iter76: My Profile — /api/profile/me aggregates benefit time, assignment, service, upcoming and overtime; member edits own contact."""
import os
import uuid
from datetime import date, timedelta

import requests

API = (os.environ.get("REACT_APP_BACKEND_URL") or open("/app/frontend/.env").read().split("REACT_APP_BACKEND_URL=")[1].splitlines()[0].strip()).rstrip("/")
ADMIN = {}
TODAY = date.today().isoformat()
NEXT = (date.today() + timedelta(days=3)).isoformat()
PAST = (date.today() - timedelta(days=10)).isoformat()


def login(payroll, pw):
    r = requests.post(f"{API}/api/auth/login", json={"payroll_number": payroll, "password": pw})
    r.raise_for_status()
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


def setup_module(_):
    ADMIN.update(login("100001", "admin123"))


def test_profile_without_personnel_record_is_safe():
    h = login("1234", "firefighter123")
    d = requests.get(f"{API}/api/profile/me", headers=h).json()
    assert d["user"]["payroll_number"] == "1234" and d["has_personnel_record"] is False and d["balances"] is None
    assert d["upcoming"] == {"leave": [], "overtime": [], "fill_ins": [], "trades": []} and d["overtime"]["hours_this_year"] == 0.0


def test_profile_full_member():
    payroll = f"T{uuid.uuid4().hex[:6]}"
    st = requests.get(f"{API}/api/stations", headers=ADMIN).json()[0]
    p = requests.post(f"{API}/api/personnel", json={"payroll_number": payroll, "name": "Profile Tester", "rank": "Firefighter", "station_id": st["id"], "shift": "A", "battalion_id": st["battalion_id"], "certifications": ["EMT-B", "FF II"], "hire_date": "2016-03-01"}, headers=ADMIN)
    assert p.status_code == 200, p.text
    pid = p.json()["id"]
    created = []
    try:
        created.append(("leave-records", requests.post(f"{API}/api/leave-records", json={"personnel_id": pid, "leave_type": "vacation", "start_date": PAST, "end_date": (date.today() - timedelta(days=9)).isoformat(), "hours": 24}, headers=ADMIN).json()["id"]))
        created.append(("leave-records", requests.post(f"{API}/api/leave-records", json={"personnel_id": pid, "leave_type": "sick", "start_date": NEXT, "end_date": (date.today() + timedelta(days=4)).isoformat(), "hours": 24}, headers=ADMIN).json()["id"]))
        def ot(days, hours):  # OT can't land on the member's own duty day — walk until a day off
            for k in range(3):
                d = (date.today() + timedelta(days=days + k)).isoformat()
                r = requests.post(f"{API}/api/overtime", json={"personnel_id": pid, "date": d, "hours": hours, "station_id": st["id"], "battalion_id": st["battalion_id"], "status": "assigned"}, headers=ADMIN)
                if r.status_code == 200:
                    created.append(("overtime", r.json()["id"]))
                    return d
            raise AssertionError(r.text)
        ot_past, ot_next = ot(-10, 12), ot(3, 24)
        aa = requests.post(f"{API}/api/apparatus-assignments", json={"date": TODAY, "station_id": st["id"], "apparatus_name": "Engine 99", "battalion_id": st["battalion_id"], "shift": "A", "personnel_ids": [pid], "position_assignments": {pid: "B"}}, headers=ADMIN)
        assert aa.status_code == 200, aa.text
        created.append(("apparatus-assignments", aa.json()["id"]))

        h = login(payroll, "changeme123")
        d = requests.get(f"{API}/api/profile/me", params={"today": TODAY}, headers=h).json()
        assert d["has_personnel_record"] and d["user"]["name"] == "Profile Tester"
        assert d["assignment"]["station"]["station_number"] == st["station_number"] and d["assignment"]["shift"] == "A"
        assert d["assignment"]["today"] == {"apparatus": "Engine 99", "position": "B", "shift": "A", "station_number": st["station_number"], "station_name": st.get("name")}
        assert d["service"]["certifications"] == ["EMT-B", "FF II"] and d["service"]["hire_date"] == "2016-03-01" and d["service"]["years_of_service"] >= 10
        b = d["balances"]
        assert b["vacation"]["annual"] == 15 and b["vacation"]["used"] == 1 and b["vacation"]["remaining"] == 14 and "hours_balance" in b["vacation"]
        assert [l["leave_type"] for l in d["upcoming"]["leave"]] == ["sick"]
        assert [o["date"] for o in d["upcoming"]["overtime"]] == [ot_next]
        assert d["overtime"]["hours_this_year"] == 12.0 and d["overtime"]["shifts_this_year"] == 1 and d["overtime"]["recent"][0]["date"] == ot_past
        # member edits own contact; reflected in profile and in the personnel record
        r = requests.patch(f"{API}/api/profile/me/contact", json={"phone": "830-555-0101", "email": "tester@example.com"}, headers=h)
        assert r.status_code == 200
        d2 = requests.get(f"{API}/api/profile/me", headers=h).json()
        assert d2["user"]["phone"] == "830-555-0101" and d2["user"]["email"] == "tester@example.com"
        per = requests.get(f"{API}/api/personnel/{pid}", headers=ADMIN).json()
        assert per["contact_phone"] == "830-555-0101"
    finally:
        for path, rid in created:
            requests.delete(f"{API}/api/{path}/{rid}", headers=ADMIN)
        requests.delete(f"{API}/api/personnel/{pid}", headers=ADMIN)

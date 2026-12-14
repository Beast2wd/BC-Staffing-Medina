# Helper: temp members + records for Training Dashboard UI tests. Usage: python ui_fixture_iter105.py setup|cleanup
import json
import sys
from datetime import date

import requests

API = open("/app/frontend/.env").read().split("REACT_APP_BACKEND_URL=")[1].split()[0].rstrip("/") + "/api"
F = "/tmp/iter105_ui.json"
DEFAULTS = {"entry_mode": "members", "staff_ids": [], "cert_reminders": True, "custom_certs": [], "pace_enabled": True, "officers_department_view": True, "tcfp_enabled": True}


def login(p, pw):
    return {"Authorization": "Bearer " + requests.post(f"{API}/auth/login", json={"payroll_number": p, "password": pw}).json()["access_token"]}


a = login("100001", "admin123")
if sys.argv[1] == "setup":
    out = {}
    for key, rank, role in (("ff", "Firefighter", "firefighter"), ("cap", "Captain", "captain")):
        pr = f"98105{key}"
        r = requests.post(f"{API}/users", headers=a, json={"payroll_number": pr, "password": "Test12345!", "name": f"TEST_UI105_{key}", "rank": rank, "role": role, "station_id": "sta-10", "shift": "B"})
        print(r.status_code, r.text[:120])
        h = login(pr, "Test12345!")
        me = requests.get(f"{API}/training/config", headers=h).json()["me"]
        out[key] = {"uid": r.json()["id"], "pid": me["id"], "payroll": pr}
        requests.post(f"{API}/training/records", headers=h, json={"date": date.today().isoformat(), "hours": 4, "category": "company", "topic": "TEST_UI105 SCBA", "tcfp_ce": True, "tcfp_structural": True})
        requests.post(f"{API}/training/certifications", headers=h, json={"name": "TEST_UI105 CPR", "expires_on": date.today().replace(day=28).isoformat()})
    json.dump(out, open(F, "w"))
    print(out)
else:
    st = json.load(open(F))
    n = 0
    for k, v in st.items():
        for rec in requests.get(f"{API}/training/records", headers=a, params={"personnel_id": v["pid"]}).json():
            n += requests.delete(f"{API}/training/records/{rec['id']}", headers=a).status_code == 200
        for c in requests.get(f"{API}/training/certifications", headers=a, params={"personnel_id": v["pid"]}).json():
            n += requests.delete(f"{API}/training/certifications/{c['id']}", headers=a).status_code == 200
    print(requests.put(f"{API}/training/settings", headers=a, json=DEFAULTS).json())
    for v in st.values():
        print(requests.delete(f"{API}/users/{v['uid']}/permanent", headers=a).status_code)
    print("cleaned", n)

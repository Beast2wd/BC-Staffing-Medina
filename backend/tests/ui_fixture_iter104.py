# Helper: create/cleanup temp members for Training/Documents UI tests. Usage: python ui_fixture_iter104.py setup|cleanup
import json
import sys
import requests

API = open("/app/frontend/.env").read().split("REACT_APP_BACKEND_URL=")[1].split()[0].rstrip("/") + "/api"
F = "/tmp/iter104_ui.json"


def login(p, pw):
    return {"Authorization": "Bearer " + requests.post(f"{API}/auth/login", json={"payroll_number": p, "password": pw}).json()["access_token"]}


a = login("100001", "admin123")
if sys.argv[1] == "setup":
    out = {}
    for key, rank, role in (("ff", "Firefighter", "firefighter"), ("cap", "Captain", "captain")):
        pr = f"98104{key}"
        r = requests.post(f"{API}/users", headers=a, json={"payroll_number": pr, "password": "Test12345!", "name": f"TEST_UI_{key}", "rank": rank, "role": role, "station_id": "sta-10", "shift": "A"})
        print(r.status_code, r.text[:200])
        h = login(pr, "Test12345!")
        me = requests.get(f"{API}/training/config", headers=h).json()["me"]
        out[key] = {"uid": r.json()["id"], "pid": me["id"], "payroll": pr}
    json.dump(out, open(F, "w"))
    print(out)
else:
    st = json.load(open(F))
    n = 0
    for k, v in st.items():
        h = login(v["payroll"], "Test12345!")
        for rec in requests.get(f"{API}/training/records", headers=a, params={"personnel_id": v["pid"]}).json():
            n += requests.delete(f"{API}/training/records/{rec['id']}", headers=a).status_code == 200
        for c in requests.get(f"{API}/training/certifications", headers=a, params={"personnel_id": v["pid"]}).json():
            n += requests.delete(f"{API}/training/certifications/{c['id']}", headers=a).status_code == 200
    for d in requests.get(f"{API}/documents", headers=a).json():
        if d["title"].startswith("TEST_"):
            n += requests.delete(f"{API}/documents/{d['id']}", headers=a).status_code == 200
    requests.put(f"{API}/training/settings", headers=a, json={"entry_mode": "members", "staff_ids": [], "cert_reminders": True, "custom_certs": []})
    requests.put(f"{API}/documents/settings", headers=a, json={"ack_enabled": True, "manager_ids": []})
    for v in st.values():
        print(requests.delete(f"{API}/users/{v['uid']}/permanent", headers=a).status_code)
    print("cleaned", n)

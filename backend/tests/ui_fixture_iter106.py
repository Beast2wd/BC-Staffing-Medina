# Helper: temp firefighter for tenant-modules UI test. Usage: python ui_fixture_iter106.py setup|cleanup
import json
import sys

import requests

API = open("/app/frontend/.env").read().split("REACT_APP_BACKEND_URL=")[1].split()[0].rstrip("/") + "/api"
F = "/tmp/iter106_ui.json"
TR = {"entry_mode": "members", "cert_reminders": True, "pace_enabled": True, "officers_department_view": True, "tcfp_enabled": True}
a = {"Authorization": "Bearer " + requests.post(f"{API}/auth/login", json={"payroll_number": "100001", "password": "admin123"}).json()["access_token"]}
if sys.argv[1] == "setup":
    r = requests.post(f"{API}/users", headers=a, json={"payroll_number": "98106ff", "password": "Test12345!", "name": "TEST_UI106_ff", "rank": "Firefighter", "role": "firefighter", "station_id": "sta-10", "shift": "B"})
    print(r.status_code, r.text[:120])
    json.dump({"uid": r.json()["id"]}, open(F, "w"))
else:
    print(requests.put(f"{API}/platform/tenants/tenant-medina-county/modules", headers=a, json={"enabled": {"training": True, "documents": True}, "training": TR, "documents": {"ack_enabled": True}}).status_code)
    print(requests.delete(f"{API}/users/{json.load(open(F))['uid']}/permanent", headers=a).status_code)

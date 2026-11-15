import os, sys, json, requests
BASE = open('/app/frontend/.env').read().split('REACT_APP_BACKEND_URL=')[1].split()[0].rstrip('/')
s = requests.Session()
r = s.post(f"{BASE}/api/auth/login", json={"payroll_number": "100001", "password": "admin123"})
if r.status_code != 200:
    r = s.post(f"{BASE}/api/auth/login", json={"username": "100001", "password": "admin123"})
tok = r.json().get("access_token") or r.json().get("token")
s.headers["Authorization"] = f"Bearer {tok}"
cmd = sys.argv[1]
if cmd == "rig":
    d = s.get(f"{BASE}/api/truck-checks/rig", params={"station_id": "sta-10", "apparatus_name": "Ladder 10"}).json()
    for c in d["compartments"]:
        print("C", c["id"], c["name"], c["cadence"])
        for i in c["items"]:
            print("   ", i["id"], i["kind"], i["name"], i.get("min_quantity"))
    print("alerts", len(d["open_alerts"]), "history", len(d["history"]), "cfg", d["config"])
elif cmd == "cleanup":
    date = sys.argv[2]
    es = s.get(f"{BASE}/api/station-log/entries", params={"station_id": "sta-10", "date": date}).json()
    es = es.get("entries", es) if isinstance(es, dict) else es
    for e in es:
        if (e.get("source") or {}).get("type") == "truck_check" or e.get("text", "").startswith("Ladder 10 —"):
            print("DEL", e["id"], e["text"], s.delete(f"{BASE}/api/station-log/entries/{e['id']}").status_code)
elif cmd == "config":
    print(s.get(f"{BASE}/api/truck-checks/config").json())

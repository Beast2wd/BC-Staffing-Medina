"""Seed/cleanup helper for iter80 UI test: A (Firefighter, A shift) off 2026-11-15, B (Engineer, B shift) covers. Usage: python seed_iter80_ui_trade.py seed|clean"""
import json
import os
import sys
import uuid

import requests

API = open("/app/frontend/.env").read().split("REACT_APP_BACKEND_URL=")[1].splitlines()[0].strip().rstrip("/")
STATE = "/tmp/iter80_seed.json"


def login(payroll, pw):
    r = requests.post(f"{API}/api/auth/login", json={"payroll_number": payroll, "password": pw})
    r.raise_for_status()
    return {"Authorization": f"Bearer {r.json()['access_token']}"}, r.json().get("user", {})


admin, _ = login("100001", "admin123")
if sys.argv[1] == "seed":
    st = next(s for s in requests.get(f"{API}/api/stations", headers=admin).json() if s.get("battalion_id") == "bat-8110")
    out = {"station": st["id"], "station_number": st.get("station_number")}
    for key, name, rank, shift in (("a", "TEST_UIAlpha", "Firefighter", "A"), ("b", "TEST_UIBravo", "Engineer", "B")):
        payroll = f"U{uuid.uuid4().hex[:6]}"
        p = requests.post(f"{API}/api/personnel", json={"payroll_number": payroll, "name": name, "rank": rank, "station_id": st["id"], "shift": shift, "battalion_id": st["battalion_id"]}, headers=admin)
        p.raise_for_status()
        h, u = login(payroll, "changeme123")
        uid = requests.get(f"{API}/api/auth/me", headers=h).json()["id"]
        requests.post(f"{API}/api/users/{uid}/reset-password", json={"new_password": "trade123", "force_change": False}, headers=admin).raise_for_status()
        out[key] = {"id": p.json()["id"], "payroll": payroll, "h": login(payroll, "trade123")[0]}
    r = requests.post(f"{API}/api/requests/trade", json={"partner_personnel_id": out["b"]["id"], "my_date": "2026-11-15", "partner_date": "2026-11-17", "notes": "TEST ui"}, headers=out["a"]["h"]).json()
    requests.post(f"{API}/api/requests/{r['id']}/accept", headers=out["b"]["h"]).raise_for_status()
    requests.post(f"{API}/api/requests/{r['id']}/approve", json={}, headers=admin).raise_for_status()
    # a second pending trade so Leave Management list has a pending row too
    r2 = requests.post(f"{API}/api/requests/trade", json={"partner_personnel_id": out["b"]["id"], "my_date": "2026-11-21", "partner_date": "2026-11-23"}, headers=out["a"]["h"]).json()
    out["rid"], out["rid2"] = r["id"], r2["id"]
    json.dump(out, open(STATE, "w"))
    print(json.dumps({k: v if not isinstance(v, dict) else {kk: vv for kk, vv in v.items() if kk != "h"} for k, v in out.items()}, indent=1))
else:
    out = json.load(open(STATE))
    requests.post(f"{API}/api/requests/{out['rid']}/reverse", json={}, headers=admin)
    requests.post(f"{API}/api/requests/{out['rid2']}/deny", json={}, headers=admin)
    for k in ("a", "b"):
        print(requests.delete(f"{API}/api/personnel/{out[k]['id']}", headers=admin).status_code)

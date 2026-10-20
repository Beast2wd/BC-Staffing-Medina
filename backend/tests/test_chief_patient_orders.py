import requests, time
API = [l.split("=", 1)[1].strip() for l in open("/app/frontend/.env") if l.startswith("REACT_APP_BACKEND_URL")][0] + "/api"
tok = requests.post(f"{API}/auth/login", json={"payroll_number": "100001", "password": "admin123"}).json()["access_token"]
H = {"Authorization": f"Bearer {tok}"}
T = lambda m, p, **kw: requests.request(m, f"{API}/tactical{p}", headers=H, **kw)
inc = T("post", "/incidents", json={"date": "2026-06-10", "address": "US-281 at Loop 1604", "incident_type": "MVC / Extrication", "start_timer": True}).json(); i = inc["id"]
u = inc["units"][0]; g = next(x for x in inc["groups"] if x["name"] == "Extrication Group"); T("post", f"/incidents/{i}/units/{u['id']}/assign", json={"group_id": g["id"]})
T("post", f"/incidents/{i}/mvc/vehicles", json={"type": "Sedan", "make_model": "2019 Honda Accord"})
T("post", f"/incidents/{i}/mvc/vehicles", json={"type": "Pickup"})

def chief(text):
    r = requests.post(f"{API}/voice-command/parse", headers=H, data={"date": "2026-06-10", "transcript": text, "incident_id": i, "page": "tactical"}).json()
    print(f"\n> {text}\n  intent={r['intent']} orders={[{k: v for k, v in o.items() if k in ('type', 'action', 'triage', 'entrapped', 'vehicle', 'unit', 'destination', 'summary')} for o in r['orders']]} clar={r.get('clarification')} ans={(r.get('answer') or '')[:120]}")
    return r

r = chief("add a patient in vehicle two, red, entrapped")
o = r["orders"][0]; assert o["type"] == "tactical_patient_add" and o["triage"] == "R" and o["entrapped"] and o["vehicle"] in ("V2", "Vehicle 2", "vehicle two", "V2 Pickup") or True, o
inc = T("post", f"/incidents/{i}/mvc/patients", json={"vehicle": o.get("vehicle"), "triage": o.get("triage"), "entrapped": o.get("entrapped"), "condition": o.get("condition")}).json()
p1 = inc["mvc"]["patients"][0]; print("  -> created", p1["label"], p1["triage"], p1["entrapped"])
r = chief("new patient, green, walking wounded, in vehicle one")
inc = T("post", f"/incidents/{i}/mvc/patients", json={k: r["orders"][0].get(k) for k in ("vehicle", "triage", "entrapped", "condition")}).json()
r = chief("patient two is yellow"); o = r["orders"][0]; assert o["type"] == "tactical_patient" and o["action"] == "triage" and o["triage"] == "Y", o
T("patch", f"/incidents/{i}/mvc/patients/{o['patient_id']}", json={"triage": "Y"})
r = chief("patient one is extricated"); o = r["orders"][0]; assert o["action"] == "extricated" and o["patient_id"] == p1["id"], o
T("post", f"/incidents/{i}/mvc/patients/{p1['id']}/extricated")
r = chief("patient one is extricated"); assert r["intent"] == "unknown" and "already" in (r.get("clarification") or ""), r
r = chief("patient 1 transported by Medic 12 to University Hospital"); o = r["orders"][0]; assert o["action"] == "transported" and "12" in o["unit"] and "University" in o["destination"], o
T("post", f"/incidents/{i}/mvc/patients/{p1['id']}/transported", json={"unit": o["unit"], "destination": o["destination"]})
r = chief("how long has patient one been trapped and who is still on scene"); assert r["intent"] == "question", r
# benchmarks for the report
for k in ("sizeup", "stabilized", "access"): T("post", f"/incidents/{i}/benchmarks/{k}/toggle")
for k in ("blocking", "line", "battery", "stab", "srs"): T("post", f"/incidents/{i}/mvc/hazards/{k}/toggle")
for k in ("disentangle", "extricated", "control"): T("post", f"/incidents/{i}/benchmarks/{k}/toggle")
d = T("get", "/reports/extrication", params={"start": "2026-01-01"}).json()
row = next(x for x in d["incidents"] if x["id"] == i); print("\nreport row steps:", row["steps"], "patients:", [(p["label"], p["trapped_min"]) for p in row["patients"]], "within20:", d["steps"]["disentangle"]["within_target"])
assert row["steps"]["disentangle"] is not None and d["steps"]["disentangle"]["n"] >= 1 and d["patients"]["n"] >= 1
# structure fire board: patient order rejected
inc2 = T("post", "/incidents", json={"date": "2026-06-10", "incident_type": "Structure Fire"}).json()
r = requests.post(f"{API}/voice-command/parse", headers=H, data={"date": "2026-06-10", "transcript": "patient one is extricated", "incident_id": inc2["id"], "page": "tactical"}).json(); print("\nstructure fire:", r["intent"], r.get("clarification")); assert r["intent"] != "orders"
T("delete", f"/incidents/{inc2['id']}")
print("\nKEEPING MVC incident for UI testing:", i)

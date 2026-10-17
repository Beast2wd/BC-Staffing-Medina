import os, sys, json, requests
API = [l.split("=", 1)[1].strip() for l in open("/app/frontend/.env") if l.startswith("REACT_APP_BACKEND_URL")][0] + "/api"
tok = requests.post(f"{API}/auth/login", json={"payroll_number": "100001", "password": "admin123"}).json()["access_token"]
H = {"Authorization": f"Bearer {tok}"}
def call(m, p, **kw):
    r = requests.request(m, f"{API}/tactical{p}", headers=H, **kw)
    return r.status_code, (r.json() if "json" in r.headers.get("content-type", "") else r.content)

s, settings = call("get", "/settings"); assert "mvc" in settings["templates"], settings["templates"].keys(); print("templates:", list(settings["templates"]))
s, inc = call("post", "/incidents", json={"date": "2026-06-10", "address": "I-35 NB MM 120", "incident_type": "MVC / Extrication", "template": "standard"}); assert s == 200, inc
iid = inc["id"]; print("incident", inc["number"], [g["name"] for g in inc["groups"]][:4], "mvc state:", bool(inc["mvc"]))
# assign a company so benchmarks unlock
unit = inc["units"][0]; grp = next(g for g in inc["groups"] if g["name"] == "Extrication Group")
s, inc = call("post", f"/incidents/{iid}/units/{unit['id']}/assign", json={"group_id": grp["id"]}); assert s == 200
s, inc = call("post", f"/incidents/{iid}/benchmarks/sizeup/toggle"); assert s == 200 and any(b["key"] == "sizeup" for b in inc["benchmarks"]), inc
s, r = call("post", f"/incidents/{iid}/benchmarks/disentangle/toggle"); print("cutting blocked:", s, r["detail"] if s == 400 else "NOT BLOCKED"); assert s == 400
s, inc = call("post", f"/incidents/{iid}/mvc/vehicles", json={"type": "EV", "position": "On side"}); assert s == 200; v1 = inc["mvc"]["vehicles"][0]; print("vehicle", v1["label"], v1["type"], inc["timeline"][-1]["text"])
s, inc = call("post", f"/incidents/{iid}/mvc/vehicles", json={"type": "Sedan"}); assert s == 200 and inc["mvc"]["vehicles"][1]["label"] == "V2"
s, r = call("post", f"/incidents/{iid}/mvc/vehicles", json={"type": "Spaceship"}); assert s == 400
s, inc = call("post", f"/incidents/{iid}/mvc/patients", json={"vehicle": "V1", "triage": "R", "entrapped": True, "condition": "pinned legs"}); assert s == 200; p1 = inc["mvc"]["patients"][0]; print("patient", p1["label"], p1["triage"], p1["entrapped"], bool(p1["entrapped_at"]), inc["timeline"][-1]["text"])
s, inc = call("patch", f"/incidents/{iid}/mvc/patients/{p1['id']}", json={"triage": "Y", "plan": "Dash roll / lift"}); assert s == 200 and inc["mvc"]["patients"][0]["triage"] == "Y" and "re-triaged" in inc["timeline"][-1]["text"]
s, r = call("patch", f"/incidents/{iid}/mvc/patients/{p1['id']}", json={"triage": "Z"}); assert s == 400
for k in ("blocking", "line", "battery", "stab", "srs"):
    s, inc = call("post", f"/incidents/{iid}/mvc/hazards/{k}/toggle"); assert s == 200 and inc["mvc"]["hazards"][k]
s, r = call("post", f"/incidents/{iid}/benchmarks/disentangle/toggle"); print("still blocked by HV (EV on scene):", s, r.get("detail") if s == 400 else "NOT BLOCKED"); assert s == 400 and "High-voltage" in r["detail"]
s, inc = call("post", f"/incidents/{iid}/mvc/hazards/override", json={"reason": "patient unresponsive"}); assert s == 200 and inc["mvc"]["hazard_override"]["unverified"] == ["High-voltage system isolated"]; print("override:", inc["timeline"][-1]["text"])
s, inc = call("post", f"/incidents/{iid}/benchmarks/disentangle/toggle"); assert s == 200 and any(b["key"] == "disentangle" for b in inc["benchmarks"]); print("disentangle stamped under override")
s, inc = call("post", f"/incidents/{iid}/mvc/hazards/override"); assert s == 200 and inc["mvc"]["hazard_override"] is None
s, inc = call("post", f"/incidents/{iid}/mvc/hazards/hv/toggle"); assert s == 200
s, inc = call("post", f"/incidents/{iid}/mvc/patients/{p1['id']}/extricated"); assert s == 200 and inc["mvc"]["patients"][0]["extricated_at"]; print("extricated:", inc["timeline"][-1]["text"])
s, inc = call("post", f"/incidents/{iid}/mvc/patients/{p1['id']}/transported", json={"unit": "M12", "destination": "University Trauma"}); assert s == 200 and inc["mvc"]["patients"][0]["destination"] == "University Trauma"; print("transport:", inc["timeline"][-1]["text"])
s, inc = call("patch", f"/incidents/{iid}/mvc/field", json={"section": "blocking", "field": "plan", "text": "Block left"}); assert s == 200 and inc["mvc"]["blocking"]["plan"] == "Block left" and "BLOCKING PLAN" in inc["timeline"][-1]["text"]
s, inc = call("patch", f"/incidents/{iid}/mvc/field", json={"section": "lz", "field": "requested", "text": "Y"}); assert s == 200 and "AIR MEDICAL" in inc["timeline"][-1]["text"]
s, inc = call("patch", f"/incidents/{iid}/mvc/field", json={"section": "lz", "field": "location", "text": "Church lot"}); assert s == 200
s, r = call("patch", f"/incidents/{iid}/mvc/field", json={"section": "lz", "field": "bogus", "text": "x"}); assert s == 404
s, inc = call("post", f"/incidents/{iid}/benchmarks/extricated/toggle"); assert s == 200
r = requests.get(f"{API}/tactical/incidents/{iid}/mvc/worksheet.pdf", headers=H, params={"tz": -300}); assert r.status_code == 200 and r.headers["content-type"].startswith("application/pdf"), r.status_code
open("/tmp/mvc.pdf", "wb").write(r.content)
from pypdf import PdfReader; rd = PdfReader("/tmp/mvc.pdf"); txt = rd.pages[0].extract_text(); print("pdf pages:", len(rd.pages)); assert len(rd.pages) == 1
for w in ("VEHICLE EXTRICATION", "University Trauma", "Block left", "Church lot", "EV", "Dash roll", "Disentanglement"): assert w in txt, w
# hazmat & standard boards reject mvc endpoints
s, inc2 = call("post", "/incidents", json={"date": "2026-06-10", "incident_type": "Structure Fire"}); s2, r2 = call("post", f"/incidents/{inc2['id']}/mvc/vehicles", json={}); assert s2 == 400, r2
# vehicle fire must NOT be MVC
s, inc3 = call("post", "/incidents", json={"date": "2026-06-10", "incident_type": "Vehicle Fire"}); assert inc3["mvc"] is None and inc3["groups"][1]["name"] == "Fire Attack"
s, inc = call("delete", f"/incidents/{iid}/mvc/patients/{p1['id']}"); assert s == 200 and inc["mvc"]["patients"] == []
for i in (iid, inc2["id"], inc3["id"]): call("delete", f"/incidents/{i}")
print("ALL MVC BACKEND CHECKS PASSED")

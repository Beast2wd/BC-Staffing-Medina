# MVC / extrication board extras + board sketch via ICS attachments (regression for iteration 63)
import io, json, os
import pytest, requests

BASE = [l.split("=", 1)[1].strip() for l in open("/app/frontend/.env") if l.startswith("REACT_APP_BACKEND_URL")][0].rstrip("/")
API = f"{BASE}/api"


@pytest.fixture(scope="module")
def H():
    r = requests.post(f"{API}/auth/login", json={"payroll_number": "100001", "password": "admin123"})
    if r.status_code != 200:
        pytest.skip("login failed")
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


@pytest.fixture(scope="module")
def inc(H):
    r = requests.post(f"{API}/tactical/incidents", headers=H, json={"date": "2026-06-10", "address": "TEST_ I-35", "incident_type": "MVC / Extrication", "template": "standard"})
    assert r.status_code == 200
    d = r.json()
    yield d
    requests.delete(f"{API}/tactical/incidents/{d['id']}", headers=H)


def c(H, m, iid, p, **kw):
    return requests.request(m, f"{API}/tactical/incidents/{iid}{p}", headers=H, **kw)


def test_mvc_groups(inc):
    names = [g["name"] for g in inc["groups"]]
    assert names == ["Staging", "Extrication Group", "Medical Group / Triage", "Hazard Control / Fire", "Traffic / Blocking", "Transport", "LZ / Air Medical", "Rehab"], names
    assert inc["mvc"] is not None


def test_settings_order(H):
    t = requests.get(f"{API}/tactical/settings", headers=H).json()["templates"]
    assert list(t)[:5] == ["minimal", "standard", "brush", "hazmat", "mvc"]


def test_vehicle_crud(H, inc):
    iid = inc["id"]
    r = c(H, "post", iid, "/mvc/vehicles", json={"type": "SUV"}); assert r.status_code == 200
    v = r.json()["mvc"]["vehicles"][-1]; assert v["label"].startswith("V")
    r = c(H, "patch", iid, f"/mvc/vehicles/{v['id']}", json={"type": "Hybrid", "position": "On roof", "stabilization": "4 struts", "notes": "fuel leak"})
    assert r.status_code == 200
    v2 = next(x for x in r.json()["mvc"]["vehicles"] if x["id"] == v["id"])
    assert (v2["type"], v2["position"], v2["stabilization"], v2["notes"]) == ("Hybrid", "On roof", "4 struts", "fuel leak")
    r = c(H, "patch", iid, f"/mvc/vehicles/{v['id']}", json={"type": "Rocket"}); assert r.status_code == 400
    r = c(H, "delete", iid, f"/mvc/vehicles/{v['id']}"); assert r.status_code == 200
    assert all(x["id"] != v["id"] for x in r.json()["mvc"]["vehicles"])


def test_patient_entrapped_and_transport_clear(H, inc):
    iid = inc["id"]
    r = c(H, "post", iid, "/mvc/patients", json={"triage": "G", "entrapped": False}); assert r.status_code == 200
    p = r.json()["mvc"]["patients"][-1]; assert not p["entrapped"]
    r = c(H, "post", iid, f"/mvc/patients/{p['id']}/entrapped"); p2 = next(x for x in r.json()["mvc"]["patients"] if x["id"] == p["id"])
    assert p2["entrapped"] and p2["entrapped_at"]
    r = c(H, "post", iid, f"/mvc/patients/{p['id']}/transported", json={"unit": "M1", "destination": "Gen"}); assert r.status_code == 200
    r = c(H, "post", iid, f"/mvc/patients/{p['id']}/transported", json={}); p3 = next(x for x in r.json()["mvc"]["patients"] if x["id"] == p["id"])
    assert not p3.get("transported_at")
    r = c(H, "delete", iid, f"/mvc/patients/{p['id']}"); assert r.status_code == 200


def test_override_without_reason_when_block_present(H, inc):
    iid = inc["id"]
    r = c(H, "post", iid, "/mvc/hazards/override", json={"reason": "fire"}); assert r.status_code == 200
    assert r.json()["mvc"]["hazard_override"]["reason"] == "fire"
    assert r.json()["timeline"][-1]["text"].startswith("EMERGENCY EXTRICATION OVERRIDE")
    r = c(H, "post", iid, "/mvc/hazards/override"); assert r.status_code == 200 and r.json()["mvc"]["hazard_override"] is None
    r = c(H, "post", iid, "/mvc/hazards/bogus/toggle"); assert r.status_code in (400, 404)


def test_structure_fire_rejects_mvc(H):
    r = requests.post(f"{API}/tactical/incidents", headers=H, json={"date": "2026-06-10", "incident_type": "Structure Fire"}); d = r.json()
    try:
        assert d["mvc"] is None
        assert c(H, "patch", d["id"], "/mvc/field", json={"section": "lz", "field": "eta", "text": "1"}).status_code == 400
        assert c(H, "post", d["id"], "/mvc/patients", json={}).status_code == 400
    finally:
        requests.delete(f"{API}/tactical/incidents/{d['id']}", headers=H)


def test_board_sketch_attachment(H, inc):
    base = f"{API}/tactical/ics-attachments/incident/{inc['id']}"
    png = b"\x89PNG\r\n\x1a\n" + b"\x00" * 64
    strokes = [{"type": "stamp", "stamp": "vehicle", "x": 0.5, "y": 0.5}]
    r = requests.post(base, headers=H, files={"file": ("Board sketch.png", io.BytesIO(png), "image/png")}, data={"sketch": json.dumps({"v": 1, "strokes": strokes})})
    assert r.status_code == 200, r.text
    aid = r.json()["id"]
    lst = requests.get(base, headers=H).json()
    it = next(a for a in lst["items"] if a["id"] == aid); assert it["editable"] is True
    sk = requests.get(f"{base}/{aid}/sketch", headers=H).json(); assert sk["strokes"] == strokes
    r = requests.post(f"{base}/{aid}/map", headers=H); assert r.status_code == 200
    assert requests.get(base, headers=H).json()["map_id"] == aid
    assert requests.delete(f"{base}/{aid}", headers=H).status_code == 200

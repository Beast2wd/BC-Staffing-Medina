# Iteration 64: Golden-20 extrication report, vehicle hazard lookup, MVC vehicle make_model, chief patient orders, board sketch attachments
import io, json, os, time
import pytest
import requests

BASE_URL = [l.split("=", 1)[1].strip() for l in open("/app/frontend/.env") if l.startswith("REACT_APP_BACKEND_URL")][0].rstrip("/")
API = f"{BASE_URL}/api"
MVC_ID = "3bbb7a2c-37dc-484a-a56e-73e447d78790"


@pytest.fixture(scope="session")
def H():
    r = requests.post(f"{API}/auth/login", json={"payroll_number": "100001", "password": "admin123"})
    if r.status_code != 200:
        pytest.skip("login failed")
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


def T(H, m, p, **kw):
    return requests.request(m, f"{API}/tactical{p}", headers=H, timeout=kw.pop("timeout", 60), **kw)


@pytest.fixture(scope="module")
def created(H):
    ids = []
    yield ids
    for i in ids:
        T(H, "delete", f"/incidents/{i}")


# ---- Golden 20 report ----
class TestExtricationReport:
    def test_report_contains_mvc(self, H):
        r = T(H, "get", "/reports/extrication", params={"start": "2026-01-01"})
        assert r.status_code == 200
        d = r.json()
        row = next((x for x in d["incidents"] if x["id"] == MVC_ID), None)
        assert row, "MVC incident missing from report"
        for k in ("sizeup", "stabilized", "access", "disentangle", "extricated", "control"):
            assert row["steps"][k] is not None, k
        assert any(p["label"] == "P1" and p["trapped_min"] is not None for p in row["patients"])
        assert d["steps"]["disentangle"]["n"] >= 1 and d["steps"]["disentangle"]["target"] == 20
        assert d["patients"]["n"] >= 1 and "within_20" in d["patients"]
        assert set(d["longest_leg_counts"]) == {"sizeup", "stabilized", "access", "disentangle", "extricated", "control"}

    def test_non_mvc_excluded(self, H):
        d = T(H, "get", "/reports/extrication", params={"start": "2026-01-01"}).json()
        for row in d["incidents"][:20]:
            inc = T(H, "get", f"/incidents/{row['id']}").json()
            assert inc.get("mvc"), f"non-MVC incident {row['id']} in report"

    def test_date_filter(self, H):
        d = T(H, "get", "/reports/extrication", params={"start": "2099-01-01"}).json()
        assert d["incidents"] == [] and d["patients"]["n"] == 0
        d2 = T(H, "get", "/reports/extrication", params={"start": "2020-01-01", "end": "2020-12-31"}).json()
        assert d2["incidents"] == []


# ---- Vehicle hazard lookup ----
class TestVehicleRescue:
    def test_cached_tesla(self, H):
        t = time.time()
        r = T(H, "get", "/vehicle-rescue", params={"year": "2022", "make": "Tesla", "model": "Model Y"})
        assert r.status_code == 200
        d = r.json()
        assert d["cached"] is True and time.time() - t < 10
        assert d["powertrain"] == "Battery electric"
        assert d["links"]["search"] and d["links"]["nfpa_efg"]

    def test_missing_make(self, H):
        r = T(H, "get", "/vehicle-rescue", params={"year": "2022", "make": "", "model": "Model Y"})
        assert r.status_code == 400

    def test_missing_model_param(self, H):
        r = T(H, "get", "/vehicle-rescue", params={"year": "2022", "make": "Tesla"})
        assert r.status_code in (400, 422)

    def test_empty_model_rejected(self, H):
        # spec: missing make/model -> 400 (empty model should not trigger an LLM call)
        r = T(H, "get", "/vehicle-rescue", params={"year": "", "make": "Tesla", "model": ""}, timeout=90)
        assert r.status_code == 400, f"empty model returned {r.status_code}: {r.text[:200]}"

    def test_new_vehicle_prius(self, H):
        r = T(H, "get", "/vehicle-rescue", params={"year": "2015", "make": "Toyota", "model": "Prius"}, timeout=95)
        assert r.status_code == 200, r.text[:300]
        d = r.json()
        assert "hybrid" in d["powertrain"].lower()
        assert d["airbags"] and d["no_cut_zones"]
        r2 = T(H, "get", "/vehicle-rescue", params={"year": "2015", "make": "Toyota", "model": "Prius"})
        assert r2.json()["cached"] is True


# ---- MVC vehicle make_model ----
class TestVehicleMakeModel:
    def test_patch_make_model(self, H, created):
        inc = T(H, "post", "/incidents", json={"date": "2026-06-10", "incident_type": "MVC / Extrication"}).json()
        created.append(inc["id"])
        inc = T(H, "post", f"/incidents/{inc['id']}/mvc/vehicles", json={"type": "Sedan"}).json()
        vid = inc["mvc"]["vehicles"][0]["id"]
        r = T(H, "patch", f"/incidents/{inc['id']}/mvc/vehicles/{vid}", json={"make_model": "2019 Honda Accord"})
        assert r.status_code == 200
        g = T(H, "get", f"/incidents/{inc['id']}").json()
        assert g["mvc"]["vehicles"][0]["make_model"] == "2019 Honda Accord"
        assert g["mvc"]["vehicles"][0]["type"] == "Sedan"
        pdf = T(H, "get", f"/incidents/{inc['id']}/mvc/worksheet.pdf")
        assert pdf.status_code == 200 and pdf.content[:4] == b"%PDF"
        assert pdf.content.count(b"/Type /Page\n") + pdf.content.count(b"/Type /Page ") + pdf.content.count(b"/Type/Page>") <= 1 or b"/Count 1" in pdf.content

    def test_existing_worksheet_pdf(self, H):
        pdf = T(H, "get", f"/incidents/{MVC_ID}/mvc/worksheet.pdf")
        assert pdf.status_code == 200 and b"/Count 1" in pdf.content


# ---- Chief patient orders (LLM) ----
def chief(H, inc_id, text):
    r = requests.post(f"{API}/voice-command/parse", headers=H, timeout=90,
                      data={"date": "2026-06-10", "transcript": text, "incident_id": inc_id, "page": "tactical"})
    assert r.status_code == 200, r.text[:300]
    d = r.json(); print(text, "->", d.get("intent"), d.get("orders"), d.get("clarification"))
    return d


class TestChiefPatients:
    def test_patient_flow(self, H, created):
        inc = T(H, "post", "/incidents", json={"date": "2026-06-10", "address": "TEST_ chief", "incident_type": "MVC / Extrication", "start_timer": True}).json()
        i = inc["id"]; created.append(i)
        T(H, "post", f"/incidents/{i}/mvc/vehicles", json={"type": "Sedan"})
        T(H, "post", f"/incidents/{i}/mvc/vehicles", json={"type": "Pickup"})
        T(H, "post", f"/incidents/{i}/mvc/patients", json={"vehicle": "V1", "triage": "G"})
        T(H, "post", f"/incidents/{i}/mvc/patients", json={"vehicle": "V2", "triage": "G"})
        d = chief(H, i, "add a patient in vehicle one, yellow, entrapped")
        assert d["intent"] == "orders"
        o = d["orders"][0]
        assert o["type"] == "tactical_patient_add" and o["triage"] == "Y" and o["entrapped"] is True
        g = T(H, "post", f"/incidents/{i}/mvc/patients", json={k: o.get(k) for k in ("vehicle", "triage", "entrapped", "condition")}).json()
        p3 = next(p for p in g["mvc"]["patients"] if p["label"] == "P3")
        o = chief(H, i, "patient three is red")["orders"][0]
        assert o["type"] == "tactical_patient" and o["action"] == "triage" and o["triage"] == "R" and o["patient_id"] == p3["id"]
        o = chief(H, i, "patient three is extricated")["orders"][0]
        assert o["action"] == "extricated" and o["patient_id"] == p3["id"]
        o = chief(H, i, "patient three transported by Medic 10 to Methodist")["orders"][0]
        assert o["action"] == "transported" and "10" in (o["unit"] or "") and "Methodist" in (o["destination"] or "")

    def test_structure_fire_rejects(self, H, created):
        inc = T(H, "post", "/incidents", json={"date": "2026-06-10", "incident_type": "Structure Fire"}).json()
        created.append(inc["id"])
        d = chief(H, inc["id"], "add a patient in vehicle one, yellow, entrapped")
        assert d["intent"] != "orders" or not any(o["type"].startswith("tactical_patient") for o in d["orders"])


# ---- Board sketch attachments ----
class TestBoardSketch:
    def test_upload_list_sketch(self, H):
        png = bytes.fromhex("89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082")
        strokes = {"v": 1, "strokes": [{"tool": "pen", "points": [[1, 1], [5, 5]]}]}
        base = f"/ics-attachments/incident/{MVC_ID}"
        r = T(H, "post", base, files={"file": ("TEST_sketch.png", png, "image/png")}, data={"sketch": json.dumps(strokes)})
        assert r.status_code == 200, r.text[:300]
        aid = r.json()["id"]
        try:
            lst = T(H, "get", base).json()
            a = next(x for x in lst["items"] if x["id"] == aid)
            assert a.get("editable") is True
            s = T(H, "get", f"{base}/{aid}/sketch")
            assert s.status_code == 200 and s.json()["strokes"]
        finally:
            T(H, "delete", f"{base}/{aid}")
        assert all(x["id"] != aid for x in T(H, "get", base).json()["items"])

    def test_filled_pdf(self, H):
        r = T(H, "get", f"/incidents/{MVC_ID}/ics-forms/201/filled.pdf")
        assert r.status_code == 200 and r.content[:4] == b"%PDF"

"""Phase 2 backend tests for Tactical Worksheet — geocode, benchmarks, PAR, Mayday, Chief voice parse."""
import os
import time
import pytest
import requests

def _load_base_url():
    u = os.environ.get("REACT_APP_BACKEND_URL") or ""
    if not u:
        try:
            with open("/app/frontend/.env") as f:
                for line in f:
                    if line.startswith("REACT_APP_BACKEND_URL="):
                        u = line.split("=", 1)[1].strip()
                        break
        except Exception:
            pass
    return u.rstrip("/")

BASE_URL = _load_base_url()
assert BASE_URL, "REACT_APP_BACKEND_URL missing"
API = f"{BASE_URL}/api"
DATE = "2026-10-14"


# ---------- fixtures ----------
@pytest.fixture(scope="session")
def admin_token():
    r = requests.post(f"{API}/auth/login", json={"payroll_number": "100001", "password": "admin123"}, timeout=20)
    assert r.status_code == 200, r.text
    j = r.json()
    return j.get("access_token") or j.get("token")


@pytest.fixture()
def admin(admin_token):
    s = requests.Session()
    s.headers.update({"Authorization": f"Bearer {admin_token}", "Content-Type": "application/json"})
    return s


@pytest.fixture()
def created_ids(admin_token):
    ids = []
    yield ids
    for iid in ids:
        try:
            requests.post(f"{API}/tactical/incidents/{iid}/tap-out",
                          headers={"Authorization": f"Bearer {admin_token}"}, timeout=10)
        except Exception:
            pass


def mk_incident(admin, created_ids, address="Test P2 Elm", lat=29.35, lon=-98.88, template="standard"):
    r = admin.post(f"{API}/tactical/incidents", json={
        "date": DATE, "address": address, "template": template,
        "latitude": lat, "longitude": lon,
    })
    assert r.status_code == 200, r.text
    inc = r.json()
    created_ids.append(inc["id"])
    return inc


# ---------- geocode / reverse-geocode ----------
class TestGeocode:
    def test_geocode_short_query(self, admin):
        r = admin.get(f"{API}/tactical/geocode", params={"q": "ab"})
        assert r.status_code == 200
        assert r.json() == []

    def test_geocode_normal(self, admin):
        r = admin.get(f"{API}/tactical/geocode", params={"q": "1400 Main St Castroville", "lat": 29.35, "lon": -98.88})
        assert r.status_code == 200
        data = r.json()
        assert isinstance(data, list)
        if data:  # external service may rate-limit → empty is allowed (environmental)
            x = data[0]
            assert "label" in x and "latitude" in x and "longitude" in x and "kind" in x

    def test_reverse_geocode(self, admin):
        r = admin.get(f"{API}/tactical/reverse-geocode", params={"lat": 29.3558, "lon": -98.8786})
        assert r.status_code == 200
        d = r.json()
        assert d["latitude"] == 29.3558 and d["longitude"] == -98.8786
        assert isinstance(d.get("label"), str) and d["label"]


# ---------- incident lat/lon ----------
class TestIncidentLatLon:
    def test_create_with_latlon_and_patch(self, admin, created_ids):
        inc = mk_incident(admin, created_ids, address="Test P2 Elm", lat=29.35, lon=-98.88)
        assert inc.get("latitude") == 29.35 and inc.get("longitude") == -98.88

        r = admin.patch(f"{API}/tactical/incidents/{inc['id']}", json={
            "address": "Test P2 Elm 2", "latitude": 29.36, "longitude": -98.89
        })
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["latitude"] == 29.36 and d["longitude"] == -98.89 and d["address"] == "Test P2 Elm 2"


# ---------- benchmarks ----------
class TestBenchmarks:
    def test_benchmark_keys(self, admin):
        r = admin.get(f"{API}/tactical/benchmark-keys")
        assert r.status_code == 200
        data = r.json()
        keys = [x["key"] for x in data]
        assert keys == ["360", "water", "primary", "secondary", "control", "utilities", "loss"]

    def test_benchmark_toggle_cycle(self, admin, created_ids):
        inc = mk_incident(admin, created_ids, address="Test P2 BM")
        r = admin.post(f"{API}/tactical/incidents/{inc['id']}/benchmarks/water/toggle")
        assert r.status_code == 200
        d = r.json()
        bm = [b for b in d.get("benchmarks", []) if b["key"] == "water"]
        assert len(bm) == 1 and bm[0]["label"] == "Water on Fire" and bm[0].get("at") and bm[0].get("by")
        assert any("BENCHMARK — Water on Fire" in e["text"] for e in d["timeline"])

        r = admin.post(f"{API}/tactical/incidents/{inc['id']}/benchmarks/water/toggle")
        d = r.json()
        assert not [b for b in d.get("benchmarks", []) if b["key"] == "water"]
        assert any("Benchmark cleared" in e["text"] for e in d["timeline"])

    def test_benchmark_unknown_key(self, admin, created_ids):
        inc = mk_incident(admin, created_ids, address="Test P2 BM2")
        r = admin.post(f"{API}/tactical/incidents/{inc['id']}/benchmarks/bogus/toggle")
        assert r.status_code == 404

    def test_benchmark_closed_incident(self, admin, created_ids):
        inc = mk_incident(admin, created_ids, address="Test P2 BM3")
        admin.post(f"{API}/tactical/incidents/{inc['id']}/tap-out")
        r = admin.post(f"{API}/tactical/incidents/{inc['id']}/benchmarks/water/toggle")
        assert r.status_code == 400


# ---------- PAR ----------
def _assign_two(admin, inc):
    """Assign Engine 15 and one other unit to groups; return (inc, [uid1, uid2])."""
    units = inc["units"]
    groups = inc["groups"]
    fa = next(g for g in groups if g["name"] == "Fire Attack")
    sr = next(g for g in groups if g["name"] == "Search & Rescue")
    # pick first two units
    u1, u2 = units[0], units[1]
    for uid, gid in [(u1["id"], fa["id"]), (u2["id"], sr["id"])]:
        r = admin.post(f"{API}/tactical/incidents/{inc['id']}/units/{uid}/assign", json={"group_id": gid})
        assert r.status_code == 200, r.text
    r = admin.get(f"{API}/tactical/incidents/{inc['id']}")
    return r.json(), [u1["id"], u2["id"]]


class TestPAR:
    def test_par_full_flow(self, admin, created_ids):
        inc = mk_incident(admin, created_ids, address="Test P2 PAR")
        inc, uids = _assign_two(admin, inc)

        # start
        r = admin.post(f"{API}/tactical/incidents/{inc['id']}/par/start")
        assert r.status_code == 200
        d = r.json()
        assert len(d["par_runs"]) == 1
        run = d["par_runs"][0]
        assert len(run["units"]) == 2
        assert all(u["status"] == "pending" for u in run["units"])
        assert any("PAR started — 2 units" in e["text"] for e in d["timeline"])
        run_id = run["id"]

        # second start => no second open run
        r2 = admin.post(f"{API}/tactical/incidents/{inc['id']}/par/start")
        assert len(r2.json()["par_runs"]) == 1

        # bogus status
        r = admin.post(f"{API}/tactical/incidents/{inc['id']}/par/{run_id}/unit/{uids[0]}",
                       json={"status": "bogus"})
        assert r.status_code == 400

        # unknown unit
        r = admin.post(f"{API}/tactical/incidents/{inc['id']}/par/{run_id}/unit/nope",
                       json={"status": "ok"})
        assert r.status_code == 404

        # mark one ok
        r = admin.post(f"{API}/tactical/incidents/{inc['id']}/par/{run_id}/unit/{uids[0]}",
                       json={"status": "ok"})
        assert r.status_code == 200

        # complete → missed
        r = admin.post(f"{API}/tactical/incidents/{inc['id']}/par/{run_id}/complete")
        assert r.status_code == 200
        d = r.json()
        run = d["par_runs"][0]
        assert run["result"] == "missed"
        assert len(run["missed"]) == 1
        missed_name = run["missed"][0]
        missed_unit = next(u for u in d["units"] if u["id"] == uids[1])
        assert missed_unit.get("par_missed") is True
        other = next(u for u in d["units"] if u["id"] == uids[0])
        assert not other.get("par_missed")
        assert any(f"PAR INCOMPLETE — 1/2 accounted — MISSING: {missed_name}" in e["text"] for e in d["timeline"])

        # complete again → 404
        r = admin.post(f"{API}/tactical/incidents/{inc['id']}/par/{run_id}/complete")
        assert r.status_code == 404

        # second PAR all ok
        r = admin.post(f"{API}/tactical/incidents/{inc['id']}/par/start")
        d = r.json()
        run2 = next(r for r in d["par_runs"] if not r.get("completed_at"))
        for uid in uids:
            admin.post(f"{API}/tactical/incidents/{inc['id']}/par/{run2['id']}/unit/{uid}",
                       json={"status": "ok"})
        r = admin.post(f"{API}/tactical/incidents/{inc['id']}/par/{run2['id']}/complete")
        d = r.json()
        run2 = next(r for r in d["par_runs"] if r["id"] == run2["id"])
        assert run2["result"] == "complete"
        assert all(not u.get("par_missed") for u in d["units"])
        assert any("PAR COMPLETE — 2/2" in e["text"] for e in d["timeline"])


# ---------- Mayday ----------
class TestMayday:
    def test_mayday_full_flow(self, admin, created_ids):
        inc = mk_incident(admin, created_ids, address="Test P2 Mayday")
        inc, uids = _assign_two(admin, inc)

        r = admin.post(f"{API}/tactical/incidents/{inc['id']}/mayday",
                       json={"unit_id": uids[0], "member": "FF Test", "notes": "2nd floor"})
        assert r.status_code == 200, r.text
        d = r.json()
        m = d["mayday"]
        assert m["active"] is True and m["unit_id"] == uids[0]
        assert m["unit_name"] and m["last_group"] in ("Fire Attack", "Search & Rescue")
        assert m["member"] == "FF Test"
        # RIT exists in standard template
        rit = next(g for g in d["groups"] if g["name"] == "RIT")
        assert m["rit_group_id"] == rit["id"]
        assert rit.get("activated_at")
        assert isinstance(m.get("rit_units"), list)
        tl_texts = [e["text"] for e in d["timeline"]]
        assert any("MAYDAY —" in t and "FF Test" in t and "last assignment" in t for t in tl_texts)
        assert any("RIT ACTIVATED" in t for t in tl_texts)

        # Clear
        r = admin.post(f"{API}/tactical/incidents/{inc['id']}/mayday/clear",
                       json={"resolution": "Member located"})
        d = r.json()
        assert d["mayday"] is None
        assert len(d["mayday_history"]) == 1
        assert d["mayday_history"][0]["resolution"] == "Member located"
        assert d["mayday_history"][0].get("cleared_at")
        assert any("MAYDAY CLEARED — Member located" in e["text"] for e in d["timeline"])

        # Clear again (no mayday) → unchanged 200
        r = admin.post(f"{API}/tactical/incidents/{inc['id']}/mayday/clear", json={"resolution": "x"})
        assert r.status_code == 200
        assert r.json()["mayday"] is None

    def test_mayday_no_unit_id(self, admin, created_ids):
        inc = mk_incident(admin, created_ids, address="Test P2 Mayday2")
        r = admin.post(f"{API}/tactical/incidents/{inc['id']}/mayday",
                       json={"member": "FF Alone"})
        assert r.status_code == 200
        d = r.json()
        assert d["mayday"]["active"] is True
        assert d["mayday"]["unit_id"] is None
        assert any("MAYDAY — unknown unit" in e["text"] or "MAYDAY —" in e["text"] for e in d["timeline"])


# ---------- Chief voice parser (LLM) ----------
def _parse(admin, transcript):
    """Multipart form call to /voice-command/parse."""
    url = f"{API}/voice-command/parse"
    headers = {"Authorization": admin.headers["Authorization"]}
    r = requests.post(url, headers=headers,
                      data={"date": DATE, "transcript": transcript}, timeout=45)
    return r


@pytest.fixture(scope="class")
def chief_incident(admin_token):
    """Create one active incident and tap it out after the class."""
    s = requests.Session()
    s.headers.update({"Authorization": f"Bearer {admin_token}", "Content-Type": "application/json"})
    r = s.post(f"{API}/tactical/incidents", json={
        "date": DATE, "address": "Test Chief Oak", "template": "standard",
    })
    assert r.status_code == 200, r.text
    inc = r.json()
    # assign an Engine 15 unit to Fire Attack so questions have a reference
    e15 = next((u for u in inc["units"] if u["name"] == "Engine 15"), None) or inc["units"][0]
    fa = next(g for g in inc["groups"] if g["name"] == "Fire Attack")
    s.post(f"{API}/tactical/incidents/{inc['id']}/units/{e15['id']}/assign",
           json={"group_id": fa["id"]})
    yield {"session": s, "inc_id": inc["id"], "e15_name": e15["name"]}
    try:
        s.post(f"{API}/tactical/incidents/{inc['id']}/tap-out", timeout=10)
    except Exception:
        pass


class TestChiefTactical:
    def test_assign_order(self, admin, chief_incident):
        # Engine 15 is pre-assigned to Fire Attack, so ask for a different group
        r = _parse(admin, "assign Engine 15 to RIT")
        assert r.status_code == 200, r.text
        d = r.json()
        if d["intent"] == "orders":
            o = d["orders"][0]
            assert o["type"] == "tactical_assign"
            assert "unit_id" in o and "group_id" in o and "incident_id" in o
            assert "Engine 15" in o["summary"] and "RIT" in o["summary"]
        else:
            pytest.skip(f"LLM produced non-orders intent: {d.get('clarification')}")

    def test_par(self, admin, chief_incident):
        d = _parse(admin, "run a PAR").json()
        if d["intent"] != "orders":
            pytest.skip(f"LLM intent: {d.get('intent')} / {d.get('clarification')}")
        assert d["orders"][0]["type"] == "tactical_par"

    def test_benchmark(self, admin, chief_incident):
        d = _parse(admin, "water on the fire").json()
        if d["intent"] != "orders":
            pytest.skip(f"LLM intent: {d.get('intent')}")
        assert d["orders"][0]["type"] == "tactical_benchmark"
        assert d["orders"][0]["key"] == "water"

    def test_strategy(self, admin, chief_incident):
        d = _parse(admin, "go defensive").json()
        if d["intent"] != "orders":
            pytest.skip(f"LLM intent: {d.get('intent')}")
        assert d["orders"][0]["type"] == "tactical_strategy"
        assert d["orders"][0]["strategy"] == "defensive"

    def test_mayday(self, admin, chief_incident):
        d = _parse(admin, "mayday mayday Engine 15").json()
        if d["intent"] != "orders":
            pytest.skip(f"LLM intent: {d.get('intent')}")
        o = d["orders"][0]
        assert o["type"] == "tactical_mayday"
        assert "unit_id" in o

    def test_tapout(self, admin, chief_incident):
        d = _parse(admin, "tap out the incident").json()
        if d["intent"] != "orders":
            pytest.skip(f"LLM intent: {d.get('intent')}")
        assert d["orders"][0]["type"] == "tactical_tapout"

    def test_note(self, admin, chief_incident):
        d = _parse(admin, "note second line stretched").json()
        if d["intent"] != "orders":
            pytest.skip(f"LLM intent: {d.get('intent')}")
        o = d["orders"][0]
        assert o["type"] == "tactical_note"
        assert "second line stretched" in o.get("text", "").lower()

    def test_start_with_address(self, admin, chief_incident):
        d = _parse(admin, "start a tactical worksheet at 500 Oak Street").json()
        if d["intent"] != "orders":
            pytest.skip(f"LLM intent: {d.get('intent')}")
        o = d["orders"][0]
        assert o["type"] == "tactical_start"
        assert "500 Oak" in (o.get("address") or "") or "Oak" in (o.get("address") or "")

    def test_question(self, admin, chief_incident):
        d = _parse(admin, "who is in fire attack").json()
        assert d["intent"] in ("question", "unknown")
        if d["intent"] == "question":
            assert d.get("answer")

    def test_bogus_unit(self, admin, chief_incident):
        d = _parse(admin, "assign Engine 99 to fire attack").json()
        assert d["intent"] == "unknown"
        assert d.get("clarification")


class TestChiefNoActiveBoard:
    def test_par_without_active_incident(self, admin, admin_token):
        # Tap out ALL active incidents first
        s = requests.Session()
        s.headers.update({"Authorization": f"Bearer {admin_token}"})
        r = s.get(f"{API}/tactical/incidents", params={"status": "active"})
        for inc in r.json():
            s.post(f"{API}/tactical/incidents/{inc['id']}/tap-out", timeout=10)
        time.sleep(0.5)
        d = _parse(admin, "run a PAR").json()
        assert d["intent"] == "unknown"
        assert d.get("clarification")
        assert "command board" in d["clarification"].lower() or "worksheet" in d["clarification"].lower()

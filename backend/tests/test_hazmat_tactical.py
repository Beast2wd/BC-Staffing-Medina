"""Backend tests for the HAZMAT tactical command board (iteration 62).

Covers:
- Hazmat incident creation (template groups + non-null hazmat state)
- /hazmat/field, /hazmat/zones, /hazmat/ppe, /hazmat/tactics, /hazmat/notify
- /hazmat/entry create/exit/vitals/delete (incl. hot-zone-required, 400 validation)
- Weather / reminders routed to incident.hazmat.weather_log (not incident.brush)
- Benchmarks: 8 hazmat keys, require unit assignment, standard keys return 404
- Non-hazmat board rejects hazmat routes with 400 'Not a hazmat board'
"""
import os
import time
import pytest
import requests

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL", "https://medina-fire-staffing.preview.emergentagent.com").rstrip("/")
API = f"{BASE_URL}/api"


# ---------- fixtures ----------
@pytest.fixture(scope="session")
def token():
    r = requests.post(f"{API}/auth/login", json={"payroll_number": "100001", "password": "admin123"}, timeout=30)
    assert r.status_code == 200, f"login failed: {r.status_code} {r.text}"
    return r.json()["access_token"]


@pytest.fixture(scope="session")
def client(token):
    s = requests.Session()
    s.headers.update({"Authorization": f"Bearer {token}", "Content-Type": "application/json"})
    return s


@pytest.fixture(scope="session")
def hazmat_inc(client):
    body = {"incident_type": "Hazmat", "address": "TEST hazmat auto " + str(int(time.time())), "template": "standard", "date": "2026-01-14"}
    r = client.post(f"{API}/tactical/incidents", json=body, timeout=30)
    assert r.status_code == 200, r.text
    inc = r.json()
    yield inc
    # cleanup
    client.delete(f"{API}/tactical/incidents/{inc['id']}", timeout=15)


@pytest.fixture(scope="session")
def struct_inc(client):
    body = {"incident_type": "Structure Fire", "address": "TEST structure auto " + str(int(time.time())), "template": "standard", "date": "2026-01-14"}
    r = client.post(f"{API}/tactical/incidents", json=body, timeout=30)
    assert r.status_code == 200, r.text
    inc = r.json()
    yield inc
    client.delete(f"{API}/tactical/incidents/{inc['id']}", timeout=15)


def get_inc(client, inc_id):
    r = client.get(f"{API}/tactical/incidents/{inc_id}", timeout=15)
    assert r.status_code == 200, r.text
    return r.json()


# ---------- Hazmat incident creation ----------
class TestHazmatCreation:
    def test_groups_match_template(self, hazmat_inc):
        expected = ["Staging", "Hazmat Group / Entry", "RIT / Backup Team", "Decon", "Research & Monitoring",
                    "Site Access / Isolation", "Medical / Rehab", "Protective Actions (Evac / Shelter)",
                    "Fire Protection / Water Supply"]
        names = [g["name"] for g in hazmat_inc["groups"]]
        for n in expected:
            assert n in names, f"missing group {n}"

    def test_hazmat_state_initialized(self, hazmat_inc):
        h = hazmat_inc.get("hazmat")
        assert h is not None
        for k in ("material", "zones", "ppe", "tactics", "comms", "entries", "weather_log"):
            assert k in h
        assert "checks" in h["tactics"] and "decon_plan" in h["tactics"]
        assert "notifications" in h["comms"]

    def test_brush_state_null(self, hazmat_inc):
        assert hazmat_inc.get("brush") is None


# ---------- hazmat/field ----------
class TestHazmatField:
    def test_field_material(self, client, hazmat_inc):
        r = client.patch(f"{API}/tactical/incidents/{hazmat_inc['id']}/hazmat/field",
                         json={"section": "material", "field": "product", "text": "Chlorine"}, timeout=15)
        assert r.status_code == 200, r.text
        inc = get_inc(client, hazmat_inc["id"])
        assert inc["hazmat"]["material"]["product"] == "Chlorine"

    def test_field_zones(self, client, hazmat_inc):
        r = client.patch(f"{API}/tactical/incidents/{hazmat_inc['id']}/hazmat/field",
                         json={"section": "zones", "field": "wind", "text": "NW 10mph"}, timeout=15)
        assert r.status_code == 200, r.text

    def test_field_comms(self, client, hazmat_inc):
        r = client.patch(f"{API}/tactical/incidents/{hazmat_inc['id']}/hazmat/field",
                         json={"section": "comms", "field": "command", "text": "Ch1"}, timeout=15)
        assert r.status_code == 200

    def test_field_tactics_decon_plan(self, client, hazmat_inc):
        r = client.patch(f"{API}/tactical/incidents/{hazmat_inc['id']}/hazmat/field",
                         json={"section": "tactics", "field": "decon_plan", "text": "wet / dry"}, timeout=15)
        assert r.status_code == 200

    def test_unknown_section(self, client, hazmat_inc):
        r = client.patch(f"{API}/tactical/incidents/{hazmat_inc['id']}/hazmat/field",
                         json={"section": "bogus", "field": "product", "text": "x"}, timeout=15)
        assert r.status_code == 404

    def test_unknown_field(self, client, hazmat_inc):
        r = client.patch(f"{API}/tactical/incidents/{hazmat_inc['id']}/hazmat/field",
                         json={"section": "material", "field": "bogus", "text": "x"}, timeout=15)
        assert r.status_code == 404


# ---------- hazmat/zones ----------
class TestHazmatZones:
    def test_zone_toggle_hot(self, client, hazmat_inc):
        r = client.post(f"{API}/tactical/incidents/{hazmat_inc['id']}/hazmat/zones/hot/toggle", timeout=15)
        assert r.status_code == 200
        inc = get_inc(client, hazmat_inc["id"])
        assert inc["hazmat"]["zones"].get("hot") is not None
        assert "at" in inc["hazmat"]["zones"]["hot"]
        # timeline entry
        texts = [t.get("text", "") for t in inc.get("timeline", [])]
        assert any("ZONE" in t and "Hot zone" in t for t in texts)

    def test_zone_unknown(self, client, hazmat_inc):
        r = client.post(f"{API}/tactical/incidents/{hazmat_inc['id']}/hazmat/zones/pink/toggle", timeout=15)
        assert r.status_code == 404


# ---------- hazmat/ppe ----------
class TestHazmatPpe:
    def test_ppe_set(self, client, hazmat_inc):
        r = client.patch(f"{API}/tactical/incidents/{hazmat_inc['id']}/hazmat/ppe",
                         json={"level": "A", "team": "E1 Smith/Jones"}, timeout=15)
        assert r.status_code == 200
        inc = get_inc(client, hazmat_inc["id"])
        assert inc["hazmat"]["ppe"]["A"]["team"] == "E1 Smith/Jones"

    def test_ppe_invalid(self, client, hazmat_inc):
        r = client.patch(f"{API}/tactical/incidents/{hazmat_inc['id']}/hazmat/ppe",
                         json={"level": "E", "team": "x"}, timeout=15)
        assert r.status_code == 404


# ---------- hazmat/tactics + notify ----------
class TestHazmatTacticsNotify:
    @pytest.mark.parametrize("key", ["dike", "vapor", "remote", "absorb", "plug", "transfer", "valve", "neutral"])
    def test_tactic_toggle(self, client, hazmat_inc, key):
        r = client.post(f"{API}/tactical/incidents/{hazmat_inc['id']}/hazmat/tactics/{key}/toggle", timeout=15)
        assert r.status_code == 200, f"{key}: {r.text}"

    def test_tactic_unknown(self, client, hazmat_inc):
        r = client.post(f"{API}/tactical/incidents/{hazmat_inc['id']}/hazmat/tactics/bogus/toggle", timeout=15)
        assert r.status_code == 404

    @pytest.mark.parametrize("key", ["chemtrec", "nrc", "state", "epa", "facility", "le", "hospital", "poison"])
    def test_notify_toggle(self, client, hazmat_inc, key):
        r = client.post(f"{API}/tactical/incidents/{hazmat_inc['id']}/hazmat/notify/{key}/toggle", timeout=15)
        assert r.status_code == 200

    def test_notify_unknown(self, client, hazmat_inc):
        r = client.post(f"{API}/tactical/incidents/{hazmat_inc['id']}/hazmat/notify/bogus/toggle", timeout=15)
        assert r.status_code == 404


# ---------- hazmat/entry ----------
class TestHazmatEntry:
    def test_entry_requires_hot_zone(self, client):
        # separate incident to control hot-zone state
        r = client.post(f"{API}/tactical/incidents",
                        json={"incident_type": "Hazmat", "address": "TEST entry 1 " + str(int(time.time())), "date": "2026-01-14"}, timeout=15)
        inc_id = r.json()["id"]
        try:
            r = client.post(f"{API}/tactical/incidents/{inc_id}/hazmat/entry",
                            json={"team": "E1", "ppe": "A", "air_min": 30}, timeout=15)
            assert r.status_code == 400
            assert "hot zone" in r.json()["detail"].lower()
        finally:
            client.delete(f"{API}/tactical/incidents/{inc_id}", timeout=15)

    def test_entry_bad_ppe(self, client, hazmat_inc):
        r = client.post(f"{API}/tactical/incidents/{hazmat_inc['id']}/hazmat/entry",
                        json={"team": "E1", "ppe": "Z", "air_min": 30}, timeout=15)
        assert r.status_code == 400

    def test_entry_empty_team(self, client, hazmat_inc):
        # hazmat_inc already has hot zone from TestHazmatZones
        r = client.post(f"{API}/tactical/incidents/{hazmat_inc['id']}/hazmat/entry",
                        json={"team": "   ", "ppe": "A", "air_min": 30}, timeout=15)
        assert r.status_code == 400

    def test_entry_bad_air(self, client, hazmat_inc):
        r = client.post(f"{API}/tactical/incidents/{hazmat_inc['id']}/hazmat/entry",
                        json={"team": "E1", "ppe": "A", "air_min": 2}, timeout=15)
        assert r.status_code == 400

    def test_entry_lifecycle(self, client, hazmat_inc):
        r = client.post(f"{API}/tactical/incidents/{hazmat_inc['id']}/hazmat/entry",
                        json={"team": "E1 Smith/Jones", "ppe": "A", "air_min": 30, "task": "Plug drum"}, timeout=15)
        assert r.status_code == 200
        inc = r.json()
        e = inc["hazmat"]["entries"][-1]
        eid = e["id"]
        assert e["exited_at"] is None
        # pre-vitals toggle
        r = client.post(f"{API}/tactical/incidents/{hazmat_inc['id']}/hazmat/entry/{eid}/vitals/pre", timeout=15)
        assert r.status_code == 200
        # bad phase
        r = client.post(f"{API}/tactical/incidents/{hazmat_inc['id']}/hazmat/entry/{eid}/vitals/mid", timeout=15)
        assert r.status_code == 404
        # exit
        r = client.post(f"{API}/tactical/incidents/{hazmat_inc['id']}/hazmat/entry/{eid}/exit", timeout=15)
        assert r.status_code == 200
        # second exit -> 400
        r = client.post(f"{API}/tactical/incidents/{hazmat_inc['id']}/hazmat/entry/{eid}/exit", timeout=15)
        assert r.status_code == 400
        assert "already" in r.json()["detail"].lower()
        # delete
        r = client.delete(f"{API}/tactical/incidents/{hazmat_inc['id']}/hazmat/entry/{eid}", timeout=15)
        assert r.status_code == 200
        inc = get_inc(client, hazmat_inc["id"])
        assert all(x["id"] != eid for x in inc["hazmat"]["entries"])
        # timeline has ENTRY, EXIT, MEDICAL
        texts = " | ".join(t.get("text", "") for t in inc.get("timeline", []))
        assert "ENTRY —" in texts and "EXIT —" in texts and "MEDICAL" in texts


# ---------- weather / reminders -> hazmat.weather_log ----------
class TestHazmatWeather:
    def test_weather_manual_logs_to_hazmat(self, client, hazmat_inc):
        r = client.post(f"{API}/tactical/incidents/{hazmat_inc['id']}/brush/weather",
                        json={"wind": "NW 10", "temp": "70", "rh": "50"}, timeout=15)
        assert r.status_code == 200, r.text
        inc = get_inc(client, hazmat_inc["id"])
        assert inc.get("brush") is None, "hazmat board should not populate inc.brush"
        assert len(inc["hazmat"]["weather_log"]) >= 1

    def test_weather_reminder_toggle(self, client, hazmat_inc):
        r = client.post(f"{API}/tactical/incidents/{hazmat_inc['id']}/reminders",
                        json={"kind": "weather", "enabled": False}, timeout=15)
        assert r.status_code == 200
        inc = get_inc(client, hazmat_inc["id"])
        # should go on hazmat (not brush)
        assert inc.get("brush") is None
        assert inc["hazmat"].get("weather_reminders_off") is True

    def test_weather_auto_tolerated(self, client, hazmat_inc):
        r = client.post(f"{API}/tactical/incidents/{hazmat_inc['id']}/brush/weather/auto", json={}, timeout=30)
        # no lat/lon or weather API failure acceptable
        assert r.status_code in (200, 400, 502)


# ---------- benchmarks ----------
class TestHazmatBenchmarks:
    def test_bench_unlocked_without_unit(self, client):
        r = client.post(f"{API}/tactical/incidents",
                        json={"incident_type": "Hazmat", "address": "TEST bench " + str(int(time.time())), "date": "2026-01-14"}, timeout=15)
        inc_id = r.json()["id"]
        try:
            r = client.post(f"{API}/tactical/incidents/{inc_id}/benchmarks/isolate/toggle", timeout=15)
            assert r.status_code == 200
            assert any(b["key"] == "isolate" for b in r.json()["benchmarks"])
        finally:
            client.delete(f"{API}/tactical/incidents/{inc_id}", timeout=15)

    def test_bench_after_unit_assigned(self, client):
        r = client.post(f"{API}/tactical/incidents",
                        json={"incident_type": "Hazmat", "address": "TEST bench2 " + str(int(time.time())), "date": "2026-01-14"}, timeout=15)
        inc = r.json()
        inc_id = inc["id"]
        try:
            # add a unit
            r = client.post(f"{API}/tactical/incidents/{inc_id}/units",
                            json={"name": "E1", "crew": []}, timeout=15)
            assert r.status_code == 200, r.text
            unit = r.json()
            # get first group
            inc_full = get_inc(client, inc_id)
            # find non-staging group so unit becomes "assigned" (staging keeps status "staging")
            group_id = None
            for g in inc_full["groups"]:
                if g["name"].lower() != "staging":
                    group_id = g["id"]
                    break
            assert group_id, "no non-staging group"
            # find the unit id in units list
            unit_id = None
            for u in inc_full.get("units", []):
                if u.get("name") == "E1":
                    unit_id = u["id"]
                    break
            assert unit_id, "unit not found after create"
            r = client.post(f"{API}/tactical/incidents/{inc_id}/units/{unit_id}/assign",
                            json={"group_id": group_id}, timeout=15)
            assert r.status_code == 200, r.text
            # now all 8 hazmat benchmarks should toggle
            for key in ("isolate", "identify", "assess", "ppe", "notify", "control", "decon", "turnover"):
                r = client.post(f"{API}/tactical/incidents/{inc_id}/benchmarks/{key}/toggle", timeout=15)
                assert r.status_code == 200, f"{key}: {r.text}"
            # standard key -> 404 on hazmat board
            r = client.post(f"{API}/tactical/incidents/{inc_id}/benchmarks/360/toggle", timeout=15)
            assert r.status_code == 404
        finally:
            client.delete(f"{API}/tactical/incidents/{inc_id}", timeout=15)


# ---------- non-hazmat board rejects hazmat routes ----------
class TestNonHazmatRejects:
    def test_field_rejected(self, client, struct_inc):
        r = client.patch(f"{API}/tactical/incidents/{struct_inc['id']}/hazmat/field",
                         json={"section": "material", "field": "product", "text": "x"}, timeout=15)
        assert r.status_code == 400
        assert "hazmat" in r.json()["detail"].lower()

    def test_zone_rejected(self, client, struct_inc):
        r = client.post(f"{API}/tactical/incidents/{struct_inc['id']}/hazmat/zones/hot/toggle", timeout=15)
        assert r.status_code == 400

    def test_entry_rejected(self, client, struct_inc):
        r = client.post(f"{API}/tactical/incidents/{struct_inc['id']}/hazmat/entry",
                        json={"team": "E1", "ppe": "A", "air_min": 30}, timeout=15)
        assert r.status_code == 400

    def test_struct_board_has_null_hazmat(self, struct_inc):
        assert struct_inc.get("hazmat") is None


# ---------- closed incident ----------
class TestClosedIncident:
    def test_closed_blocks_toggles(self, client):
        r = client.post(f"{API}/tactical/incidents",
                        json={"incident_type": "Hazmat", "address": "TEST closed " + str(int(time.time())), "date": "2026-01-14"}, timeout=15)
        inc_id = r.json()["id"]
        try:
            # terminate
            r = client.post(f"{API}/tactical/incidents/{inc_id}/terminate", timeout=15)
            assert r.status_code == 200
            # zone toggle rejected
            r = client.post(f"{API}/tactical/incidents/{inc_id}/hazmat/zones/hot/toggle", timeout=15)
            assert r.status_code == 400 and "closed" in r.json()["detail"].lower()
        finally:
            # reopen then delete
            client.post(f"{API}/tactical/incidents/{inc_id}/reopen", timeout=15)
            client.delete(f"{API}/tactical/incidents/{inc_id}", timeout=15)


# ---------- cleanup stale test incident per request ----------
def test_zz_cleanup_stale(client):
    client.delete(f"{API}/tactical/incidents/f0a787ff-205e-4321-95c4-aba30a42ecdb", timeout=15)

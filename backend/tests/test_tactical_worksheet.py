"""Backend tests for Tactical Worksheet (Phase 1) — ICS command board."""
import os
import pytest
import requests

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL", "https://medina-fire-staffing.preview.emergentagent.com").rstrip("/")
API = f"{BASE_URL}/api"
DATE = "2026-10-14"


# ---------- fixtures ----------
@pytest.fixture(scope="session")
def admin_token():
    r = requests.post(f"{API}/auth/login", json={"payroll_number": "100001", "password": "admin123"}, timeout=20)
    assert r.status_code == 200, r.text
    j = r.json()
    return j.get("access_token") or j.get("token")


@pytest.fixture(scope="session")
def bc_token():
    r = requests.post(f"{API}/auth/login", json={"payroll_number": "100002", "password": "bc123"}, timeout=20)
    if r.status_code != 200:
        pytest.skip("BC login not available")
    j = r.json()
    return j.get("access_token") or j.get("token")


@pytest.fixture()
def admin(admin_token):
    s = requests.Session()
    s.headers.update({"Authorization": f"Bearer {admin_token}", "Content-Type": "application/json"})
    return s


@pytest.fixture()
def created_ids():
    ids = []
    yield ids
    # best-effort cleanup via tap-out
    try:
        r = requests.post(f"{API}/auth/login", json={"payroll_number": "100001", "password": "admin123"}, timeout=10)
        tok = r.json().get("access_token") or r.json().get("token")
        for iid in ids:
            try:
                requests.post(f"{API}/tactical/incidents/{iid}/tap-out", headers={"Authorization": f"Bearer {tok}"}, timeout=10)
            except Exception:
                pass
    except Exception:
        pass


# ---------- settings ----------
class TestSettings:
    def test_get_settings_defaults(self, admin):
        r = admin.get(f"{API}/tactical/settings")
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["par_interval_min"] == 30
        assert d["default_template"] in ("standard", "custom")
        assert "standard" in d["templates"] and "minimal" in d["templates"]
        assert d["templates"]["minimal"] == ["Staging", "Fire Attack", "Search", "RIT", "Rehab"]
        assert len(d["templates"]["standard"]) == 12

    def test_put_settings_valid(self, admin):
        r = admin.put(f"{API}/tactical/settings", json={"par_interval_min": 20})
        assert r.status_code == 200, r.text
        assert r.json()["par_interval_min"] == 20

    def test_put_settings_invalid_not_mult_10(self, admin):
        r = admin.put(f"{API}/tactical/settings", json={"par_interval_min": 25})
        assert r.status_code == 400

    def test_put_settings_too_small(self, admin):
        r = admin.put(f"{API}/tactical/settings", json={"par_interval_min": 5})
        assert r.status_code == 400

    def test_restore_settings(self, admin):
        r = admin.put(f"{API}/tactical/settings", json={"par_interval_min": 30, "default_template": "standard"})
        assert r.status_code == 200
        assert r.json()["par_interval_min"] == 30


# ---------- available units ----------
class TestAvailableUnits:
    def test_available_units(self, admin):
        r = admin.get(f"{API}/tactical/available-units", params={"date": DATE})
        assert r.status_code == 200, r.text
        units = r.json()
        assert isinstance(units, list) and len(units) > 0
        u = units[0]
        for k in ("name", "station_number", "crew", "crew_count", "crew_source", "status"):
            assert k in u, f"missing {k}"
        assert u["status"] == "available"
        assert u["crew_source"] in ("seats", "roster")
        # Engine 15 should have Aj Castillo in crew
        e15 = [x for x in units if x["name"] == "Engine 15"]
        if e15:
            names = [c["name"] for c in e15[0]["crew"]]
            assert any("Castillo" in n for n in names), f"Engine 15 crew: {names}"


# ---------- incidents ----------
class TestIncidents:
    def test_create_minimal_with_timer(self, admin, created_ids):
        r = admin.post(f"{API}/tactical/incidents", json={
            "date": DATE, "address": "Test 1 Main", "incident_type": "Structure Fire",
            "alarm_level": 2, "template": "minimal", "start_timer": True,
        })
        assert r.status_code == 200, r.text
        inc = r.json()
        created_ids.append(inc["id"])
        assert "_id" not in inc
        assert inc["number"].startswith("2026-")
        assert inc["status"] == "active"
        assert inc["started_at"] is not None
        assert len(inc["groups"]) == 5
        group_names = [g["name"] for g in inc["groups"]]
        assert group_names == ["Staging", "Fire Attack", "Search", "RIT", "Rehab"]
        assert len(inc["units"]) > 0
        tl_text = " | ".join(t["text"] for t in inc["timeline"])
        assert "Command board opened" in tl_text
        assert "Incident timer started" in tl_text

    def test_create_no_timer_then_start(self, admin, created_ids):
        r = admin.post(f"{API}/tactical/incidents", json={
            "date": DATE, "address": "Test 2 Elm", "template": "minimal", "start_timer": False,
        })
        assert r.status_code == 200
        inc = r.json()
        created_ids.append(inc["id"])
        assert inc["started_at"] is None
        iid = inc["id"]
        r2 = admin.post(f"{API}/tactical/incidents/{iid}/timer/start")
        assert r2.status_code == 200
        inc2 = r2.json()
        assert inc2["started_at"] is not None
        assert any("Incident timer started" in t["text"] for t in inc2["timeline"])
        # second start → restarted
        r3 = admin.post(f"{API}/tactical/incidents/{iid}/timer/start")
        assert r3.status_code == 200
        assert any("Incident timer restarted" in t["text"] for t in r3.json()["timeline"])

    def test_list_and_get(self, admin, created_ids):
        r = admin.post(f"{API}/tactical/incidents", json={"date": DATE, "address": "Test 3 Oak", "template": "minimal"})
        iid = r.json()["id"]
        created_ids.append(iid)
        r2 = admin.get(f"{API}/tactical/incidents", params={"status": "active"})
        assert r2.status_code == 200
        items = r2.json()
        hit = next((x for x in items if x["id"] == iid), None)
        assert hit is not None
        assert "units_on_scene" in hit and "personnel_on_scene" in hit
        r3 = admin.get(f"{API}/tactical/incidents/{iid}")
        assert r3.status_code == 200
        assert "_id" not in r3.json()

    def test_patch_strategy_alarm_ic_par(self, admin, created_ids):
        r = admin.post(f"{API}/tactical/incidents", json={"date": DATE, "address": "Test 4 Main", "template": "minimal"})
        iid = r.json()["id"]
        created_ids.append(iid)
        # strategy ok
        r1 = admin.patch(f"{API}/tactical/incidents/{iid}", json={"strategy": "offensive"})
        assert r1.status_code == 200
        assert any("Strategy: OFFENSIVE" in t["text"] for t in r1.json()["timeline"])
        # strategy bad
        r2 = admin.patch(f"{API}/tactical/incidents/{iid}", json={"strategy": "bogus"})
        assert r2.status_code == 400
        # alarm
        r3 = admin.patch(f"{API}/tactical/incidents/{iid}", json={"alarm_level": 3})
        assert r3.status_code == 200
        assert any("Alarm level 3" in t["text"] for t in r3.json()["timeline"])
        # ic
        r4 = admin.patch(f"{API}/tactical/incidents/{iid}", json={"ic_name": "BC Smith"})
        assert r4.status_code == 200
        assert any("Command transferred to BC Smith" in t["text"] for t in r4.json()["timeline"])
        # par bad
        r5 = admin.patch(f"{API}/tactical/incidents/{iid}", json={"par_interval_min": 25})
        assert r5.status_code == 400
        # par ok
        r6 = admin.patch(f"{API}/tactical/incidents/{iid}", json={"par_interval_min": 20})
        assert r6.status_code == 200
        assert r6.json()["par_interval_min"] == 20


# ---------- groups ----------
class TestGroups:
    def test_group_crud_moves_units_to_staging(self, admin, created_ids):
        r = admin.post(f"{API}/tactical/incidents", json={"date": DATE, "address": "Test G", "template": "minimal"})
        inc = r.json()
        iid = inc["id"]
        created_ids.append(iid)
        # add group
        r1 = admin.post(f"{API}/tactical/incidents/{iid}/groups", json={"name": "Exposure B"})
        assert r1.status_code == 200
        inc1 = r1.json()
        gid = next(g["id"] for g in inc1["groups"] if g["name"] == "Exposure B")
        assert any("Exposure B" in t["text"] for t in inc1["timeline"])
        # patch supervisor
        r2 = admin.patch(f"{API}/tactical/incidents/{iid}/groups/{gid}", json={"supervisor": "Capt. Lopez"})
        assert r2.status_code == 200
        assert any("Capt. Lopez" in t["text"] for t in r2.json()["timeline"])
        # Assign a unit to the group
        unit = inc["units"][0]
        uid = unit["id"]
        r3 = admin.post(f"{API}/tactical/incidents/{iid}/units/{uid}/assign", json={"group_id": gid})
        assert r3.status_code == 200
        # Delete group → unit moved to Staging
        r4 = admin.delete(f"{API}/tactical/incidents/{iid}/groups/{gid}")
        assert r4.status_code == 200
        inc4 = r4.json()
        assert all(g["id"] != gid for g in inc4["groups"])
        moved = next(u for u in inc4["units"] if u["id"] == uid)
        staging = next(g for g in inc4["groups"] if g["name"].lower() == "staging")
        assert moved["group_id"] == staging["id"]
        assert moved["status"] == "staging"


# ---------- units & assign ----------
class TestUnitsAssign:
    def test_manual_unit_and_assign_flow(self, admin, created_ids):
        r = admin.post(f"{API}/tactical/incidents", json={"date": DATE, "address": "Test U", "template": "minimal"})
        inc = r.json()
        iid = inc["id"]
        created_ids.append(iid)
        fire_attack = next(g for g in inc["groups"] if g["name"] == "Fire Attack")

        # add manual unit
        r1 = admin.post(f"{API}/tactical/incidents/{iid}/units", json={
            "name": "Engine 1", "agency": "Castroville FD", "crew_count": 3, "crew_names": ["Lopez", "Nguyen"],
        })
        assert r1.status_code == 200
        inc1 = r1.json()
        manual = next(u for u in inc1["units"] if u["name"] == "Engine 1" and u["agency"] == "Castroville FD")
        assert manual["crew_count"] == 3  # max(3, 2)
        assert manual["status"] == "staging"
        assert any("Unit added to Staging" in t["text"] for t in inc1["timeline"])
        uid = manual["id"]

        # assign to Fire Attack
        r2 = admin.post(f"{API}/tactical/incidents/{iid}/units/{uid}/assign", json={"group_id": fire_attack["id"]})
        assert r2.status_code == 200
        inc2 = r2.json()
        u2 = next(u for u in inc2["units"] if u["id"] == uid)
        assert u2["status"] == "assigned"
        assert u2["assigned_at"]
        assert any("Fire Attack" in t["text"] and "Engine 1" in t["text"] for t in inc2["timeline"])

        # assign None → available
        r3 = admin.post(f"{API}/tactical/incidents/{iid}/units/{uid}/assign", json={"group_id": None})
        assert r3.status_code == 200
        assert next(u for u in r3.json()["units"] if u["id"] == uid)["status"] == "available"

        # assign released
        r4 = admin.post(f"{API}/tactical/incidents/{iid}/units/{uid}/assign", json={"group_id": "released"})
        assert r4.status_code == 200
        assert next(u for u in r4.json()["units"] if u["id"] == uid)["status"] == "released"

        # unknown group
        r5 = admin.post(f"{API}/tactical/incidents/{iid}/units/{uid}/assign", json={"group_id": "nope-xxx"})
        assert r5.status_code == 404

        # unknown unit
        r6 = admin.post(f"{API}/tactical/incidents/{iid}/units/nope-xxx/assign", json={"group_id": fire_attack["id"]})
        assert r6.status_code == 404


# ---------- notes, tap-out, reopen ----------
class TestLifecycle:
    def test_notes_and_tapout_reopen(self, admin, created_ids):
        r = admin.post(f"{API}/tactical/incidents", json={"date": DATE, "address": "Test L", "template": "minimal", "start_timer": True})
        inc = r.json()
        iid = inc["id"]
        created_ids.append(iid)

        r1 = admin.post(f"{API}/tactical/incidents/{iid}/notes", json={"text": "Water on fire"})
        assert r1.status_code == 200
        assert any("Water on fire" in t["text"] for t in r1.json()["timeline"])

        r2 = admin.post(f"{API}/tactical/incidents/{iid}/notes", json={"text": "   "})
        assert r2.status_code == 400

        # tap out
        r3 = admin.post(f"{API}/tactical/incidents/{iid}/tap-out")
        assert r3.status_code == 200
        inc3 = r3.json()
        assert inc3["status"] == "closed"
        assert inc3["ended_at"]
        assert any("TAPPED OUT" in t["text"] for t in inc3["timeline"])

        # assign fails when closed
        uid = inc["units"][0]["id"]
        r4 = admin.post(f"{API}/tactical/incidents/{iid}/units/{uid}/assign", json={"group_id": None})
        assert r4.status_code == 400

        # reopen
        r5 = admin.post(f"{API}/tactical/incidents/{iid}/reopen")
        assert r5.status_code == 200
        assert r5.json()["status"] == "active"


# ---------- RBAC ----------
class TestRBAC:
    def test_bc_can_access(self, bc_token):
        r = requests.get(f"{API}/tactical/settings", headers={"Authorization": f"Bearer {bc_token}"}, timeout=10)
        assert r.status_code == 200

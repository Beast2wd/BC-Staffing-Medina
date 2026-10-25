"""Tactical Worksheet Phase 3 — command-unit, division officer picker, PAR with command unit."""
import os
import pytest
import requests
from datetime import date

BASE = os.environ.get('REACT_APP_BACKEND_URL').rstrip('/')
API = f"{BASE}/api"


# ---------- fixtures ----------
@pytest.fixture(scope="module")
def token():
    r = requests.post(f"{API}/auth/login", json={"payroll_number": "100001", "password": "admin123"})
    assert r.status_code == 200, r.text
    return r.json()["access_token"]


@pytest.fixture(scope="module")
def h(token):
    return {"Authorization": f"Bearer {token}", "Content-Type": "application/json"}


@pytest.fixture()
def incident(h):
    today = date.today().isoformat()
    r = requests.post(f"{API}/tactical/incidents", json={
        "date": today, "address": "QA TEST BOARD phase3", "incident_type": "Structure Fire",
        "alarm_level": 1, "template": "standard", "start_timer": True
    }, headers=h)
    assert r.status_code == 200, r.text
    inc = r.json()
    yield inc
    # cleanup: tap-out then delete via mongo-side done at session end


@pytest.fixture(scope="module", autouse=True)
def cleanup_at_end(h):
    yield
    # Delete every QA TEST BOARD incident
    import asyncio
    from motor.motor_asyncio import AsyncIOMotorClient
    mongo_url = os.environ.get("MONGO_URL")
    db_name = os.environ.get("DB_NAME")

    async def _clean():
        client = AsyncIOMotorClient(mongo_url)
        db = client[db_name]
        res = await db.tactical_incidents.delete_many({"address": {"$regex": "QA TEST BOARD"}})
        print(f"[cleanup] deleted {res.deleted_count} QA TEST BOARD incidents")
        client.close()

    asyncio.get_event_loop().run_until_complete(_clean())


# ---------- helpers ----------
def _group(inc, name):
    return next(g for g in inc["groups"] if g["name"] == name)


def _unit_available(inc, prefer=None):
    avail = [u for u in inc["units"] if u.get("status") == "available"]
    if prefer:
        picked = next((u for u in avail if prefer in u["name"]), None)
        if picked:
            return picked
    return avail[0]


def _chief_unit(inc):
    return next((u for u in inc["units"] if "Battalion" in u["name"] or "Chief" in u["name"]), None)


# ---------- command unit ----------
class TestCommandUnit:
    def test_assume_command_from_available(self, h, incident):
        inc_id = incident["id"]
        u = _unit_available(incident, "Engine 11")
        r = requests.post(f"{API}/tactical/incidents/{inc_id}/command", json={"unit_id": u["id"]}, headers=h)
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["command_unit"]["unit_id"] == u["id"]
        cu = next(x for x in d["units"] if x["id"] == u["id"])
        assert cu["status"] == "command"
        assert cu["group_id"] is None

    def test_drag_command_to_group_releases_command(self, h, incident):
        inc_id = incident["id"]
        u = _unit_available(incident, "Engine 14")
        requests.post(f"{API}/tactical/incidents/{inc_id}/command", json={"unit_id": u["id"]}, headers=h)
        fa = _group(incident, "Fire Attack")
        r = requests.post(f"{API}/tactical/incidents/{inc_id}/units/{u['id']}/assign", json={"group_id": fa["id"]}, headers=h)
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["command_unit"] is None
        cu = next(x for x in d["units"] if x["id"] == u["id"])
        assert cu["group_id"] == fa["id"]
        assert cu["status"] == "assigned"
        tl_last = d["timeline"][-1]["text"]
        assert "released command" in tl_last

    def test_clear_command_releases_unit(self, h, incident):
        inc_id = incident["id"]
        u = _unit_available(incident, "Engine 15")
        requests.post(f"{API}/tactical/incidents/{inc_id}/command", json={"unit_id": u["id"]}, headers=h)
        r = requests.post(f"{API}/tactical/incidents/{inc_id}/command", json={"unit_id": None}, headers=h)
        assert r.status_code == 200
        d = r.json()
        assert d["command_unit"] is None
        cu = next(x for x in d["units"] if x["id"] == u["id"])
        assert cu["status"] == "available"


# ---------- division officer picker ----------
class TestOfficerPicker:
    def test_reject_non_chief_available_unit(self, h, incident):
        inc_id = incident["id"]
        divA = _group(incident, "Division A")
        avail = [u for u in incident["units"] if u.get("status") == "available" and not ("Battalion" in u["name"] or "Chief" in u["name"])]
        u = avail[0]
        r = requests.patch(f"{API}/tactical/incidents/{inc_id}/groups/{divA['id']}",
                           json={"supervisor_unit_id": u["id"]}, headers=h)
        assert r.status_code == 400
        assert "Division A" in r.json()["detail"]

    def test_assign_unit_to_divA_then_make_officer(self, h, incident):
        inc_id = incident["id"]
        divA = _group(incident, "Division A")
        u = _unit_available(incident, "Engine 20")
        # assign to divA
        r = requests.post(f"{API}/tactical/incidents/{inc_id}/units/{u['id']}/assign",
                          json={"group_id": divA["id"]}, headers=h)
        assert r.status_code == 200
        # now patch supervisor
        r = requests.patch(f"{API}/tactical/incidents/{inc_id}/groups/{divA['id']}",
                           json={"supervisor_unit_id": u["id"]}, headers=h)
        assert r.status_code == 200, r.text
        d = r.json()
        g = next(x for x in d["groups"] if x["id"] == divA["id"])
        assert g["supervisor_unit_id"] == u["id"]
        assert g["supervisor"] == u["name"]

    def test_chief_from_available_moves_into_division(self, h, incident):
        inc_id = incident["id"]
        divB = _group(incident, "Division B")
        chief = _chief_unit(incident)
        assert chief, "need a chief unit in roster"
        assert chief.get("status") == "available"
        r = requests.patch(f"{API}/tactical/incidents/{inc_id}/groups/{divB['id']}",
                           json={"supervisor_unit_id": chief["id"]}, headers=h)
        assert r.status_code == 200, r.text
        d = r.json()
        g = next(x for x in d["groups"] if x["id"] == divB["id"])
        assert g["supervisor_unit_id"] == chief["id"]
        cu = next(x for x in d["units"] if x["id"] == chief["id"])
        assert cu["group_id"] == divB["id"]
        assert cu["status"] == "assigned"

    def test_clear_supervisor(self, h, incident):
        inc_id = incident["id"]
        divA = _group(incident, "Division A")
        u = _unit_available(incident, "Engine 60")
        requests.post(f"{API}/tactical/incidents/{inc_id}/units/{u['id']}/assign",
                      json={"group_id": divA["id"]}, headers=h)
        requests.patch(f"{API}/tactical/incidents/{inc_id}/groups/{divA['id']}",
                       json={"supervisor_unit_id": u["id"]}, headers=h)
        r = requests.patch(f"{API}/tactical/incidents/{inc_id}/groups/{divA['id']}",
                           json={"clear_supervisor": True}, headers=h)
        assert r.status_code == 200
        g = next(x for x in r.json()["groups"] if x["id"] == divA["id"])
        assert g["supervisor_unit_id"] is None
        assert g["supervisor"] is None


# ---------- officer-leaves-group-clears-officer ----------
class TestOfficerClears:
    def test_officer_assumes_command_leaves_division_clears_officer(self, h, incident):
        inc_id = incident["id"]
        divC = _group(incident, "Division C")
        chief = _chief_unit(incident)
        # make chief officer of divC
        r = requests.patch(f"{API}/tactical/incidents/{inc_id}/groups/{divC['id']}",
                           json={"supervisor_unit_id": chief["id"]}, headers=h)
        assert r.status_code == 200
        # chief assumes command
        r = requests.post(f"{API}/tactical/incidents/{inc_id}/command",
                          json={"unit_id": chief["id"]}, headers=h)
        assert r.status_code == 200
        d = r.json()
        g = next(x for x in d["groups"] if x["id"] == divC["id"])
        assert g["supervisor_unit_id"] is None
        cu = next(x for x in d["units"] if x["id"] == chief["id"])
        assert cu["status"] == "command"
        assert cu["group_id"] is None

    def test_officer_moves_to_another_group_clears_officer(self, h, incident):
        inc_id = incident["id"]
        divA = _group(incident, "Division A")
        divD = _group(incident, "Division D")
        u = _unit_available(incident, "Medic 40")
        requests.post(f"{API}/tactical/incidents/{inc_id}/units/{u['id']}/assign",
                      json={"group_id": divA["id"]}, headers=h)
        requests.patch(f"{API}/tactical/incidents/{inc_id}/groups/{divA['id']}",
                       json={"supervisor_unit_id": u["id"]}, headers=h)
        # move to divD
        r = requests.post(f"{API}/tactical/incidents/{inc_id}/units/{u['id']}/assign",
                          json={"group_id": divD["id"]}, headers=h)
        assert r.status_code == 200
        d = r.json()
        g = next(x for x in d["groups"] if x["id"] == divA["id"])
        assert g["supervisor_unit_id"] is None


# ---------- PAR runner with command unit ----------
class TestParWithCommand:
    def test_par_includes_command_unit(self, h, incident):
        inc_id = incident["id"]
        chief = _chief_unit(incident)
        # chief assumes command
        requests.post(f"{API}/tactical/incidents/{inc_id}/command",
                      json={"unit_id": chief["id"]}, headers=h)
        r = requests.post(f"{API}/tactical/incidents/{inc_id}/par/start", json={}, headers=h)
        assert r.status_code == 200
        d = r.json()
        run = d["par_runs"][-1]
        cmd_entry = next((x for x in run["units"] if x["unit_id"] == chief["id"]), None)
        assert cmd_entry is not None
        assert cmd_entry["group"] == "Command"

    def test_tap_out_keeps_board_live_terminate_releases_command(self, h, incident):
        inc_id = incident["id"]
        chief = _chief_unit(incident)
        requests.post(f"{API}/tactical/incidents/{inc_id}/command",
                      json={"unit_id": chief["id"]}, headers=h)
        r = requests.post(f"{API}/tactical/incidents/{inc_id}/tap-out", json={}, headers=h)
        assert r.status_code == 200
        d = r.json()
        assert d["tapped_out_at"] and d["status"] == "active" and d["command_unit"]  # tap out = fire stopped, board stays live
        d = requests.post(f"{API}/tactical/incidents/{inc_id}/terminate", json={}, headers=h).json()
        assert d["command_unit"] is None
        cu = next(x for x in d["units"] if x["id"] == chief["id"])
        assert cu["status"] == "released"


# ---------- regression: incident list summary ----------
class TestIncidentListSummary:
    def test_units_on_scene_counts_command_unit(self, h, incident):
        inc_id = incident["id"]
        u = _unit_available(incident, "Engine 11")
        requests.post(f"{API}/tactical/incidents/{inc_id}/command",
                      json={"unit_id": u["id"]}, headers=h)
        r = requests.get(f"{API}/tactical/incidents?status=active", headers=h)
        assert r.status_code == 200
        this = next(x for x in r.json() if x["id"] == inc_id)
        assert this["units_on_scene"] >= 1


# ---------- benchmarks are unlocked: any benchmark can be stamped without a company assigned ----------
class TestBenchmarkUnlocked:
    def test_supply_benchmark_stamps_without_water_supply_company(self, h, incident):
        inc_id = incident["id"]
        r = requests.post(f"{API}/tactical/incidents/{inc_id}/benchmarks/supply/toggle",
                          json={}, headers=h)
        assert r.status_code == 200
        assert any(b["key"] == "supply" for b in r.json()["benchmarks"])

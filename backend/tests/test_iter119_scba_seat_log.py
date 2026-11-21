"""Iter119: per-seat SCBA logging — checks record item_ids, /rig exposes saved_items per cadence, admin scba_all_pass setting."""
import os

import pytest
import requests

API = (os.environ.get("REACT_APP_BACKEND_URL") or open("/app/frontend/.env").read().split("REACT_APP_BACKEND_URL=")[1].splitlines()[0].strip()).rstrip("/")


def login(payroll, pw):
    r = requests.post(f"{API}/api/auth/login", json={"payroll_number": payroll, "password": pw})
    r.raise_for_status()
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


@pytest.fixture(scope="module")
def ctx():
    a = login("100001", "admin123")
    rig = requests.get(f"{API}/api/truck-checks/cylinders", headers=a).json()["rigs"][0]
    q = {"station_id": rig["station_id"], "apparatus_name": rig["apparatus_name"]}
    seats = requests.get(f"{API}/api/truck-checks/rig-scba", params=q, headers=a).json()
    seat = next(s for s in seats["seats"] if not s["pack"] and not s["cylinder"])
    p = requests.post(f"{API}/api/truck-checks/packs", json={"serial": "TEST119-PK"}, headers=a).json()
    c = requests.post(f"{API}/api/truck-checks/cylinders", json={"serial": "TEST119-CYL", "hydro_due": "2029-01-01"}, headers=a).json()
    requests.post(f"{API}/api/truck-checks/rig-scba/assign", json={**q, "seat_id": seat["id"], "pack_id": p["id"]}, headers=a)
    requests.post(f"{API}/api/truck-checks/rig-scba/assign", json={**q, "seat_id": seat["id"], "cylinder_id": c["id"]}, headers=a)
    cfg0 = requests.get(f"{API}/api/truck-checks/overview", headers=a).json()["config"]
    state = {"a": a, "q": q, "p": p, "c": c, "seat": seat, "checks": [], "cfg0": cfg0}
    yield state
    for cid in state["checks"]:
        requests.delete(f"{API}/api/truck-checks/rig/checks/{cid}", params=q, headers=a)
    requests.post(f"{API}/api/truck-checks/rig-scba/assign", json={**q, "seat_id": seat["id"], "clear_pack": True}, headers=a)
    requests.post(f"{API}/api/truck-checks/rig-scba/assign", json={**q, "seat_id": seat["id"], "clear_cylinder": True}, headers=a)
    requests.delete(f"{API}/api/truck-checks/packs/{p['id']}", headers=a)
    requests.delete(f"{API}/api/truck-checks/cylinders/{c['id']}", headers=a)
    requests.put(f"{API}/api/truck-checks/config", json={"scba_all_pass": bool(cfg0.get("scba_all_pass"))}, headers=a)


def _seat_items(ctx):
    rig = requests.get(f"{API}/api/truck-checks/rig", params=ctx["q"], headers=ctx["a"]).json()
    items = [i for c in rig["compartments"] for i in c["items"]]
    pack = next(i for i in items if i.get("pack_id") == ctx["p"]["id"])
    cyl = next(i for i in items if i.get("cylinder_id") == ctx["c"]["id"])
    return rig, pack, cyl


def test_log_one_seat_marks_only_its_items(ctx):
    a, q = ctx["a"], ctx["q"]
    rig, pack, cyl = _seat_items(ctx)
    assert "saved_items" in rig and set(rig["saved_items"]) == {"shift", "weekly", "monthly"}
    assert pack["id"] not in rig["saved_items"]["shift"] and cyl["id"] not in rig["saved_items"]["shift"]
    # one member logs just the pack (other crew may still be on the cylinder / other seats)
    r = requests.post(f"{API}/api/truck-checks/rig/checks", params=q, json={"date": rig["date"], "cadence": "shift", "readings": {}, "results": {pack["id"]: {"status": "pass"}}}, headers=a)
    assert r.status_code == 200, r.text
    ctx["checks"].append(r.json()["id"])
    assert r.json()["item_ids"] == [pack["id"]]
    rig2 = requests.get(f"{API}/api/truck-checks/rig", params=q, headers=a).json()
    saved = rig2["saved_items"]["shift"]
    assert pack["id"] in saved and saved[pack["id"]]["by"] and saved[pack["id"]]["check_id"] == r.json()["id"]
    assert cyl["id"] not in saved
    assert pack["id"] not in rig2["saved_items"]["weekly"]
    # then the cylinder gets logged separately → both now show as logged this shift
    r2 = requests.post(f"{API}/api/truck-checks/rig/checks", params=q, json={"date": rig["date"], "cadence": "shift", "readings": {}, "results": {cyl["id"]: {"status": "pass"}}}, headers=a)
    assert r2.status_code == 200, r2.text
    ctx["checks"].append(r2.json()["id"])
    saved3 = requests.get(f"{API}/api/truck-checks/rig", params=q, headers=a).json()["saved_items"]["shift"]
    assert pack["id"] in saved3 and cyl["id"] in saved3 and saved3[cyl["id"]]["check_id"] == r2.json()["id"]


def test_scba_all_pass_setting(ctx):
    a = ctx["a"]
    assert ctx["cfg0"].get("scba_all_pass") in (True, False)
    r = requests.put(f"{API}/api/truck-checks/config", json={"scba_all_pass": True}, headers=a)
    assert r.status_code == 200 and r.json()["scba_all_pass"] is True
    assert requests.get(f"{API}/api/truck-checks/rig", params=ctx["q"], headers=a).json()["config"]["scba_all_pass"] is True
    r = requests.put(f"{API}/api/truck-checks/config", json={"scba_all_pass": False}, headers=a)
    assert r.status_code == 200 and r.json()["scba_all_pass"] is False


def test_seat_template_link(ctx):
    a, q = ctx["a"], ctx["q"]
    d = requests.get(f"{API}/api/truck-checks/rig-scba", params=q, headers=a).json()
    assert "template_options" in d and all("template_item_id" in s for s in d["seats"])
    opts = d["template_options"]
    if not opts:
        pytest.skip("rig has no template SCBA rows")
    seats = [{"id": s["id"], "name": s["name"], "item_id": s.get("item_id")} for s in d["seats"]]
    try:
        # link the first template row to the LAST seat explicitly, first seat → none
        new = [dict(s) for s in seats]
        new[0]["item_id"] = "none"
        new[-1]["item_id"] = opts[0]["id"]
        r = requests.put(f"{API}/api/truck-checks/rig-scba", json={**q, "seats": new}, headers=a)
        assert r.status_code == 200, r.text
        d2 = requests.get(f"{API}/api/truck-checks/rig-scba", params=q, headers=a).json()
        assert d2["seats"][0]["template_item_id"] is None
        assert d2["seats"][-1]["template_item_id"] == opts[0]["id"]
        # same row on two seats is rejected
        dup = [dict(s) for s in seats]
        dup[0]["item_id"] = opts[0]["id"]
        dup[-1]["item_id"] = opts[0]["id"]
        assert requests.put(f"{API}/api/truck-checks/rig-scba", json={**q, "seats": dup}, headers=a).status_code == 400
    finally:
        requests.put(f"{API}/api/truck-checks/rig-scba", json={**q, "seats": seats}, headers=a)

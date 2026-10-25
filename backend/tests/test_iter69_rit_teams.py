# Iter69: multiple numbered RIT teams on a Mayday — deploy/out/clear endpoints + Chief voice parse with teams
import os
import pytest
import requests

API = open("/app/frontend/.env").read().split("REACT_APP_BACKEND_URL=")[1].splitlines()[0].strip().rstrip("/")
DATE = "2026-06-10"


def login(p, pw):
    r = requests.post(f"{API}/api/auth/login", json={"payroll_number": p, "password": pw}, timeout=30)
    assert r.status_code == 200, r.text
    j = r.json()
    return {"Authorization": f"Bearer {j.get('access_token') or j.get('token')}"}


@pytest.fixture(scope="module")
def A():
    return login("100001", "admin123")


@pytest.fixture(scope="module")
def inc(A):
    requests.put(f"{API}/api/tactical/settings", json={"rit_clock_enabled": True, "rit_clock_min": 15, "rit_callouts_enabled": True}, headers=A)
    i = requests.post(f"{API}/api/tactical/incidents", json={"date": DATE, "address": "TEST_ RIT teams iter69", "template": "standard"}, headers=A).json()
    yield i
    requests.post(f"{API}/api/tactical/incidents/{i['id']}/terminate", headers=A)
    requests.delete(f"{API}/api/tactical/incidents/{i['id']}", headers=A)
    requests.put(f"{API}/api/tactical/settings", json={"rit_clock_enabled": True, "rit_clock_min": 15, "rit_callouts_enabled": True, "par_interval_min": 30}, headers=A)


def post(A, iid, path, body=None, raw=False):
    u = f"{API}/api/tactical/incidents/{iid}/{path}"
    return requests.post(u, headers=A, timeout=30) if raw else requests.post(u, json=body if body is not None else {}, headers=A, timeout=30)


def tl(r):
    return [e.get("text", "") for e in r.json().get("timeline", [])]


def parse(A, iid, text):
    r = requests.post(f"{API}/api/voice-command/parse", data={"date": DATE, "transcript": text, "page": "tactical", "incident_id": iid}, headers=A, timeout=90)
    assert r.status_code == 200, r.text
    return r.json()


def test_rit_teams_flow(A, inc):
    iid = inc["id"]
    # deploy before mayday → 400
    r = post(A, iid, "mayday/rit/deploy")
    assert r.status_code == 400
    r = post(A, iid, "mayday", {"member": "FF Lopez"})
    assert r.status_code == 200, r.text
    # out when none inside → 400
    r = post(A, iid, "mayday/rit/out", raw=True)
    assert r.status_code == 400 and "No RIT team" in r.text
    r = post(A, iid, "mayday/rit/deploy")
    assert r.status_code == 200, r.text
    teams = r.json()["mayday"]["rit_teams"]
    assert [t["n"] for t in teams] == [1] and teams[0]["air_min"] == 15 and teams[0]["out_at"] is None
    assert any(t.startswith("RIT 1 DEPLOYED — 15-minute air clock started") for t in tl(r))
    # raw (no body) deploy → RIT 2
    r = post(A, iid, "mayday/rit/deploy", raw=True)
    assert r.status_code == 200, r.text
    assert [t["n"] for t in r.json()["mayday"]["rit_teams"]] == [1, 2]
    assert any(t.startswith("RIT 2 DEPLOYED") for t in tl(r))
    r = post(A, iid, "mayday/rit/deploy", {"team": 1})
    assert r.status_code == 400 and "RIT 1 is already inside" in r.text
    r = post(A, iid, "mayday/rit/deploy", {"team": 21})
    assert r.status_code == 400
    r = post(A, iid, "mayday/rit/deploy", {"air_min": 70})
    assert r.status_code == 400
    r = post(A, iid, "mayday/rit/out", raw=True)
    assert r.status_code == 400 and "Which team? RIT 1 and RIT 2 are inside" in r.text
    r = post(A, iid, "mayday/rit/out", {})
    assert r.status_code == 400 and "Which team?" in r.text
    r = post(A, iid, "mayday/rit/out", {"team": 1})
    assert r.status_code == 200, r.text
    t = {x["n"]: x for x in r.json()["mayday"]["rit_teams"]}
    assert t[1]["out_at"] and t[2]["out_at"] is None
    assert any(x.startswith("RIT 1 OUT — ") and "min in" in x for x in tl(r))
    r = post(A, iid, "mayday/rit/out", {"team": 1})
    assert r.status_code == 400 and "not inside" in r.text
    r = post(A, iid, "mayday/rit/deploy", {"air_min": 20})
    assert r.status_code == 200
    t3 = [x for x in r.json()["mayday"]["rit_teams"] if x["n"] == 3][0]
    assert t3["air_min"] == 20
    assert any(x.startswith("RIT 3 DEPLOYED — 20-minute") for x in tl(r))
    # redeploy RIT 1 by number after it exited → allowed
    r = post(A, iid, "mayday/rit/deploy", {"team": 1})
    assert r.status_code == 200, r.text
    r = post(A, iid, "mayday/rit/out", {"team": 1})
    assert r.status_code == 200
    # voice checks with RIT 2 + RIT 3 inside
    j = parse(A, iid, "RIT 2 deployed")
    assert j.get("intent") == "unknown" and "already inside" in (j.get("clarification") or ""), j
    j = parse(A, iid, "RIT out")
    assert j.get("intent") == "unknown" and "which team" in (j.get("clarification") or "").lower(), j
    j = parse(A, iid, "Chief, status")
    ans = (j.get("answer") or "")
    print("STATUS:", ans)
    assert "RIT 2" in ans or "RIT 3" in ans or "ritt" in ans.lower(), j
    # clear with RIT 2 + 3 inside
    r = post(A, iid, "mayday/clear", {"resolution": "FF Lopez out"})
    assert r.status_code == 200
    j = r.json()
    assert j.get("mayday") is None
    last = [x for x in tl(r) if x.startswith("MAYDAY CLEARED")][-1]
    assert last == "MAYDAY CLEARED — FF Lopez out — RIT 2, RIT 3 out", last
    h = j["mayday_history"][-1]
    assert all(x["out_at"] for x in h["rit_teams"]) and len(h["rit_teams"]) == 4


def test_voice_backup_and_named_out(A, inc):
    iid = inc["id"]
    assert post(A, iid, "mayday", {"member": "FF Lopez"}).status_code == 200
    assert post(A, iid, "mayday/rit/deploy").status_code == 200
    j = parse(A, iid, "backup RIT deployed")
    orders = j.get("orders") or ([j] if j.get("intent") else [])
    print("BACKUP:", j)
    rit = [o for o in (j.get("orders") or []) if o.get("type") == "tactical_rit_deploy"]
    assert len(rit) == 1 and rit[0]["team"] == 2, j
    assert post(A, iid, "mayday/rit/deploy").status_code == 200
    j = parse(A, iid, "RIT 1 is out")
    print("OUT1:", j)
    rit = [o for o in (j.get("orders") or []) if o.get("type") == "tactical_rit_out"]
    assert len(rit) == 1 and rit[0]["team"] == 1, j
    j = parse(A, iid, "Chief, status")
    ans = j.get("answer") or ""
    print("STATUS2:", ans)
    assert ("RIT 1" in ans or "ritt 1" in ans.lower() or "ritt one" in ans.lower()) and ("RIT 2" in ans or "ritt 2" in ans.lower() or "two" in ans.lower()), ans
    post(A, iid, "mayday/clear", {"resolution": ""})

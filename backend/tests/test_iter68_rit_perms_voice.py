# Iter68: RIT deploy/out permissions, settings validation, pronunciations RBAC, /speak for any rank, Chief voice parse RIT intents
import os
import sys
import uuid
import pytest
import requests
from pymongo import MongoClient
from dotenv import load_dotenv

sys.path.insert(0, "/app/backend")
load_dotenv("/app/backend/.env")
API = open("/app/frontend/.env").read().split("REACT_APP_BACKEND_URL=")[1].splitlines()[0].strip().rstrip("/")
DATE = "2026-06-10"


def login(p, pw):
    r = requests.post(f"{API}/api/auth/login", json={"payroll_number": p, "password": pw}, timeout=30)
    if r.status_code != 200:
        return None
    j = r.json()
    return {"Authorization": f"Bearer {j.get('access_token') or j.get('token')}"}


@pytest.fixture(scope="module")
def H():
    from auth import hash_password
    db = MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]
    made = []
    for role, pn in (("captain", "TESTCAP68"), ("lieutenant", "TESTLT68")):
        db.users.delete_many({"payroll_number": pn})
        db.users.insert_one({"id": str(uuid.uuid4()), "payroll_number": pn, "email": "", "phone_number": "", "password_hash": hash_password("test123"),
                             "name": f"TEST {role}", "rank": role.title(), "role": role, "is_active": True, "must_change_password": False, "tenant_id": "tenant-medina-county"})
        made.append(pn)
    h = {"admin": login("100001", "admin123"), "bc": login("100002", "bc123"), "ff": login("1234", "firefighter123"),
         "cap": login("TESTCAP68", "test123"), "lt": login("TESTLT68", "test123")}
    yield h
    db.users.delete_many({"payroll_number": {"$in": made}})


@pytest.fixture(scope="module")
def board(H):
    a = H["admin"]
    requests.put(f"{API}/api/tactical/settings", json={"rit_clock_enabled": True, "rit_clock_min": 15, "rit_callouts_enabled": True}, headers=a)
    inc = requests.post(f"{API}/api/tactical/incidents", json={"date": DATE, "address": "TEST_ RIT iter68", "template": "standard"}, headers=a).json()
    yield inc
    requests.post(f"{API}/api/tactical/incidents/{inc['id']}/terminate", headers=a)
    requests.delete(f"{API}/api/tactical/incidents/{inc['id']}", headers=a)
    requests.put(f"{API}/api/tactical/settings", json={"rit_clock_enabled": True, "rit_clock_min": 15, "rit_callouts_enabled": True, "par_interval_min": 30}, headers=a)
    requests.put(f"{API}/api/voice-command/pronunciations", json={"items": []}, headers=a)


def parse(h, iid, text):
    r = requests.post(f"{API}/api/voice-command/parse", data={"date": DATE, "transcript": text, "page": "tactical", "incident_id": iid}, headers=h, timeout=90)
    assert r.status_code == 200, r.text
    return r.json()


def test_logins(H):
    for k, v in H.items():
        assert v, f"login failed for {k}"


# Settings defaults / validation
def test_settings_validation(H):
    a = H["admin"]
    g = requests.get(f"{API}/api/tactical/settings", headers=a).json()
    for k in ("rit_clock_enabled", "rit_clock_min", "rit_callouts_enabled"):
        assert k in g
    assert requests.put(f"{API}/api/tactical/settings", json={"rit_clock_min": 61}, headers=a).status_code == 400
    assert requests.put(f"{API}/api/tactical/settings", json={"rit_clock_min": 4}, headers=a).status_code == 400
    for v in (5, 60):
        r = requests.put(f"{API}/api/tactical/settings", json={"rit_clock_min": v}, headers=a)
        assert r.status_code == 200 and r.json()["rit_clock_min"] == v
    r = requests.put(f"{API}/api/tactical/settings", json={"rit_callouts_enabled": False}, headers=a)
    assert r.json()["rit_callouts_enabled"] is False
    assert requests.get(f"{API}/api/tactical/settings", headers=a).json()["rit_callouts_enabled"] is False
    r = requests.put(f"{API}/api/tactical/settings", json={"rit_clock_min": 15, "rit_callouts_enabled": True}, headers=a)
    assert r.json()["rit_clock_min"] == 15 and r.json()["rit_callouts_enabled"] is True
    assert requests.put(f"{API}/api/tactical/settings", json={"rit_clock_min": 20}, headers=H["cap"]).status_code == 403


# Pronunciations RBAC
def test_pronunciations_rbac(H):
    for k in ("ff", "cap", "lt"):
        g = requests.get(f"{API}/api/voice-command/pronunciations", headers=H[k])
        assert g.status_code == 200 and g.json()["can_edit"] is False
        assert requests.put(f"{API}/api/voice-command/pronunciations", json={"items": []}, headers=H[k]).status_code == 403
    assert requests.get(f"{API}/api/voice-command/pronunciations", headers=H["bc"]).json()["can_edit"] is True
    r = requests.put(f"{API}/api/voice-command/pronunciations", json={"items": [{"word": "TEST_Bexar", "say": "Bear"}]}, headers=H["bc"])
    assert r.status_code == 200
    assert requests.put(f"{API}/api/voice-command/pronunciations", json={"items": [{"word": " ", "say": "x"}]}, headers=H["admin"]).status_code == 400
    requests.put(f"{API}/api/voice-command/pronunciations", json={"items": []}, headers=H["admin"]).raise_for_status()


# /speak for admin + firefighter
@pytest.mark.parametrize("who", ["admin", "ff"])
def test_speak(H, who):
    r = requests.post(f"{API}/api/voice-command/speak", json={"text": "RIT 5 minutes in. PAR check.", "volume": "loud", "lead_in_ms": 400}, headers=H[who], timeout=60)
    assert r.status_code == 200, r.text
    assert "audio/wav" in r.headers.get("content-type", "")
    assert r.content[:4] == b"RIFF"


# RIT permissions + voice intents
def test_rit_voice_and_perms(H, board):
    a, iid = H["admin"], board["id"]
    base = f"{API}/api/tactical/incidents/{iid}"
    p = parse(a, iid, "Chief, RIT deployed")
    assert p.get("intent") == "unknown", p
    assert "mayday" in (p.get("clarification") or "").lower(), p
    assert requests.post(f"{base}/mayday", json={"unit_id": None, "member": "FF Lopez"}, headers=a).status_code == 200
    assert requests.post(f"{base}/mayday/rit/deploy", json={}, headers=H["ff"]).status_code == 403
    p = parse(a, iid, "Chief, RIT deployed")
    assert p.get("intent") == "orders", p
    types = [o["type"] for o in p.get("orders", [])]
    assert types == ["tactical_rit_deploy"], p
    # captain can deploy
    d = requests.post(f"{base}/mayday/rit/deploy", json={}, headers=H["cap"])
    assert d.status_code == 200, d.text
    assert d.json()["mayday"]["rit_teams"][0]["air_min"] == 15
    again = requests.post(f"{base}/mayday/rit/deploy", json={"team": 1}, headers=a)
    assert again.status_code == 400 and "already inside" in again.json()["detail"]
    s = parse(a, iid, "Chief, status")
    blob = str(s).lower()
    assert "rit 1" in blob, s
    p = parse(a, iid, "RIT is out")
    assert [o["type"] for o in p.get("orders", [])] == ["tactical_rit_out"], p
    assert requests.post(f"{base}/mayday/rit/out", headers=H["ff"]).status_code == 403
    o = requests.post(f"{base}/mayday/rit/out", headers=H["lt"])
    assert o.status_code == 200 and o.json()["mayday"]["rit_teams"][0]["out_at"]
    assert any(e["text"].startswith("RIT 1 OUT") and "min in" in e["text"] for e in o.json()["timeline"])
    # redeploy then clear auto-outs
    assert requests.post(f"{base}/mayday/rit/deploy", json={}, headers=a).status_code == 200
    c = requests.post(f"{base}/mayday/clear", json={"resolution": "found"}, headers=a).json()
    assert c["mayday"] is None and c["timeline"][-1]["text"].endswith("RIT 2 out")
    assert requests.post(f"{base}/mayday/rit/out", headers=a).status_code == 400

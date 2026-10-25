"""RIT deployed / out on a Mayday, RIT clock settings, Chief pronunciations."""
import os
import requests

API = os.environ.get("API_URL") or open("/app/frontend/.env").read().split("REACT_APP_BACKEND_URL=")[1].splitlines()[0].strip()
H = {}


def setup_module(_):
    r = requests.post(f"{API}/api/auth/login", json={"payroll_number": "100001", "password": "admin123"})
    r.raise_for_status()
    H["Authorization"] = f"Bearer {r.json().get('access_token') or r.json().get('token')}"


def test_rit_flow():
    s = requests.put(f"{API}/api/tactical/settings", json={"rit_clock_enabled": True, "rit_clock_min": 15, "rit_callouts_enabled": True}, headers=H).json()
    assert s["rit_clock_min"] == 15 and s["rit_clock_enabled"] is True
    assert requests.put(f"{API}/api/tactical/settings", json={"rit_clock_min": 3}, headers=H).status_code == 400
    inc = requests.post(f"{API}/api/tactical/incidents", json={"date": "2026-06-10", "address": "RIT test", "template": "standard"}, headers=H).json()
    iid = inc["id"]
    try:
        base = f"{API}/api/tactical/incidents/{iid}"
        assert requests.post(f"{base}/mayday/rit/deploy", json={}, headers=H).status_code == 400  # no mayday yet
        rit_group = next(g for g in inc["groups"] if g["name"] == "RIT")
        unit = inc["units"][0]
        requests.post(f"{base}/units/{unit['id']}/assign", json={"group_id": rit_group["id"]}, headers=H).raise_for_status()
        m = requests.post(f"{base}/mayday", json={"unit_id": None, "member": "FF Lopez"}, headers=H).json()
        assert m["mayday"]["active"] and unit["name"] in " ".join(m["mayday"]["rit_units"])
        d = requests.post(f"{base}/mayday/rit/deploy", json={}, headers=H)
        assert d.status_code == 200, d.text
        rit = d.json()["mayday"]["rit"]
        assert rit["deployed_at"] and rit["air_min"] == 15 and rit["out_at"] is None and unit["name"] in " ".join(rit["units"])
        assert any("RIT DEPLOYED" in e["text"] and "15-minute air clock" in e["text"] for e in d.json()["timeline"])
        assert requests.post(f"{base}/mayday/rit/deploy", json={}, headers=H).status_code == 400  # already in
        o = requests.post(f"{base}/mayday/rit/out", headers=H)
        assert o.status_code == 200 and o.json()["mayday"]["rit"]["out_at"]
        assert any(e["text"].startswith("RIT OUT") for e in o.json()["timeline"])
        assert requests.post(f"{base}/mayday/rit/out", headers=H).status_code == 400
        # clock disabled → deploy without air clock
        requests.put(f"{API}/api/tactical/settings", json={"rit_clock_enabled": False}, headers=H).raise_for_status()
        d2 = requests.post(f"{base}/mayday/rit/deploy", json={}, headers=H).json()
        assert d2["mayday"]["rit"]["air_min"] is None and len(d2["mayday"]["rit_history"]) == 1
        c = requests.post(f"{base}/mayday/clear", json={"resolution": "found"}, headers=H).json()
        assert c["mayday"] is None and c["mayday_history"][-1]["rit"]["out_at"] and "RIT out" in c["timeline"][-1]["text"]
    finally:
        requests.put(f"{API}/api/tactical/settings", json={"rit_clock_enabled": True}, headers=H)
        requests.post(f"{API}/api/tactical/incidents/{iid}/terminate", headers=H)
        requests.delete(f"{API}/api/tactical/incidents/{iid}", headers=H)


def test_pronunciations():
    r = requests.put(f"{API}/api/voice-command/pronunciations", json={"items": [{"word": "Bexar", "say": "Bear"}, {"word": "bexar", "say": "dup"}, {"word": "Medic 10", "say": "Medic ten"}]}, headers=H)
    assert r.status_code == 200, r.text
    items = r.json()["items"]
    assert [i["word"] for i in items] == ["Bexar", "Medic 10"]
    g = requests.get(f"{API}/api/voice-command/pronunciations", headers=H).json()
    assert g["can_edit"] is True and len(g["items"]) == 2
    assert requests.put(f"{API}/api/voice-command/pronunciations", json={"items": [{"word": "x", "say": " "}]}, headers=H).status_code == 400
    import sys
    sys.path.insert(0, "/app/backend")
    from routes.voice_command_routes import pronounce
    out = pronounce("Bexar County Medic 10 to RIT. R-I-T staged. PAR due.", items)
    assert out == "Bear County Medic ten to ritt. ritt staged. par due."
    assert pronounce("RIT", [{"word": "RIT", "say": "R I T"}]) == "R I T"
    requests.put(f"{API}/api/voice-command/pronunciations", json={"items": []}, headers=H).raise_for_status()

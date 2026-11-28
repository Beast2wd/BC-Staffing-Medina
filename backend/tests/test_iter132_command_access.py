"""Command board access: every rank by default; admin can limit running to officers."""
import httpx

BASE = open("/app/frontend/.env").read().split("REACT_APP_BACKEND_URL=")[1].split()[0].strip()
API = BASE + "/api"


def login(p, pw):
    r = httpx.post(f"{API}/auth/login", json={"payroll_number": p, "password": pw}, timeout=30)
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


def set_access(admin, v):
    r = httpx.put(f"{API}/tactical/settings", json={"command_access": v}, headers=admin, timeout=30)
    assert r.status_code == 200, r.text
    assert r.json()["command_access"] == v


def test_all_ranks_then_officers_only():
    admin, ff, capt = login("100001", "admin123"), login("QAFF", "qapass123"), login("QACAPT", "qapass123")
    set_access(admin, "all")
    s = httpx.get(f"{API}/tactical/settings", headers=ff, timeout=30).json()
    assert s["command_access"] == "all" and s["can_run"] is True
    r = httpx.post(f"{API}/tactical/incidents", json={"date": "2026-11-28", "address": "1 Main St", "incident_type": "Structure Fire"}, headers=ff, timeout=30)
    assert r.status_code == 200, r.text
    inc = r.json()["id"]
    assert httpx.delete(f"{API}/tactical/incidents/{inc}", headers=admin, timeout=30).status_code in (200, 204)

    # firefighter may not flip the setting
    assert httpx.put(f"{API}/tactical/settings", json={"command_access": "officers"}, headers=ff, timeout=30).status_code == 403
    assert httpx.put(f"{API}/tactical/settings", json={"command_access": "bogus"}, headers=admin, timeout=30).status_code == 400

    set_access(admin, "officers")
    s = httpx.get(f"{API}/tactical/settings", headers=ff, timeout=30).json()
    assert s["can_run"] is False
    r = httpx.post(f"{API}/tactical/incidents", json={"date": "2026-11-28", "address": "1 Main St", "incident_type": "Structure Fire"}, headers=ff, timeout=30)
    assert r.status_code == 403 and "officers" in r.json()["detail"]
    assert httpx.get(f"{API}/tactical/incidents", headers=ff, timeout=30).status_code == 200  # still watches
    assert httpx.get(f"{API}/tactical/settings", headers=capt, timeout=30).json()["can_run"] is True
    assert httpx.get(f"{API}/tactical/ics-forms", headers=ff, timeout=30).status_code == 403
    set_access(admin, "all")
    assert httpx.get(f"{API}/tactical/ics-forms", headers=ff, timeout=30).status_code == 200

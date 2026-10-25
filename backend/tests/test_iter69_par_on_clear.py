"""Clearing a Mayday marks the located firefighter's company PAR OK (opening a PAR if none is running)."""
import os
import requests

API = os.environ.get("API_URL") or open("/app/frontend/.env").read().split("REACT_APP_BACKEND_URL=")[1].splitlines()[0].strip()
H = {}


def setup_module(_):
    r = requests.post(f"{API}/api/auth/login", json={"payroll_number": "100001", "password": "admin123"})
    r.raise_for_status()
    H["Authorization"] = f"Bearer {r.json().get('access_token') or r.json().get('token')}"


def _board():
    inc = requests.post(f"{API}/api/tactical/incidents", json={"date": "2026-06-10", "address": "PAR-on-clear test", "template": "standard"}, headers=H).json()
    base = f"{API}/api/tactical/incidents/{inc['id']}"
    grp = next(g["id"] for g in inc["groups"] if g["name"] == "Fire Attack")
    u1, u2 = inc["units"][0], inc["units"][1]
    for u in (u1, u2):
        requests.post(f"{base}/units/{u['id']}/assign", json={"group_id": grp}, headers=H).raise_for_status()
    return inc, base, u1, u2


def _cleanup(base):
    requests.post(f"{base}/terminate", headers=H)
    requests.delete(base, headers=H)


def test_clear_marks_company_ok_in_open_par():
    inc, base, u1, u2 = _board()
    try:
        requests.post(f"{base}/mayday", json={"unit_id": u1["id"], "member": "FF Lopez"}, headers=H).raise_for_status()
        requests.post(f"{base}/par/start", headers=H).raise_for_status()  # the UI starts a PAR with the Mayday
        c = requests.post(f"{base}/mayday/clear", json={"resolution": "Member located"}, headers=H).json()
        run = c["par_runs"][-1]
        assert run["completed_at"] is None and len(c["par_runs"]) == 1  # reused the open PAR
        mine = next(x for x in run["units"] if x["unit_id"] == u1["id"])
        other = next(x for x in run["units"] if x["unit_id"] == u2["id"])
        assert mine["status"] == "ok" and mine["at"] and other["status"] == "pending"
        assert c["mayday_history"][-1]["par_company"] == mine["name"]
        texts = [e["text"] for e in c["timeline"]]
        assert any(t.startswith("MAYDAY CLEARED — Member located") for t in texts)
        assert texts[-1] == f"PAR COMPLETE — {mine['name']} (FF Lopez located)"
    finally:
        _cleanup(base)


def test_clear_member_only_starts_par_and_matches_crew():
    inc, base, u1, u2 = _board()
    try:
        # firefighter named only — company found through a manual unit's crew list
        u2 = requests.post(f"{base}/units", json={"name": "Engine 99", "crew_names": ["J. Ramirez", "T. Okafor"], "agency": "Mutual Aid"}, headers=H).json()
        u2 = next(u for u in u2["units"] if u["name"] == "Engine 99")
        member = "FF Ramirez"
        requests.post(f"{base}/mayday", json={"member": member}, headers=H).raise_for_status()
        c = requests.post(f"{base}/mayday/clear", json={"resolution": ""}, headers=H).json()
        assert len(c["par_runs"]) == 1  # a PAR was opened on clear
        run = c["par_runs"][-1]
        mine = next(x for x in run["units"] if x["unit_id"] == u2["id"])
        assert mine["status"] == "ok"
        texts = [e["text"] for e in c["timeline"]]
        assert any(t.startswith("PAR started") for t in texts) and texts[-1].startswith(f"PAR COMPLETE — {mine['name']}")
    finally:
        _cleanup(base)


def test_clear_without_company_leaves_par_alone():
    inc, base, u1, u2 = _board()
    try:
        requests.post(f"{base}/mayday", json={"member": "FF Nobody"}, headers=H).raise_for_status()
        c = requests.post(f"{base}/mayday/clear", json={"resolution": "false alarm"}, headers=H).json()
        assert c["par_runs"] == [] and c["mayday_history"][-1]["par_company"] is None
        assert c["timeline"][-1]["text"] == "MAYDAY CLEARED — false alarm"
    finally:
        _cleanup(base)

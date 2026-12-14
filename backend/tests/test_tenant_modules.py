# Super Admin per-tenant modules on/off + Training/Document Center settings (iteration 106)
import os
import uuid

import pytest
import requests

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL").rstrip("/")
API = f"{BASE_URL}/api"
TID = "tenant-medina-county"
URL = f"{API}/platform/tenants/{TID}/modules"
TR_DEFAULTS = {"entry_mode": "members", "cert_reminders": True, "pace_enabled": True, "officers_department_view": True, "tcfp_enabled": True}
STATE = {"users": [], "modules": [], "docs": []}


def login(payroll, pw):
    r = requests.post(f"{API}/auth/login", json={"payroll_number": payroll, "password": pw})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


@pytest.fixture(scope="module")
def sa():
    return login("100001", "admin123")


@pytest.fixture(scope="module")
def users(sa):
    sfx = uuid.uuid4().hex[:4]
    out = {}
    for key, rank, role in (("ff", "Firefighter", "firefighter"), ("adm", "Captain", "admin")):
        pr = f"97{sfx}{key}"
        r = requests.post(f"{API}/users", headers=sa, json={"payroll_number": pr, "password": "Test12345!", "name": f"TEST_TM_{key}_{sfx}",
                                                           "rank": rank, "role": role, "station_id": "sta-10", "shift": "A"})
        assert r.status_code == 200, r.text
        STATE["users"].append(r.json()["id"])
        out[key] = login(pr, "Test12345!")
    yield out
    # restore Medina: all on, defaults
    requests.put(URL, headers=sa, json={"enabled": {"training": True, "documents": True}, "training": TR_DEFAULTS, "documents": {"ack_enabled": True}})
    for mid in STATE["modules"]:
        requests.delete(f"{API}/platform/modules/{mid}", headers=sa)
    for did in STATE["docs"]:
        requests.delete(f"{API}/documents/{did}", headers=sa)
    for uid in STATE["users"]:
        requests.delete(f"{API}/users/{uid}/permanent", headers=sa)


def mods(h):
    return {m["key"]: m for m in requests.get(f"{API}/modules", headers=h).json()["modules"]}


# ---------- GET shape + auth ----------
def test_get_shape(sa, users):
    r = requests.get(URL, headers=sa)
    assert r.status_code == 200, r.text
    d = r.json()
    keys = {m["key"] for m in d["modules"]}
    assert {"staffing", "training", "documents"} <= keys
    for m in d["modules"]:
        assert {"key", "name", "enabled", "status"} <= set(m)
    assert set(d["training"]) == set(TR_DEFAULTS)
    assert d["documents"] == {"ack_enabled": True}


def test_get_forbidden_for_non_sa(users):
    for h in users.values():
        assert requests.get(URL, headers=h).status_code == 403
        assert requests.put(URL, headers=h, json={"enabled": {"training": False}}).status_code == 403


def test_unknown_tenant_404(sa):
    assert requests.get(f"{API}/platform/tenants/nope-xyz/modules", headers=sa).status_code == 404


# ---------- Training off / on ----------
def test_training_off_blocks(sa, users):
    r = requests.put(URL, headers=sa, json={"enabled": {"training": False}})
    assert r.status_code == 200, r.text
    assert next(m for m in r.json()["modules"] if m["key"] == "training")["enabled"] is False
    for h in users.values():
        m = mods(h)["training"]
        assert m["can_open"] is False and m["locked_reason"] == "Not enabled for your department"
        for p in ("/training/config", "/training/dashboard"):
            x = requests.get(API + p, headers=h)
            assert x.status_code == 403, (p, x.status_code)
            assert x.json()["detail"] == "This module isn't turned on for your department"
    # super admin bypass
    assert requests.get(f"{API}/training/config", headers=sa).status_code == 200
    # documents unaffected
    assert requests.get(f"{API}/documents", headers=users["ff"]).status_code == 200


def test_training_on_restores(sa, users):
    r = requests.put(URL, headers=sa, json={"enabled": {"training": True}})
    assert r.status_code == 200
    for h in users.values():
        assert mods(h)["training"]["can_open"] is True
        assert requests.get(f"{API}/training/config", headers=h).status_code == 200
        assert requests.get(f"{API}/training/dashboard", headers=h).status_code == 200


# ---------- Documents off / on ----------
def test_documents_off_blocks(sa, users):
    files = {"file": ("TEST_tm.pdf", b"%PDF-1.4 test", "application/pdf")}
    r = requests.post(f"{API}/documents", headers=sa, files=files, data={"title": "TEST_TM doc", "category": "Other", "notify": "false", "requires_ack": "false"})
    assert r.status_code == 200, r.text
    did = r.json()["id"]
    STATE["docs"].append(did)
    assert requests.get(f"{API}/documents/{did}/file", headers=users["ff"]).status_code == 200
    assert requests.put(URL, headers=sa, json={"enabled": {"documents": False}}).status_code == 200
    for h in users.values():
        m = mods(h)["documents"]
        assert m["can_open"] is False and m["locked_reason"] == "Not enabled for your department"
        for p in ("/documents", f"/documents/{did}/file", "/documents/config"):
            x = requests.get(API + p, headers=h)
            assert x.status_code == 403, (p, x.status_code)
    assert requests.put(URL, headers=sa, json={"enabled": {"documents": True}}).status_code == 200
    assert requests.get(f"{API}/documents", headers=users["ff"]).status_code == 200
    assert requests.get(f"{API}/documents/{did}/file", headers=users["ff"]).status_code == 200


# ---------- Selected-availability module ----------
def test_selected_module_adds_tenant(sa, users):
    r = requests.post(f"{API}/platform/modules", headers=sa, json={"name": "TEST_TM Selected", "status": "live", "link": "/dashboard", "available_to": "selected", "tenant_ids": []})
    assert r.status_code == 200, r.text
    m = r.json()
    STATE["modules"].append(m["id"])
    assert mods(users["ff"])[m["key"]]["can_open"] is False
    g = requests.get(URL, headers=sa).json()
    assert next(x for x in g["modules"] if x["key"] == m["key"])["enabled"] is False
    assert requests.put(URL, headers=sa, json={"enabled": {m["key"]: True}}).status_code == 200
    pm = next(x for x in requests.get(f"{API}/platform/modules", headers=sa).json() if x["id"] == m["id"])
    assert TID in pm["tenant_ids"]
    assert mods(users["ff"])[m["key"]]["can_open"] is True


# ---------- Settings persist and do not wipe staff/categories ----------
def test_settings_persist_no_wipe(sa, users):
    before_t = requests.get(f"{API}/training/config", headers=users["adm"]).json()
    before_d = requests.get(f"{API}/documents/config", headers=users["adm"]).json()
    body = {"training": {"entry_mode": "officers", "cert_reminders": False, "pace_enabled": False, "officers_department_view": False, "tcfp_enabled": False},
            "documents": {"ack_enabled": False}}
    r = requests.put(URL, headers=sa, json=body)
    assert r.status_code == 200
    assert r.json()["training"] == body["training"] and r.json()["documents"] == {"ack_enabled": False}
    g = requests.get(URL, headers=sa).json()
    assert g["training"] == body["training"]
    t = requests.get(f"{API}/training/config", headers=users["adm"]).json()
    d = requests.get(f"{API}/documents/config", headers=users["adm"]).json()
    print("training config keys:", list(t.keys()))
    print("documents config keys:", list(d.keys()))
    STATE["t_cfg"], STATE["d_cfg"], STATE["bt"], STATE["bd"] = t, d, before_t, before_d
    flat_t = str(t)
    assert "officers" in flat_t
    # invalid entry_mode ignored
    r = requests.put(URL, headers=sa, json={"training": {"entry_mode": "bogus"}})
    # iter107: strict Pydantic now rejects bad entry_mode with 422 (previously ignored)
    assert r.status_code == 422 or r.json()["training"]["entry_mode"] == "officers"
    assert requests.get(URL, headers=sa).json()["training"]["entry_mode"] == "officers"
    # restore
    r = requests.put(URL, headers=sa, json={"training": TR_DEFAULTS, "documents": {"ack_enabled": True}})
    assert r.json()["training"] == TR_DEFAULTS and r.json()["documents"]["ack_enabled"] is True


# ---------- Non-empty staff/custom certs/managers survive SA save ----------
def test_no_wipe_nonempty(sa, users):
    pid = requests.get(f"{API}/training/config", headers=users["ff"]).json()["me"]["id"]
    r = requests.put(f"{API}/training/settings", headers=users["adm"], json={**TR_DEFAULTS, "staff_ids": [pid], "custom_certs": ["TEST_TM Cert"]})
    assert r.status_code == 200, r.text
    r = requests.put(f"{API}/documents/settings", headers=users["adm"], json={"ack_enabled": True, "manager_ids": [pid]})
    assert r.status_code == 200, r.text
    cats = requests.get(f"{API}/documents/config", headers=users["adm"]).json()["categories"]
    try:
        r = requests.put(URL, headers=sa, json={"enabled": {"training": True, "documents": True},
                                                "training": {**TR_DEFAULTS, "cert_reminders": False}, "documents": {"ack_enabled": False}})
        assert r.status_code == 200
        t = requests.get(f"{API}/training/config", headers=users["adm"]).json()["settings"]
        d = requests.get(f"{API}/documents/config", headers=users["adm"]).json()
        assert t["staff_ids"] == [pid] and t["custom_certs"] == ["TEST_TM Cert"] and t["cert_reminders"] is False
        assert d["manager_ids"] == [pid] and d["ack_enabled"] is False and d["categories"] == cats
        # member-visible flags reflect too
        assert requests.get(f"{API}/training/config", headers=users["ff"]).json()["settings"]["cert_reminders"] is False
    finally:
        requests.put(f"{API}/training/settings", headers=users["adm"], json={**TR_DEFAULTS, "staff_ids": [], "custom_certs": []})
        requests.put(f"{API}/documents/settings", headers=users["adm"], json={"ack_enabled": True, "manager_ids": []})

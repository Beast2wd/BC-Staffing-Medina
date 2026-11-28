"""Controlled log deletions: admins + appointed users only, soft-delete, audit trail."""
import os
import uuid
import pytest
import httpx
from pymongo import MongoClient

BASE = open("/app/frontend/.env").read().split("REACT_APP_BACKEND_URL=")[1].split()[0].strip()
API = BASE + "/api"
TID = "tenant-medina-county"


def login(p, pw):
    r = httpx.post(f"{API}/auth/login", json={"payroll_number": p, "password": pw}, timeout=30)
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


@pytest.fixture(scope="module")
def ctx():
    db = MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]
    admin, capt = login("100001", "admin123"), login("QACAPT", "qapass123")
    cfg = httpx.get(f"{API}/truck-checks/config", headers=admin, timeout=30).json()
    was_on = cfg.get("narcotic_enabled")
    if not was_on:
        httpx.put(f"{API}/truck-checks/config", json={"narcotic_enabled": True}, headers=admin, timeout=30)
    item = db.ems_supply_items.find_one({"tenant_id": TID}, {"_id": 0, "id": 1, "name": 1})
    ids = []
    for i in range(2):
        e = {"id": str(uuid.uuid4()), "tenant_id": TID, "item_id": item["id"], "item_name": item["name"], "controlled": True, "kind": "issue", "change": -1, "qty": 1, "control_number": f"T-{i}", "date": "2026-11-20", "time": "08:00", "shift": "A", "at": "2026-11-20T08:00:00+00:00", "by": "QA", "by_id": "x", "issued_by": "QA Issuer", "witness": "QA Witness"}
        db.ems_supply_log.insert_one(dict(e)); ids.append(e["id"])
    yield {"db": db, "admin": admin, "capt": capt, "ids": ids, "cfg_users": cfg.get("cs_log_deleters") or []}
    db.ems_supply_log.delete_many({"id": {"$in": ids}})
    db.cs_log_deletions.delete_many({"entry_id": {"$in": ids}})
    httpx.put(f"{API}/truck-checks/config", json={"narcotic_enabled": bool(was_on), "cs_log_deleters": cfg.get("cs_log_deleters") or []}, headers=admin, timeout=30)


def reg(h):
    return httpx.get(f"{API}/controlled/register", params={"start": "2026-11-20", "end": "2026-11-20"}, headers=h, timeout=30).json()


def test_admin_can_delete_with_reason_and_trail(ctx):
    a, eid = ctx["admin"], ctx["ids"][0]
    before = reg(a)
    assert before["can_delete"] is True and any(e["id"] == eid for e in before["entries"])
    r = httpx.request("DELETE", f"{API}/controlled/register/{eid}", json={"reason": ""}, headers=a, timeout=30)
    assert r.status_code == 400
    r = httpx.request("DELETE", f"{API}/controlled/register/{eid}", json={"reason": "Test entry logged by mistake"}, headers=a, timeout=30)
    assert r.status_code == 200, r.text
    after = reg(a)
    assert not any(e["id"] == eid for e in after["entries"])
    trail = httpx.get(f"{API}/controlled/register/deletions", headers=a, timeout=30).json()["deletions"]
    d = next(x for x in trail if x["entry_id"] == eid)
    assert d["by"] and d["reason"] == "Test entry logged by mistake" and d["entry"]["control_number"] == "T-0"
    doc = ctx["db"].ems_supply_log.find_one({"id": eid}, {"_id": 0, "deleted_at": 1, "deleted_by": 1})
    assert doc and doc["deleted_at"] and doc["deleted_by"]
    r = httpx.request("DELETE", f"{API}/controlled/register/{eid}", json={"reason": "again"}, headers=a, timeout=30)
    assert r.status_code == 404


def test_captain_blocked_until_appointed(ctx):
    a, c, eid = ctx["admin"], ctx["capt"], ctx["ids"][1]
    assert httpx.get(f"{API}/controlled/register", params={"start": "2026-11-20", "end": "2026-11-20"}, headers=c, timeout=30).status_code == 403
    r = httpx.request("DELETE", f"{API}/controlled/register/{eid}", json={"reason": "not allowed yet"}, headers=c, timeout=30)
    assert r.status_code == 403
    me = httpx.get(f"{API}/auth/me", headers=c, timeout=30).json()
    r = httpx.put(f"{API}/truck-checks/config", json={"cs_log_deleters": [me["id"]]}, headers=a, timeout=30)
    assert r.status_code == 200 and me["id"] in r.json()["cs_log_deleters"]
    lst = httpx.get(f"{API}/controlled/register/deleters", headers=a, timeout=30).json()
    assert any(u["id"] == me["id"] for u in lst["appointed"])
    assert reg(c)["can_delete"] is True
    r = httpx.request("DELETE", f"{API}/controlled/register/{eid}", json={"reason": "Appointed captain removing a duplicate"}, headers=c, timeout=30)
    assert r.status_code == 200, r.text
    d = next(x for x in httpx.get(f"{API}/controlled/register/deletions", headers=a, timeout=30).json()["deletions"] if x["entry_id"] == eid)
    assert d["by_id"] == me["id"] and d["role"] != "admin"
    assert httpx.get(f"{API}/controlled/register/deleters", headers=c, timeout=30).status_code == 403

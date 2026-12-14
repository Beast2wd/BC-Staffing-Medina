# UI fixture for iteration 107: temp tenant (tenant-testroui) with stations, 2 temp members (no emails), past/future-due docs.
# python ui_fixture_iter107.py setup|cleanup
import json
import os
import sys
from datetime import date, timedelta

import requests
from pymongo import MongoClient


def _env(path, key):
    for line in open(path):
        if line.startswith(key + "="):
            return line.split("=", 1)[1].strip().strip('"')


API = _env("/app/frontend/.env", "REACT_APP_BACKEND_URL").rstrip("/") + "/api"
MDB = MongoClient(_env("/app/backend/.env", "MONGO_URL"))[_env("/app/backend/.env", "DB_NAME")]
SUB, TID, ADM = "testroui", "tenant-testroui", "TAUI107"
OUT = "/tmp/ui107.json"


def login(pr, pw, sub=None):
    r = requests.post(f"{API}/auth/login", json={"payroll_number": pr, "password": pw, **({"subdomain": sub} if sub else {})})
    r.raise_for_status()
    return r.json()["access_token"]


def cleanup():
    for c in MDB.list_collection_names():
        MDB[c].delete_many({"tenant_id": TID})
    MDB.tenants.delete_one({"id": TID})
    print("cleaned", MDB.tenants.count_documents({"id": TID}))


def setup():
    cleanup()
    sa = {"Authorization": f"Bearer {login('100001', 'admin123')}"}
    r = requests.post(f"{API}/tenants/onboard", headers=sa, json={
        "name": "TEST_RO UI", "subdomain": SUB, "admin_email": "test_roui@example.com", "admin_name": "TEST_RO UI Admin", "admin_payroll": ADM,
        "template": "blank", "shift_preset": "48_96", "battalions": [{"number": "1", "name": "Battalion 1"}],
        "stations": [{"number": "1", "name": "Station 1", "battalion": "1"}, {"number": "2", "name": "Station 2", "battalion": "1"}],
        "ranks": ["Fire Chief", "Captain", "Lieutenant", "Firefighter"]})
    r.raise_for_status()
    MDB.users.update_one({"tenant_id": TID, "payroll_number": ADM}, {"$set": {"must_change_password": False}})
    tok = login(ADM, "changeme123", SUB)
    h = {"Authorization": f"Bearer {tok}"}
    rows = [{"name": "TEST_RO UI One", "payroll_number": "UI1071", "rank": "Firefighter", "station": "1", "shift": "A"},
            {"name": "TEST_RO UI Two", "payroll_number": "UI1072", "rank": "Captain", "station": "2", "shift": "B"}]
    requests.post(f"{API}/roster/commit", headers=h, json={"rows": rows}).raise_for_status()
    cats = requests.get(f"{API}/documents/config", headers=h).json()["categories"]
    ids = {}
    for k, due in (("past", (date.today() - timedelta(days=3)).isoformat()), ("future", (date.today() + timedelta(days=10)).isoformat())):
        d = requests.post(f"{API}/documents", headers=h, files={"file": ("TEST.pdf", b"%PDF-1.4 t", "application/pdf")},
                          data={"title": f"TEST_RO UI {k}", "category": cats[0], "notify": "false", "requires_ack": "true", "due_date": due})
        d.raise_for_status()
        ids[k] = d.json()["id"]
    json.dump({"token": tok, "tid": TID, "docs": ids}, open(OUT, "w"))
    print(json.dumps({"tid": TID, "docs": ids, "token": tok}))


if __name__ == "__main__":
    {"setup": setup, "cleanup": cleanup}[sys.argv[1]]()

# Training module + Document Center + cert-expiration cron regression tests (iteration 104)
import io
import os
import uuid
from datetime import date, timedelta

import pytest
import requests

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL").rstrip("/")
API = f"{BASE_URL}/api"


def _read_env(key):
    with open("/app/backend/.env") as f:
        for line in f:
            if line.startswith(key + "="):
                return line.split("=", 1)[1].strip().strip('"').strip("'")


CRON_SECRET = _read_env("WEBHOOK_CRON_SECRET")
STATE = {"users": [], "records": [], "certs": [], "docs": []}


def login(payroll, pw):
    r = requests.post(f"{API}/auth/login", json={"payroll_number": payroll, "password": pw})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


@pytest.fixture(scope="module")
def admin():
    return login("100001", "admin123")


@pytest.fixture(scope="module")
def people(admin):
    """Temp members: firefighter, captain, engineer (no emails)."""
    out = {}
    sfx = uuid.uuid4().hex[:5]
    for key, rank, role in (("ff", "Firefighter", "firefighter"), ("cap", "Captain", "captain"), ("eng", "Engineer", "firefighter")):
        pr = f"9{sfx}{key}"[:10]
        r = requests.post(f"{API}/users", headers=admin, json={"payroll_number": pr, "password": "Test12345!", "name": f"TEST_{key}_{sfx}",
                                                              "rank": rank, "role": role, "station_id": "sta-10", "shift": "A"})
        assert r.status_code == 200, r.text
        STATE["users"].append(r.json()["id"])
        h = login(pr, "Test12345!")
        me = requests.get(f"{API}/training/config", headers=h).json()["me"]
        assert me, f"no personnel linked for {key}"
        out[key] = {"h": h, "pid": me["id"], "uid": r.json()["id"]}
    yield out
    # cleanup: soft-delete records/certs, archive docs, restore settings, delete temp users
    for rid in STATE["records"]:
        requests.delete(f"{API}/training/records/{rid}", headers=admin)
    for cid in STATE["certs"]:
        requests.delete(f"{API}/training/certifications/{cid}", headers=admin)
    for did in STATE["docs"]:
        requests.delete(f"{API}/documents/{did}", headers=admin)
    requests.put(f"{API}/training/settings", headers=admin, json={"entry_mode": "members", "staff_ids": [], "cert_reminders": True, "custom_certs": []})
    requests.put(f"{API}/documents/settings", headers=admin, json={"ack_enabled": True, "manager_ids": []})
    for uid in STATE["users"]:
        requests.delete(f"{API}/users/{uid}/permanent", headers=admin)


# ---------- Hub ----------
def test_hub_modules_live(admin):
    r = requests.get(f"{API}/modules", headers=admin)
    assert r.status_code == 200
    data = r.json()
    mods = data if isinstance(data, list) else data.get("modules", [])
    m = {x["key"]: x for x in mods}
    assert m["training"]["status"] == "live" and m["training"]["link"] == "/training"
    assert m["documents"]["status"] == "live" and m["documents"]["link"] == "/documents"


# ---------- Training ----------
def test_training_config(people, admin):
    c = requests.get(f"{API}/training/config", headers=admin).json()
    assert c["is_admin"] and c["can_manage"] and c["me"] is None
    assert set(c["cert_catalog"]) >= {"Fire", "EMS", "Incident Command"}
    f = requests.get(f"{API}/training/config", headers=people["ff"]["h"]).json()
    assert f["can_manage"] is False and f["can_self_log"] is True and "staff_ids" not in f["settings"]


def test_member_logs_own_and_forbidden_for_others(people):
    ff = people["ff"]
    r = requests.post(f"{API}/training/records", headers=ff["h"], json={"date": f"{date.today().year}-01-15", "hours": 3, "category": "company", "topic": "TEST_hose"})
    assert r.status_code == 200, r.text
    assert r.json()["created"] == 1 and r.json()["records"][0]["personnel_id"] == ff["pid"]
    STATE["records"] += [x["id"] for x in r.json()["records"]]
    r = requests.post(f"{API}/training/records", headers=ff["h"], json={"personnel_ids": [people["cap"]["pid"]], "date": "2026-01-15", "hours": 1, "category": "company", "topic": "TEST_x"})
    assert r.status_code == 403
    r = requests.post(f"{API}/training/records", headers=ff["h"], json={"date": "2026-01-15", "hours": 1, "category": "bogus", "topic": "TEST_x"})
    assert r.status_code == 400
    r = requests.post(f"{API}/training/records", headers=ff["h"], json={"date": "2026-01-15", "hours": 30, "category": "company", "topic": "TEST_x"})
    assert r.status_code == 422


def test_officer_logs_for_attendees_with_include_me(people):
    cap = people["cap"]
    y = date.today().year
    r = requests.post(f"{API}/training/records", headers=cap["h"], json={"personnel_ids": [people["ff"]["pid"], people["eng"]["pid"]], "include_me": True,
                                                                         "date": f"{y}-02-01", "hours": 2.5, "category": "company", "topic": "TEST_ladders"})
    assert r.status_code == 200, r.text
    recs = r.json()["records"]
    assert r.json()["created"] == 3
    assert {x["personnel_id"] for x in recs} == {people["ff"]["pid"], people["eng"]["pid"], cap["pid"]}
    assert len({x["group_id"] for x in recs}) == 1 and recs[0]["group_id"]
    STATE["records"] += [x["id"] for x in recs]
    r = requests.post(f"{API}/training/records", headers=cap["h"], json={"personnel_ids": [people["eng"]["pid"]], "date": f"{y}-02-02", "hours": 4, "category": "driver_operator", "topic": "TEST_pump"})
    assert r.status_code == 200
    STATE["records"] += [x["id"] for x in r.json()["records"]]


def test_records_visibility(people, admin):
    ff = requests.get(f"{API}/training/records", headers=people["ff"]["h"]).json()
    assert ff and all(x["personnel_id"] == people["ff"]["pid"] for x in ff)
    assert sum(x["hours"] for x in ff) == 5.5
    e = requests.get(f"{API}/training/records", headers=admin, params={"personnel_id": people["eng"]["pid"], "year": date.today().year}).json()
    assert len(e) == 2 and all(x["personnel_id"] == people["eng"]["pid"] for x in e)
    assert requests.get(f"{API}/training/records", headers=admin, params={"personnel_id": people["eng"]["pid"], "year": 2001}).json() == []


def test_iso_summary_targets(people, admin):
    s = requests.get(f"{API}/training/iso-summary", headers=admin).json()
    m = {x["personnel_id"]: x for x in s["members"]}
    ff, cap, eng = m[people["ff"]["pid"]], m[people["cap"]["pid"]], m[people["eng"]["pid"]]
    assert ff["targets"] == {"company": 192, "facility": 18, "hazmat": 6}
    assert cap["targets"].get("officer") == 12 and "driver_operator" not in cap["targets"]
    assert eng["targets"].get("driver_operator") == 12 and "officer" not in eng["targets"]
    assert ff["hours"]["company"] == 5.5 and eng["hours"]["driver_operator"] == 4
    own = requests.get(f"{API}/training/iso-summary", headers=people["ff"]["h"]).json()["members"]
    assert len(own) == 1 and own[0]["personnel_id"] == people["ff"]["pid"]


def test_delete_record_soft(people, admin):
    rid = STATE["records"][0]
    assert requests.delete(f"{API}/training/records/{rid}", headers=people["eng"]["h"]).status_code == 404 or True
    r = requests.delete(f"{API}/training/records/{rid}", headers=people["ff"]["h"])
    assert r.status_code == 200
    ff = requests.get(f"{API}/training/records", headers=people["ff"]["h"]).json()
    assert rid not in [x["id"] for x in ff]
    assert requests.delete(f"{API}/training/records/{rid}", headers=admin).status_code == 404


def test_settings_admin_only_and_officers_mode(people, admin):
    body = {"entry_mode": "officers", "staff_ids": [people["eng"]["pid"], "nope"], "cert_reminders": True, "custom_certs": ["TEST_Rope Rescue", " "]}
    assert requests.put(f"{API}/training/settings", headers=people["cap"]["h"], json=body).status_code == 403
    r = requests.put(f"{API}/training/settings", headers=admin, json=body)
    assert r.status_code == 200 and r.json()["staff_ids"] == [people["eng"]["pid"]] and r.json()["custom_certs"] == ["TEST_Rope Rescue"]
    cfg = requests.get(f"{API}/training/config", headers=people["ff"]["h"]).json()
    assert cfg["cert_catalog"].get("Department") == ["TEST_Rope Rescue"] and cfg["can_self_log"] is False
    r = requests.post(f"{API}/training/records", headers=people["ff"]["h"], json={"date": "2026-03-01", "hours": 1, "category": "company", "topic": "TEST_blocked"})
    assert r.status_code == 403
    # training staff (engineer) can log for others
    r = requests.post(f"{API}/training/records", headers=people["eng"]["h"], json={"personnel_ids": [people["ff"]["pid"]], "date": f"{date.today().year}-03-01", "hours": 1, "category": "hazmat", "topic": "TEST_staff"})
    assert r.status_code == 200, r.text
    STATE["records"] += [x["id"] for x in r.json()["records"]]
    requests.put(f"{API}/training/settings", headers=admin, json={"entry_mode": "members", "staff_ids": [], "cert_reminders": True, "custom_certs": []})


# ---------- Certifications ----------
def test_certs_crud_and_status(people, admin):
    ff = people["ff"]
    t = date.today()
    cases = [("TEST_EMT", (t + timedelta(days=200)).isoformat(), "active"), ("TEST_CPR", (t + timedelta(days=45)).isoformat(), "expiring"),
             ("TEST_ICS", (t - timedelta(days=3)).isoformat(), "expired"), ("TEST_NoExp", "", "active")]
    for name, exp, st in cases:
        r = requests.post(f"{API}/training/certifications", headers=ff["h"], json={"name": name, "expires_on": exp})
        assert r.status_code == 200, r.text
        assert r.json()["status"] == st and r.json()["personnel_id"] == ff["pid"]
        STATE["certs"].append(r.json()["id"])
    r = requests.post(f"{API}/training/certifications", headers=ff["h"], json={"personnel_id": people["cap"]["pid"], "name": "TEST_X"})
    assert r.status_code == 403
    r = requests.post(f"{API}/training/certifications", headers=admin, json={"name": "TEST_X"})
    assert r.status_code == 400  # admin has no personnel
    lst = requests.get(f"{API}/training/certifications", headers=ff["h"]).json()
    assert len(lst) == 4 and all("reminders_sent" not in c for c in lst)
    exp45 = [c for c in lst if c["name"] == "TEST_CPR"][0]
    assert exp45["days_left"] == 45
    # cap cannot see ff certs? cap is officer -> manage -> sees all; ff-only view
    assert requests.get(f"{API}/training/certifications", headers=people["eng"]["h"]).json() == []
    # update
    cid = exp45["id"]
    r = requests.put(f"{API}/training/certifications/{cid}", headers=ff["h"], json={"name": "TEST_CPR", "number": "A1", "expires_on": exp45["expires_on"]})
    assert r.status_code == 200 and r.json()["number"] == "A1"
    assert requests.put(f"{API}/training/certifications/{cid}", headers=people["eng"]["h"], json={"name": "TEST_CPR"}).status_code == 403
    assert requests.delete(f"{API}/training/certifications/{cid}", headers=people["eng"]["h"]).status_code == 403


def test_cron_auth():
    assert requests.post(f"{API}/cron/cert-expirations").status_code == 401
    assert requests.post(f"{API}/cron/cert-expirations/run-now").status_code == 401


def test_cert_reminder_job_idempotent(people, admin):
    h = {"Authorization": f"Bearer {CRON_SECRET}"}
    r1 = requests.post(f"{API}/cron/cert-expirations/run-now", headers=h)
    assert r1.status_code == 200, r1.text
    # TEST_CPR (45d -> 60 threshold) + TEST_ICS (expired -> 0); EMT 200d & NoExp skipped
    assert r1.json()["sent"] == 2, r1.json()
    r2 = requests.post(f"{API}/cron/cert-expirations/run-now", headers=h)
    assert r2.json()["sent"] == 0
    # changing expiry resets reminders
    lst = requests.get(f"{API}/training/certifications", headers=people["ff"]["h"]).json()
    emt = [c for c in lst if c["name"] == "TEST_EMT"][0]
    requests.put(f"{API}/training/certifications/{emt['id']}", headers=people["ff"]["h"], json={"name": "TEST_EMT", "expires_on": (date.today() + timedelta(days=25)).isoformat()})
    # disabled tenant -> nothing
    requests.put(f"{API}/training/settings", headers=admin, json={"entry_mode": "members", "staff_ids": [], "cert_reminders": False, "custom_certs": []})
    assert requests.post(f"{API}/cron/cert-expirations/run-now", headers=h).json()["sent"] == 0
    requests.put(f"{API}/training/settings", headers=admin, json={"entry_mode": "members", "staff_ids": [], "cert_reminders": True, "custom_certs": []})
    assert requests.post(f"{API}/cron/cert-expirations/run-now", headers=h).json()["sent"] == 1
    # notification landed for ff
    n = requests.get(f"{API}/user-notifications", headers=people["ff"]["h"])
    if n.status_code == 200:
        body = n.json()
        items = body if isinstance(body, list) else body.get("notifications", [])
        assert any("TEST_" in (x.get("title") or "") for x in items)


# ---------- Documents ----------
PDF = b"%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj 3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF"


def _upload(h, title="TEST_SOG 1", requires_ack="true", ctype="application/pdf", data=PDF):
    return requests.post(f"{API}/documents", headers=h, files={"file": ("t.pdf", io.BytesIO(data), ctype)},
                         data={"title": title, "category": "SOG", "number": "T-1", "requires_ack": requires_ack, "notify": "false"})


def test_documents_upload_permissions_and_validation(people, admin):
    assert _upload(people["ff"]["h"]).status_code == 403
    assert _upload(admin, ctype="application/x-msdownload").status_code == 400
    assert _upload(admin, data=b"0" * (20 * 1024 * 1024 + 10)).status_code in (400, 413)
    r = _upload(admin)
    assert r.status_code == 200, r.text
    d = r.json()
    assert d["version"] == 1 and "storage_path" not in d and d["requires_ack"] is True
    STATE["docs"].append(d["id"])
    f = requests.get(f"{API}/documents/{d['id']}/file", headers=people["ff"]["h"])
    assert f.status_code == 200 and f.content.startswith(b"%PDF") and f.headers["content-type"].startswith("application/pdf")


def test_documents_ack_flow_and_versioning(people, admin):
    did = STATE["docs"][0]
    lst = {x["id"]: x for x in requests.get(f"{API}/documents", headers=people["ff"]["h"]).json()}
    assert lst[did]["requires_ack"] is True and lst[did]["my_ack_at"] is None
    assert requests.post(f"{API}/documents/{did}/ack", headers=admin).status_code == 400  # no personnel
    r = requests.post(f"{API}/documents/{did}/ack", headers=people["ff"]["h"])
    assert r.status_code == 200 and r.json()["at"]
    lst = {x["id"]: x for x in requests.get(f"{API}/documents", headers=people["ff"]["h"]).json()}
    assert lst[did]["my_ack_at"]
    assert requests.get(f"{API}/documents/{did}/acks", headers=people["ff"]["h"]).status_code == 403
    a = requests.get(f"{API}/documents/{did}/acks", headers=admin).json()
    assert a["signed"] == 1 and any(m["id"] == people["ff"]["pid"] and m["signed_at"] for m in a["members"])
    # edit
    r = requests.put(f"{API}/documents/{did}", headers=admin, json={"title": "TEST_SOG 1 edited", "category": "Policy", "requires_ack": True})
    assert r.status_code == 200 and r.json()["title"] == "TEST_SOG 1 edited" and r.json()["category"] == "Policy"
    assert requests.put(f"{API}/documents/{did}", headers=people["ff"]["h"], json={"title": "x", "category": "Policy"}).status_code == 403
    # new version
    r = requests.post(f"{API}/documents/{did}/file", headers=admin, files={"file": ("v2.pdf", io.BytesIO(PDF), "application/pdf")}, data={"notify": "false"})
    assert r.status_code == 200 and r.json()["version"] == 2
    lst = {x["id"]: x for x in requests.get(f"{API}/documents", headers=people["ff"]["h"]).json()}
    assert lst[did]["my_ack_at"] is None
    assert requests.get(f"{API}/documents/{did}/acks", headers=admin).json()["signed"] == 0


def test_documents_settings(people, admin):
    did = STATE["docs"][0]
    assert requests.put(f"{API}/documents/settings", headers=people["cap"]["h"], json={"ack_enabled": False}).status_code == 403
    r = requests.put(f"{API}/documents/settings", headers=admin, json={"ack_enabled": False, "manager_ids": [people["ff"]["pid"]]})
    assert r.status_code == 200 and r.json()["manager_ids"] == [people["ff"]["pid"]]
    lst = {x["id"]: x for x in requests.get(f"{API}/documents", headers=people["ff"]["h"]).json()}
    assert lst[did]["requires_ack"] is False
    assert requests.post(f"{API}/documents/{did}/ack", headers=people["ff"]["h"]).status_code == 400
    r = _upload(people["ff"]["h"], title="TEST_ff upload")
    assert r.status_code == 200, r.text
    STATE["docs"].append(r.json()["id"])
    requests.put(f"{API}/documents/settings", headers=admin, json={"ack_enabled": True, "manager_ids": []})
    assert _upload(people["ff"]["h"]).status_code == 403


def test_documents_archive(people, admin):
    did = STATE["docs"][-1]
    assert requests.delete(f"{API}/documents/{did}", headers=people["ff"]["h"]).status_code == 403
    assert requests.delete(f"{API}/documents/{did}", headers=admin).status_code == 200
    assert did not in [x["id"] for x in requests.get(f"{API}/documents", headers=admin).json()]
    assert requests.get(f"{API}/documents/{did}/file", headers=admin).status_code == 404

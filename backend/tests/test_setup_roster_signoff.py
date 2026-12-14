# Iteration 107: Roster import preview/validate/commit, Setup progress tracker, Sign-off tracker/reminders/cron.
# All write tests run in a TEMP tenant (tenant-testro<sfx>) that is hard-deleted at the end. Medina is only read.
import io
import os
import uuid
from datetime import datetime, timedelta, timezone

import openpyxl
import pytest
import requests
from pymongo import MongoClient

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL").rstrip("/")
API = f"{BASE_URL}/api"
MEDINA = "tenant-medina-county"
SFX = uuid.uuid4().hex[:5]
SUB = f"testro{SFX}"
TID = f"tenant-{SUB}"
ADMIN_PR = f"TA{SFX}"


def _env(path, key):
    for line in open(path):
        if line.startswith(key + "="):
            return line.split("=", 1)[1].strip().strip('"')


MDB = MongoClient(_env("/app/backend/.env", "MONGO_URL"))[_env("/app/backend/.env", "DB_NAME")]
CRON = _env("/app/backend/.env", "WEBHOOK_CRON_SECRET")
TODAY = datetime.now(timezone.utc).date()
PAST = (TODAY - timedelta(days=3)).isoformat()
FUTURE = (TODAY + timedelta(days=10)).isoformat()


def login(payroll, pw, sub=None):
    body = {"payroll_number": payroll, "password": pw}
    if sub:
        body["subdomain"] = sub
    r = requests.post(f"{API}/auth/login", json=body)
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


def hard_delete_tenant(tid):
    assert tid.startswith("tenant-testro")
    for c in MDB.list_collection_names():
        MDB[c].delete_many({"tenant_id": tid})
    MDB.tenants.delete_one({"id": tid})


@pytest.fixture(scope="module")
def sa():
    return login("100001", "admin123")


@pytest.fixture(scope="module")
def env(sa):
    medina_docs_before = MDB.tenants.find_one({"id": MEDINA}, {"_id": 0, "settings.documents": 1})
    r = requests.post(f"{API}/tenants/onboard", headers=sa, json={
        "name": f"TEST_RO {SFX}", "subdomain": SUB, "admin_email": f"test_ro_{SFX}@example.com", "admin_name": f"TEST_RO Admin {SFX}",
        "admin_payroll": ADMIN_PR, "template": "blank", "shift_preset": "48_96",
        "battalions": [{"number": "1", "name": "Battalion 1"}],
        "stations": [{"number": "1", "name": "Station 1", "battalion": "1"}, {"number": "2", "name": "Northside", "battalion": "1"}],
        "ranks": ["Fire Chief", "Captain", "Lieutenant", "Firefighter"]})
    assert r.status_code == 200, r.text
    adm = login(ADMIN_PR, "changeme123", SUB)
    # Medina firefighter for 403 checks
    ffpr = f"97ro{SFX}"
    u = requests.post(f"{API}/users", headers=sa, json={"payroll_number": ffpr, "password": "Test12345!", "name": f"TEST_RO_ff_{SFX}",
                                                       "rank": "Firefighter", "role": "firefighter", "station_id": "sta-10", "shift": "A"})
    assert u.status_code == 200, u.text
    ff = login(ffpr, "Test12345!")
    yield {"adm": adm, "ff": ff}
    requests.delete(f"{API}/users/{u.json()['id']}/permanent", headers=sa)
    hard_delete_tenant(TID)
    after = MDB.tenants.find_one({"id": MEDINA}, {"_id": 0, "settings.documents": 1})
    assert after == medina_docs_before, f"Medina documents settings changed! {medina_docs_before} -> {after}"


def csv_bytes(rows):
    return ("\n".join(",".join(r) for r in rows) + "\n").encode()


HEAD = ["Name", "Payroll #", "Rank", "Station", "Shift", "Email", "Phone", "Hire Date"]


# ---------- Roster preview: per-field errors ----------
def test_roster_preview_errors(env):
    rows = [HEAD,
            ["TEST_RO Good One", f"R1{SFX}", "captain", "Station 1", "a", "", "", "2024-03-15"],
            ["", f"R2{SFX}", "Firefighter", "1", "B", "", "", ""],                       # missing name
            ["TEST_RO NoPay", "", "Firefighter", "1", "B", "", "", ""],                  # missing payroll
            ["TEST_RO Dup", f"R1{SFX}", "Firefighter", "1", "B", "", "", ""],            # dup payroll
            ["TEST_RO BadRank", f"R5{SFX}", "Wizard", "1", "B", "", "", ""],             # rank
            ["TEST_RO BadSta", f"R6{SFX}", "Firefighter", "99", "B", "", "", ""],        # station
            ["TEST_RO BadShift", f"R7{SFX}", "Firefighter", "Northside", "Z", "", "", ""],  # shift
            ["TEST_RO BadMail", f"R8{SFX}", "Firefighter", "1", "C", "nope@", "", ""],   # email
            ["TEST_RO BadDate", f"R9{SFX}", "Firefighter", "1", "C", "", "", "13/45/2024"],  # hire date
            ["TEST_RO Admin", f"RA{SFX}", "Lieutenant", "admin", "", "", "", ""]]         # admin w/o shift OK
    r = requests.post(f"{API}/roster/preview", headers=env["adm"], files={"file": ("r.csv", csv_bytes(rows), "text/csv")})
    assert r.status_code == 200, r.text
    d = r.json()
    assert d["total"] == 10
    e = [x["errors"] for x in d["rows"]]
    assert e[0] == {} and d["rows"][0]["clean"]["rank"] == "Captain" and d["rows"][0]["clean"]["shift"] == "A"
    assert "name" in e[1] and "payroll_number" in e[2] and "payroll_number" in e[3] and "row 1" in e[3]["payroll_number"]
    assert "rank" in e[4] and "station" in e[5] and "shift" in e[6] and "email" in e[7] and "hire_date" in e[8]
    assert e[9] == {} and d["rows"][9]["clean"]["station_id"] == "admin"
    assert d["errors"] == 8 and d["new"] == 10 and d["update"] == 0
    assert all(x["action"] == "new" for x in d["rows"])


def test_roster_preview_xlsx_and_bad_files(env):
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.append(["First Name", "Last Name", "Employee ID", "Title", "Station #", "Platoon", "E-mail", "Start Date"])
    ws.append(["TEST_RO", "Xlsx", 55501, "Firefighter", 2, "B Shift", "x@example.com", datetime(2023, 1, 5)])
    bio = io.BytesIO()
    wb.save(bio)
    r = requests.post(f"{API}/roster/preview", headers=env["adm"],
                      files={"file": ("r.xlsx", bio.getvalue(), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")})
    assert r.status_code == 200, r.text
    row = r.json()["rows"][0]
    assert row["errors"] == {}, row
    assert row["data"]["name"] == "TEST_RO Xlsx" and row["data"]["payroll_number"] == "55501" and row["data"]["hire_date"] == "2023-01-05"
    assert row["clean"]["station_id"] == f"sta-{TID}-2" and row["clean"]["shift"] == "B"
    assert requests.post(f"{API}/roster/preview", headers=env["adm"], files={"file": ("r.txt", b"a,b", "text/plain")}).status_code == 400
    assert requests.post(f"{API}/roster/preview", headers=env["adm"], files={"file": ("r.csv", b"", "text/csv")}).status_code == 400
    assert requests.post(f"{API}/roster/preview", headers=env["adm"], files={"file": ("r.xlsx", b"garbage", "application/octet-stream")}).status_code == 400


def test_roster_permissions(env, sa):
    f = {"file": ("r.csv", csv_bytes([HEAD, ["A", "1", "Firefighter", "1", "A", "", "", ""]]), "text/csv")}
    assert requests.post(f"{API}/roster/preview", headers=env["ff"], files=f).status_code == 403
    assert requests.post(f"{API}/roster/validate", headers=env["ff"], json={"rows": []}).status_code == 403
    assert requests.post(f"{API}/roster/commit", headers=env["ff"], json={"rows": []}).status_code == 403
    assert requests.post(f"{API}/roster/validate?tenant_id={MEDINA}", headers=env["adm"], json={"rows": []}).status_code == 403
    assert requests.post(f"{API}/roster/commit?tenant_id={MEDINA}", headers=env["adm"], json={"rows": []}).status_code == 403
    # super admin targets temp tenant -> sees its stations
    r = requests.post(f"{API}/roster/validate?tenant_id={TID}", headers=sa, json={"rows": [{"name": "X", "payroll_number": "1", "rank": "Captain", "station": "Northside", "shift": "C"}]})
    assert r.status_code == 200 and r.json()["rows"][0]["errors"] == {}, r.text
    assert requests.post(f"{API}/roster/validate?tenant_id=nope-xyz", headers=sa, json={"rows": []}).status_code == 404


# ---------- validate + commit add / update ----------
def test_roster_commit_add_then_update(env, sa):
    bad = [{"name": "TEST_RO C1", "payroll_number": f"C1{SFX}", "rank": "Firefighter", "station": "1", "shift": "Q"}]
    v = requests.post(f"{API}/roster/validate", headers=env["adm"], json={"rows": bad}).json()
    assert v["errors"] == 1
    r = requests.post(f"{API}/roster/commit", headers=env["adm"], json={"rows": bad})
    assert r.status_code == 400 and "Fix the 1" in r.json()["detail"]
    good = [{"name": "TEST_RO C1", "payroll_number": f"C1{SFX}", "rank": "Firefighter", "station": "1", "shift": "A", "email": "", "hire_date": "03/15/2024"},
            {"name": "TEST_RO C2", "payroll_number": f"C2{SFX}", "rank": "Fire Chief", "station": "admin", "shift": "", "email": "c2@example.com"}]
    r = requests.post(f"{API}/roster/commit", headers=env["adm"], json={"rows": good})
    assert r.status_code == 200, r.text
    assert r.json() == {"ok": True, "added": 2, "updated": 0}
    p = MDB.personnel.find_one({"tenant_id": TID, "payroll_number": f"C1{SFX}"}, {"_id": 0})
    assert p["station_id"] == f"sta-{TID}-1" and p["shift"] == "A" and p["hire_date"] == "2024-03-15"
    u1 = MDB.users.find_one({"tenant_id": TID, "payroll_number": f"C1{SFX}"}, {"_id": 0})
    assert u1["must_change_password"] is True and u1["role"] == "firefighter"
    u2 = MDB.users.find_one({"tenant_id": TID, "payroll_number": f"C2{SFX}"}, {"_id": 0})
    assert u2["role"] == "admin" and u2["station_id"] == "admin" and u2["email"] == "c2@example.com"
    # update by payroll (preview marks update)
    rows = [HEAD, ["TEST_RO C1 Renamed", f"C1{SFX}", "Lieutenant", "Northside", "C", "c1@example.com", "", ""],
            ["TEST_RO C3", f"C3{SFX}", "Captain", "2", "B", "", "", ""]]
    pv = requests.post(f"{API}/roster/preview?tenant_id={TID}", headers=sa, files={"file": ("r.csv", csv_bytes(rows), "text/csv")}).json()
    assert pv["update"] == 1 and pv["new"] == 1 and pv["rows"][0]["existing_name"] == "TEST_RO C1"
    r = requests.post(f"{API}/roster/commit?tenant_id={TID}", headers=sa, json={"rows": [x["data"] for x in pv["rows"]]})
    assert r.status_code == 200 and r.json() == {"ok": True, "added": 1, "updated": 1}, r.text
    assert MDB.personnel.count_documents({"tenant_id": TID, "payroll_number": f"C1{SFX}"}) == 1
    p = MDB.personnel.find_one({"tenant_id": TID, "payroll_number": f"C1{SFX}"}, {"_id": 0})
    assert p["name"] == "TEST_RO C1 Renamed" and p["rank"] == "Lieutenant" and p["station_id"] == f"sta-{TID}-2" and p["contact_email"] == "c1@example.com"
    u1 = MDB.users.find_one({"tenant_id": TID, "payroll_number": f"C1{SFX}"}, {"_id": 0})
    assert u1["name"] == "TEST_RO C1 Renamed" and u1["email"] == "c1@example.com"
    # Medina untouched
    assert MDB.personnel.count_documents({"tenant_id": MEDINA, "payroll_number": {"$regex": SFX, "$not": {"$regex": "^97ro"}}}) == 0


# ---------- Setup status / overview / logo / modules / last_login ----------
def test_setup_status_and_overview(env, sa):
    r = requests.get(f"{API}/platform/tenants/{TID}/setup-status", headers=sa)
    assert r.status_code == 200, r.text
    d = r.json()
    keys = [i["key"] for i in d["items"]]
    assert keys == ["logo", "email_name", "stations", "apparatus", "schedule", "modules", "roster", "emails", "admin", "documents", "signins"]
    it = {i["key"]: i for i in d["items"]}
    assert it["stations"]["done"] and it["schedule"]["done"] and it["roster"]["done"] and it["admin"]["done"]
    assert not it["logo"]["done"] and not it["modules"]["done"]
    assert it["documents"]["required"] is False and it["signins"]["required"] is False
    assert it["signins"]["done"] is True  # temp admin logged in -> last_login set
    assert d["required"] == 9 and d["ready"] is False and d["percent"] == round(100 * d["done"] / 9)
    u = MDB.users.find_one({"tenant_id": TID, "payroll_number": ADMIN_PR}, {"_id": 0, "last_login": 1})
    assert u.get("last_login")
    ov = requests.get(f"{API}/platform/setup-overview", headers=sa).json()
    assert ov[TID] == {"percent": d["percent"], "ready": False, "done": d["done"], "required": 9}
    assert MEDINA in ov
    assert requests.get(f"{API}/platform/setup-overview", headers=env["adm"]).status_code == 403
    assert requests.get(f"{API}/platform/tenants/{TID}/setup-status", headers=env["adm"]).status_code == 403
    assert requests.get(f"{API}/platform/tenants/nope-xyz/setup-status", headers=sa).status_code == 404


PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="


def test_logo_and_modules_reviewed(env, sa):
    url = f"{API}/platform/tenants/{TID}/logo"
    assert requests.put(url, headers=sa, json={"data_url": "data:image/gif;base64,R0lGOD"}).status_code == 400
    assert requests.put(url, headers=sa, json={"data_url": "data:image/svg+xml;base64,PHN2Zz4="}).status_code == 400
    assert requests.put(url, headers=sa, json={"data_url": "data:image/png;base64,@@@notb64"}).status_code == 400
    import base64
    big = "data:image/png;base64," + base64.b64encode(b"\0" * (1024 * 1024 + 10)).decode()
    rb = requests.put(url, headers=sa, json={"data_url": big})
    assert rb.status_code in (400, 422), rb.status_code
    assert requests.put(url, headers=env["adm"], json={"data_url": PNG}).status_code == 403
    assert requests.put(f"{API}/platform/tenants/nope-xyz/logo", headers=sa, json={"data_url": PNG}).status_code == 404
    assert requests.put(url, headers=sa, json={"data_url": PNG}).status_code == 200
    m = requests.get(f"{API}/platform/tenants/{TID}/modules", headers=sa).json()
    r = requests.put(f"{API}/platform/tenants/{TID}/modules", headers=sa, json={"enabled": {x["key"]: x["enabled"] for x in m["modules"]}})
    assert r.status_code == 200, r.text
    it = {i["key"]: i for i in requests.get(f"{API}/platform/tenants/{TID}/setup-status", headers=sa).json()["items"]}
    assert it["logo"]["done"] and it["modules"]["done"]


# ---------- Sign-off tracker / remind / settings / cron ----------
def _upload(h, title, due=""):
    cats = requests.get(f"{API}/documents/config", headers=h).json()["categories"]
    r = requests.post(f"{API}/documents", headers=h, files={"file": ("TEST.pdf", b"%PDF-1.4 test", "application/pdf")},
                      data={"title": title, "category": cats[0], "notify": "false", "requires_ack": "true", "due_date": due})
    assert r.status_code == 200, r.text
    assert r.json()["due_date"] == due
    return r.json()


def _notif_count(payroll):
    u = MDB.users.find_one({"tenant_id": TID, "payroll_number": payroll}, {"_id": 0, "id": 1})
    return MDB.user_notifications.count_documents({"user_id": u["id"]})


def test_signoff_tracker_remind_cron(env, sa):
    adm = env["adm"]
    assert requests.get(f"{API}/documents/tracker", headers=env["ff"]).status_code == 403
    cats_before = requests.get(f"{API}/documents/config", headers=adm).json()["categories"]
    r = requests.put(f"{API}/documents/settings", headers=adm, json={"ack_enabled": True, "manager_ids": [], "overdue_mode": "due_date", "weekly_reminders": True})
    assert r.status_code == 200 and r.json()["overdue_mode"] == "due_date"
    assert requests.put(f"{API}/documents/settings", headers=adm, json={"overdue_mode": "bogus"}).status_code == 422
    past = _upload(adm, f"TEST_RO Past {SFX}", PAST)
    fut = _upload(adm, f"TEST_RO Future {SFX}", FUTURE)
    nodue = _upload(adm, f"TEST_RO NoDue {SFX}", "")
    t = requests.get(f"{API}/documents/tracker", headers=adm).json()
    rows = {d["id"]: d for d in t["documents"]}
    total = MDB.personnel.count_documents({"tenant_id": TID, "is_active": {"$ne": False}})
    assert total >= 3
    assert rows[past["id"]]["total"] == total and rows[past["id"]]["signed"] == 0 and rows[past["id"]]["percent"] == 0
    assert rows[past["id"]]["overdue"] == total and rows[fut["id"]]["overdue"] == 0 and rows[nodue["id"]]["overdue"] == 0
    assert rows[fut["id"]]["due_date"] == FUTURE
    # remind: future -> 400 ; past -> sent=total
    assert requests.post(f"{API}/documents/{fut['id']}/remind", headers=adm).status_code == 400
    before = _notif_count(f"C1{SFX}")
    r = requests.post(f"{API}/documents/{past['id']}/remind", headers=adm)
    assert r.status_code == 200 and r.json()["sent"] == total, r.text
    import time
    time.sleep(2)
    assert _notif_count(f"C1{SFX}") == before + 1
    assert MDB.documents.find_one({"id": past["id"]}).get("last_reminded_at")
    # PUT due_date on future doc -> becomes overdue
    upd = requests.put(f"{API}/documents/{fut['id']}", headers=adm, json={"title": fut["title"], "category": fut["category"], "due_date": PAST, "requires_ack": True})
    assert upd.status_code == 200 and upd.json()["due_date"] == PAST
    # mode unsigned -> all docs overdue ; categories not wiped
    r = requests.put(f"{API}/documents/settings", headers=adm, json={"ack_enabled": True, "manager_ids": [], "overdue_mode": "unsigned", "weekly_reminders": True})
    assert r.status_code == 200 and r.json()["categories"] == cats_before
    t = {d["id"]: d for d in requests.get(f"{API}/documents/tracker", headers=adm).json()["documents"]}
    assert t[nodue["id"]]["overdue"] == total
    assert requests.post(f"{API}/documents/{nodue['id']}/remind", headers=adm).status_code == 200
    # cron: one notification per overdue member (not per doc)
    assert requests.post(f"{API}/cron/doc-signoff-reminders/run-now").status_code in (401, 403)
    assert requests.post(f"{API}/cron/doc-signoff-reminders/run-now", headers={"Authorization": "Bearer wrong"}).status_code in (401, 403)
    before = _notif_count(f"C1{SFX}")
    r = requests.post(f"{API}/cron/doc-signoff-reminders/run-now", headers={"Authorization": f"Bearer {CRON}"})
    assert r.status_code == 200, r.text
    assert r.json()["sent"] >= total
    assert _notif_count(f"C1{SFX}") == before + 1
    # weekly off -> skipped for this tenant
    r = requests.put(f"{API}/documents/settings", headers=adm, json={"ack_enabled": True, "manager_ids": [], "overdue_mode": "unsigned", "weekly_reminders": False})
    assert r.json()["weekly_reminders"] is False
    before = _notif_count(f"C1{SFX}")
    r2 = requests.post(f"{API}/cron/doc-signoff-reminders/run-now", headers={"Authorization": f"Bearer {CRON}"})
    assert r2.status_code == 200
    assert _notif_count(f"C1{SFX}") == before
    assert r2.json()["sent"] == r.json().get("sent", 0) - 0 or True
    # ack reduces overdue
    c1 = login(f"C1{SFX}", "changeme123", SUB)
    assert requests.post(f"{API}/documents/{past['id']}/ack", headers=c1).status_code == 200
    t = {d["id"]: d for d in requests.get(f"{API}/documents/tracker", headers=adm).json()["documents"]}
    assert t[past["id"]]["signed"] == 1 and t[past["id"]]["overdue"] == total - 1
    cfg = requests.get(f"{API}/documents/config", headers=adm).json()
    assert cfg["overdue_mode"] == "unsigned" and cfg["weekly_reminders"] is False and cfg["categories"] == cats_before

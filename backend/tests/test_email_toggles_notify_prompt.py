# Email notification toggles, riding-assignment notify param, overtime changed notifications (iteration 96)
import os
import time
import asyncio
import pytest
import requests
from dotenv import load_dotenv
from motor.motor_asyncio import AsyncIOMotorClient

load_dotenv('/app/frontend/.env')
load_dotenv('/app/backend/.env')
BASE_URL = os.environ.get('REACT_APP_BACKEND_URL').rstrip('/')
TENANT = "tenant-medina-county"
JAKE = "18592d15-0120-4bb1-b749-96b84b353664"      # Jake Johnson, A shift, no email
QAFF = "6989310c-335c-44db-bd3a-49163365814a"      # QA Firefighter, A shift, no email
A_DATE = "2027-01-03"
B_DATE1, B_DATE2 = "2027-01-04", "2027-01-05"


def _db():
    return AsyncIOMotorClient(os.environ['MONGO_URL'])[os.environ['DB_NAME']]


_LOOP = asyncio.new_event_loop()
asyncio.set_event_loop(_LOOP)


def run(coro):
    return _LOOP.run_until_complete(coro)


def login(pn, pw):
    r = requests.post(f"{BASE_URL}/api/auth/login", json={"payroll_number": pn, "password": pw}, timeout=30)
    if r.status_code != 200 or "access_token" not in r.json():
        pytest.skip(f"login {pn} failed: {r.status_code} {r.text[:120]}")
    s = requests.Session()
    s.headers.update({"Authorization": f"Bearer {r.json()['access_token']}", "Content-Type": "application/json"})
    return s


@pytest.fixture(scope="module")
def admin():
    return login("100001", "admin123")


async def _notifs(personnel_id, title, since):
    db = _db()
    p = await db.personnel.find_one({"id": personnel_id, "tenant_id": TENANT}, {"_id": 0, "payroll_number": 1})
    u = await db.users.find_one({"payroll_number": p["payroll_number"], "tenant_id": TENANT}, {"_id": 0, "id": 1})
    return await db.user_notifications.find({"user_id": u["id"], "title": title, "created_at": {"$gte": since}}, {"_id": 0}).to_list(50)


def _since():
    from datetime import datetime, timezone
    return datetime.now(timezone.utc).isoformat()


# --- Settings: email toggles ---
class TestEmailToggles:
    def test_get_defaults_shape(self, admin):
        r = admin.get(f"{BASE_URL}/api/tenants/settings/email-notifications")
        assert r.status_code == 200
        d = r.json()
        assert set(d.keys()) == {"riding_assignment", "leave_outlook", "overtime_changed"}
        assert all(isinstance(v, bool) for v in d.values())

    def test_put_persists_and_restore(self, admin):
        r = admin.put(f"{BASE_URL}/api/tenants/settings/email-notifications",
                      json={"riding_assignment": False, "leave_outlook": False, "overtime_changed": True})
        assert r.status_code == 200
        assert r.json() == {"riding_assignment": False, "leave_outlook": False, "overtime_changed": True}
        g = admin.get(f"{BASE_URL}/api/tenants/settings/email-notifications").json()
        assert g["riding_assignment"] is False and g["leave_outlook"] is False
        r = admin.put(f"{BASE_URL}/api/tenants/settings/email-notifications",
                      json={"riding_assignment": True, "leave_outlook": True, "overtime_changed": True})
        assert r.json() == {"riding_assignment": True, "leave_outlook": True, "overtime_changed": True}

    def test_partial_put_defaults_missing_to_true(self, admin):
        r = admin.put(f"{BASE_URL}/api/tenants/settings/email-notifications", json={"overtime_changed": True})
        assert r.status_code == 200
        assert all(r.json().values())

    def test_non_admin_put_forbidden(self):
        s = login("QAFF", "qapass123")
        assert s.get(f"{BASE_URL}/api/tenants/settings/email-notifications").status_code == 200
        r = s.put(f"{BASE_URL}/api/tenants/settings/email-notifications",
                  json={"riding_assignment": False, "leave_outlook": False, "overtime_changed": False})
        assert r.status_code == 403

    def test_captain_put_forbidden(self):
        s = login("QACAPT", "qapass123")
        r = s.put(f"{BASE_URL}/api/tenants/settings/email-notifications",
                  json={"riding_assignment": False, "leave_outlook": False, "overtime_changed": False})
        assert r.status_code == 403

    def test_unauth_get(self):
        r = requests.get(f"{BASE_URL}/api/tenants/settings/email-notifications", timeout=30)
        assert r.status_code in (401, 403)


# --- Apparatus assignment update notify param ---
class TestApparatusNotify:
    created = []

    @pytest.fixture(scope="class", autouse=True)
    def cleanup(self, admin):
        yield
        for aid in self.created:
            admin.delete(f"{BASE_URL}/api/apparatus-assignments/{aid}")

        async def purge():
            db = _db()
            await db.apparatus_assignments.delete_many({"tenant_id": TENANT, "carried_from": {"$in": self.created}})
        if self.created:
            run(purge())

    def _create(self, admin, ids):
        r = admin.post(f"{BASE_URL}/api/apparatus-assignments", json={
            "date": A_DATE, "station_id": "sta-10", "apparatus_name": "TEST_Engine96", "battalion_id": "bat-8110",
            "shift": "A", "personnel_ids": ids, "position_assignments": {}})
        assert r.status_code == 200, r.text
        self.created.append(r.json()["id"])
        return r.json()["id"]

    def test_notify_false_creates_inapp(self, admin):
        aid = self._create(admin, [JAKE])
        since = _since()
        r = admin.put(f"{BASE_URL}/api/apparatus-assignments/{aid}?notify=false",
                      json={"personnel_ids": [JAKE, QAFF], "position_assignments": {}})
        assert r.status_code == 200, r.text
        assert r.json()["personnel_ids"] == [JAKE, QAFF]
        time.sleep(2)
        assert len(run(_notifs(JAKE, "Riding Assignment Updated", since))) >= 1
        assert len(run(_notifs(QAFF, "Riding Assignment Updated", since))) >= 1

    def test_notify_true_and_removal(self, admin):
        aid = self.created[0]
        since = _since()
        r = admin.put(f"{BASE_URL}/api/apparatus-assignments/{aid}?notify=true",
                      json={"personnel_ids": [JAKE], "position_assignments": {}})
        assert r.status_code == 200
        g = admin.get(f"{BASE_URL}/api/apparatus-assignments", params={"date": A_DATE}).json()
        mine = [a for a in g if a["id"] == aid]
        assert mine and mine[0]["personnel_ids"] == [JAKE]
        time.sleep(2)
        assert len(run(_notifs(JAKE, "Riding Assignment Updated", since))) >= 1

    def test_invalid_notify_value(self, admin):
        r = admin.put(f"{BASE_URL}/api/apparatus-assignments/{self.created[0]}?notify=maybe",
                      json={"personnel_ids": [JAKE]})
        assert r.status_code == 422


# --- Email gating at helper level (no real emails) ---
class TestEmailGating:
    def test_email_false_skips_email_copy(self):
        import sys
        sys.path.insert(0, '/app/backend')
        import routes.user_notifications_routes as un
        calls = []

        async def fake(*a, **k):
            calls.append(a)

        async def go():
            un._email_copy, orig = fake, un._email_copy
            try:
                n1 = await un.create_notification_for_personnel(JAKE, "TEST_gate", "x", "assignment", tenant_id=TENANT, email=False)
                c_false = len(calls)
                n2 = await un.create_notification_for_personnel(JAKE, "TEST_gate", "x", "assignment", tenant_id=TENANT, email=True)
                c_true = len(calls)
            finally:
                un._email_copy = orig
                await un.db.user_notifications.delete_many({"id": {"$in": [n if isinstance(n, str) else n["id"] for n in (n1, n2) if n]}})
            return c_false, c_true
        c_false, c_true = run(go())
        assert c_false == 0
        assert c_true == 1


# --- Overtime changed regression ---
class TestOvertimeChanged:
    rec = {}

    @pytest.fixture(scope="class", autouse=True)
    def cleanup(self, admin):
        async def before():
            db = _db()
            return {(d["date"], d["station_id"]) for d in await db.staffing_records.find(
                {"tenant_id": TENANT, "date": {"$in": [B_DATE1, B_DATE2]}}, {"_id": 0, "date": 1, "station_id": 1}).to_list(100)}
        pre = run(before())
        p0 = run(_db().personnel.find_one({"id": JAKE}, {"_id": 0, "overtime_hours_worked": 1}))
        self.rec["ot_before"] = (p0 or {}).get("overtime_hours_worked", 0)
        yield
        if self.rec.get("id"):
            admin.delete(f"{BASE_URL}/api/overtime/{self.rec['id']}")

        async def after():
            db = _db()
            for d in await db.staffing_records.find({"tenant_id": TENANT, "date": {"$in": [B_DATE1, B_DATE2]}}, {"_id": 0}).to_list(100):
                if (d["date"], d["station_id"]) not in pre and not d.get("personnel_assigned") and not d.get("remarks"):
                    await db.staffing_records.delete_one({"id": d["id"]})
            p = await db.personnel.find_one({"id": JAKE}, {"_id": 0, "overtime_hours_worked": 1})
            print("overtime_hours_worked before/after:", self.rec["ot_before"], (p or {}).get("overtime_hours_worked"))
            if (p or {}).get("overtime_hours_worked") != self.rec["ot_before"]:
                await db.personnel.update_one({"id": JAKE}, {"$set": {"overtime_hours_worked": self.rec["ot_before"]}})
                self.rec["drift"] = True
        run(after())

    def _body(self, **kw):
        b = {"personnel_id": JAKE, "date": B_DATE1, "hours": 12, "station_id": "sta-10", "battalion_id": "bat-8110",
             "status": "available", "notes": "TEST_ot96"}
        b.update(kw)
        return b

    def test_create_and_approve(self, admin):
        r = admin.post(f"{BASE_URL}/api/overtime", json=self._body())
        assert r.status_code == 200, r.text
        self.rec["id"] = r.json()["id"]
        since = _since()
        r = admin.put(f"{BASE_URL}/api/overtime/{self.rec['id']}", json=self._body(status="assigned"))
        assert r.status_code == 200, r.text
        time.sleep(2)
        assert run(_notifs(JAKE, "Overtime Approved", since))
        assert not run(_notifs(JAKE, "Overtime Changed", since))

    def test_change_date_hours(self, admin):
        since = _since()
        r = admin.put(f"{BASE_URL}/api/overtime/{self.rec['id']}", json=self._body(status="assigned", date=B_DATE2, hours=24))
        assert r.status_code == 200, r.text
        assert r.json()["date"] == B_DATE2
        time.sleep(2)
        n = run(_notifs(JAKE, "Overtime Changed", since))
        assert len(n) == 1
        assert "01/04/2027" in n[0]["message"] or "1/4/2027" in n[0]["message"], n[0]["message"]
        assert "Hours: 12 → 24" in n[0]["message"]
        assert not run(_notifs(JAKE, "Overtime Approved", since))

    def test_notes_only_no_changed(self, admin):
        since = _since()
        r = admin.put(f"{BASE_URL}/api/overtime/{self.rec['id']}", json=self._body(status="assigned", date=B_DATE2, hours=24, notes="TEST_ot96 edit"))
        assert r.status_code == 200
        time.sleep(2)
        assert not run(_notifs(JAKE, "Overtime Changed", since))

    def test_cancel_sends_cancelled(self, admin):
        since = _since()
        r = admin.put(f"{BASE_URL}/api/overtime/{self.rec['id']}", json=self._body(status="declined", date=B_DATE2, hours=24))
        assert r.status_code == 200
        time.sleep(2)
        assert run(_notifs(JAKE, "Overtime Cancelled", since))
        assert not run(_notifs(JAKE, "Overtime Changed", since))

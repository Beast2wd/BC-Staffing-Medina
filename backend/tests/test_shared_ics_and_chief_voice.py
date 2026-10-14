"""Shared ICS Forms + Chief voice 'open ICS <code>' end-to-end API tests.

Covers:
- POST /api/tactical/personal-ics-forms + convert to shared (from_personal_id) -> personal deleted
- POST /api/tactical/shared-ics-forms by incident_id -> auto label, prefill Incident Name
- PUT shared/{id} patch merge (concurrent add + targeted delete)
- GET list has can_delete; GET filled.pdf 200 application/pdf
- DELETE as creator, DELETE non-creator firefighter -> 403, DELETE non-creator officer (admin) -> 200
- 400 when no label and no incident
- POST /api/voice-command/parse multipart with transcript (open ICS 214 / 213 / 214 activity log),
  with/without incident_id
"""
import os
import time
import pytest
import requests

BASE_URL = os.environ["REACT_APP_BACKEND_URL"].rstrip("/")
ACTIVE_INCIDENT_ID = "008df573-5302-4f06-9dfc-458977edbfa9"


def login(payroll: str, password: str) -> str:
    r = requests.post(f"{BASE_URL}/api/auth/login", json={"payroll_number": payroll, "password": password}, timeout=30)
    assert r.status_code == 200, f"login {payroll} failed: {r.status_code} {r.text}"
    return r.json()["access_token"]


def auth(token: str) -> dict:
    return {"Authorization": f"Bearer {token}"}


# ---------- fixtures ----------
@pytest.fixture(scope="module")
def bc_token():
    return login("100002", "bc123")


@pytest.fixture(scope="module")
def admin_token():
    return login("100001", "admin123")


@pytest.fixture(scope="module")
def ff_token():
    # firefighter 200003 — fall back to 200001 if needed
    for pw in [("1234", "firefighter123"), ("200003", "firefighter123"), ("200001", "changeme123"), ("200001", "firefighter123"), ("200003", "changeme123")]:
        try:
            return login(*pw)
        except AssertionError:
            continue
    pytest.skip("No firefighter credentials worked")


# ---------- shared / personal lifecycle ----------
class TestSharedPersonalFlow:
    def test_share_from_personal_deletes_personal(self, bc_token):
        # Create personal 213
        r = requests.post(f"{BASE_URL}/api/tactical/personal-ics-forms", json={"code": "213"}, headers=auth(bc_token))
        assert r.status_code == 200, r.text
        pid = r.json()["id"]
        assert r.json()["code"] == "213"

        # Share from personal with free label
        label = f"TEST_share_{int(time.time())}"
        r2 = requests.post(f"{BASE_URL}/api/tactical/shared-ics-forms",
                           json={"from_personal_id": pid, "incident_label": label}, headers=auth(bc_token))
        assert r2.status_code == 200, r2.text
        sdoc = r2.json()
        assert sdoc["code"] == "213"
        assert sdoc["incident_label"] == label
        assert sdoc["can_delete"] is True
        sid = sdoc["id"]

        # Personal GET now 404
        r3 = requests.get(f"{BASE_URL}/api/tactical/personal-ics-forms/{pid}", headers=auth(bc_token))
        assert r3.status_code == 404

        # Cleanup
        rd = requests.delete(f"{BASE_URL}/api/tactical/shared-ics-forms/{sid}", headers=auth(bc_token))
        assert rd.status_code == 200

    def test_create_shared_by_incident_autolabel_prefill(self, bc_token):
        r = requests.post(f"{BASE_URL}/api/tactical/shared-ics-forms",
                          json={"code": "214", "incident_id": ACTIVE_INCIDENT_ID}, headers=auth(bc_token))
        assert r.status_code == 200, r.text
        doc = r.json()
        assert doc["incident_label"].startswith("#")
        assert "·" in doc["incident_label"] or "Incident" in doc["incident_label"]
        # prefill — Incident Name field present
        name_keys = [k for k in doc["values"].keys() if "incident name" in k.lower()]
        assert name_keys, f"No Incident Name prefilled: keys={list(doc['values'].keys())}"
        requests.delete(f"{BASE_URL}/api/tactical/shared-ics-forms/{doc['id']}", headers=auth(bc_token))

    def test_create_requires_label_or_incident(self, bc_token):
        r = requests.post(f"{BASE_URL}/api/tactical/shared-ics-forms", json={"code": "213"}, headers=auth(bc_token))
        assert r.status_code == 400


# ---------- patch merge ----------
class TestPatchMerge:
    def test_patch_merge_concurrent_and_delete(self, bc_token):
        label = f"TEST_merge_{int(time.time())}"
        r = requests.post(f"{BASE_URL}/api/tactical/shared-ics-forms",
                          json={"code": "214", "incident_label": label}, headers=auth(bc_token))
        assert r.status_code == 200
        sid = r.json()["id"]

        try:
            # editor A sets Name
            r1 = requests.put(f"{BASE_URL}/api/tactical/shared-ics-forms/{sid}",
                              json={"values": {"Name": "A"}, "patch": True}, headers=auth(bc_token))
            assert r1.status_code == 200
            # editor B sets Position/Title (does not include Name)
            r2 = requests.put(f"{BASE_URL}/api/tactical/shared-ics-forms/{sid}",
                              json={"values": {"Position/Title": "B"}, "patch": True}, headers=auth(bc_token))
            assert r2.status_code == 200

            got = requests.get(f"{BASE_URL}/api/tactical/shared-ics-forms/{sid}", headers=auth(bc_token)).json()
            assert got["values"].get("Name") == "A"
            assert got["values"].get("Position/Title") == "B"

            # Removing Name via empty string removes Name only
            r3 = requests.put(f"{BASE_URL}/api/tactical/shared-ics-forms/{sid}",
                              json={"values": {"Name": ""}, "patch": True}, headers=auth(bc_token))
            assert r3.status_code == 200
            got2 = requests.get(f"{BASE_URL}/api/tactical/shared-ics-forms/{sid}", headers=auth(bc_token)).json()
            assert "Name" not in got2["values"]
            assert got2["values"].get("Position/Title") == "B"
        finally:
            requests.delete(f"{BASE_URL}/api/tactical/shared-ics-forms/{sid}", headers=auth(bc_token))


# ---------- list, pdf, delete perms ----------
class TestListPdfDelete:
    def test_list_filled_pdf_and_delete_perms(self, bc_token, admin_token, ff_token):
        label = f"TEST_perm_{int(time.time())}"
        r = requests.post(f"{BASE_URL}/api/tactical/shared-ics-forms",
                          json={"code": "214", "incident_label": label}, headers=auth(bc_token))
        assert r.status_code == 200
        sid = r.json()["id"]

        # list by creator (BC) — can_delete true for own row
        lst = requests.get(f"{BASE_URL}/api/tactical/shared-ics-forms", headers=auth(bc_token)).json()
        row = next((x for x in lst if x["id"] == sid), None)
        assert row and row["can_delete"] is True

        # filled.pdf
        pdf = requests.get(f"{BASE_URL}/api/tactical/shared-ics-forms/{sid}/filled.pdf", headers=auth(bc_token))
        assert pdf.status_code == 200
        assert pdf.headers.get("content-type", "").startswith("application/pdf")
        assert len(pdf.content) > 500

        # firefighter can list and sees can_delete=false for this row
        lst_ff = requests.get(f"{BASE_URL}/api/tactical/shared-ics-forms", headers=auth(ff_token)).json()
        row_ff = next((x for x in lst_ff if x["id"] == sid), None)
        assert row_ff is not None, "firefighter cannot see shared form"
        assert row_ff["can_delete"] is False

        # firefighter can type (saves)
        rsave = requests.put(f"{BASE_URL}/api/tactical/shared-ics-forms/{sid}",
                             json={"values": {"Name": "FFEdit"}, "patch": True}, headers=auth(ff_token))
        assert rsave.status_code == 200

        # firefighter delete -> 403
        rdel_ff = requests.delete(f"{BASE_URL}/api/tactical/shared-ics-forms/{sid}", headers=auth(ff_token))
        assert rdel_ff.status_code == 403

        # admin (non-creator officer) can delete -> 200
        rdel_admin = requests.delete(f"{BASE_URL}/api/tactical/shared-ics-forms/{sid}", headers=auth(admin_token))
        assert rdel_admin.status_code == 200

        # And verify gone
        g = requests.get(f"{BASE_URL}/api/tactical/shared-ics-forms/{sid}", headers=auth(bc_token))
        assert g.status_code == 404

    def test_creator_can_delete_own(self, bc_token):
        label = f"TEST_owndel_{int(time.time())}"
        r = requests.post(f"{BASE_URL}/api/tactical/shared-ics-forms",
                          json={"code": "213", "incident_label": label}, headers=auth(bc_token))
        assert r.status_code == 200
        sid = r.json()["id"]
        rdel = requests.delete(f"{BASE_URL}/api/tactical/shared-ics-forms/{sid}", headers=auth(bc_token))
        assert rdel.status_code == 200


# ---------- voice-command parse (LLM) ----------
class TestChiefVoiceICS:
    def _parse(self, token, transcript, page="/personnel/my-ics-forms", incident_id=None):
        data = {"date": "2026-01-15", "transcript": transcript, "page": page}
        if incident_id:
            data["incident_id"] = incident_id
        r = requests.post(f"{BASE_URL}/api/voice-command/parse", data=data, headers=auth(token), timeout=60)
        return r

    def test_open_ics_214_no_incident(self, bc_token):
        r = self._parse(bc_token, "open ICS 214")
        assert r.status_code == 200, r.text
        j = r.json()
        assert j["intent"] == "orders", f"got {j}"
        assert any(o.get("type") == "tactical_ics" and o.get("code") == "214" and o.get("incident_id") is None for o in j["orders"]), j

    def test_open_ics_214_on_board_sets_incident_id(self, bc_token):
        r = self._parse(bc_token, "open ICS 214", page="/command/tactical", incident_id=ACTIVE_INCIDENT_ID)
        assert r.status_code == 200, r.text
        j = r.json()
        assert j["intent"] == "orders", j
        order = next((o for o in j["orders"] if o.get("type") == "tactical_ics"), None)
        assert order is not None
        assert order.get("code") == "214"
        assert order.get("incident_id") == ACTIVE_INCIDENT_ID

    def test_general_message_213(self, bc_token):
        r = self._parse(bc_token, "pull up the general message form")
        assert r.status_code == 200
        j = r.json()
        assert j["intent"] == "orders", j
        assert any(o.get("type") == "tactical_ics" and o.get("code") == "213" for o in j["orders"]), j

    def test_activity_log_214(self, bc_token):
        r = self._parse(bc_token, "open the activity log")
        assert r.status_code == 200
        j = r.json()
        assert j["intent"] == "orders", j
        assert any(o.get("type") == "tactical_ics" and o.get("code") == "214" for o in j["orders"]), j

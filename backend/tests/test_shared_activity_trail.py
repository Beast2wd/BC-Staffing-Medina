"""Shared ICS forms activity trail: shared/edit/lock/unlock/attach/detach.

Verifies coalescing within 90s, different-user separation, and that
personal/incident forms do NOT get the `activity` key.
"""
import io
import os
import time
import pytest
import requests
from PIL import Image

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL", "").rstrip("/")


def login(payroll, password):
    r = requests.post(f"{BASE_URL}/api/auth/login", json={"payroll_number": payroll, "password": password})
    assert r.status_code == 200, r.text
    return r.json()["access_token"]


def h(tok):
    return {"Authorization": f"Bearer {tok}"}


def jpeg_bytes():
    buf = io.BytesIO()
    Image.new("RGB", (40, 40), (0, 128, 255)).save(buf, format="JPEG", quality=50)
    return buf.getvalue()


@pytest.fixture(scope="module")
def bc_tok():
    return login("100002", "bc123")


@pytest.fixture(scope="module")
def admin_tok():
    return login("100001", "admin123")


class TestSharedActivityTrail:
    state = {}

    def test_01_create_shared_has_shared_entry(self, bc_tok):
        r = requests.post(
            f"{BASE_URL}/api/tactical/shared-ics-forms",
            headers=h(bc_tok),
            json={"code": "201", "incident_label": "TEST trail"},
        )
        assert r.status_code == 200, r.text
        sid = r.json()["id"]
        TestSharedActivityTrail.state["sid"] = sid
        g = requests.get(f"{BASE_URL}/api/tactical/shared-ics-forms/{sid}", headers=h(bc_tok))
        assert g.status_code == 200
        activity = g.json().get("activity", [])
        assert len(activity) == 1, f"expected 1, got {activity}"
        assert activity[0]["kind"] == "shared", activity[0]

    def test_02_two_edits_coalesce(self, bc_tok):
        sid = TestSharedActivityTrail.state["sid"]
        r1 = requests.put(
            f"{BASE_URL}/api/tactical/shared-ics-forms/{sid}",
            headers=h(bc_tok),
            json={"values": {"Incident Name": "A"}, "patch": True},
        )
        assert r1.status_code == 200, r1.text
        r2 = requests.put(
            f"{BASE_URL}/api/tactical/shared-ics-forms/{sid}",
            headers=h(bc_tok),
            json={"values": {"Incident Name": "B", "Date": "x"}, "patch": True},
        )
        assert r2.status_code == 200, r2.text
        g = requests.get(f"{BASE_URL}/api/tactical/shared-ics-forms/{sid}", headers=h(bc_tok))
        acts = g.json().get("activity", [])
        edits = [a for a in acts if a["kind"] == "edit"]
        assert len(edits) == 1, f"expected one coalesced edit, got {edits}"
        fields = {f["name"]: f for f in edits[0].get("fields", [])}
        assert "Incident Name" in fields and fields["Incident Name"]["to"] == "B", fields
        assert "Date" in fields and fields["Date"]["to"] == "x", fields

    def test_03_lock_and_unlock_entries(self, bc_tok):
        sid = TestSharedActivityTrail.state["sid"]
        rl = requests.post(f"{BASE_URL}/api/tactical/shared-ics-forms/{sid}/lock", headers=h(bc_tok), json={"locked": True})
        assert rl.status_code == 200
        ru = requests.post(f"{BASE_URL}/api/tactical/shared-ics-forms/{sid}/lock", headers=h(bc_tok), json={"locked": False})
        assert ru.status_code == 200
        g = requests.get(f"{BASE_URL}/api/tactical/shared-ics-forms/{sid}", headers=h(bc_tok))
        kinds = [a["kind"] for a in g.json().get("activity", [])]
        assert "lock" in kinds and "unlock" in kinds, kinds
        lock_entry = next(a for a in g.json()["activity"] if a["kind"] == "lock")
        assert "lock" in (lock_entry.get("text") or "").lower()

    def test_04_attach_and_detach(self, bc_tok):
        sid = TestSharedActivityTrail.state["sid"]
        up = requests.post(
            f"{BASE_URL}/api/tactical/ics-attachments/shared/{sid}",
            headers=h(bc_tok),
            files={"file": ("trail.jpg", jpeg_bytes(), "image/jpeg")},
        )
        assert up.status_code == 200, up.text
        att_id = up.json()["id"]
        g = requests.get(f"{BASE_URL}/api/tactical/shared-ics-forms/{sid}", headers=h(bc_tok))
        acts = g.json().get("activity", [])
        attach = [a for a in acts if a["kind"] == "attach"]
        assert attach, acts
        assert "trail.jpg" in (attach[-1].get("text") or ""), attach[-1]

        dl = requests.delete(f"{BASE_URL}/api/tactical/ics-attachments/shared/{sid}/{att_id}", headers=h(bc_tok))
        assert dl.status_code == 200
        g2 = requests.get(f"{BASE_URL}/api/tactical/shared-ics-forms/{sid}", headers=h(bc_tok))
        detach = [a for a in g2.json().get("activity", []) if a["kind"] == "detach"]
        assert detach, g2.json().get("activity")

    def test_05_different_user_separate_edit(self, bc_tok, admin_tok):
        sid = TestSharedActivityTrail.state["sid"]
        before = requests.get(f"{BASE_URL}/api/tactical/shared-ics-forms/{sid}", headers=h(bc_tok)).json().get("activity", [])
        n_edits_before = sum(1 for a in before if a["kind"] == "edit")
        r = requests.put(
            f"{BASE_URL}/api/tactical/shared-ics-forms/{sid}",
            headers=h(admin_tok),
            json={"values": {"Incident Name": "C"}, "patch": True},
        )
        assert r.status_code == 200, r.text
        after = requests.get(f"{BASE_URL}/api/tactical/shared-ics-forms/{sid}", headers=h(bc_tok)).json().get("activity", [])
        n_edits_after = sum(1 for a in after if a["kind"] == "edit")
        assert n_edits_after == n_edits_before + 1, f"before={n_edits_before} after={n_edits_after}; activity={after}"
        # last edit by admin
        last_edit = [a for a in after if a["kind"] == "edit"][-1]
        assert last_edit.get("by_id") != before[0].get("by_id") or last_edit.get("by") != before[0].get("by")

    def test_99_cleanup(self, bc_tok):
        sid = TestSharedActivityTrail.state.get("sid")
        if sid:
            requests.delete(f"{BASE_URL}/api/tactical/shared-ics-forms/{sid}", headers=h(bc_tok))


class TestPersonalNoActivity:
    def test_personal_has_no_activity_key(self, bc_tok):
        r = requests.post(f"{BASE_URL}/api/tactical/personal-ics-forms", headers=h(bc_tok), json={"code": "201"})
        pid = r.json()["id"]
        try:
            put = requests.put(
                f"{BASE_URL}/api/tactical/personal-ics-forms/{pid}",
                headers=h(bc_tok),
                json={"values": {"Incident Name": "P"}, "patch": True},
            )
            assert put.status_code == 200
            assert "activity" not in put.json(), put.json()
            g = requests.get(f"{BASE_URL}/api/tactical/personal-ics-forms/{pid}", headers=h(bc_tok))
            assert "activity" not in g.json(), g.json()
        finally:
            requests.delete(f"{BASE_URL}/api/tactical/personal-ics-forms/{pid}", headers=h(bc_tok))

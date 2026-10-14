"""ICS 201 Map / Sketch attachments — incident / personal / shared scopes.

Covers: upload (jpg/pdf/bad type), list, download, delete, filled.pdf page count,
scope restriction to code 201, 6-attachment limit, 10MB size limit, share carry-over,
lock behavior on shared forms, firefighter permissions.
"""
import io
import os
import pytest
import requests
from PIL import Image
from pypdf import PdfReader

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL", "").rstrip("/")
INCIDENT_ID = "008df573-5302-4f06-9dfc-458977edbfa9"
ICS213_PATH = "/app/backend/cache/ics/ICS-213.pdf"
ICS201_PATH = "/app/backend/cache/ics/ICS-201.pdf"


# ---------- helpers ----------
def login(payroll, password):
    r = requests.post(f"{BASE_URL}/api/auth/login", json={"payroll_number": payroll, "password": password})
    assert r.status_code == 200, f"login failed {payroll}: {r.status_code} {r.text}"
    return r.json()["access_token"]


def h(tok):
    return {"Authorization": f"Bearer {tok}"}


def jpeg_bytes(size=(80, 60), color=(255, 0, 0)):
    buf = io.BytesIO()
    Image.new("RGB", size, color).save(buf, format="JPEG", quality=70)
    return buf.getvalue()


# ---------- fixtures ----------
@pytest.fixture(scope="module")
def bc_tok():
    return login("100002", "bc123")


@pytest.fixture(scope="module")
def ff_tok():
    return login("1234", "firefighter123")


@pytest.fixture(scope="module")
def ics201_base_pages():
    return len(PdfReader(ICS201_PATH).pages)


@pytest.fixture(scope="module")
def ics213_pages():
    return len(PdfReader(ICS213_PATH).pages)


# ================== INCIDENT SCOPE ==================
class TestIncidentScope:
    created_ids = []

    def test_01_list_empty(self, bc_tok):
        r = requests.get(f"{BASE_URL}/api/tactical/ics-attachments/incident/{INCIDENT_ID}", headers=h(bc_tok))
        assert r.status_code == 200, r.text
        # Pre-existing attachments possible on long-lived incident; ensure clean baseline
        for att in r.json():
            requests.delete(f"{BASE_URL}/api/tactical/ics-attachments/incident/{INCIDENT_ID}/{att['id']}", headers=h(bc_tok))
        r = requests.get(f"{BASE_URL}/api/tactical/ics-attachments/incident/{INCIDENT_ID}", headers=h(bc_tok))
        assert r.json() == []

    def test_02_upload_jpeg(self, bc_tok):
        r = requests.post(
            f"{BASE_URL}/api/tactical/ics-attachments/incident/{INCIDENT_ID}",
            headers=h(bc_tok),
            files={"file": ("sketch.jpg", jpeg_bytes(), "image/jpeg")},
        )
        assert r.status_code == 200, r.text
        d = r.json()
        for k in ("id", "name", "content_type", "size", "uploaded_by"):
            assert k in d, f"missing {k}: {d}"
        assert d["content_type"] == "image/jpeg"
        assert d["size"] > 0
        TestIncidentScope.created_ids.append(d["id"])

    def test_03_upload_pdf(self, bc_tok):
        with open(ICS213_PATH, "rb") as f:
            r = requests.post(
                f"{BASE_URL}/api/tactical/ics-attachments/incident/{INCIDENT_ID}",
                headers=h(bc_tok),
                files={"file": ("ICS-213.pdf", f.read(), "application/pdf")},
            )
        assert r.status_code == 200, r.text
        TestIncidentScope.created_ids.append(r.json()["id"])

    def test_04_upload_bad_type(self, bc_tok):
        r = requests.post(
            f"{BASE_URL}/api/tactical/ics-attachments/incident/{INCIDENT_ID}",
            headers=h(bc_tok),
            files={"file": ("note.txt", b"hello", "text/plain")},
        )
        assert r.status_code == 400, r.text

    def test_05_download_image(self, bc_tok):
        att_id = TestIncidentScope.created_ids[0]
        r = requests.get(f"{BASE_URL}/api/tactical/ics-attachments/incident/{INCIDENT_ID}/{att_id}", headers=h(bc_tok))
        assert r.status_code == 200
        assert "image/jpeg" in r.headers.get("content-type", "")
        assert len(r.content) == len(jpeg_bytes())

    def test_06_filled_pdf_page_count(self, bc_tok, ics201_base_pages, ics213_pages):
        r = requests.get(
            f"{BASE_URL}/api/tactical/incidents/{INCIDENT_ID}/ics-forms/201/filled.pdf",
            headers=h(bc_tok),
        )
        assert r.status_code == 200, r.text
        pages = len(PdfReader(io.BytesIO(r.content)).pages)
        expected = ics201_base_pages + 1 + ics213_pages
        assert pages == expected, f"got {pages} expected {expected} (base {ics201_base_pages} + 1 img + {ics213_pages} pdf)"

    def test_07_firefighter_cannot_upload_to_incident(self, ff_tok):
        r = requests.post(
            f"{BASE_URL}/api/tactical/ics-attachments/incident/{INCIDENT_ID}",
            headers=h(ff_tok),
            files={"file": ("x.jpg", jpeg_bytes(), "image/jpeg")},
        )
        assert r.status_code == 403, r.text

    def test_99_cleanup(self, bc_tok):
        for aid in TestIncidentScope.created_ids:
            requests.delete(f"{BASE_URL}/api/tactical/ics-attachments/incident/{INCIDENT_ID}/{aid}", headers=h(bc_tok))
        r = requests.get(f"{BASE_URL}/api/tactical/ics-attachments/incident/{INCIDENT_ID}", headers=h(bc_tok))
        assert r.json() == []


# ================== PERSONAL + SHARED SCOPES ==================
class TestPersonalShared:
    state = {}

    def test_01_create_personal_201(self, bc_tok):
        r = requests.post(f"{BASE_URL}/api/tactical/personal-ics-forms", headers=h(bc_tok), json={"code": "201"})
        assert r.status_code == 200, r.text
        TestPersonalShared.state["pid"] = r.json()["id"]

    def test_02_upload_jpg_personal(self, bc_tok):
        pid = TestPersonalShared.state["pid"]
        r = requests.post(
            f"{BASE_URL}/api/tactical/ics-attachments/personal/{pid}",
            headers=h(bc_tok),
            files={"file": ("s.jpg", jpeg_bytes(), "image/jpeg")},
        )
        assert r.status_code == 200, r.text
        TestPersonalShared.state["att_id"] = r.json()["id"]
        r2 = requests.get(f"{BASE_URL}/api/tactical/ics-attachments/personal/{pid}", headers=h(bc_tok))
        assert r2.status_code == 200 and len(r2.json()) == 1

    def test_03_personal_filled_grows_by_1(self, bc_tok, ics201_base_pages):
        pid = TestPersonalShared.state["pid"]
        r = requests.get(f"{BASE_URL}/api/tactical/personal-ics-forms/{pid}/filled.pdf", headers=h(bc_tok))
        assert r.status_code == 200, r.text
        pages = len(PdfReader(io.BytesIO(r.content)).pages)
        assert pages == ics201_base_pages + 1

    def test_04_share_carries_attachments(self, bc_tok):
        pid = TestPersonalShared.state["pid"]
        r = requests.post(
            f"{BASE_URL}/api/tactical/shared-ics-forms",
            headers=h(bc_tok),
            json={"from_personal_id": pid, "incident_label": "TEST attach"},
        )
        assert r.status_code == 200, r.text
        sid = r.json()["id"]
        TestPersonalShared.state["sid"] = sid
        r2 = requests.get(f"{BASE_URL}/api/tactical/ics-attachments/shared/{sid}", headers=h(bc_tok))
        assert r2.status_code == 200 and len(r2.json()) == 1
        att_id = r2.json()[0]["id"]
        TestPersonalShared.state["shared_att_id"] = att_id
        r3 = requests.get(f"{BASE_URL}/api/tactical/ics-attachments/shared/{sid}/{att_id}", headers=h(bc_tok))
        assert r3.status_code == 200
        assert "image" in r3.headers.get("content-type", "")

    def test_05_lock_shared_blocks_write(self, bc_tok):
        sid = TestPersonalShared.state["sid"]
        att_id = TestPersonalShared.state["shared_att_id"]
        r = requests.post(f"{BASE_URL}/api/tactical/shared-ics-forms/{sid}/lock", headers=h(bc_tok), json={"locked": True})
        assert r.status_code == 200, r.text

        up = requests.post(
            f"{BASE_URL}/api/tactical/ics-attachments/shared/{sid}",
            headers=h(bc_tok),
            files={"file": ("x.jpg", jpeg_bytes(), "image/jpeg")},
        )
        assert up.status_code == 423, up.text

        dl = requests.delete(f"{BASE_URL}/api/tactical/ics-attachments/shared/{sid}/{att_id}", headers=h(bc_tok))
        assert dl.status_code == 423, dl.text

        gl = requests.get(f"{BASE_URL}/api/tactical/ics-attachments/shared/{sid}", headers=h(bc_tok))
        assert gl.status_code == 200

    def test_06_unlock_then_delete(self, bc_tok):
        sid = TestPersonalShared.state["sid"]
        att_id = TestPersonalShared.state["shared_att_id"]
        requests.post(f"{BASE_URL}/api/tactical/shared-ics-forms/{sid}/lock", headers=h(bc_tok), json={"locked": False})
        dl = requests.delete(f"{BASE_URL}/api/tactical/ics-attachments/shared/{sid}/{att_id}", headers=h(bc_tok))
        assert dl.status_code == 200

    def test_99_cleanup(self, bc_tok):
        sid = TestPersonalShared.state.get("sid")
        pid = TestPersonalShared.state.get("pid")
        if sid:
            requests.delete(f"{BASE_URL}/api/tactical/shared-ics-forms/{sid}", headers=h(bc_tok))
        if pid:
            requests.delete(f"{BASE_URL}/api/tactical/personal-ics-forms/{pid}", headers=h(bc_tok))


# ================== SCOPE RESTRICTION (only 201) ==================
class TestOnly201:
    def test_personal_214_rejects_upload(self, bc_tok):
        r = requests.post(f"{BASE_URL}/api/tactical/personal-ics-forms", headers=h(bc_tok), json={"code": "214"})
        assert r.status_code == 200
        pid = r.json()["id"]
        try:
            up = requests.post(
                f"{BASE_URL}/api/tactical/ics-attachments/personal/{pid}",
                headers=h(bc_tok),
                files={"file": ("x.jpg", jpeg_bytes(), "image/jpeg")},
            )
            assert up.status_code == 400
            assert "only available on ICS 201" in up.text
        finally:
            requests.delete(f"{BASE_URL}/api/tactical/personal-ics-forms/{pid}", headers=h(bc_tok))


# ================== LIMITS ==================
class TestLimits:
    def test_six_plus_one_rejected(self, bc_tok):
        r = requests.post(f"{BASE_URL}/api/tactical/personal-ics-forms", headers=h(bc_tok), json={"code": "201"})
        pid = r.json()["id"]
        try:
            for i in range(6):
                rr = requests.post(
                    f"{BASE_URL}/api/tactical/ics-attachments/personal/{pid}",
                    headers=h(bc_tok),
                    files={"file": (f"a{i}.jpg", jpeg_bytes(color=(i * 30, 0, 0)), "image/jpeg")},
                )
                assert rr.status_code == 200, f"upload {i}: {rr.status_code} {rr.text}"
            seventh = requests.post(
                f"{BASE_URL}/api/tactical/ics-attachments/personal/{pid}",
                headers=h(bc_tok),
                files={"file": ("a7.jpg", jpeg_bytes(), "image/jpeg")},
            )
            assert seventh.status_code == 400
            assert "Up to 6" in seventh.text
        finally:
            requests.delete(f"{BASE_URL}/api/tactical/personal-ics-forms/{pid}", headers=h(bc_tok))

    def test_oversize_rejected(self, bc_tok):
        r = requests.post(f"{BASE_URL}/api/tactical/personal-ics-forms", headers=h(bc_tok), json={"code": "201"})
        pid = r.json()["id"]
        try:
            big = os.urandom(int(10.5 * 1024 * 1024))
            up = requests.post(
                f"{BASE_URL}/api/tactical/ics-attachments/personal/{pid}",
                headers=h(bc_tok),
                files={"file": ("big.png", big, "image/png")},
            )
            assert up.status_code == 400, up.text
            assert "10 MB" in up.text or "too large" in up.text.lower()
        finally:
            requests.delete(f"{BASE_URL}/api/tactical/personal-ics-forms/{pid}", headers=h(bc_tok))


# ================== PERMISSIONS: firefighter on own personal + shared ==================
class TestFirefighterPermissions:
    state = {}

    def test_01_firefighter_own_personal(self, ff_tok):
        r = requests.post(f"{BASE_URL}/api/tactical/personal-ics-forms", headers=h(ff_tok), json={"code": "201"})
        assert r.status_code == 200
        pid = r.json()["id"]
        TestFirefighterPermissions.state["pid"] = pid
        up = requests.post(
            f"{BASE_URL}/api/tactical/ics-attachments/personal/{pid}",
            headers=h(ff_tok),
            files={"file": ("x.jpg", jpeg_bytes(), "image/jpeg")},
        )
        assert up.status_code == 200, up.text

    def test_02_firefighter_can_upload_to_shared(self, bc_tok, ff_tok):
        # BC creates a personal + shares it
        rp = requests.post(f"{BASE_URL}/api/tactical/personal-ics-forms", headers=h(bc_tok), json={"code": "201"})
        pid_bc = rp.json()["id"]
        rs = requests.post(
            f"{BASE_URL}/api/tactical/shared-ics-forms",
            headers=h(bc_tok),
            json={"from_personal_id": pid_bc, "incident_label": "TEST ff upload"},
        )
        sid = rs.json()["id"]
        TestFirefighterPermissions.state["bc_pid"] = pid_bc
        TestFirefighterPermissions.state["sid"] = sid
        up = requests.post(
            f"{BASE_URL}/api/tactical/ics-attachments/shared/{sid}",
            headers=h(ff_tok),
            files={"file": ("y.jpg", jpeg_bytes(color=(0, 255, 0)), "image/jpeg")},
        )
        assert up.status_code == 200, up.text

    def test_99_cleanup(self, bc_tok, ff_tok):
        pid = TestFirefighterPermissions.state.get("pid")
        if pid:
            requests.delete(f"{BASE_URL}/api/tactical/personal-ics-forms/{pid}", headers=h(ff_tok))
        sid = TestFirefighterPermissions.state.get("sid")
        if sid:
            requests.delete(f"{BASE_URL}/api/tactical/shared-ics-forms/{sid}", headers=h(bc_tok))
        bc_pid = TestFirefighterPermissions.state.get("bc_pid")
        if bc_pid:
            requests.delete(f"{BASE_URL}/api/tactical/personal-ics-forms/{bc_pid}", headers=h(bc_tok))

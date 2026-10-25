"""Iter74: hazmat meter readings (flags/timeline/RBAC), shared-UN NIOSH no-guess on board, worksheet NIOSH row, Chief NIOSH readback."""
import os
import requests
import pytest

API = os.environ.get("REACT_APP_BACKEND_URL") or open("/app/frontend/.env").read().split("REACT_APP_BACKEND_URL=")[1].splitlines()[0].strip()
API = API.rstrip("/")
S = {}


def login(p, pw):
    r = requests.post(f"{API}/api/auth/login", json={"payroll_number": p, "password": pw})
    if r.status_code != 200:
        return None
    return {"Authorization": f"Bearer {r.json().get('access_token')}"}


@pytest.fixture(scope="module")
def board():
    H = login("100001", "admin123")
    inc = requests.post(f"{API}/api/tactical/incidents", json={"date": "2026-06-10", "address": "TEST_iter74 meter", "template": "standard", "incident_type": "Hazmat"}, headers=H).json()
    base = f"{API}/api/tactical/incidents/{inc['id']}"
    S.update(H=H, base=base, id=inc["id"])
    yield S
    requests.post(f"{base}/terminate", headers=H)
    requests.delete(base, headers=H)


def voice(t):
    return requests.post(f"{API}/api/voice-command/parse", headers=S["H"], data={"date": "2026-06-10", "transcript": t, "page": "tactical", "incident_id": S["id"]}, timeout=90).json()


# Shared UN numbers: no guess, name disambiguates
def test_shared_un_on_board(board):
    d = requests.patch(f"{S['base']}/hazmat/field?tz=-300", json={"section": "material", "field": "product", "text": "Diesel fuel · UN 1993"}, headers=S["H"]).json()
    assert d["hazmat"]["niosh"]["source"] == "Typical SDS values"  # shared UN → no NIOSH guess; diesel comes from the mixtures table
    d = requests.patch(f"{S['base']}/hazmat/field?tz=-300", json={"section": "material", "field": "product", "text": "Isophorone · UN 1993"}, headers=S["H"]).json()
    assert d["hazmat"]["niosh"]["name"] == "Isophorone"


# Ammonia identified → NIOSH attached
def test_ammonia_identify(board):
    d = requests.patch(f"{S['base']}/hazmat/field?tz=-300", json={"section": "material", "field": "product", "text": "Anhydrous ammonia · UN 1005"}, headers=S["H"]).json()
    assert d["hazmat"]["niosh"]["name"] == "Ammonia"


def test_meter_empty_400(board):
    r = requests.post(f"{S['base']}/hazmat/meter", json={}, headers=S["H"])
    assert r.status_code == 400


def test_meter_clean(board):
    ok = requests.post(f"{S['base']}/hazmat/meter", json={"lel": 2, "ppm": 25, "o2": 20.9, "note": "Alpha door"}, headers=S["H"]).json()
    assert ok["hazmat"]["meters"][-1]["flags"] == []
    assert ok["timeline"][-1]["text"] == "METER — 2% LEL · 25 ppm · O2 20.9% @ Alpha door"
    assert ok["timeline"][-1]["type"] == "note"


def test_meter_flagged(board):
    bad = requests.post(f"{S['base']}/hazmat/meter", json={"lel": 12, "ppm": 350, "o2": 18.9, "co": 40, "h2s": 12}, headers=S["H"]).json()
    r = bad["hazmat"]["meters"][-1]
    assert len(r["flags"]) == 5, r["flags"]
    assert bad["timeline"][-1]["type"] == "alert" and "⚠" in bad["timeline"][-1]["text"]
    S["bad_id"] = r["id"]


def test_meter_o2_enriched_and_boundaries(board):
    d = requests.post(f"{S['base']}/hazmat/meter", json={"o2": 23.5, "lel": 9.9, "co": 34, "h2s": 9.9, "ppm": 299}, headers=S["H"]).json()
    assert d["hazmat"]["meters"][-1]["flags"] == []
    d = requests.post(f"{S['base']}/hazmat/meter", json={"o2": 24}, headers=S["H"]).json()
    m = d["hazmat"]["meters"][-1]
    assert len(m["flags"]) == 1 and "enriched" in m["flags"][0]
    requests.delete(f"{S['base']}/hazmat/meter/{m['id']}", headers=S["H"])
    prev = d["hazmat"]["meters"][-2]
    requests.delete(f"{S['base']}/hazmat/meter/{prev['id']}", headers=S["H"])


def test_firefighter_403(board):
    FH = login("1234", "firefighter123")
    if not FH:
        pytest.skip("firefighter login failed")
    r = requests.post(f"{S['base']}/hazmat/meter", json={"lel": 1}, headers=FH)
    assert r.status_code == 403
    r = requests.delete(f"{S['base']}/hazmat/meter/{S['bad_id']}", headers=FH)
    assert r.status_code == 403


def test_worksheet_pdf_niosh(board):
    import fitz
    pdf = requests.get(f"{S['base']}/hazmat/worksheet.pdf", headers=S["H"])
    assert pdf.status_code == 200
    txt = "".join(p.get_text() for p in fitz.open(stream=pdf.content, filetype="pdf"))
    for s in ("NIOSH", "15%", "28%", "300 ppm"):
        assert s in txt, s


def test_voice_idlh(board):
    p = voice("Chief, what's the IDLH for this product?")
    assert p["intent"] == "question" and "300" in (p.get("answer") or ""), p


def test_voice_lel_uel(board):
    p = voice("Chief, what's the LEL and UEL")
    assert p["intent"] == "question", p
    a = p.get("answer") or ""
    assert "15" in a and "28" in a, p


def test_voice_status_mentions_meter_alert(board):
    # latest reading is the flagged one (clean boundaries were deleted)
    p = voice("Chief, status")
    a = (p.get("answer") or "").lower()
    print(a)
    assert p["intent"] == "question" and ("meter" in a or "lel" in a or "alert" in a), p


def test_meter_delete(board):
    d = requests.delete(f"{S['base']}/hazmat/meter/{S['bad_id']}", headers=S["H"]).json()
    assert all(m["id"] != S["bad_id"] for m in d["hazmat"]["meters"])
    g = requests.get(S["base"], headers=S["H"]).json()
    assert all(m["id"] != S["bad_id"] for m in g["hazmat"]["meters"])

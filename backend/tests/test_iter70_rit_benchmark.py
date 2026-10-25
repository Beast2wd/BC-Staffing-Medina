"""RIT Established benchmark: auto-stamped when a company is assigned to RIT (structure + hazmat), flagged vacant when RIT empties."""
import os
import requests

API = os.environ.get("API_URL") or open("/app/frontend/.env").read().split("REACT_APP_BACKEND_URL=")[1].splitlines()[0].strip()
H = {}


def setup_module(_):
    r = requests.post(f"{API}/api/auth/login", json={"payroll_number": "100001", "password": "admin123"})
    r.raise_for_status()
    H["Authorization"] = f"Bearer {r.json().get('access_token') or r.json().get('token')}"


def _board(kind=None):
    body = {"date": "2026-06-10", "address": f"RIT bench {kind or 'structure'}", "template": "standard"}
    if kind:
        body["incident_type"] = kind
    inc = requests.post(f"{API}/api/tactical/incidents", json=body, headers=H).json()
    return inc, f"{API}/api/tactical/incidents/{inc['id']}"


def _cleanup(base):
    requests.post(f"{base}/terminate", headers=H)
    requests.delete(base, headers=H)


def _group(inc, pred):
    return next(g for g in inc["groups"] if pred(g["name"]))


def test_structure_rit_established():
    inc, base = _board()
    try:
        keys = [k["key"] for k in requests.get(f"{API}/api/tactical/benchmark-keys", headers=H).json()]
        assert keys == ["360", "rit", "supply", "utilities", "water", "primary", "secondary", "control", "loss"]
        rit, attack = _group(inc, lambda n: n == "RIT"), _group(inc, lambda n: n == "Fire Attack")
        u1, u2 = inc["units"][0], inc["units"][1]
        requests.post(f"{base}/units/{u2['id']}/assign", json={"group_id": attack["id"]}, headers=H).raise_for_status()
        # benchmarks are unlocked — a manual RIT stamp works any time (toggle twice to leave it clear for the auto-stamp check)
        assert requests.post(f"{base}/benchmarks/rit/toggle", headers=H).status_code == 200
        assert requests.post(f"{base}/benchmarks/rit/toggle", headers=H).status_code == 200
        d = requests.post(f"{base}/units/{u1['id']}/assign", json={"group_id": rit["id"]}, headers=H).json()
        rb = next(b for b in d["benchmarks"] if b["key"] == "rit")
        assert rb["label"] == "RIT Established" and rb["at"] and rb.get("auto") is True
        assert d["timeline"][-1]["text"].startswith("BENCHMARK — RIT Established — ") and u1["name"] in d["timeline"][-1]["text"]
        # second company into RIT: no duplicate stamp
        d2 = requests.post(f"{base}/units/{inc['units'][2]['id']}/assign", json={"group_id": rit["id"]}, headers=H).json()
        assert len([b for b in d2["benchmarks"] if b["key"] == "rit"]) == 1
        # both leave → benchmark stays, RIT VACANT logged once the last one leaves
        d3 = requests.post(f"{base}/units/{u1['id']}/assign", json={"group_id": attack["id"]}, headers=H).json()
        assert not any("VACANT" in e["text"] for e in d3["timeline"])
        d4 = requests.post(f"{base}/units/{inc['units'][2]['id']}/assign", json={"group_id": "released"}, headers=H).json()
        assert any(b["key"] == "rit" for b in d4["benchmarks"])
        assert d4["timeline"][-1]["text"] == "RIT VACANT — assign another company to RIT"
        # re-staffing RIT does not re-stamp (already there) and does not log vacant
        d5 = requests.post(f"{base}/units/{u1['id']}/assign", json={"group_id": rit["id"]}, headers=H).json()
        assert len([b for b in d5["benchmarks"] if b["key"] == "rit"]) == 1 and "VACANT" not in d5["timeline"][-1]["text"]
        pdf = requests.get(f"{base}/structure/worksheet.pdf", headers=H)
        assert pdf.status_code == 200 and pdf.content[:4] == b"%PDF"
    finally:
        _cleanup(base)


def test_hazmat_rit_backup_established():
    inc, base = _board("Hazmat")
    try:
        rit = _group(inc, lambda n: "RIT" in n.upper() or "BACKUP" in n.upper())
        d = requests.post(f"{base}/units/{inc['units'][0]['id']}/assign", json={"group_id": rit["id"]}, headers=H).json()
        rb = next(b for b in d["benchmarks"] if b["key"] == "rit")
        assert rb["label"] == "RIT Established"
        pdf = requests.get(f"{base}/hazmat/worksheet.pdf", headers=H)
        assert pdf.status_code == 200 and pdf.content[:4] == b"%PDF"
    finally:
        _cleanup(base)


def test_hazmat_product_typed_stamps_identified():
    inc, base = _board("Hazmat")
    try:
        d = requests.patch(f"{base}/hazmat/field", json={"section": "material", "field": "un", "text": "1005"}, headers=H).json()
        assert not any(b["key"] == "identify" for b in d["benchmarks"])  # UN alone is not the product
        d = requests.patch(f"{base}/hazmat/field", json={"section": "material", "field": "product", "text": "Anhydrous ammonia"}, headers=H).json()
        b = next(b for b in d["benchmarks"] if b["key"] == "identify")
        assert b["label"] == "Identify the Problem" and b.get("auto") is True
        assert d["timeline"][-1]["text"] == "BENCHMARK — Identify the Problem — Anhydrous ammonia"
        d2 = requests.patch(f"{base}/hazmat/field", json={"section": "material", "field": "product", "text": "Chlorine"}, headers=H).json()
        assert len([b for b in d2["benchmarks"] if b["key"] == "identify"]) == 1  # no duplicate on edit
        assert requests.get(f"{base}/hazmat/worksheet.pdf", headers=H).status_code == 200
    finally:
        _cleanup(base)

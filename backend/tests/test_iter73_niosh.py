"""NIOSH Pocket Guide: lookup endpoint, PDF, and attachment to the hazmat board on product identification."""
import os
import sys
import requests

sys.path.insert(0, "/app/backend")
from services import niosh_service  # noqa: E402

API = os.environ.get("API_URL") or open("/app/frontend/.env").read().split("REACT_APP_BACKEND_URL=")[1].splitlines()[0].strip()
H = {}


def setup_module(_):
    r = requests.post(f"{API}/api/auth/login", json={"payroll_number": "100001", "password": "admin123"})
    r.raise_for_status()
    H["Authorization"] = f"Bearer {r.json().get('access_token') or r.json().get('token')}"


def test_parsed_dataset():
    assert len(niosh_service.ENTRIES) > 600
    amm = niosh_service.find("1005", "Anhydrous ammonia · UN 1005")
    assert amm["name"] == "Ammonia" and amm["lel"] == "15%" and amm["uel"] == "28%" and amm["idlh"] == "300 ppm" and amm["page"] == 45
    gas = niosh_service.find("1203", None)
    assert gas["name"] == "Gasoline" and gas["lel"] == "1.4%" and gas["flp"]
    assert niosh_service.find(None, "Chlorine")["lel"] == "NA"
    assert niosh_service.find(None, "zzzz") is None
    assert [e["name"] for e in niosh_service.search("benz")][0] == "Benzene"


def test_lookup_endpoint_and_pdf():
    r = requests.get(f"{API}/api/tactical/niosh", params={"un": "1005", "q": "Anhydrous ammonia"}, headers=H).json()
    assert r["entry"]["name"] == "Ammonia" and r["jumps"][0][0] == "Chemicals" and "NIOSH" in r["source"]
    r2 = requests.get(f"{API}/api/tactical/niosh", params={"q": "acet"}, headers=H).json()
    assert r2["matches"] and r2["matches"][0]["name"].lower().startswith("acet")
    pdf = requests.get(f"{API}/api/tactical/niosh/guide.pdf", headers=H)
    assert pdf.status_code == 200 and pdf.content[:4] == b"%PDF" and len(pdf.content) > 1_000_000


def test_product_identification_attaches_niosh():
    inc = requests.post(f"{API}/api/tactical/incidents", json={"date": "2026-06-10", "address": "NIOSH test", "template": "standard", "incident_type": "Hazmat"}, headers=H).json()
    base = f"{API}/api/tactical/incidents/{inc['id']}"
    try:
        d = requests.patch(f"{base}/hazmat/field?tz=-300", json={"section": "material", "field": "product", "text": "Gasoline · UN 1203"}, headers=H).json()
        n = d["hazmat"]["niosh"]
        assert n["name"] == "Gasoline" and n["lel"] == "1.4%" and n["uel"] == "7.6%" and n["page"]
        d2 = requests.patch(f"{base}/hazmat/field", json={"section": "material", "field": "product", "text": "mystery goo"}, headers=H).json()
        assert d2["hazmat"]["niosh"] is None  # unknown product → no stale NIOSH numbers
    finally:
        requests.post(f"{base}/terminate", headers=H)
        requests.delete(base, headers=H)

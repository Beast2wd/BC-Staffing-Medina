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
        assert d2["hazmat"]["niosh"]["missing"] is True  # unknown product → no stale NIOSH numbers
    finally:
        requests.post(f"{base}/terminate", headers=H)
        requests.delete(base, headers=H)


def test_erg_names_and_synonyms_match():
    cases = {("1005", "Ammonia, anhydrous · UN 1005"): "Ammonia", ("1789", "Hydrochloric acid · UN 1789"): "Hydrogen chloride", ("1170", "Ethanol · UN 1170"): "Ethyl alcohol",
             ("1075", "Petroleum gases, liquefied · UN 1075"): "L.P.G.", (None, "Anhydrous ammonia"): "Ammonia", ("2014", "Hydrogen peroxide, aqueous solution · UN 2014"): "Hydrogen peroxide",
             ("2809", "Mercury · UN 2809"): "Mercury compounds [except (organo) alkyls] (as Hg)", ("1086", "Vinyl chloride, stabilized · UN 1086"): "Vinyl chloride", (None, "Xylenes"): "m-Xylene"}
    for (un, name), want in cases.items():
        got = niosh_service.find(un, name)
        assert got and got["name"] == want, (name, got and got["name"])
    assert niosh_service.find("1202", "Diesel fuel · UN 1202") is None  # not in the NPG


def test_generic_un_has_no_guess():
    assert niosh_service.find("1993", "Diesel fuel · UN 1993") is None  # several NIOSH chemicals share UN 1993
    assert niosh_service.find("1993", "Isophorone · UN 1993")["name"] == "Isophorone"  # name disambiguates a shared UN
    assert niosh_service.num("Ca [2000 ppm]") == 2000 and niosh_service.num("N.D.") is None


def test_meter_readings_flags_and_worksheet():
    inc = requests.post(f"{API}/api/tactical/incidents", json={"date": "2026-06-10", "address": "meter test", "template": "standard", "incident_type": "Hazmat"}, headers=H).json()
    base = f"{API}/api/tactical/incidents/{inc['id']}"
    try:
        requests.patch(f"{base}/hazmat/field?tz=-300", json={"section": "material", "field": "product", "text": "Anhydrous ammonia · UN 1005"}, headers=H).raise_for_status()
        assert requests.post(f"{base}/hazmat/meter", json={"note": "x"}, headers=H).status_code == 400
        ok = requests.post(f"{base}/hazmat/meter", json={"lel": 2, "ppm": 25, "o2": 20.9, "note": "Alpha door"}, headers=H).json()
        r = ok["hazmat"]["meters"][-1]
        assert r["flags"] == [] and ok["timeline"][-1]["text"].startswith("METER — 2% LEL · 25 ppm · O2 20.9% @ Alpha door") and ok["timeline"][-1]["type"] == "note"
        bad = requests.post(f"{base}/hazmat/meter", json={"lel": 12, "ppm": 350, "o2": 18.9, "co": 40, "h2s": 12}, headers=H).json()
        r = bad["hazmat"]["meters"][-1]
        assert len(r["flags"]) == 5 and "10% action level" in r["flags"][0] and "IDLH 300 ppm" in r["flags"][1] and "deficient" in r["flags"][2]
        assert bad["timeline"][-1]["type"] == "alert" and "⚠" in bad["timeline"][-1]["text"]
        pdf = requests.get(f"{base}/hazmat/worksheet.pdf", headers=H)
        assert pdf.status_code == 200
        import fitz
        txt = fitz.open(stream=pdf.content, filetype="pdf")[0].get_text()
        assert "NIOSH" in txt and "15%" in txt and "28%" in txt and "300 ppm" in txt
        d = requests.delete(f"{base}/hazmat/meter/{r['id']}", headers=H).json()
        assert len(d["hazmat"]["meters"]) == 1
        # Chief knows the NIOSH numbers and the last reading
        p = requests.post(f"{API}/api/voice-command/parse", headers=H, data={"date": "2026-06-10", "transcript": "Chief, what's the IDLH for this product?", "page": "tactical", "incident_id": inc["id"]}).json()
        assert p["intent"] == "question" and "300" in (p.get("answer") or ""), p
    finally:
        requests.post(f"{base}/terminate", headers=H)
        requests.delete(base, headers=H)


def test_fallbacks_for_products_outside_the_npg():
    inc = requests.post(f"{API}/api/tactical/incidents", json={"date": "2026-06-10", "address": "fallback test", "template": "standard", "incident_type": "Hazmat"}, headers=H).json()
    base = f"{API}/api/tactical/incidents/{inc['id']}"
    try:
        d = requests.patch(f"{base}/hazmat/field?tz=-300", json={"section": "material", "field": "product", "text": "Diesel fuel · UN 1202"}, headers=H).json()
        n = d["hazmat"]["niosh"]
        assert n["source"] == "Typical SDS values" and n["lel"] == "0.6%" and n["page"] is None
        d = requests.patch(f"{base}/hazmat/field?tz=-300", json={"section": "material", "field": "product", "text": "Sodium nitrite · UN 1500"}, headers=H).json()
        n = d["hazmat"]["niosh"]
        assert n["source"] == "PubChem" and n["name"] == "Sodium Nitrite" and (n.get("sp_gr") or n.get("bp"))
        d = requests.patch(f"{base}/hazmat/field?tz=-300", json={"section": "material", "field": "product", "text": "Unobtainium slurry"}, headers=H).json()
        assert d["hazmat"]["niosh"]["missing"] is True
        assert requests.get(f"{base}/hazmat/worksheet.pdf", headers=H).status_code == 200
    finally:
        requests.post(f"{base}/terminate", headers=H)
        requests.delete(base, headers=H)

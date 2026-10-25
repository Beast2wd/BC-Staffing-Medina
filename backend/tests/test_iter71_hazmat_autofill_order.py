"""Hazmat auto-fill + auto-stamps and department benchmark order."""
import os
import requests

API = os.environ.get("API_URL") or open("/app/frontend/.env").read().split("REACT_APP_BACKEND_URL=")[1].splitlines()[0].strip()
H = {}


def setup_module(_):
    r = requests.post(f"{API}/api/auth/login", json={"payroll_number": "100001", "password": "admin123"})
    r.raise_for_status()
    H["Authorization"] = f"Bearer {r.json().get('access_token') or r.json().get('token')}"


def _hazmat():
    inc = requests.post(f"{API}/api/tactical/incidents", json={"date": "2026-06-10", "address": "ERG autofill test", "template": "standard", "incident_type": "Hazmat"}, headers=H).json()
    return inc, f"{API}/api/tactical/incidents/{inc['id']}"


def _cleanup(base):
    requests.post(f"{base}/terminate", headers=H)
    requests.delete(base, headers=H)


def _bench(inc, key):
    return next((b for b in inc["benchmarks"] if b["key"] == key), None)


def test_product_autofills_erg_and_weather_refreshes_zones():
    inc, base = _hazmat()
    try:
        # UN in the product text → exact material
        d = requests.patch(f"{base}/hazmat/field?tz=-300", json={"section": "material", "field": "product", "text": "Anhydrous ammonia · UN 1005"}, headers=H).json()
        h = d["hazmat"]
        assert h["material"]["un"] == "1005" and h["material"]["guide"].startswith("ERG Guide 125")
        assert h["zones"]["isolation"].startswith("Small spill: isolate") and h["zones"]["protective"].startswith("NOW (")
        assert _bench(d, "identify") and h["erg"]["un"] == "1005"
        assert any(e["text"].startswith("ERG — Guide 125") for e in d["timeline"])
        # weather stamp → wind/downwind + protective refreshed for day/night
        w = requests.post(f"{base}/brush/weather?tz=-300", json={"temp": "80°F", "rh": "40%", "wind": "SE 12 mph"}, headers=H).json()
        assert w["hazmat"]["zones"]["wind"].startswith("SE 12 mph → downwind NW")
        assert w["hazmat"]["zones"]["protective"].startswith("NOW (")
        # typed name with several ERG matches → saved, nothing filled
        d2 = requests.patch(f"{base}/hazmat/field", json={"section": "material", "field": "product", "text": "acid"}, headers=H).json()
        assert d2["hazmat"]["material"]["product"] == "acid" and d2["hazmat"]["material"]["un"] == "1005"  # previous fill kept
        # PPE team → stamps PPE Level Selected once
        p = requests.patch(f"{base}/hazmat/ppe", json={"level": "B", "team": "Entry team 1"}, headers=H).json()
        assert _bench(p, "ppe") and _bench(p, "ppe")["auto"] is True and p["timeline"][-1]["text"].startswith("BENCHMARK — Select PPE — Level B")
        p2 = requests.patch(f"{base}/hazmat/ppe", json={"level": "A", "team": "Entry team 2"}, headers=H).json()
        assert len([b for b in p2["benchmarks"] if b["key"] == "ppe"]) == 1
        # zones: all three → Site Isolated stamped
        for z in ("hot", "warm"):
            zz = requests.post(f"{base}/hazmat/zones/{z}/toggle", headers=H).json()
            assert not _bench(zz, "isolate")
        zz = requests.post(f"{base}/hazmat/zones/cold/toggle", headers=H).json()
        assert _bench(zz, "isolate") and zz["timeline"][-1]["text"] == "BENCHMARK — Site Management & Control — hot, warm and cold zones set"
        assert requests.get(f"{base}/hazmat/worksheet.pdf", headers=H).status_code == 200
    finally:
        _cleanup(base)


def test_typed_unique_name_autofills():
    inc, base = _hazmat()
    try:
        d = requests.patch(f"{base}/hazmat/field?tz=-300", json={"section": "material", "field": "product", "text": "Chlorine"}, headers=H).json()
        assert d["hazmat"]["material"]["un"] == "1017" and _bench(d, "identify")
    finally:
        _cleanup(base)


def test_benchmark_order_setting():
    default = [k["key"] for k in requests.get(f"{API}/api/tactical/benchmark-keys?kind=hazmat", headers=H).json()]
    assert default[0] == "isolate" and default[1] == "identify"
    bad = requests.put(f"{API}/api/tactical/settings", json={"benchmark_order": {"hazmat": ["identify", "ppe"]}}, headers=H)
    assert bad.status_code == 400
    new = list(reversed(default))
    try:
        r = requests.put(f"{API}/api/tactical/settings", json={"benchmark_order": {"hazmat": new}}, headers=H)
        assert r.status_code == 200 and r.json()["benchmark_order"]["hazmat"] == new
        assert [k["key"] for k in requests.get(f"{API}/api/tactical/benchmark-keys?kind=hazmat", headers=H).json()] == new
        assert [k["key"] for k in requests.get(f"{API}/api/tactical/benchmark-keys?kind=structure", headers=H).json()][0] == "360"  # untouched kind
        inc, base = _hazmat()
        try:
            assert requests.get(f"{base}/hazmat/worksheet.pdf", headers=H).status_code == 200
        finally:
            _cleanup(base)
    finally:
        requests.put(f"{API}/api/tactical/settings", json={"benchmark_order": {}}, headers=H)

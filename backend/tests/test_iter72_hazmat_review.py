"""Iter72 review: ERG autofill edge cases, zone toggle dedupe, weather auto, benchmark-order validation/RBAC, worksheets."""
import os
import requests

API = os.environ.get("REACT_APP_BACKEND_URL") or open("/app/frontend/.env").read().split("REACT_APP_BACKEND_URL=")[1].splitlines()[0].strip()
API = API.rstrip("/")
H = {}
BC = {}


def _login(p, pw):
    r = requests.post(f"{API}/api/auth/login", json={"payroll_number": p, "password": pw})
    return r


def setup_module(_):
    r = _login("100001", "admin123")
    r.raise_for_status()
    H["Authorization"] = f"Bearer {r.json().get('access_token')}"
    b = _login("100002", "bc123")
    if b.status_code == 200:
        BC["Authorization"] = f"Bearer {b.json().get('access_token')}"


def _inc(kind="Hazmat"):
    inc = requests.post(f"{API}/api/tactical/incidents", json={"date": "2026-06-10", "address": "TEST_iter72", "template": "standard", "incident_type": kind}, headers=H).json()
    return inc, f"{API}/api/tactical/incidents/{inc['id']}"


def _cleanup(base):
    requests.post(f"{base}/terminate", headers=H)
    requests.delete(base, headers=H)


def _bench(inc, key):
    return [b for b in inc["benchmarks"] if b["key"] == key]


# ERG: ambiguous names never fill
def test_acid_and_propane_no_fill():
    inc, base = _inc()
    try:
        d = requests.patch(f"{base}/hazmat/field?tz=-300", json={"section": "material", "field": "product", "text": "acid"}, headers=H).json()
        assert d["hazmat"]["material"]["product"] == "acid"
        assert not d["hazmat"]["material"].get("un")
        assert not (d["hazmat"].get("zones") or {}).get("isolation")
        d = requests.patch(f"{base}/hazmat/field?tz=-300", json={"section": "material", "field": "product", "text": "Propane"}, headers=H).json()
        assert d["hazmat"]["material"]["product"] == "Propane"
        assert not d["hazmat"]["material"].get("un"), d["hazmat"]["material"]
        # identify still stamped (product on board) once
        assert len(_bench(d, "identify")) == 1
    finally:
        _cleanup(base)


# ERG: UN in text with night tz flips protective value label, guide filled, timeline entry
def test_un_text_fill_and_tz():
    inc, base = _inc()
    try:
        d = requests.patch(f"{base}/hazmat/field?tz=-300", json={"section": "material", "field": "product", "text": "Anhydrous ammonia · UN 1005"}, headers=H).json()
        h = d["hazmat"]
        assert h["material"]["un"] == "1005" and h["material"]["guide"].startswith("ERG Guide 125")
        assert h["zones"]["protective"].startswith("NOW (")
        assert any(e["text"].startswith("ERG — Guide 125 + Table 1 distances") for e in d["timeline"])
        # weather wind with SE → downwind NW, with Z clock
        w = requests.post(f"{base}/brush/weather?tz=-300", json={"wind": "SE 12 mph", "temp": "80°F"}, headers=H).json()
        zw = w["hazmat"]["zones"]["wind"]
        assert zw.startswith("SE 12 mph → downwind NW (") and zw.endswith("Z)")
        assert w["hazmat"]["zones"]["protective"].startswith("NOW (")
        a = requests.post(f"{base}/brush/weather/auto?tz=-300", headers=H)
        assert a.status_code in (200, 400, 502, 503), a.text
        if a.status_code == 200:
            assert "downwind" in a.json()["hazmat"]["zones"]["wind"] or a.json()["hazmat"]["zones"]["wind"]
        print("weather auto:", a.status_code, a.text[:200])
    finally:
        _cleanup(base)


# Zones: toggle off/on after isolate does not duplicate benchmark
def test_zone_toggle_no_duplicate():
    inc, base = _inc()
    try:
        for z in ("hot", "warm", "cold"):
            d = requests.post(f"{base}/hazmat/zones/{z}/toggle", headers=H).json()
        assert len(_bench(d, "isolate")) == 1
        assert d["timeline"][-1]["text"] == "BENCHMARK — Site Management & Control — hot, warm and cold zones set"
        d = requests.post(f"{base}/hazmat/zones/warm/toggle", headers=H).json()
        assert not d["hazmat"]["zones"].get("warm")
        d = requests.post(f"{base}/hazmat/zones/warm/toggle", headers=H).json()
        assert len(_bench(d, "isolate")) == 1
        assert requests.post(f"{base}/hazmat/zones/bogus/toggle", headers=H).status_code == 404
    finally:
        _cleanup(base)


# PPE auto-stamp
def test_ppe_autostamp_once():
    inc, base = _inc()
    try:
        p = requests.patch(f"{base}/hazmat/ppe", json={"level": "B", "team": "Entry 1"}, headers=H).json()
        b = _bench(p, "ppe")
        assert len(b) == 1 and b[0]["auto"] is True
        assert p["timeline"][-1]["text"] == "BENCHMARK — Select PPE — Level B: Entry 1"
        p = requests.patch(f"{base}/hazmat/ppe", json={"level": "C", "team": "Decon"}, headers=H).json()
        assert len(_bench(p, "ppe")) == 1
        assert requests.patch(f"{base}/hazmat/ppe", json={"level": "Z", "team": "x"}, headers=H).status_code == 404
    finally:
        _cleanup(base)


# Benchmark order: validation, RBAC, worksheets
def test_benchmark_order_validation_and_pdfs():
    default = [k["key"] for k in requests.get(f"{API}/api/tactical/benchmark-keys?kind=hazmat", headers=H).json()]
    assert default[:5] == ["isolate", "identify", "assess", "rit", "ppe"] and default[-2:] == ["terminate", "turnover"] and len(default) == 10
    assert requests.get(f"{API}/api/tactical/benchmark-keys?kind=bogus", headers=H).status_code in (400, 404)
    assert requests.put(f"{API}/api/tactical/settings", json={"benchmark_order": {"bogus": ["a"]}}, headers=H).status_code == 400
    assert requests.put(f"{API}/api/tactical/settings", json={"benchmark_order": {"hazmat": default[:3]}}, headers=H).status_code == 400
    assert requests.put(f"{API}/api/tactical/settings", json={"benchmark_order": {"hazmat": default + [default[0]]}}, headers=H).status_code == 400
    s_default = [k["key"] for k in requests.get(f"{API}/api/tactical/benchmark-keys?kind=structure", headers=H).json()]
    try:
        new = list(reversed(default))
        snew = list(reversed(s_default))
        r = requests.put(f"{API}/api/tactical/settings", json={"benchmark_order": {"hazmat": new, "structure": snew}}, headers=H)
        assert r.status_code == 200
        assert [k["key"] for k in requests.get(f"{API}/api/tactical/benchmark-keys?kind=hazmat", headers=H).json()] == new
        assert [k["key"] for k in requests.get(f"{API}/api/tactical/benchmark-keys?kind=structure", headers=H).json()] == snew
        ff = _login("1234", "firefighter123")
        if ff.status_code == 200:
            FF = {"Authorization": f"Bearer {ff.json().get('access_token')}"}
            assert requests.put(f"{API}/api/tactical/settings", json={"benchmark_order": {"hazmat": new}}, headers=FF).status_code == 403
        if BC:
            rb = requests.put(f"{API}/api/tactical/settings", json={"benchmark_order": {"hazmat": new}}, headers=BC)
            assert rb.status_code == 200
        inc, base = _inc()
        try:
            p = requests.get(f"{base}/hazmat/worksheet.pdf?tz=-300", headers=H)
            assert p.status_code == 200 and p.content[:4] == b"%PDF"
        finally:
            _cleanup(base)
        inc, base = _inc("Structure Fire")
        try:
            p = requests.get(f"{base}/structure/worksheet.pdf?tz=-300", headers=H)
            assert p.status_code == 200 and p.content[:4] == b"%PDF"
        finally:
            _cleanup(base)
    finally:
        requests.put(f"{API}/api/tactical/settings", json={"benchmark_order": {}}, headers=H)
    assert [k["key"] for k in requests.get(f"{API}/api/tactical/benchmark-keys?kind=hazmat", headers=H).json()] == default

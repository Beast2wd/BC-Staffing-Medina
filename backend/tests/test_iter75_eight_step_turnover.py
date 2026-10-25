"""Iter75: Hazmat benchmarks follow the NIMS/OSHA Eight-Step order; Scene Turned Over records the receiving agency."""
import os
import requests

API = (os.environ.get("REACT_APP_BACKEND_URL") or open("/app/frontend/.env").read().split("REACT_APP_BACKEND_URL=")[1].splitlines()[0].strip()).rstrip("/")
H = {}
EXPECTED = ["isolate", "identify", "assess", "rit", "ppe", "notify", "control", "decon", "terminate", "turnover"]


def setup_module(_):
    r = requests.post(f"{API}/api/auth/login", json={"payroll_number": "100001", "password": "admin123"})
    r.raise_for_status()
    H["Authorization"] = f"Bearer {r.json()['access_token']}"


def _inc():
    inc = requests.post(f"{API}/api/tactical/incidents", json={"date": "2026-06-10", "address": "TEST_iter75", "template": "standard", "incident_type": "Hazmat"}, headers=H).json()
    return inc, f"{API}/api/tactical/incidents/{inc['id']}"


def test_default_hazmat_order_is_eight_step():
    keys = requests.get(f"{API}/api/tactical/benchmark-keys?kind=hazmat", headers=H).json()
    assert [k["key"] for k in keys] == EXPECTED
    labels = {k["key"]: k["label"] for k in keys}
    assert labels["isolate"] == "Site Management & Control" and labels["terminate"] == "Termination" and labels["turnover"] == "Scene Turned Over"


def test_stale_saved_order_falls_back_to_default():
    # an older 9-key saved order (no "terminate") must not reorder the new list
    old = [k for k in EXPECTED if k != "terminate"]
    r = requests.put(f"{API}/api/tactical/settings", json={"benchmark_order": {"hazmat": list(reversed(old))}}, headers=H)
    assert r.status_code == 400  # must list every benchmark exactly once
    inc, base = _inc()
    try:
        d = requests.get(base, headers=H).json()
        assert d.get("_bench_order") in (None, []) or set(d["_bench_order"]) == set(EXPECTED)
    finally:
        requests.post(f"{base}/terminate", headers=H)
        requests.delete(base, headers=H)


def test_turnover_records_agency_and_prints():
    inc, base = _inc()
    try:
        g = next(g for g in inc["groups"] if "Hazmat" in g["name"])
        requests.post(f"{base}/units/{inc['units'][0]['id']}/assign", json={"group_id": g["id"]}, headers=H).raise_for_status()
        d = requests.post(f"{base}/benchmarks/turnover/toggle", json={"agency": "TCEQ"}, headers=H).json()
        b = next(x for x in d["benchmarks"] if x["key"] == "turnover")
        assert b["agency"] == "TCEQ" and b["label"] == "Scene Turned Over"
        assert d["timeline"][-1]["text"] == "BENCHMARK — Scene Turned Over — to TCEQ"
        # terminate benchmark stamps without a body
        d2 = requests.post(f"{base}/benchmarks/terminate/toggle", headers=H).json()
        assert any(x["key"] == "terminate" for x in d2["benchmarks"]) and d2["timeline"][-1]["text"] == "BENCHMARK — Termination"
        pdf = requests.get(f"{base}/hazmat/worksheet.pdf", headers=H)
        assert pdf.status_code == 200 and pdf.headers["content-type"].startswith("application/pdf")
        import fitz
        text = "".join(p.get_text() for p in fitz.open(stream=pdf.content, filetype="pdf"))
        assert "TCEQ" in text and "Termination" in text
    finally:
        requests.post(f"{base}/terminate", headers=H)
        requests.delete(base, headers=H)

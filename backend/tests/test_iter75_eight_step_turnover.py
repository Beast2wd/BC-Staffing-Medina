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


def test_benchmarks_unlocked_everywhere():
    for kind, key in (("Structure Fire", "primary"), ("MVC", "disentangle"), ("Hazmat", "decon"), ("Brush", "flanks")):
        inc = requests.post(f"{API}/api/tactical/incidents", json={"date": "2026-06-10", "address": "TEST_iter75_unlock", "template": "standard", "incident_type": kind}, headers=H).json()
        base = f"{API}/api/tactical/incidents/{inc['id']}"
        try:
            r = requests.post(f"{base}/benchmarks/{key}/toggle", headers=H)
            assert r.status_code == 200 and any(b["key"] == key for b in r.json()["benchmarks"]), (kind, r.text)
        finally:
            requests.post(f"{base}/terminate", headers=H)
            requests.delete(base, headers=H)


def test_termination_checklist_autostamps():
    inc, base = _inc()
    try:
        for k in ("turnover", "debrief"):
            d = requests.post(f"{base}/hazmat/termination/{k}/toggle", headers=H).json()
            assert d["hazmat"]["termination"][k]["at"] and not any(b["key"] == "terminate" for b in d["benchmarks"])
        assert d["timeline"][-1]["text"] == "TERMINATION — Crew debrief held"
        d = requests.post(f"{base}/hazmat/termination/docs/toggle", headers=H).json()
        t = next(b for b in d["benchmarks"] if b["key"] == "terminate")
        assert t["auto"] is True and d["timeline"][-1]["text"] == "BENCHMARK — Termination — turnover, debrief and documentation done"
        # clearing an item does not un-stamp; re-checking does not duplicate
        d = requests.post(f"{base}/hazmat/termination/docs/toggle", headers=H).json()
        assert d["hazmat"]["termination"]["docs"] is None and any(b["key"] == "terminate" for b in d["benchmarks"])
        d = requests.post(f"{base}/hazmat/termination/docs/toggle", headers=H).json()
        assert len([b for b in d["benchmarks"] if b["key"] == "terminate"]) == 1
        assert requests.post(f"{base}/hazmat/termination/bogus/toggle", headers=H).status_code == 404
        # Chief voice path
        v = requests.post(f"{base}/checks/complete", json={"kind": "hazmat_term", "key": "debrief"}, headers=H)
        assert v.status_code == 200 and v.json().get("already_done") in (True, None)
        import fitz
        pdf = requests.get(f"{base}/hazmat/worksheet.pdf", headers=H)
        text = "".join(p.get_text() for p in fitz.open(stream=pdf.content, filetype="pdf"))
        assert "Debrief" in text and "Documentation" in text
    finally:
        requests.post(f"{base}/terminate", headers=H)
        requests.delete(base, headers=H)


def test_entry_vitals_per_member_with_flags():
    inc, base = _inc()
    try:
        requests.post(f"{base}/hazmat/zones/hot/toggle", headers=H).raise_for_status()
        d = requests.post(f"{base}/hazmat/entry", json={"team": "Entry 1", "ppe": "B", "air_min": 30, "task": "recon"}, headers=H).json()
        eid = d["hazmat"]["entries"][-1]["id"]
        members = [{"name": "Smith", "bp": "122/80", "pulse": 78, "resp": 16, "temp": 98.4, "spo2": 98},
                   {"name": "Jones", "bp": "168/94", "pulse": 112, "resp": 20, "temp": 100.9, "spo2": 93}]
        d = requests.post(f"{base}/hazmat/entry/{eid}/vitals/pre", json={"members": members}, headers=H).json()
        e = next(x for x in d["hazmat"]["entries"] if x["id"] == eid)
        assert len(e["pre_vitals"]["members"]) == 2 and e["pre_vitals"]["members"][0]["flags"] == []
        assert e["pre_vitals"]["members"][1]["flags"] == ["BP 168/94", "pulse 112", "temp 100.9", "SpO2 93%"]
        assert d["timeline"][-1]["text"].startswith("MEDICAL — pre-entry vitals: Entry 1, 2 members — FLAG: Jones (BP 168/94, pulse 112") and d["timeline"][-1]["type"] == "alarm"
        # legacy no-body call clears
        d = requests.post(f"{base}/hazmat/entry/{eid}/vitals/pre", headers=H).json()
        assert next(x for x in d["hazmat"]["entries"] if x["id"] == eid)["pre_vitals"] is None
        # empty rows rejected, blank-only rows dropped
        assert requests.post(f"{base}/hazmat/entry/{eid}/vitals/post", json={"members": [{"name": "  "}]}, headers=H).status_code == 400
        d = requests.post(f"{base}/hazmat/entry/{eid}/vitals/post", json={"members": [{"name": "Smith", "pulse": 88}, {"name": ""}]}, headers=H).json()
        e = next(x for x in d["hazmat"]["entries"] if x["id"] == eid)
        assert len(e["post_vitals"]["members"]) == 1 and d["timeline"][-1]["text"].endswith("1 member — all within limits")
        pdf = requests.get(f"{base}/hazmat/worksheet.pdf", headers=H)
        import fitz
        text = "".join(p.get_text() for p in fitz.open(stream=pdf.content, filetype="pdf"))
        assert "Smith" in text and "88" in text
    finally:
        requests.post(f"{base}/terminate", headers=H)
        requests.delete(base, headers=H)


def test_rehab_hold_blocks_entry_and_prints():
    inc, base = _inc()
    try:
        requests.post(f"{base}/hazmat/zones/hot/toggle", headers=H).raise_for_status()
        d = requests.post(f"{base}/hazmat/entry", json={"team": "Entry 1 — Smith / Jones", "ppe": "B", "air_min": 30}, headers=H).json()
        eid = d["hazmat"]["entries"][-1]["id"]
        # flagged member held from vitals dialog
        d = requests.post(f"{base}/hazmat/entry/{eid}/vitals/post", json={"members": [{"name": "Smith", "pulse": 80}, {"name": "Jones", "pulse": 118, "hold": True}]}, headers=H).json()
        holds = d["hazmat"]["rehab_holds"]
        assert len(holds) == 1 and holds[0]["name"] == "Jones" and holds[0]["reason"] == "pulse 118" and holds[0]["released_at"] is None
        assert any(t["text"] == "REHAB HOLD — Jones held from entry: pulse 118" for t in d["timeline"])
        # next entry naming Jones is refused; a team without Jones is fine
        r = requests.post(f"{base}/hazmat/entry", json={"team": "Entry 2 — Jones / Lee", "ppe": "B", "air_min": 30}, headers=H)
        assert r.status_code == 400 and "Jones is held from entry" in r.json()["detail"]
        assert requests.post(f"{base}/hazmat/entry", json={"team": "Entry 2 — Smith / Lee", "ppe": "B", "air_min": 30}, headers=H).status_code == 200
        # manual hold + duplicate guard
        d = requests.post(f"{base}/hazmat/rehab-hold", json={"name": "Lee", "reason": "heat stress"}, headers=H).json()
        assert len([r for r in d["hazmat"]["rehab_holds"] if not r["released_at"]]) == 2
        assert requests.post(f"{base}/hazmat/rehab-hold", json={"name": "lee"}, headers=H).status_code == 400
        # release Jones → entry allowed again
        hid = holds[0]["id"]
        d = requests.post(f"{base}/hazmat/rehab-hold/{hid}/release", headers=H).json()
        assert next(r for r in d["hazmat"]["rehab_holds"] if r["id"] == hid)["released_at"]
        assert requests.post(f"{base}/hazmat/rehab-hold/{hid}/release", headers=H).status_code == 400
        assert requests.post(f"{base}/hazmat/entry", json={"team": "Entry 3 — Jones", "ppe": "B", "air_min": 30}, headers=H).status_code == 200
        # objectives field + worksheet print carries objectives, decon plan and holds
        requests.patch(f"{base}/hazmat/field", json={"section": "tactics", "field": "objectives", "text": "1) Isolate 2) Stop leak at dome valve"}, headers=H).raise_for_status()
        requests.patch(f"{base}/hazmat/field", json={"section": "tactics", "field": "decon_plan", "text": "Technical decon corridor on Bravo side"}, headers=H).raise_for_status()
        import fitz
        pdf = requests.get(f"{base}/hazmat/worksheet.pdf", headers=H)
        text = "".join(p.get_text() for p in fitz.open(stream=pdf.content, filetype="pdf"))
        assert "Stop leak at dome valve" in text and "Technical decon corridor on Bravo side" in text and "REHAB HOLDS" in text and "heat stress" in text and "STILL HELD" in text
    finally:
        requests.post(f"{base}/terminate", headers=H)
        requests.delete(base, headers=H)

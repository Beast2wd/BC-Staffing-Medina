"""Iter107: per-tenant shift rotation — presets (48/96, 24/48, 24/72, Kelly, 24/24/24/120, custom), dated history, colors, paydays, 24-hr carry-over."""
import os
import sys

import pytest
import requests

sys.path.insert(0, "/app/backend")
import shift_schedule as ss  # noqa: E402

API = (os.environ.get("REACT_APP_BACKEND_URL") or open("/app/frontend/.env").read().split("REACT_APP_BACKEND_URL=")[1].splitlines()[0].strip()).rstrip("/")


def login(payroll, pw):
    r = requests.post(f"{API}/api/auth/login", json={"payroll_number": payroll, "password": pw})
    r.raise_for_status()
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


@pytest.fixture(scope="module")
def ctx():
    admin = login("100001", "admin123")
    tid = requests.get(f"{API}/api/tenants/me", headers=admin).json()["id"]
    original = requests.get(f"{API}/api/tenants/{tid}/shift-schedule", headers=admin).json()["schedule"]
    newest = sorted(original["patterns"], key=lambda p: p.get("effective_from") or "")[-1]
    yield {"admin": admin, "tid": tid}
    restore = {"pattern": {"preset": newest.get("preset") or "custom", "cycle": newest["cycle"], "anchor_date": newest["anchor_date"], "anchor_shift": newest["cycle"][0], "apply_mode": "now"},
               "carry_over_24hr": original["carry_over_24hr"], "colors": {k: v for k, v in original["colors"].items()}, "paydays": original["paydays"]}
    r = requests.put(f"{API}/api/tenants/{tid}/shift-schedule", json=restore, headers=admin)
    assert r.status_code == 200, r.text


def put(ctx, body, expect=200):
    r = requests.put(f"{API}/api/tenants/{ctx['tid']}/shift-schedule", json=body, headers=ctx["admin"])
    assert r.status_code == expect, r.text
    return r.json()


# ---------- pure rotation math ----------

def test_legacy_default_matches_old_hardcoded_48_96():
    assert ss.shift_for_date({}, "2026-03-24") == "C" and ss.shift_for_date({}, "2026-03-25") == "C"
    assert ss.shift_for_date({}, "2026-03-26") == "A" and ss.shift_for_date({}, "2026-03-28") == "B"
    assert ss.tour_info({}, "2026-03-25") == {"shift": "C", "day": 2, "length": 2}
    assert ss.next_tour_day({}, "2026-03-24") == "2026-03-25" and ss.next_tour_day({}, "2026-03-25") is None


def _s(preset, anchor="2026-06-01", **extra):
    return {"shift_schedule": {"patterns": [{"effective_from": None, "preset": preset, "cycle": ss.PRESETS[preset]["cycle"], "anchor_date": anchor}], **extra}}


def test_presets_each_shift_works_the_advertised_pattern():
    k = _s("kelly")
    seq = [ss.shift_for_date(k, f"2026-06-{d:02d}") for d in range(1, 10)]
    assert seq == ["A", "C", "A", "B", "A", "B", "C", "B", "C"]
    # every shift: 1 on 1 off 1 on 1 off 1 on then 4 off over the 9-day cycle
    for sh in "ABC":
        on = [i for i, x in enumerate(seq * 2) if x == sh]
        gaps = [b - a for a, b in zip(on, on[1:])]
        assert sorted(set(gaps)) == [2, 5], (sh, gaps)
    q = _s("24_24_24_120")
    seq = [ss.shift_for_date(q, f"2026-06-{d:02d}") for d in range(1, 9)]
    assert seq == ["A", "B", "A", "B", "C", "D", "C", "D"]
    assert ss.schedule_of(q)["shifts"] == ["A", "B", "C", "D"] and ss.schedule_of(q)["colors"]["D"] == "#daa520"
    assert [ss.shift_for_date(_s("24_72"), f"2026-06-{d:02d}") for d in range(1, 6)] == ["A", "B", "C", "D", "A"]
    assert ss.tour_info(_s("24_48"), "2026-06-02") == {"shift": "B", "day": 1, "length": 1}


def test_24hr_carry_over_option():
    off = _s("24_48", carry_over_24hr=False)
    on = _s("24_48", carry_over_24hr=True)
    assert ss.next_tour_day(off, "2026-06-01") is None
    assert ss.next_tour_day(on, "2026-06-01") == "2026-06-04"  # A works again 3 days later


def test_dated_history_applies_from_effective_date_only():
    h = {"shift_schedule": {"patterns": [
        {"effective_from": None, "cycle": ["C", "C", "A", "A", "B", "B"], "anchor_date": "2026-03-24"},
        {"effective_from": "2026-07-01", "cycle": ["A", "B", "C", "D"], "anchor_date": "2026-07-01"}]}}
    assert ss.shift_for_date(h, "2026-06-30") == ss.shift_for_date({}, "2026-06-30")
    assert [ss.shift_for_date(h, f"2026-07-0{d}") for d in range(1, 5)] == ["A", "B", "C", "D"]


def test_paydays():
    bw = {"shift_schedule": {"paydays": {"enabled": True, "frequency": "biweekly", "reference_date": "2026-06-05"}}}
    assert [d for d in range(1, 31) if ss.is_payday(bw, f"2026-06-{d:02d}")] == [5, 19]
    semi = {"shift_schedule": {"paydays": {"enabled": True, "frequency": "semimonthly", "reference_date": "2026-01-15"}}}
    assert [d for d in range(1, 29) if ss.is_payday(semi, f"2026-02-{d:02d}")] == [15, 28]
    assert not ss.is_payday({}, "2026-06-05")


def test_rotate_puts_anchor_shift_first():
    assert ss.rotate(["A", "A", "B", "B", "C", "C"], "C") == ["C", "C", "A", "A", "B", "B"]
    assert ss.rotate(["A", "C", "A", "B", "A", "B", "C", "B", "C"], "B") == ["B", "A", "B", "C", "B", "C", "A", "C", "A"]


# ---------- API ----------

def test_presets_endpoint_and_get(ctx):
    p = requests.get(f"{API}/api/tenants/shift-schedule/presets", headers=ctx["admin"]).json()
    assert set(p["presets"]) == {"48_96", "24_48", "24_72", "kelly", "24_24_24_120", "custom"}
    g = requests.get(f"{API}/api/tenants/{ctx['tid']}/shift-schedule", headers=ctx["admin"]).json()
    assert {"schedule", "today", "preview"} <= set(g) and len(g["preview"]) == 14
    assert {"shift", "day", "length"} <= set(g["today"])


def test_put_from_date_keeps_history_then_now_replaces(ctx):
    d = put(ctx, {"pattern": {"preset": "24_72", "anchor_shift": "B", "apply_mode": "from_date", "effective_from": "2031-01-01"},
                  "colors": {"D": "#DAA520"}, "paydays": {"enabled": True, "frequency": "biweekly", "reference_date": "2026-06-05"}})
    sch = d["schedule"]
    assert len(sch["patterns"]) == 2 and sch["patterns"][-1]["cycle"] == ["B", "C", "D", "A"] and sch["shifts"] == ["A", "B", "C", "D"]
    assert sch["colors"]["D"] == "#daa520" and sch["paydays"]["enabled"] is True
    cal = requests.get(f"{API}/api/shift-calendar?year=2031&month=1", headers=ctx["admin"]).json()["calendar"]
    jan = {x["day"]: x["shift"] for w in cal for x in w if x}
    assert [jan[i] for i in range(1, 5)] == ["B", "C", "D", "A"]
    before = requests.get(f"{API}/api/shift-calendar?year=2026&month=6", headers=ctx["admin"]).json()["calendar"]
    jun = {x["day"]: x["shift"] for w in before for x in w if x}
    assert jun[24] == jun[25] and jun[26] != jun[25]  # old 48/96 still rules earlier dates
    tz = requests.get(f"{API}/api/tenants/settings/timezone", headers=ctx["admin"]).json()
    assert tz["shift_schedule"]["shifts"] == ["A", "B", "C", "D"] and len(tz["shift_schedule"]["patterns"]) == 2
    assert tz["shift_reference_shift"] == "C" and tz["shift_reference_date"] == "2026-03-24"  # legacy refs still describe today's pattern
    d_colors = put(ctx, {"colors": {"A": "#f97316"}})["schedule"]["colors"]
    assert d_colors["A"] == "#f97316" and d_colors["D"] == "#daa520"  # merge, not replace
    d2 = put(ctx, {"pattern": {"preset": "custom", "cycle": ["A", "A", "B", "B", "C", "C"], "anchor_shift": "C", "anchor_date": "2026-03-24", "apply_mode": "now"}})
    assert len(d2["schedule"]["patterns"]) == 1 and d2["schedule"]["patterns"][0]["cycle"] == ["C", "C", "A", "A", "B", "B"]


def test_put_validation(ctx):
    assert "A–F" in put(ctx, {"pattern": {"preset": "custom", "cycle": ["A", "Z"], "apply_mode": "now"}}, 400)["detail"]
    assert put(ctx, {"pattern": {"preset": "24_48", "apply_mode": "from_date"}}, 400)
    assert put(ctx, {"pattern": {"preset": "24_48", "anchor_shift": "D", "apply_mode": "now"}}, 400)
    assert put(ctx, {"colors": {"A": "red"}}, 400)
    assert put(ctx, {"paydays": {"enabled": True, "frequency": "biweekly"}}, 400)
    assert put(ctx, {"paydays": {"enabled": False, "frequency": "yearly"}}, 400)
    assert put(ctx, {"pattern": {"preset": "nope", "apply_mode": "now"}}, 400)


def test_non_super_admin_cannot_set_schedule(ctx):
    r = requests.get(f"{API}/api/tenants/{ctx['tid']}/shift-schedule")
    assert r.status_code in (401, 403)

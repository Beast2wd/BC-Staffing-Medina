# Training dashboard (iteration 105): scopes, ISO pace, monthly trend, stations/shifts, recent, certs, TCFP CE, settings toggles
import os
import uuid
from datetime import date, timedelta

import pytest
import requests

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL").rstrip("/")
API = f"{BASE_URL}/api"
YEAR = date.today().year
DEFAULTS = {"entry_mode": "members", "staff_ids": [], "cert_reminders": True, "custom_certs": [], "pace_enabled": True,
            "officers_department_view": True, "tcfp_enabled": True}
STATE = {"users": [], "records": [], "certs": []}


def login(payroll, pw):
    r = requests.post(f"{API}/auth/login", json={"payroll_number": payroll, "password": pw})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


def dash(h, **params):
    r = requests.get(f"{API}/training/dashboard", headers=h, params={"year": YEAR, **params})
    assert r.status_code == 200, r.text
    return r.json()


def put_settings(admin, **kw):
    r = requests.put(f"{API}/training/settings", headers=admin, json={**DEFAULTS, **kw})
    assert r.status_code == 200, r.text
    return r.json()


def add(h, **kw):
    body = {"date": date.today().isoformat(), "hours": 1, "category": "company", "topic": "TEST_dash", **kw}
    r = requests.post(f"{API}/training/records", headers=h, json=body)
    assert r.status_code == 200, r.text
    STATE["records"] += [d["id"] for d in r.json()["records"]]
    return r.json()


@pytest.fixture(scope="module")
def admin():
    return login("100001", "admin123")


@pytest.fixture(scope="module")
def people(admin):
    out = {}
    sfx = uuid.uuid4().hex[:5]
    for key, rank, role in (("ff", "Firefighter", "firefighter"), ("cap", "Captain", "captain")):
        pr = f"8{sfx}{key}"[:10]
        r = requests.post(f"{API}/users", headers=admin, json={"payroll_number": pr, "password": "Test12345!", "name": f"TEST_dash_{key}_{sfx}",
                                                              "rank": rank, "role": role, "station_id": "sta-10", "shift": "A"})
        assert r.status_code == 200, r.text
        STATE["users"].append(r.json()["id"])
        h = login(pr, "Test12345!")
        me = requests.get(f"{API}/training/config", headers=h).json()["me"]
        assert me
        out[key] = {"h": h, "pid": me["id"]}
    yield out
    for rid in STATE["records"]:
        requests.delete(f"{API}/training/records/{rid}", headers=admin)
    for cid in STATE["certs"]:
        requests.delete(f"{API}/training/certifications/{cid}", headers=admin)
    requests.put(f"{API}/training/settings", headers=admin, json=DEFAULTS)
    for uid in STATE["users"]:
        requests.delete(f"{API}/users/{uid}/permanent", headers=admin)


def test_admin_department_shape(admin, people):
    put_settings(admin)
    d = dash(admin)
    assert d["scope"] == "department" and d["can_department"] is True
    for k in ("total_hours", "fire_hours", "ems_hours", "members", "avg_per_member", "classes", "iso_on_pace_pct", "certs_expiring", "certs_expired", "tcfp_complete_pct"):
        assert k in d["kpis"]
    assert len(d["monthly"]) == 12 and set(d["monthly"][0]) >= {"month", "fire", "ems", "last_fire", "last_ems"}
    assert d["tcfp"]["required"]["total"] == 20 and d["tcfp"]["required"]["structural"] == 2 and d["tcfp"]["required"]["injury_review"] == 2
    assert d["tcfp"]["enabled"] is True and isinstance(d["tcfp"]["rows"], list)
    for key in ("iso", "behind", "stations", "shifts", "recent", "top_topics", "certs"):
        assert isinstance(d[key], list)


def test_admin_scope_me_without_personnel(admin, people):
    d = dash(admin, scope="me")
    assert d["scope"] == "me" and d.get("empty") is True and d["can_department"] is True


def test_iso_pace_prorated(admin, people):
    put_settings(admin, pace_enabled=True)
    d = dash(admin)
    days = (date(YEAR, 12, 31) - date(YEAR, 1, 1)).days + 1
    frac = date.today().timetuple().tm_yday / days
    assert abs(d["pace_fraction"] - round(frac, 3)) < 0.002
    comp = next(r for r in d["iso"] if r["key"] == "company")
    assert comp["target"] == 192 and abs(comp["expected"] - round(192 * frac, 1)) < 0.11
    # past year -> full target
    p = dash(admin, year=YEAR - 1)
    assert p["pace_fraction"] == 1.0


def test_pace_disabled_full_target(admin, people):
    put_settings(admin, pace_enabled=False)
    d = dash(admin)
    assert d["pace_enabled"] is False and d["pace_fraction"] == 1
    for r in d["iso"]:
        assert r["expected"] == r["target"]
    put_settings(admin)


def test_firefighter_scope_me(admin, people):
    ff = people["ff"]
    d = dash(ff["h"])
    assert d["scope"] == "me" and d["can_department"] is False and d["kpis"]["members"] == 1
    d2 = dash(ff["h"], scope="department")
    assert d2["scope"] == "me"


def test_captain_scope_follows_setting(admin, people):
    cap = people["cap"]
    put_settings(admin, officers_department_view=True)
    d = dash(cap["h"])
    assert d["scope"] == "department" and d["can_department"] is True
    assert dash(cap["h"], scope="me")["scope"] == "me"
    put_settings(admin, officers_department_view=False)
    d = dash(cap["h"])
    assert d["scope"] == "me" and d["can_department"] is False
    # admin unaffected
    assert dash(admin)["scope"] == "department"
    put_settings(admin)


def test_tcfp_records_and_personal(admin, people):
    ff = people["ff"]
    base = dash(ff["h"])
    t0 = base["tcfp"]["rows"][0]
    add(ff["h"], hours=3, category="company", tcfp_ce=True, tcfp_structural=True)
    add(ff["h"], hours=2, category="company", tcfp_ce=True, tcfp_injury_review=True)
    add(ff["h"], hours=4, category="company", tcfp_ce=False, tcfp_structural=True, tcfp_injury_review=True)  # not counted
    add(ff["h"], hours=1.5, category="ems_ce", tcfp_ce=False)
    d = dash(ff["h"])
    r = d["tcfp"]["rows"][0]
    assert r["total"] == round(t0["total"] + 5, 1)
    assert r["structural"] == round(t0["structural"] + 3, 1)
    assert r["injury_review"] == round(t0["injury_review"] + 2, 1)
    assert r["needed"] == max(0, round(20 - r["total"], 1))
    assert d["kpis"]["ems_hours"] == round(base["kpis"]["ems_hours"] + 1.5, 1)
    assert d["kpis"]["fire_hours"] == round(base["kpis"]["fire_hours"] + 9, 1)
    m = date.today().month - 1
    assert d["monthly"][m]["fire"] >= 9 and d["monthly"][m]["ems"] >= 1.5


def test_tcfp_flags_stored_only_with_ce(admin, people):
    ff = people["ff"]
    res = add(ff["h"], hours=1, category="hazmat", tcfp_ce=False, tcfp_structural=True, tcfp_injury_review=True)
    rec = res["records"][0]
    assert rec["tcfp_ce"] is False and rec["tcfp_structural"] is False and rec["tcfp_injury_review"] is False


def test_tcfp_complete(admin, people):
    cap = people["cap"]
    add(cap["h"], hours=16, category="company", tcfp_ce=True)
    add(cap["h"], hours=2, category="company", tcfp_ce=True, tcfp_structural=True)
    add(cap["h"], hours=2, category="company", tcfp_ce=True, tcfp_injury_review=True)
    r = dash(cap["h"], scope="me")["tcfp"]["rows"][0]
    assert r["total"] >= 20 and r["complete"] is True and r["missing"] == [] and r["needed"] == 0


def test_last_year_monthly(admin, people):
    ff = people["ff"]
    add(ff["h"], hours=2.5, category="ems_ce", date=f"{YEAR - 1}-03-10", tcfp_ce=False)
    d = dash(ff["h"])
    assert d["monthly"][2]["last_ems"] >= 2.5


def test_recent_grouped_by_group_id(admin, people):
    topic = f"TEST_group_{uuid.uuid4().hex[:4]}"
    res = add(admin, hours=2, category="facility", topic=topic, personnel_ids=[people["ff"]["pid"], people["cap"]["pid"]])
    gid = res["records"][0]["group_id"]
    d = dash(admin)
    s = next((x for x in d["recent"] if x["id"] == gid), None)
    assert s and s["attendees"] == 2 and s["topic"] == topic
    t = next((x for x in d["top_topics"] if x["topic"] == topic), None)
    if t:
        assert t["member_hours"] == 4


def test_stations_shifts(admin, people):
    d = dash(admin)
    assert any(s["name"] == "A Shift" for s in d["shifts"])
    for s in d["stations"] + d["shifts"]:
        assert {"id", "name", "members", "hours", "avg_hours"} <= set(s)


def test_certs_expiring_sorted(admin, people):
    pid = people["ff"]["pid"]
    for n, delta in (("TEST_soon", 30), ("TEST_over", -10), ("TEST_far", 200)):
        r = requests.post(f"{API}/training/certifications", headers=admin, json={"personnel_id": pid, "name": n, "expires_on": (date.today() + timedelta(days=delta)).isoformat()})
        assert r.status_code == 200, r.text
        STATE["certs"].append(r.json()["id"])
    d = dash(people["ff"]["h"])
    names = [c["name"] for c in d["certs"]]
    assert "TEST_far" not in names and names.index("TEST_over") < names.index("TEST_soon")
    assert d["kpis"]["certs_expired"] >= 1 and d["kpis"]["certs_expiring"] >= 1
    dd = dash(admin)
    days = [c["days_left"] for c in dd["certs"]]
    assert days == sorted(days)


def test_behind_list(admin, people):
    d = dash(admin)
    for b in d["behind"]:
        assert b["behind_hours"] > 0 and "category" in b
    bh = [b["behind_hours"] for b in d["behind"]]
    assert bh == sorted(bh, reverse=True) and len(bh) <= 10


def test_settings_persist_and_config(admin, people):
    s = put_settings(admin, pace_enabled=False, officers_department_view=False, tcfp_enabled=False)
    assert s["pace_enabled"] is False and s["officers_department_view"] is False and s["tcfp_enabled"] is False
    c = requests.get(f"{API}/training/config", headers=people["ff"]["h"]).json()
    assert c["settings"]["tcfp_enabled"] is False and c["settings"]["pace_enabled"] is False
    assert dash(admin)["tcfp"]["enabled"] is False
    r = requests.put(f"{API}/training/settings", headers=people["cap"]["h"], json=DEFAULTS)
    assert r.status_code == 403
    s = put_settings(admin)
    assert s == {**DEFAULTS, "custom_certs": [], "staff_ids": []} or all(s[k] == v for k, v in DEFAULTS.items())


def test_dashboard_requires_auth():
    assert requests.get(f"{API}/training/dashboard").status_code in (401, 403)

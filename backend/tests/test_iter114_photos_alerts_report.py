"""Iter114: failure photos (object storage), equipment alert roster + dispatch (in-app now, email/SMS outbox), monthly shift comparison report + PDF."""
import io
import os
import struct
import zlib
from datetime import datetime, timezone

import pytest
import requests

API = (os.environ.get("REACT_APP_BACKEND_URL") or open("/app/frontend/.env").read().split("REACT_APP_BACKEND_URL=")[1].splitlines()[0].strip()).rstrip("/")
RIG_NAME = "TEST Iter114 Rig"


def png_bytes(w=8, h=8):
    raw = b"".join(b"\x00" + b"\xff\x00\x00" * w for _ in range(h))
    def chunk(t, d):
        return struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d) & 0xFFFFFFFF)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(raw)) + chunk(b"IEND", b"")


def login(payroll, pw):
    r = requests.post(f"{API}/api/auth/login", json={"payroll_number": payroll, "password": pw})
    r.raise_for_status()
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


@pytest.fixture(scope="module")
def ctx():
    a = login("100001", "admin123")
    ov = requests.get(f"{API}/api/truck-checks/overview", headers=a).json()
    st = next(s for s in ov["stations"] if s["rigs"])
    rig = {"station_id": st["id"], "apparatus_name": RIG_NAME}
    comp = requests.post(f"{API}/api/truck-checks/rig/compartments", params=rig, json={"name": "Cab", "cadence": "shift"}, headers=a).json()
    item = requests.post(f"{API}/api/truck-checks/compartments/{comp['id']}/items", json={"name": "Spotlight", "kind": "check"}, headers=a).json()
    roster0 = requests.get(f"{API}/api/truck-checks/alert-roster", headers=a).json()["roster"]
    c = {"a": a, "rig": rig, "comp": comp, "item": item, "checks": [], "roster0": roster0, "today": datetime.now(timezone.utc).strftime("%Y-%m-%d")}
    yield c
    for ch in c["checks"]:
        requests.delete(f"{API}/api/truck-checks/rig/checks/{ch}", headers=a)
    requests.delete(f"{API}/api/truck-checks/compartments/{comp['id']}", headers=a)
    requests.put(f"{API}/api/truck-checks/alert-roster", json=roster0, headers=a)


def test_photo_upload_and_fetch(ctx):
    a = ctx["a"]
    r = requests.post(f"{API}/api/truck-checks/photos", files={"file": ("dmg.png", io.BytesIO(png_bytes()), "image/png")}, headers=a)
    assert r.status_code == 200, r.text
    pid = r.json()["id"]
    g = requests.get(f"{API}/api/truck-checks/photos/{pid}", headers=a)
    assert g.status_code == 200 and g.headers["content-type"].startswith("image/") and g.content[:4] == b"\x89PNG"
    assert requests.post(f"{API}/api/truck-checks/photos", files={"file": ("x.txt", io.BytesIO(b"hi"), "text/plain")}, headers=a).status_code == 400
    assert requests.get(f"{API}/api/truck-checks/photos/nope", headers=a).status_code == 404
    ctx["pid"] = pid


def test_roster_get_put(ctx):
    a = ctx["a"]
    d = requests.get(f"{API}/api/truck-checks/alert-roster", headers=a).json()
    assert "roster" in d and "people" in d and "preview_count" in d
    me = next(p for p in d["people"] if p["role"] == "admin")
    r = requests.put(f"{API}/api/truck-checks/alert-roster", json={"roles": ["battalion_chief"], "station_officers": True, "user_ids": [me["id"]], "channels": {"inapp": True, "email": True, "sms": True}}, headers=a)
    assert r.status_code == 200 and r.json()["roster"]["user_ids"] == [me["id"]] and r.json()["roster"]["channels"]["sms"] is True
    assert requests.put(f"{API}/api/truck-checks/alert-roster", json={"roles": ["janitor"]}, headers=a).status_code == 400
    ctx["me"] = me


def test_failure_with_photo_creates_log_photos_and_alert(ctx):
    a = ctx["a"]
    # another named recipient so the submitter (excluded) still leaves someone to alert
    people = requests.get(f"{API}/api/truck-checks/alert-roster", headers=a).json()["people"]
    other = next((p for p in people if p["id"] != ctx["me"]["id"]), None)
    assert other, "need a second active user"
    requests.put(f"{API}/api/truck-checks/alert-roster", json={"roles": [], "station_officers": False, "user_ids": [ctx["me"]["id"], other["id"]], "channels": {"inapp": True, "email": True, "sms": True}}, headers=a)
    r = requests.post(f"{API}/api/truck-checks/rig/checks", params=ctx["rig"], json={"date": ctx["today"], "cadence": "shift", "results": {ctx["item"]["id"]: {"status": "fail", "note": "lens shattered", "photo_ids": [ctx["pid"]]}}}, headers=a)
    assert r.status_code == 200, r.text
    d = r.json()
    ctx["checks"].append(d["id"])
    assert d["failures"][0]["photo_ids"] == [ctx["pid"]]
    alert = d["alert"]
    assert alert["inapp"] >= 1 and other["name"] in alert["recipients"] and ctx["me"]["name"] not in alert["recipients"]
    # officer log entry carries the photo
    e = requests.get(f"{API}/api/station-log/entries", params={"station_id": ctx["rig"]["station_id"], "date": ctx["today"]}, headers=a).json()["entries"]
    mine = next(x for x in e if x["id"] == d["log_entry_ids"][0])
    assert mine["photos"] == [ctx["pid"]]
    det = requests.get(f"{API}/api/truck-checks/rig/checks/{d['id']}", headers=a).json()
    assert det["groups"][0]["items"][0]["photo_ids"] == [ctx["pid"]]
    pdf = requests.get(f"{API}/api/truck-checks/pdf", params={"check_id": d["id"]}, headers=a)
    assert pdf.status_code == 200 and pdf.content[:4] == b"%PDF" and len(pdf.content) > 2500
    ob = requests.get(f"{API}/api/truck-checks/alert-outbox", headers=a).json()
    assert "queued" in ob and any(x["metadata"].get("check_id") == d["id"] for x in ob["recent"]) or (other.get("email") is None and other.get("phone_number") is None)


def test_shift_report_and_pdf(ctx):
    a = ctx["a"]
    month = ctx["today"][:7]
    rep = requests.get(f"{API}/api/truck-checks/report/shifts", params={"month": month}, headers=a).json()
    assert rep["month"] == month and len(rep["shifts"]) >= 2
    s0 = rep["shifts"][0]
    for k in ("expected", "done", "partial", "rate", "weekly_done", "monthly_done", "issues_raised", "issues_fixed", "open_issues", "avg_days_to_fix"):
        assert k in s0
    assert sum(s["issues_raised"] for s in rep["shifts"]) >= 1          # our failed item this month
    assert any(r["apparatus_name"] == RIG_NAME for r in rep["rigs"])
    tot_exp = sum(s["expected"] for s in rep["shifts"])
    assert tot_exp == sum(x["expected"] for r in rep["rigs"] for x in r["shifts"].values())
    assert requests.get(f"{API}/api/truck-checks/report/shifts", params={"month": "2026-13"}, headers=a).status_code == 400
    pdf = requests.get(f"{API}/api/truck-checks/report/shifts/pdf", params={"month": month}, headers=a)
    assert pdf.status_code == 200 and pdf.content[:4] == b"%PDF"
    # deleting the check also drops its photos
    cid = ctx["checks"].pop()
    assert requests.delete(f"{API}/api/truck-checks/rig/checks/{cid}", headers=a).status_code == 200
    assert requests.get(f"{API}/api/truck-checks/photos/{ctx['pid']}", headers=a).status_code == 404

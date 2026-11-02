"""Iter91: optional supporting documents on special-leave requests (Emergent Object Storage) + approved special leave lands in leave_records for the worksheet."""
import io
import os
import uuid
from datetime import date, timedelta

import pytest
import requests

API = (os.environ.get("REACT_APP_BACKEND_URL") or open("/app/frontend/.env").read().split("REACT_APP_BACKEND_URL=")[1].splitlines()[0].strip()).rstrip("/")
PNG = bytes.fromhex("89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c636000020000050001e2265a2b0000000049454e44ae426082")


def shift_days(shift, after_days, n):
    from auth import get_shift_for_date
    d, out = date.today() + timedelta(days=after_days), []
    while len(out) < n:
        if get_shift_for_date(d.isoformat()) == shift:
            out.append(d.isoformat())
        d += timedelta(days=1)
    return out


def login(payroll, pw):
    r = requests.post(f"{API}/api/auth/login", json={"payroll_number": payroll, "password": pw})
    r.raise_for_status()
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


@pytest.fixture(scope="module")
def ctx():
    admin = login("100001", "admin123")
    st = requests.get(f"{API}/api/stations", headers=admin).json()[0]
    payroll = f"T{uuid.uuid4().hex[:6]}"
    p = requests.post(f"{API}/api/personnel", json={"payroll_number": payroll, "name": "TEST_Docs", "rank": "Firefighter", "station_id": st["id"], "shift": "B", "battalion_id": st["battalion_id"], "vacation_current_balance": 100, "sick_current_balance": 100, "holiday_current_balance": 100, "is_military": True}, headers=admin)
    assert p.status_code == 200, p.text
    yield {"admin": admin, "me": login(payroll, "changeme123"), "pid": p.json()["id"], "station": st}
    requests.delete(f"{API}/api/personnel/{p.json()['id']}", headers=admin)
    for u in requests.get(f"{API}/api/users", headers=admin).json():
        if u.get("payroll_number") == payroll:
            requests.delete(f"{API}/api/users/{u['id']}", headers=admin)


def test_military_document_upload_and_worksheet_record(ctx):
    me, admin = ctx["me"], ctx["admin"]
    d = shift_days("B", 40, 1)[0]
    r = requests.post(f"{API}/api/requests/leave", json={"hours": 24, "leave_type": "military", "days": [d], "orders_note": "Annual training"}, headers=me)
    assert r.status_code == 200, r.text
    rid = r.json()["id"]

    # wrong type rejected
    bad = requests.post(f"{API}/api/requests/{rid}/documents", files={"file": ("x.txt", b"hi", "text/plain")}, headers=me)
    assert bad.status_code == 400

    up = requests.post(f"{API}/api/requests/{rid}/documents", files={"file": ("orders.png", io.BytesIO(PNG), "image/png")}, headers=me)
    assert up.status_code == 200, up.text
    doc = up.json()
    assert doc["name"] == "orders.png" and doc["size"] == len(PNG) and "storage_path" not in doc

    # listed on the request without storage path, downloadable by member and officer
    mine = requests.get(f"{API}/api/requests/mine", headers=me).json()["requests"]
    req = next(x for x in mine if x["id"] == rid)
    assert req["documents"][0]["id"] == doc["id"] and "storage_path" not in req["documents"][0]
    off = next(x for x in requests.get(f"{API}/api/requests", params={"type": "leave"}, headers=admin).json()["requests"] if x["id"] == rid)
    assert "storage_path" not in off["documents"][0]
    dl = requests.get(f"{API}/api/requests/{rid}/documents/{doc['id']}", headers=admin)
    assert dl.status_code == 200 and dl.content == PNG and dl.headers["content-type"].startswith("image/png")

    # documents are special-leave only
    v = requests.post(f"{API}/api/requests/leave", json={"hours": 24, "leave_type": "vacation", "days": [shift_days("B", 60, 1)[0]]}, headers=me)
    assert v.status_code == 200, v.text
    nope = requests.post(f"{API}/api/requests/{v.json()['id']}/documents", files={"file": ("o.png", io.BytesIO(PNG), "image/png")}, headers=me)
    assert nope.status_code == 400 and "bereavement" in nope.json()["detail"]
    requests.post(f"{API}/api/requests/{v.json()['id']}/cancel", json={"note": ""}, headers=me)

    # approve → leave record with leave_type military for that day (worksheet rolls it under Scheduled Other)
    ap = requests.post(f"{API}/api/requests/{rid}/approve", json={"note": ""}, headers=admin)
    assert ap.status_code == 200, ap.text
    recs = requests.get(f"{API}/api/leave-records", params={"start_date": d, "end_date": d}, headers=admin).json()
    mine_recs = [x for x in recs if x["personnel_id"] == ctx["pid"]]
    assert len(mine_recs) == 1 and mine_recs[0]["leave_type"] == "military" and mine_recs[0]["status"] == "approved"

    # remove document
    rm = requests.delete(f"{API}/api/requests/{rid}/documents/{doc['id']}", headers=me)
    assert rm.status_code == 200
    assert requests.get(f"{API}/api/requests/{rid}/documents/{doc['id']}", headers=me).status_code == 404

    # cleanup leave record
    for x in mine_recs:
        requests.delete(f"{API}/api/leave-records/{x['id']}", headers=admin)

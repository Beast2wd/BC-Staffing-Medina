"""Trade approval routing (no admins) + one-tap approve/deny from email."""
import os
import re
import pytest
import httpx

BASE = open("/app/frontend/.env").read().split("REACT_APP_BACKEND_URL=")[1].split()[0].strip()
API = BASE + "/api"
MONGO = os.environ.get("MONGO_URL")


def login(p, pw):
    r = httpx.post(f"{API}/auth/login", json={"payroll_number": p, "password": pw}, timeout=30)
    assert r.status_code == 200, r.text
    return r.json()["access_token"]


def hdr(t):
    return {"Authorization": f"Bearer {t}", "Origin": BASE}


def my_pid(t):
    return httpx.get(f"{API}/requests/coworkers", headers=hdr(t), timeout=30)


@pytest.fixture(scope="module")
def tokens():
    return {"admin": login("100001", "admin123"), "ff": login("QAFF", "qapass123"), "ffc": login("QAFFC", "qapass123"), "capt": login("QACAPT", "qapass123")}


def coworker_id(t, name):
    rows = httpx.get(f"{API}/requests/coworkers", headers=hdr(t), timeout=30).json()
    return next(r["id"] for r in rows if r["name"] == name)


def next_shift_day(t, pid, shift):
    import datetime as dt
    rows = httpx.get(f"{API}/requests/coworkers", headers=hdr(t), timeout=30).json()
    # find a date in ~2-5 weeks where the requester works: use schedule endpoint
    for i in range(20, 60):
        d = (dt.date.today() + dt.timedelta(days=i)).isoformat()
        r = httpx.get(f"{API}/requests/shift-for/{d}", headers=hdr(t), timeout=30)
        if r.status_code == 200 and r.json().get("shift") == shift:
            return d
    return None


async def a_shift_day(db):
    import datetime as dt
    from shift_schedule import shift_for_date
    t = await db.tenants.find_one({"id": "tenant-medina-county"}, {"_id": 0, "settings": 1})
    for i in range(20, 70):
        d = (dt.date.today() + dt.timedelta(days=i)).isoformat()
        if shift_for_date((t or {}).get("settings") or {}, d) == "A":
            return d


def test_firefighter_trade_email_approve(tokens):
    import asyncio
    from motor.motor_asyncio import AsyncIOMotorClient
    db = AsyncIOMotorClient(MONGO)[os.environ["DB_NAME"]]
    loop = asyncio.new_event_loop()

    my_date = loop.run_until_complete(a_shift_day(db))
    partner = coworker_id(tokens["ff"], "QA Firefighter C")
    r = httpx.post(f"{API}/requests/trade", json={"partner_personnel_id": partner, "my_date": my_date, "notes": "iter130"}, headers=hdr(tokens["ff"]), timeout=30)
    assert r.status_code == 200, r.text
    rid = r.json()["id"]
    before = loop.run_until_complete(db.user_notifications.count_documents({"title": {"$regex": "needs your approval"}}))
    r = httpx.post(f"{API}/requests/{rid}/accept", json={}, headers=hdr(tokens["ffc"]), timeout=30)
    assert r.status_code == 200, r.text
    assert r.json()["status"] == "pending"

    notes = loop.run_until_complete(db.user_notifications.find({"title": {"$regex": "needs your approval"}}).sort("created_at", -1).to_list(10))
    new = notes[: len(notes) - before] if before else notes
    uids = {n["user_id"] for n in new if rid[:8] in str(n.get("message", "")) or True}
    users = loop.run_until_complete(db.users.find({"id": {"$in": list(uids)}}, {"_id": 0, "name": 1, "role": 1}).to_list(20))
    roles = {u["role"] for u in users}
    assert "admin" not in roles, users
    assert "QA Captain" in {u["name"] for u in users}, users

    acts = loop.run_until_complete(db.email_actions.find({"request_id": rid}).to_list(10))
    assert acts, "email action tokens should be issued"
    # tokens are hashed; mint a usable one the same way the server does
    import secrets, hashlib
    from datetime import datetime, timezone, timedelta
    raw = secrets.token_urlsafe(32)
    capt_user = loop.run_until_complete(db.users.find_one({"payroll_number": "QACAPT"}, {"_id": 0, "id": 1, "tenant_id": 1}))
    loop.run_until_complete(db.email_actions.insert_one({"id": "iter130-tok", "token_hash": hashlib.sha256(raw.encode()).hexdigest(), "request_id": rid, "user_id": capt_user["id"], "tenant_id": capt_user["tenant_id"],
                                                         "created_at": datetime.now(timezone.utc).isoformat(), "expires_at": (datetime.now(timezone.utc) + timedelta(days=1)).isoformat(), "used_at": None}))
    page = httpx.get(f"{API}/requests/email-action/{raw}", params={"do": "approve"}, timeout=30)
    assert page.status_code == 200 and "Shift trade approved" in page.text, page.text[:300]
    again = httpx.get(f"{API}/requests/email-action/{raw}", params={"do": "approve"}, timeout=30)
    assert "Already recorded" in again.text
    bad = httpx.get(f"{API}/requests/email-action/not-a-token", timeout=30)
    assert bad.status_code == 400 and "not valid" in bad.text
    req = loop.run_until_complete(db.member_requests.find_one({"id": rid}, {"_id": 0}))
    assert req["status"] == "approved" and req["decided_by"] == "QA Captain"

    # other approver's original token now reports already decided
    other = acts[0]
    raw2 = secrets.token_urlsafe(32)
    loop.run_until_complete(db.email_actions.insert_one({**{k: v for k, v in other.items() if k != "_id"}, "id": "iter130-tok2", "token_hash": hashlib.sha256(raw2.encode()).hexdigest()}))
    dec = httpx.get(f"{API}/requests/email-action/{raw2}", params={"do": "deny"}, timeout=30)
    assert "Already decided" in dec.text and "approved by QA Captain" in dec.text

    # cleanup
    httpx.post(f"{API}/requests/{rid}/reverse", json={"note": "iter130 cleanup"}, headers=hdr(tokens["admin"]), timeout=30)
    loop.run_until_complete(db.email_actions.delete_many({"request_id": rid}))
    loop.run_until_complete(db.member_requests.delete_one({"id": rid}))
    loop.run_until_complete(db.shift_trades.delete_many({"request_id": rid}))


def test_captain_trade_goes_to_bc_not_admin(tokens):
    import asyncio
    from motor.motor_asyncio import AsyncIOMotorClient
    from shift_schedule import shift_for_date
    import datetime as dt
    db = AsyncIOMotorClient(MONGO)[os.environ["DB_NAME"]]
    loop = asyncio.new_event_loop()
    my_date = loop.run_until_complete(a_shift_day(db))
    partner = coworker_id(tokens["capt"], "QA Firefighter C")
    r = httpx.post(f"{API}/requests/trade", json={"partner_personnel_id": partner, "my_date": my_date, "notes": "iter130 capt"}, headers=hdr(tokens["capt"]), timeout=30)
    assert r.status_code == 200, r.text
    rid = r.json()["id"]
    mark = dt.datetime.now(dt.timezone.utc).isoformat()
    r = httpx.post(f"{API}/requests/{rid}/accept", json={}, headers=hdr(tokens["ffc"]), timeout=30)
    assert r.status_code == 200, r.text
    notes = loop.run_until_complete(db.user_notifications.find({"title": {"$regex": "needs your approval"}, "created_at": {"$gte": mark}}).to_list(20))
    users = loop.run_until_complete(db.users.find({"id": {"$in": [n["user_id"] for n in notes]}}, {"_id": 0, "name": 1, "role": 1}).to_list(20))
    roles = {u["role"] for u in users}
    assert roles == {"battalion_chief"}, users
    httpx.post(f"{API}/requests/{rid}/deny", json={"note": "iter130 cleanup"}, headers=hdr(tokens["admin"]), timeout=30)
    loop.run_until_complete(db.email_actions.delete_many({"request_id": rid}))
    loop.run_until_complete(db.member_requests.delete_one({"id": rid}))

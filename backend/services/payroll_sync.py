"""Optional per-department payroll sync (UKG TeleStaff). Builds REG/OT/VAC/SICK/HOL entries, diffs them against an outbox,
and delivers changes by SFTP file, a UKG-provisioned API endpoint, or download. Off unless a Super Admin enables it."""
import asyncio
import csv
import hashlib
import io
import json
import logging
import os
from datetime import date as _date, datetime, timedelta, timezone
from typing import Iterable, Optional

import httpx
from cryptography.fernet import Fernet

from database import db
from shift_schedule import shift_for_date

log = logging.getLogger("payroll")
CODES = ("REG", "OT", "VAC", "SICK", "HOL")
LEAVE_CODE = {"vacation": "VAC", "sick": "SICK", "holiday": "HOL"}
DEFAULT_CODES = {"REG": "REG", "OT": "OT", "VAC": "VAC", "SICK": "SICK", "HOL": "HOL"}
SECRET_FIELDS = ("sftp_password", "sftp_private_key", "api_client_secret")


def _fernet() -> Fernet:
    return Fernet(os.environ["PAYROLL_SECRET_KEY"].encode())


async def get_config(tenant_id: str) -> dict:
    t = await db.tenants.find_one({"id": tenant_id}, {"_id": 0, "settings": 1, "timezone": 1}) or {}
    return ((t.get("settings") or {}).get("payroll_integration") or {})


async def save_secrets(tenant_id: str, values: dict):
    enc = {k: _fernet().encrypt(v.encode()).decode() for k, v in values.items() if k in SECRET_FIELDS and v}
    if enc:
        await db.payroll_secrets.update_one({"tenant_id": tenant_id}, {"$set": enc}, upsert=True)


async def secret_flags(tenant_id: str) -> dict:
    doc = await db.payroll_secrets.find_one({"tenant_id": tenant_id}, {"_id": 0}) or {}
    return {k: bool(doc.get(k)) for k in SECRET_FIELDS}


async def _secrets(tenant_id: str) -> dict:
    doc = await db.payroll_secrets.find_one({"tenant_id": tenant_id}, {"_id": 0}) or {}
    return {k: _fernet().decrypt(doc[k].encode()).decode() for k in SECRET_FIELDS if doc.get(k)}


def _hrs(on: str, off: Optional[str], start: str) -> float:
    m = lambda t: int(t[:2]) * 60 + int(t[3:])  # noqa: E731
    s0 = m(start)
    a = m(on) + (1440 if m(on) < s0 else 0)
    b = (m(off) + (1440 if m(off) <= s0 else 0)) if off else s0 + 1440
    return max(0.0, round((b - a) / 60, 2))


def _days(a: str, b: str) -> list:
    d0, d1 = _date.fromisoformat(a), _date.fromisoformat(b or a)
    return [(d0 + timedelta(days=i)).isoformat() for i in range((d1 - d0).days + 1)]


async def build_entries(tenant_id: str, start: str, end: str) -> list:
    """Every payroll line for the date range. Each line has a stable source_id so edits update and removals delete."""
    t = await db.tenants.find_one({"id": tenant_id}, {"_id": 0, "settings": 1}) or {}
    settings = t.get("settings") or {}
    shift_start = settings.get("shift_start_time") or "07:00"
    cfg = settings.get("payroll_integration") or {}
    codes = {**DEFAULT_CODES, **(cfg.get("codes") or {})}
    people = {p["id"]: p for p in await db.personnel.find({"tenant_id": tenant_id}, {"_id": 0, "id": 1, "payroll_number": 1, "telestaff_id": 1, "name": 1,
                                                                                    "shift": 1, "station_id": 1, "is_active": 1, "personnel_type": 1}).to_list(5000)}
    emp = lambda pid: ((people.get(pid) or {}).get("telestaff_id") or (people.get(pid) or {}).get("payroll_number") or "")  # noqa: E731
    dates = _days(start, end)
    out = []

    def line(pid, d, code, hours, src, s_time=None, e_time=None):
        if hours and hours > 0 and emp(pid):
            out.append({"employee_id": emp(pid), "name": people[pid]["name"], "date": d, "start": s_time, "end": e_time,
                        "hours": round(hours, 2), "code": code, "work_code": codes.get(code) or code, "source_id": src})

    # Overtime worked
    for r in await db.overtime_records.find({"tenant_id": tenant_id, "status": "assigned", "date": {"$gte": start, "$lte": end}}, {"_id": 0}).to_list(10000):
        if r.get("personnel_id") in people:
            line(r["personnel_id"], r["date"], "OT", float(r.get("hours") or 0), f"ot:{r['id']}", shift_start)

    # Benefit time used (multi-day records are split evenly per day)
    leave_by_day = {}
    for r in await db.leave_records.find({"tenant_id": tenant_id, "status": "approved", "start_date": {"$lte": end}, "end_date": {"$gte": start}}, {"_id": 0}).to_list(10000):
        code = LEAVE_CODE.get(r.get("leave_type")) or LEAVE_CODE.get(r.get("pay_source"))
        span = _days(r["start_date"], r.get("end_date"))
        per = float(r.get("hours") or 0) / max(1, len(span))
        for d in span:
            leave_by_day[(r["personnel_id"], d)] = leave_by_day.get((r["personnel_id"], d), 0) + per
            if code and start <= d <= end and r.get("personnel_id") in people:
                line(r["personnel_id"], d, code, per, f"leave:{r['id']}:{d}")

    # Trades: who is off / who works whose day
    swaps_off, swaps_on = set(), {}
    for r in await db.member_requests.find({"tenant_id": tenant_id, "type": "trade", "status": "approved"}, {"_id": 0, "requester_personnel_id": 1, "partner_personnel_id": 1, "my_date": 1, "partner_date": 1}).to_list(10000):
        a, b = r.get("requester_personnel_id"), r.get("partner_personnel_id")
        if r.get("my_date"):
            swaps_off.add((a, r["my_date"])); swaps_on.setdefault(r["my_date"], set()).add(b)
        if r.get("partner_date"):
            swaps_off.add((b, r["partner_date"])); swaps_on.setdefault(r["partner_date"], set()).add(a)

    # Actual hours on duty (duty-time records, else a full tour day; minus benefit time with no duty record)
    duty = {}
    for r in await db.duty_times.find({"tenant_id": tenant_id, "date": {"$gte": start, "$lte": end}}, {"_id": 0}).to_list(20000):
        duty.setdefault((r["personnel_id"], r["date"]), []).append(r)
    today = _date.today().isoformat()
    for d in dates:
        if d > today:  # hours on duty only once the day has been worked
            continue
        shift = shift_for_date(settings, d)
        on_duty = {pid for pid, p in people.items() if p.get("is_active", True) and p.get("shift") == shift and p.get("station_id") not in ("admin", "", None)}
        on_duty = (on_duty | swaps_on.get(d, set()) | {pid for (pid, dd) in duty if dd == d}) - {pid for (pid, dd) in swaps_off if dd == d}
        for pid in on_duty:
            recs = duty.get((pid, d))
            if recs:
                if all(x.get("not_working") for x in recs):
                    continue
                hrs = sum(_hrs(x.get("on_time") or shift_start, x.get("off_time"), shift_start) for x in recs if not x.get("not_working"))
                first = min((x.get("on_time") or shift_start) for x in recs if not x.get("not_working"))
                offs = [x.get("off_time") for x in recs if not x.get("not_working")]
                last = None if any(o is None for o in offs) else max(offs)
                line(pid, d, "REG", hrs, f"reg:{pid}:{d}", first, last)
            else:
                line(pid, d, "REG", max(0.0, 24 - leave_by_day.get((pid, d), 0)), f"reg:{pid}:{d}", shift_start)
    return out


def _hash(e: dict) -> str:
    return hashlib.sha256(json.dumps(e, sort_keys=True).encode()).hexdigest()


async def diff_into_outbox(tenant_id: str, start: str, end: str) -> int:
    """Queue adds/changes/deletes for the range vs what was last queued. Returns number of queued changes."""
    entries = {e["source_id"]: e for e in await build_entries(tenant_id, start, end)}
    prior = {o["source_id"]: o for o in await db.payroll_outbox.find({"tenant_id": tenant_id, "date": {"$gte": start, "$lte": end}, "action": {"$ne": "delete"}}, {"_id": 0}).to_list(50000)}
    now, n = datetime.now(timezone.utc).isoformat(), 0
    for sid, e in entries.items():
        h = _hash(e)
        if prior.get(sid, {}).get("hash") == h:
            continue
        await db.payroll_outbox.update_one({"tenant_id": tenant_id, "source_id": sid}, {"$set": {
            "entry": e, "hash": h, "date": e["date"], "action": "update" if sid in prior else "add", "status": "queued", "queued_at": now, "last_error": None}}, upsert=True)
        n += 1
    for sid, o in prior.items():
        if sid not in entries:
            await db.payroll_outbox.update_one({"tenant_id": tenant_id, "source_id": sid}, {"$set": {"action": "delete", "status": "queued", "queued_at": now, "hash": None, "last_error": None}})
            n += 1
    return n


def to_csv(rows: Iterable[dict]) -> str:
    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow(["Action", "EmployeeID", "Name", "WorkDate", "StartTime", "EndTime", "Hours", "WorkCode", "SourceID"])
    for o in rows:
        e = o["entry"]
        w.writerow([o["action"].upper(), e["employee_id"], e["name"], e["date"], (e.get("start") or "").replace(":", ""), (e.get("end") or "").replace(":", ""), f"{e['hours']:g}", e["work_code"], o["source_id"]])
    return buf.getvalue()


def _sftp(cfg: dict, sec: dict, work):
    """Open the department's UKG SFTP login (10s connect / 20s auth timeouts) and run work(sftp_client, folder)."""
    import socket
    import paramiko
    s = cfg.get("sftp") or {}
    if not s.get("host") or not s.get("username"):
        raise ValueError("Enter the SFTP host and username from UKG, then Save")
    sock = socket.create_connection((s["host"], int(s.get("port") or 22)), timeout=10)
    tr = paramiko.Transport(sock)
    tr.banner_timeout, tr.auth_timeout = 15, 20
    try:
        pkey = None
        if sec.get("sftp_private_key"):
            k = sec["sftp_private_key"]
            pkey = (paramiko.RSAKey if "RSA" in k else paramiko.Ed25519Key).from_private_key(io.StringIO(k))
        tr.connect(username=s["username"], password=sec.get("sftp_password") or None, pkey=pkey)
        return work(paramiko.SFTPClient.from_transport(tr), (s.get("directory") or ".").rstrip("/") or ".")
    finally:
        tr.close()


async def _send_sftp(cfg: dict, sec: dict, tenant_id: str, body: str) -> str:
    def work(sf, folder):
        name = f"bcstaffing360_{tenant_id}_{datetime.now(timezone.utc).strftime('%Y%m%d%H%M%S')}.csv"
        with sf.open(f"{folder}/{name}.part", "w") as f:
            f.write(body)
        sf.rename(f"{folder}/{name}.part", f"{folder}/{name}")
        return name
    return await asyncio.to_thread(_sftp, cfg, sec, work)


def _api_cfg(cfg: dict) -> dict:
    a = cfg.get("api") or {}
    if not (a.get("base_url") and a.get("token_url") and a.get("client_id")):
        raise ValueError("Enter the TeleStaff API address, sign-in address and client ID from UKG, then Save")
    return a


async def _send_api(cfg: dict, sec: dict, rows: list) -> str:
    a = _api_cfg(cfg)
    if not a.get("write_path"):
        raise ValueError("Enter the time-entry path UKG provisioned for this department")
    async with httpx.AsyncClient(timeout=30) as x:
        tok = await x.post(a["token_url"], data={"grant_type": "client_credentials", "client_id": a["client_id"], "client_secret": sec.get("api_client_secret", "")})
        tok.raise_for_status()
        r = await x.post(a["base_url"].rstrip("/") + "/" + a["write_path"].lstrip("/"), headers={"Authorization": f"Bearer {tok.json()['access_token']}"},
                         json={"entries": [{"action": o["action"], **o["entry"]} for o in rows]})
        r.raise_for_status()
        return f"HTTP {r.status_code}"


async def test_connection(tenant_id: str, cfg: dict) -> str:
    mode, sec = cfg.get("delivery") or "file", await _secrets(tenant_id)
    if mode == "file":
        return "Download mode: nothing to connect to"
    if mode == "api":
        a = _api_cfg(cfg)
        async with httpx.AsyncClient(timeout=20) as x:
            r = await x.post(a["token_url"], data={"grant_type": "client_credentials", "client_id": a["client_id"], "client_secret": sec.get("api_client_secret", "")})
            r.raise_for_status()
        return "Signed in to the TeleStaff API"
    await asyncio.to_thread(_sftp, cfg, sec, lambda sf, folder: sf.listdir(folder))
    return "Connected to the UKG SFTP folder"


async def deliver(tenant_id: str) -> dict:
    """Send everything queued (or previously failed). Download-only departments keep items 'ready'."""
    cfg = await get_config(tenant_id)
    if not cfg.get("enabled"):
        return {"sent": 0, "status": "disabled"}
    rows = await db.payroll_outbox.find({"tenant_id": tenant_id, "status": {"$in": ["queued", "failed"]}}, {"_id": 0}).sort("date", 1).to_list(5000)
    if not rows:
        return {"sent": 0, "status": "nothing to send"}
    mode = cfg.get("delivery") or "file"
    ids = [o["source_id"] for o in rows]
    now = datetime.now(timezone.utc).isoformat()
    if mode == "file":
        await db.payroll_outbox.update_many({"tenant_id": tenant_id, "source_id": {"$in": ids}}, {"$set": {"status": "ready"}})
        return {"sent": 0, "status": f"{len(rows)} ready to download"}
    try:
        sec = await _secrets(tenant_id)
        ref = await (_send_sftp(cfg, sec, tenant_id, to_csv(rows)) if mode == "sftp" else _send_api(cfg, sec, rows))
        await db.payroll_outbox.update_many({"tenant_id": tenant_id, "source_id": {"$in": ids}}, {"$set": {"status": "sent", "sent_at": now, "ref": ref}, "$inc": {"attempts": 1}})
        await db.payroll_sync_log.insert_one({"tenant_id": tenant_id, "at": now, "ok": True, "count": len(rows), "mode": mode, "ref": ref})
        return {"sent": len(rows), "status": "sent", "ref": ref}
    except Exception as e:  # recorded for the Super Admin log; retried next change / nightly
        msg = str(e)[:300]
        log.warning("payroll deliver %s failed: %s", tenant_id, msg)
        await db.payroll_outbox.update_many({"tenant_id": tenant_id, "source_id": {"$in": ids}}, {"$set": {"status": "failed", "last_error": msg}, "$inc": {"attempts": 1}})
        await db.payroll_sync_log.insert_one({"tenant_id": tenant_id, "at": now, "ok": False, "count": len(rows), "mode": mode, "error": msg})
        return {"sent": 0, "status": "failed", "error": msg}


async def sync_range(tenant_id: str, start: str, end: str) -> dict:
    if not (await get_config(tenant_id)).get("enabled"):
        return {"queued": 0, "status": "disabled"}
    queued = await diff_into_outbox(tenant_id, start, end)
    return {"queued": queued, **(await deliver(tenant_id))}


_pending: dict = {}


def touch(tenant_id: Optional[str], *dates: Optional[str]):
    """Something changed on these dates: re-sync a few seconds later (batched). Silently a no-op for departments not using it."""
    ds = {d for d in dates if d}
    if not tenant_id or not ds:
        return
    first = tenant_id not in _pending
    _pending.setdefault(tenant_id, set()).update(ds)
    if first:
        try:
            asyncio.get_running_loop().create_task(_flush(tenant_id))
        except RuntimeError:
            _pending.pop(tenant_id, None)


def payroll_touch_range(tenant_id: Optional[str], start: Optional[str], end: Optional[str]):
    if start:
        touch(tenant_id, start, end or start)


async def _flush(tenant_id: str):
    await asyncio.sleep(5)
    ds = sorted(_pending.pop(tenant_id, set()))
    try:
        if ds and (await get_config(tenant_id)).get("enabled"):
            await sync_range(tenant_id, ds[0], ds[-1])
    except Exception as e:
        log.warning("payroll sync %s failed: %s", tenant_id, e)


async def nightly_catch_up():
    """Daily: re-check the last 35 days for every enabled department and retry failures."""
    end = _date.today().isoformat()
    start = (_date.today() - timedelta(days=35)).isoformat()
    for t in await db.tenants.find({"settings.payroll_integration.enabled": True}, {"_id": 0, "id": 1}).to_list(1000):
        try:
            await sync_range(t["id"], start, end)
        except Exception as e:
            log.warning("payroll nightly %s failed: %s", t["id"], e)

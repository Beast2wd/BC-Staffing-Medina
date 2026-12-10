"""On-duty times per member, per tour day, per station (separate from apparatus so moves don't reset them)."""
import re
import uuid
from datetime import datetime, timedelta, timezone
from typing import Optional
from zoneinfo import ZoneInfo

from database import db

HHMM = re.compile(r"^([01]\d|2[0-3]):[0-5]\d$")


async def dept_clock(tenant_id: Optional[str]) -> dict:
    """Department-local now, shift start (HH:MM) and the tour day currently on duty (before shift change = yesterday)."""
    t = await db.tenants.find_one({"id": tenant_id}, {"_id": 0, "timezone": 1, "settings": 1}) if tenant_id else None
    s = (t or {}).get("settings") or {}
    try:
        now = datetime.now(ZoneInfo((t or {}).get("timezone") or s.get("timezone") or "America/Chicago"))
    except Exception:
        now = datetime.now(timezone.utc)
    start = s.get("shift_start_time") or "07:00"
    duty = now.date() - timedelta(days=1) if now.strftime("%H:%M") < start else now.date()
    return {"now": now, "hhmm": now.strftime("%H:%M"), "shift_start": start, "duty_date": duty.isoformat(), "settings": s}


async def mark(tenant_id, date: str, personnel_id: str, station_id: str, *, on=None, off=None, clear_off=False, note: str = "", by: str = "", hhmm: str = ""):
    """Upsert one member-day-station record; only the given fields change. History keeps who/when (not shown on screen)."""
    q = {"tenant_id": tenant_id, "date": date, "personnel_id": personnel_id, "station_id": station_id}
    sets = {"updated_at": datetime.now(timezone.utc).isoformat(), "updated_by": by}
    if on:
        sets["on_time"] = on
        sets["not_working"] = False
    if off:
        sets["off_time"] = off
    elif clear_off:
        sets["off_time"] = None
    upd = {"$set": sets, "$setOnInsert": {"id": str(uuid.uuid4())}}
    if note:
        upd["$push"] = {"history": {"time": hhmm, "text": note, "by": by, "at": sets["updated_at"]}}
    await db.duty_times.update_one(q, upd, upsert=True)
    from services.payroll_sync import touch
    touch(tenant_id, date)


async def station_move(tenant_id, date: str, personnel_id: str, from_station: str, to_station: str, text: str, by: str):
    """Mid-shift fill-in / re-route / return: off at the old station and on at the new one, stamped now (only for the tour day on duty)."""
    c = await dept_clock(tenant_id)
    if date != c["duty_date"] or not from_station or not to_station:
        return
    await mark(tenant_id, date, personnel_id, from_station, off=c["hhmm"], note=f"Left: {text}", by=by, hhmm=c["hhmm"])
    # Back at a station they already worked today: keep the original on-shift time, just clear the off time
    been = await db.duty_times.find_one({"tenant_id": tenant_id, "date": date, "personnel_id": personnel_id, "station_id": to_station}, {"_id": 1})
    await mark(tenant_id, date, personnel_id, to_station, on=None if been else c["hhmm"], clear_off=True, note=f"Arrived: {text}", by=by, hhmm=c["hhmm"])


async def undo_station_move(tenant_id, doc: dict, by: str):
    """Fill-in deleted (entered by mistake) on the duty day: clear the home Off time and drop the receiving-station record."""
    c = await dept_clock(tenant_id)
    if not (doc.get("start_date") <= c["duty_date"] <= doc.get("end_date", doc.get("start_date"))):
        return
    q = {"tenant_id": tenant_id, "date": c["duty_date"], "personnel_id": doc["personnel_id"]}
    await db.duty_times.delete_one({**q, "station_id": doc["to_station_id"]})
    if await db.duty_times.find_one({**q, "station_id": doc["from_station_id"]}, {"_id": 1}):
        await mark(tenant_id, c["duty_date"], doc["personnel_id"], doc["from_station_id"], clear_off=True, note="Fill-in removed", by=by, hhmm=c["hhmm"])


async def apparatus_change(tenant_id, date: str, station_id: str, added, removed, apparatus: str, by: str):
    """Same-station rig moves: history line only, on-shift time is untouched (only for the tour day on duty)."""
    c = await dept_clock(tenant_id)
    if date != c["duty_date"]:
        return
    for pid in removed:
        if not pid.startswith("pt-"):
            await mark(tenant_id, date, pid, station_id, note=f"Off {apparatus}", by=by, hhmm=c["hhmm"])
    for pid in added:
        if not pid.startswith("pt-"):
            await mark(tenant_id, date, pid, station_id, note=f"On {apparatus}", by=by, hhmm=c["hhmm"])

"""Quarterly overtime recap emailed to each member: hours, shifts worked, by fire station and by shift."""
import logging
from collections import defaultdict
from datetime import date, datetime, timezone
from typing import Optional
from zoneinfo import ZoneInfo

from database import db
from routes.user_notifications_routes import create_notification_for_personnel
from shift_schedule import get_shift_for_date

log = logging.getLogger("ot-summary")
QUARTER_STARTS = (1, 4, 7, 10)


def previous_quarter(today: date) -> tuple:
    q = (today.month - 1) // 3  # current quarter index 0-3
    year, pq = (today.year - 1, 3) if q == 0 else (today.year, q - 1)
    start = date(year, pq * 3 + 1, 1)
    end = date(year + (pq == 3), 1 if pq == 3 else pq * 3 + 4, 1)
    return f"Q{pq + 1} {year}", start.isoformat(), end.isoformat()


def _us(d: str) -> str:
    return f"{d[5:7]}/{d[8:10]}/{d[:4]}"


async def send_quarter_summaries(force_tenant: Optional[str] = None, force_today: Optional[str] = None, only_personnel: Optional[str] = None) -> dict:
    """Runs daily; sends on the 1st day of Jan/Apr/Jul/Oct (department time) once per department per quarter."""
    out = {}
    q = {"id": force_tenant} if force_tenant else {}
    async for t in db.tenants.find(q, {"_id": 0, "id": 1, "timezone": 1, "settings.timezone": 1}):
        tid = t["id"]
        try:
            zone = ZoneInfo(t.get("timezone") or (t.get("settings") or {}).get("timezone") or "America/Chicago")
        except Exception:
            zone = ZoneInfo("America/Chicago")
        today = date.fromisoformat(force_today) if force_today else datetime.now(zone).date()
        if not force_today and not (today.day == 1 and today.month in QUARTER_STARTS):
            continue
        label, start, end = previous_quarter(today)
        if not only_personnel:
            if await db.ot_quarter_summaries.find_one({"tenant_id": tid, "quarter": label}):
                out[tid] = "already sent"
                continue
            await db.ot_quarter_summaries.insert_one({"tenant_id": tid, "quarter": label, "at": datetime.now(timezone.utc).isoformat()})
        rq = {"tenant_id": tid, "status": "assigned", "date": {"$gte": start, "$lt": end}}
        if only_personnel:
            rq["personnel_id"] = only_personnel
        recs = await db.overtime_records.find(rq, {"_id": 0, "personnel_id": 1, "date": 1, "hours": 1, "station_id": 1}).to_list(20000)
        stations = {s["id"]: (f"Fire Station {s['station_number']}" if s.get("station_number") else s.get("name", "Station"))
                    async for s in db.stations.find({"tenant_id": tid}, {"_id": 0, "id": 1, "name": 1, "station_number": 1})}
        by_person = defaultdict(list)
        for r in recs:
            by_person[r["personnel_id"]].append(r)
        sent = 0
        for pid, rows in by_person.items():
            total = sum(float(r.get("hours") or 0) for r in rows)
            st_hours, sh_hours = defaultdict(float), defaultdict(float)
            for r in rows:
                h = float(r.get("hours") or 0)
                st_hours[stations.get(r.get("station_id"), "Unassigned station")] += h
                sh_hours[get_shift_for_date(r["date"], tid) or "-"] += h
            days = ", ".join(_us(r["date"]) for r in sorted(rows, key=lambda x: x["date"]))
            msg = (f"Your overtime recap for {label} ({_us(start)} to {_us(previous_day(end))}):\n"
                   f"Total: {total:g} hours across {len(rows)} shift{'s' if len(rows) != 1 else ''}.\n\n"
                   "By fire station:\n" + "\n".join(f"  {k}: {v:g} hours" for k, v in sorted(st_hours.items())) + "\n\n"
                   "By shift:\n" + "\n".join(f"  {k} Shift: {v:g} hours" for k, v in sorted(sh_hours.items())) + "\n\n"
                   f"Dates worked: {days}")
            await create_notification_for_personnel(pid, f"Overtime recap {label}", msg, "overtime", "/overtime", "View Overtime",
                                                    {"quarter": label, "hours": total}, tid)
            sent += 1
        out[tid] = {"quarter": label, "members": sent}
        log.info("OT quarter summary %s %s: %s members", tid, label, sent)
    return out


def previous_day(iso: str) -> str:
    from datetime import timedelta
    return (date.fromisoformat(iso) - timedelta(days=1)).isoformat()

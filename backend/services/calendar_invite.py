"""Add-to-calendar (.ics) files for approved overtime, shift trades and leave."""
from datetime import datetime, timedelta, timezone
from typing import List, Optional
from zoneinfo import ZoneInfo

from database import db

DEFAULT_START = "07:00"
_F = "%Y%m%dT%H%M%SZ"


async def dept_shift_start(tenant_id: Optional[str]) -> tuple:
    """(ZoneInfo, hour, minute) for the department's shift change."""
    t = await db.tenants.find_one({"id": tenant_id}, {"_id": 0, "timezone": 1, "settings.timezone": 1, "settings.shift_start_time": 1}) if tenant_id else None
    s = (t or {}).get("settings") or {}
    try:
        zone = ZoneInfo((t or {}).get("timezone") or s.get("timezone") or "America/Chicago")
    except Exception:
        zone = ZoneInfo("America/Chicago")
    hh, mm = (s.get("shift_start_time") or DEFAULT_START).split(":")
    return zone, int(hh), int(mm)


def _esc(v: str) -> str:
    return (v or "").replace("\\", "\\\\").replace(";", "\\;").replace(",", "\\,").replace("\n", "\\n")


async def shift_event(tenant_id, *, uid: str, date: str, hours: float, summary: str, location: str = "", description: str = "",
                      cancel: bool = False, reminder_hours: int = 12, sequence: Optional[int] = None) -> List[str]:
    zone, hh, mm = await dept_shift_start(tenant_id)
    start = datetime.strptime(date[:10], "%Y-%m-%d").replace(hour=hh, minute=mm, tzinfo=zone).astimezone(timezone.utc)
    end = start + timedelta(hours=hours or 24)
    ev = ["BEGIN:VEVENT", f"UID:{uid}@bcstaffing360.com", f"DTSTAMP:{datetime.now(timezone.utc).strftime(_F)}",
          f"DTSTART:{start.strftime(_F)}", f"DTEND:{end.strftime(_F)}", f"SUMMARY:{'CANCELLED ' if cancel else ''}{_esc(summary)}",
          f"LOCATION:{_esc(location)}", f"DESCRIPTION:{_esc(description)}", f"STATUS:{'CANCELLED' if cancel else 'CONFIRMED'}",
          f"SEQUENCE:{sequence if sequence is not None else (1 if cancel else 0)}"]
    if not cancel and reminder_hours:
        ev += ["BEGIN:VALARM", "ACTION:DISPLAY", f"DESCRIPTION:{_esc(summary)} starts in {reminder_hours} hours", f"TRIGGER:-PT{reminder_hours}H", "END:VALARM"]
    return ev + ["END:VEVENT"]


def all_day_event(*, uid: str, date: str, summary: str, description: str = "") -> List[str]:
    d = datetime.strptime(date[:10], "%Y-%m-%d")
    return ["BEGIN:VEVENT", f"UID:{uid}@bcstaffing360.com", f"DTSTAMP:{datetime.now(timezone.utc).strftime(_F)}",
            f"DTSTART;VALUE=DATE:{d.strftime('%Y%m%d')}", f"DTEND;VALUE=DATE:{(d + timedelta(days=1)).strftime('%Y%m%d')}",
            f"SUMMARY:{_esc(summary)}", f"DESCRIPTION:{_esc(description)}", "STATUS:CONFIRMED", "TRANSP:TRANSPARENT", "END:VEVENT"]


def calendar(events: List[List[str]], cancel: bool = False) -> bytes:
    lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//BC Staffing 360//Schedule//EN", f"METHOD:{'CANCEL' if cancel else 'PUBLISH'}"]
    for e in events:
        lines += e
    return ("\r\n".join(lines + ["END:VCALENDAR"]) + "\r\n").encode()


def attach(filename: str, content: bytes) -> list:
    return [{"filename": filename, "content": content}]


async def station_label(tenant_id, station_id: Optional[str], date: str) -> str:
    """'Fire Station 10-B Shift' (or just the station when no shift applies)."""
    from shift_schedule import get_shift_for_date
    q = {"id": station_id}
    if tenant_id:
        q["tenant_id"] = tenant_id
    st = await db.stations.find_one(q, {"_id": 0, "name": 1, "station_number": 1}) if station_id else None
    station = (f"Fire Station {st['station_number']}" if st.get("station_number") else st.get("name")) if st else "an unassigned station"
    shift = get_shift_for_date(date, tenant_id) if date else ""
    return f"{station}-{shift} Shift" if shift else station

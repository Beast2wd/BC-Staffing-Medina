"""Daily Officer Log: per-station, per-shift-day timestamped entries (events, visitors, equipment …) with roll-forward of open equipment items and a printable PDF."""
import io
import uuid
from datetime import datetime, timezone, timedelta
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import StreamingResponse
from pydantic import BaseModel
from reportlab.lib import colors
from reportlab.lib.pagesizes import letter
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import inch
from reportlab.platypus import PageBreak, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

from auth import get_current_user, get_shift_for_date
from database import db
from features import feature_gate, feature_on
from models import UserRole
from shift_schedule import get_tour_info
from tenant_utils import add_tenant_to_query, get_tenant_id

router = APIRouter(prefix="/station-log", tags=["Station Log"], dependencies=[Depends(feature_gate("station_log", writes_only=True))])

CATEGORIES = ("event", "visitor", "equipment", "apparatus", "training", "maintenance", "other")
CATEGORY_LABELS = {"event": "Event", "visitor": "Visitor", "equipment": "Equipment", "apparatus": "Apparatus", "training": "Training", "maintenance": "Maintenance", "other": "Other"}
CHIEF_ROLES = (UserRole.ADMIN, UserRole.BATTALION_CHIEF)
OFFICER_ROLES = (UserRole.CAPTAIN, UserRole.LIEUTENANT)


async def officer_access(user: dict) -> dict:
    """Who may open the OFFICER tab: admin, chiefs (rank has 'Chief'), Lt/Capt, Engineers and personnel approved to ride officer.
    {can_view, all_stations, station_ids}"""
    rank = (user.get("rank") or "").lower()
    if user.get("_is_super_admin") or user.get("role") in CHIEF_ROLES or "chief" in rank:
        return {"can_view": True, "all_stations": True, "station_ids": []}
    me = await db.personnel.find_one(add_tenant_to_query({"payroll_number": user.get("payroll_number")}, user), {"_id": 0, "station_id": 1, "rank": 1, "can_ride_officer": 1}) if user.get("payroll_number") else None
    prank = ((me or {}).get("rank") or rank).lower()
    eligible = user.get("role") in OFFICER_ROLES or "chief" in prank or "lieutenant" in prank or "captain" in prank or "engineer" in prank or bool((me or {}).get("can_ride_officer"))
    stations = {s for s in (user.get("station_id"), (me or {}).get("station_id")) if s}
    return {"can_view": eligible, "all_stations": False, "station_ids": sorted(stations)}


async def assert_can_write(user: dict, station_id: str) -> dict:
    acc = await officer_access(user)
    if not acc["can_view"]:
        raise HTTPException(status_code=403, detail="Only officers can write in the officer log")
    if not acc["all_stations"] and station_id not in acc["station_ids"]:
        raise HTTPException(status_code=403, detail="You can only write in your own station's log")
    return acc


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def who(u: dict) -> str:
    return f"{u.get('rank') or ''} {u.get('name') or ''}".strip() or u.get("payroll_number", "")


class EntryIn(BaseModel):
    station_id: str
    date: str
    category: str = "event"
    text: str
    time: Optional[str] = None  # HH:MM department local; defaults to now


class EntryPatch(BaseModel):
    category: Optional[str] = None
    text: Optional[str] = None
    time: Optional[str] = None


class ResolveIn(BaseModel):
    resolved: bool = True


def _valid_date(s: str, label="date"):
    try:
        datetime.strptime(s, "%Y-%m-%d")
    except (TypeError, ValueError):
        raise HTTPException(status_code=400, detail=f"{label} must be YYYY-MM-DD")
    return s


def _valid_time(s: Optional[str]):
    if s is None:
        return None
    try:
        datetime.strptime(s, "%H:%M")
    except ValueError:
        raise HTTPException(status_code=400, detail="time must be HH:MM")
    return s


async def _local_hhmm(tenant_id: Optional[str]) -> str:
    from zoneinfo import ZoneInfo
    t = await db.tenants.find_one({"id": tenant_id}, {"_id": 0, "settings.timezone": 1}) if tenant_id else None
    tz = ((t or {}).get("settings") or {}).get("timezone") or "America/Chicago"
    return datetime.now(ZoneInfo(tz)).strftime("%H:%M")


@router.get("/access")
async def my_access(user: dict = Depends(get_current_user)):
    acc = await officer_access(user)
    tid = get_tenant_id(user)
    q = {"tenant_id": tid} if tid else {}
    if not acc["all_stations"]:
        q["id"] = {"$in": acc["station_ids"]}
    stations = await db.stations.find(q, {"_id": 0, "id": 1, "station_number": 1, "name": 1, "battalion_id": 1}).to_list(500)
    stations.sort(key=lambda s: str(s.get("station_number", "")).zfill(4))
    return {**acc, "stations": stations, "carry_forward": await feature_on(user, "station_log_carry")}


@router.get("/entries")
async def list_entries(station_id: str, date: str, user: dict = Depends(get_current_user)):
    _valid_date(date)
    tid = get_tenant_id(user)
    scope = add_tenant_to_query({}, user)
    entries = await db.station_log_entries.find({**scope, "station_id": station_id, "date": date}, {"_id": 0}).sort([("time", 1), ("created_at", 1)]).to_list(1000)
    carry = await feature_on(user, "station_log_carry")
    open_items = []
    if carry:
        open_items = await db.station_log_entries.find({**scope, "station_id": station_id, "category": {"$in": ["equipment", "apparatus"]}, "resolved": {"$ne": True}, "date": {"$lt": date}}, {"_id": 0}).sort([("date", 1), ("time", 1)]).to_list(200)
    acc = await officer_access(user)
    info = get_tour_info(date, tid)
    return {"station_id": station_id, "date": date, "shift": info["shift"], "tour_day": info["day"], "tour_length": info["length"], "entries": entries, "open_items": open_items,
            "carry_forward": carry, "can_write": acc["can_view"] and (acc["all_stations"] or station_id in acc["station_ids"])}


@router.post("/entries")
async def add_entry(data: EntryIn, user: dict = Depends(get_current_user)):
    _valid_date(data.date)
    if data.category not in CATEGORIES:
        raise HTTPException(status_code=400, detail=f"category must be one of {list(CATEGORIES)}")
    if not data.text.strip():
        raise HTTPException(status_code=400, detail="Write something first")
    await assert_can_write(user, data.station_id)
    tid = get_tenant_id(user)
    doc = {"id": str(uuid.uuid4()), "tenant_id": tid, "station_id": data.station_id, "date": data.date, "shift": get_shift_for_date(data.date, tid),
           "time": _valid_time(data.time) or await _local_hhmm(tid), "category": data.category, "text": data.text.strip(),
           "author_id": user.get("id"), "author": who(user), "created_at": now_iso(), "updated_at": None, "edited_by": None,
           "resolved": False if data.category in ("equipment", "apparatus") else None, "resolved_at": None, "resolved_by": None}
    await db.station_log_entries.insert_one(doc)
    doc.pop("_id", None)
    return doc


class EntryBatchIn(BaseModel):
    station_id: str
    date: str
    entries: List[dict] = []  # [{category, text, time?}]


@router.post("/entries/batch")
async def add_entries(data: EntryBatchIn, user: dict = Depends(get_current_user)):
    """Save several notepad lines in one stroke; blank lines are skipped, all-or-nothing validation."""
    _valid_date(data.date)
    await assert_can_write(user, data.station_id)
    lines = [e for e in data.entries if str((e or {}).get("text") or "").strip()]
    if not lines:
        raise HTTPException(status_code=400, detail="Write at least one entry first")
    if len(lines) > 100:
        raise HTTPException(status_code=400, detail="Add at most 100 entries at a time")
    for e in lines:
        if (e.get("category") or "event") not in CATEGORIES:
            raise HTTPException(status_code=400, detail=f"category must be one of {list(CATEGORIES)}")
        _valid_time(e.get("time") or None)
    tid = get_tenant_id(user)
    shift = get_shift_for_date(data.date, tid)
    fallback_time = await _local_hhmm(tid)
    docs = []
    for e in lines:
        cat = e.get("category") or "event"
        docs.append({"id": str(uuid.uuid4()), "tenant_id": tid, "station_id": data.station_id, "date": data.date, "shift": shift,
                     "time": e.get("time") or fallback_time, "category": cat, "text": str(e["text"]).strip(),
                     "author_id": user.get("id"), "author": who(user), "created_at": now_iso(), "updated_at": None, "edited_by": None,
                     "resolved": False if cat in ("equipment", "apparatus") else None, "resolved_at": None, "resolved_by": None})
    await db.station_log_entries.insert_many([dict(d) for d in docs])
    return {"created": docs}


async def _owned(entry_id: str, user: dict) -> dict:
    e = await db.station_log_entries.find_one(add_tenant_to_query({"id": entry_id}, user), {"_id": 0})
    if not e:
        raise HTTPException(status_code=404, detail="Entry not found")
    await assert_can_write(user, e["station_id"])
    return e


@router.put("/entries/{entry_id}")
async def edit_entry(entry_id: str, patch: EntryPatch, user: dict = Depends(get_current_user)):
    e = await _owned(entry_id, user)
    upd = {"updated_at": now_iso(), "edited_by": who(user)}
    if patch.category is not None:
        if patch.category not in CATEGORIES:
            raise HTTPException(status_code=400, detail=f"category must be one of {list(CATEGORIES)}")
        upd["category"] = patch.category
        if patch.category in ("equipment", "apparatus") and e.get("resolved") is None:
            upd["resolved"] = False
        if patch.category not in ("equipment", "apparatus"):
            upd["resolved"] = None
    if patch.text is not None:
        if not patch.text.strip():
            raise HTTPException(status_code=400, detail="Entry text cannot be empty")
        upd["text"] = patch.text.strip()
    if patch.time is not None:
        upd["time"] = _valid_time(patch.time)
    await db.station_log_entries.update_one({"id": entry_id}, {"$set": upd})
    return {**e, **upd}


@router.delete("/entries/{entry_id}")
async def delete_entry(entry_id: str, user: dict = Depends(get_current_user)):
    await _owned(entry_id, user)
    await db.station_log_entries.delete_one({"id": entry_id})
    return {"deleted": entry_id}


@router.post("/entries/{entry_id}/resolve")
async def resolve_entry(entry_id: str, body: ResolveIn, user: dict = Depends(get_current_user)):
    e = await _owned(entry_id, user)
    if e.get("category") not in ("equipment", "apparatus"):
        raise HTTPException(status_code=400, detail="Only equipment / apparatus items can be resolved")
    upd = {"resolved": body.resolved, "resolved_at": now_iso() if body.resolved else None, "resolved_by": who(user) if body.resolved else None}
    await db.station_log_entries.update_one({"id": entry_id}, {"$set": upd})
    return {**e, **upd}


# ---------- PDF ----------

def _p(text, size=9, bold=False, color=colors.black):
    return Paragraph(str(text or "").replace("&", "&amp;").replace("<", "&lt;").replace("\n", "<br/>"),
                     ParagraphStyle("c", fontName="Helvetica-Bold" if bold else "Helvetica", fontSize=size, leading=size + 3, textColor=color))


def _day_table(entries: List[dict]):
    rows = [[_p("Time", 8, True), _p("Category", 8, True), _p("Entry", 8, True), _p("By", 8, True)]]
    for e in entries:
        tag = CATEGORY_LABELS.get(e.get("category"), "Other")
        if e.get("category") in ("equipment", "apparatus"):
            tag += " ✓" if e.get("resolved") else " — OPEN"
        rows.append([_p(e.get("time", "")), _p(tag), _p(e.get("text", "")), _p(e.get("author", ""), 8)])
    if len(rows) == 1:
        rows.append([_p("—"), _p(""), _p("No entries recorded.", color=colors.grey), _p("")])
    t = Table(rows, colWidths=[0.6 * inch, 1.0 * inch, 4.4 * inch, 1.5 * inch], repeatRows=1)
    t.setStyle(TableStyle([("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#1e293b")), ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                           ("GRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#94a3b8")), ("VALIGN", (0, 0), (-1, -1), "TOP"),
                           ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#f1f5f9")])]))
    return t


@router.get("/pdf")
async def station_log_pdf(station_id: str, start: str, end: Optional[str] = None, user: dict = Depends(get_current_user)):
    _valid_date(start, "start")
    end = _valid_date(end, "end") if end else start
    if end < start:
        raise HTTPException(status_code=400, detail="end must be on or after start")
    if (datetime.strptime(end, "%Y-%m-%d") - datetime.strptime(start, "%Y-%m-%d")).days > 92:
        raise HTTPException(status_code=400, detail="Pick a range of 3 months or less")
    tid = get_tenant_id(user)
    scope = add_tenant_to_query({}, user)
    station = await db.stations.find_one({**scope, "id": station_id}, {"_id": 0, "station_number": 1, "name": 1})
    if not station:
        raise HTTPException(status_code=404, detail="Station not found")
    tenant = await db.tenants.find_one({"id": tid}, {"_id": 0, "name": 1}) if tid else None
    entries = await db.station_log_entries.find({**scope, "station_id": station_id, "date": {"$gte": start, "$lte": end}}, {"_id": 0}).sort([("date", 1), ("time", 1), ("created_at", 1)]).to_list(5000)
    carry = await feature_on(user, "station_log_carry")
    open_items = await db.station_log_entries.find({**scope, "station_id": station_id, "category": {"$in": ["equipment", "apparatus"]}, "resolved": {"$ne": True}, "date": {"$lte": end}}, {"_id": 0}).sort([("date", 1)]).to_list(200) if carry else []

    buf = io.BytesIO()
    doc = SimpleDocTemplate(buf, pagesize=letter, leftMargin=0.5 * inch, rightMargin=0.5 * inch, topMargin=0.5 * inch, bottomMargin=0.5 * inch,
                            title=f"Station {station.get('station_number')} log {start}" + (f" to {end}" if end != start else ""))
    story = []
    days = []
    d = datetime.strptime(start, "%Y-%m-%d")
    while d.strftime("%Y-%m-%d") <= end:
        days.append(d.strftime("%Y-%m-%d"))
        d += timedelta(days=1)
    by_day = {}
    for e in entries:
        by_day.setdefault(e["date"], []).append(e)
    shown = [x for x in days if x in by_day] if end != start else days
    for i, day in enumerate(shown):
        info = get_tour_info(day, tid)
        nice = datetime.strptime(day, "%Y-%m-%d").strftime("%A, %B %d, %Y")
        story.append(_p(f"{(tenant or {}).get('name') or 'BC Staffing 360'} — DAILY OFFICER LOG", 13, True, colors.HexColor("#b91c1c")))
        story.append(_p(f"Station {station.get('station_number')}{(' · ' + station['name']) if station.get('name') else ''} · {nice} · {info['shift']} Shift" + (f" · Day {info['day']} of {info['length']}" if info["length"] > 1 else ""), 10, True))
        authors = sorted({e.get("author") for e in by_day.get(day, []) if e.get("author")})
        story.append(_p(f"Entries by: {', '.join(authors) if authors else '—'}", 8, color=colors.HexColor("#475569")))
        story.append(Spacer(1, 6))
        story.append(_day_table(by_day.get(day, [])))
        if carry and i == len(shown) - 1:
            story.append(Spacer(1, 10))
            story.append(_p("OPEN EQUIPMENT ITEMS (carried forward until resolved)", 9, True, colors.HexColor("#b45309")))
            rows = [[_p("Logged", 8, True), _p("Item", 8, True), _p("By", 8, True)]] + [[_p(f"{o['date']} {o.get('time', '')}"), _p(o.get("text", "")), _p(o.get("author", ""), 8)] for o in open_items]
            if len(rows) == 1:
                rows.append([_p("—"), _p("None open.", color=colors.grey), _p("")])
            t = Table(rows, colWidths=[1.3 * inch, 4.7 * inch, 1.5 * inch])
            t.setStyle(TableStyle([("GRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#fcd34d")), ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#fef3c7")), ("VALIGN", (0, 0), (-1, -1), "TOP")]))
            story.append(t)
        story.append(Spacer(1, 8))
        story.append(_p(f"Printed {datetime.now(timezone.utc).strftime('%Y-%m-%d %H:%M UTC')} by {who(user)}", 7, color=colors.grey))
        if i < len(shown) - 1:
            story.append(PageBreak())
    if not shown:
        story.append(_p(f"Station {station.get('station_number')} — no log entries between {start} and {end}.", 10))
    doc.build(story)
    buf.seek(0)
    fname = f"station-{station.get('station_number')}-log-{start}" + (f"_{end}" if end != start else "") + ".pdf"
    return StreamingResponse(buf, media_type="application/pdf", headers={"Content-Disposition": f'inline; filename="{fname}"'})

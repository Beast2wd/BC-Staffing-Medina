from datetime import date as _date, timedelta
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from auth import get_current_user, require_role
from database import db
from models import UserRole
from shift_schedule import tour_info
from tenant_utils import get_tenant_id
from services.duty_times import HHMM, dept_clock, mark

router = APIRouter(tags=["Duty Times"])
OFFICERS = [UserRole.ADMIN, UserRole.BATTALION_CHIEF, UserRole.CAPTAIN, UserRole.LIEUTENANT]


def tour_days(settings: dict, date: str) -> dict:
    info = tour_info(settings, date)
    d1 = _date.fromisoformat(date) - timedelta(days=info["day"] - 1)
    days = [(d1 + timedelta(days=i)).isoformat() for i in range(info["length"])]
    return {"day": info["day"], "length": info["length"], "days": days, "ends": (d1 + timedelta(days=info["length"])).isoformat()}


@router.get("/duty-times")
async def list_duty_times(date: str, current_user: dict = Depends(get_current_user)):
    """Records for every day of the tour that `date` falls in, plus the department shift start."""
    tid = get_tenant_id(current_user)
    c = await dept_clock(tid)
    tour = tour_days(c["settings"], date)
    rows = await db.duty_times.find({"tenant_id": tid, "date": {"$in": tour["days"]}}, {"_id": 0, "history.by": 0, "updated_by": 0}).to_list(5000)
    from routes.requests_routes import can_approve_leave
    return {"shift_start": c["shift_start"], "timezone": str(c["now"].tzinfo), "tour": tour, "records": rows, "can_enter_leave": can_approve_leave(current_user)}


class DayTime(BaseModel):
    date: str
    on_time: Optional[str] = None
    off_time: Optional[str] = None
    not_working: bool = False
    leave_type: Optional[str] = None   # holiday / vacation / sick: posts approved benefit time for the hours off
    leave_hours: Optional[float] = None


LEAVE_TYPES = ("holiday", "vacation", "sick")


async def sync_leave(tid, current_user: dict, body, d: DayTime, i: int, old: dict):
    """Post (or replace / reverse) the benefit time for this day through the normal leave pipeline: balances, worksheet remarks, calendars."""
    from routes.requests_routes import enter_leave_on_behalf, reverse_request, OnBehalfIn, Decision
    linked, lt = old.get("leave_request_id"), d.leave_type if d.leave_type in LEAVE_TYPES else None
    hrs = round(float(d.leave_hours or 0), 2)
    if lt and hrs <= 0:
        raise HTTPException(status_code=400, detail=f"Day {i + 1}: enter the {lt} hours")
    if linked and lt == old.get("leave_type") and hrs == old.get("leave_hours"):
        return {}
    from routes.fillin_routes import append_fillin_remark, dept_now
    person = (await db.personnel.find_one({"id": body.personnel_id, "tenant_id": tid}, {"_id": 0, "name": 1, "rank": 1})) or {}
    who = f"{person.get('rank', '')} {person.get('name', '')}".strip()
    by = current_user.get("name", "")

    async def remark(text):
        await append_fillin_remark(tid, d.date, body.station_id, f"[{await dept_now(tid)}] {text} — by {by}", heading="— Benefit Time —")

    if linked:
        req = await db.member_requests.find_one({"id": linked, "tenant_id": tid}, {"_id": 0, "status": 1})
        if req and req.get("status") == "approved":
            await reverse_request(linked, Decision(note="Changed on Apparatus Assignments (duty times)"), current_user)
            await remark(f"{old.get('leave_type', '').upper()} {old.get('leave_hours', 0):g} hrs REMOVED: {who} — hours returned to their {old.get('leave_type', '')} balance")
    if not lt:
        return {"leave_request_id": None, "leave_type": None, "leave_hours": None}
    what = (f"Not working Day {i + 1}" if d.not_working else
            ", ".join(x for x in [f"on shift {d.on_time.replace(':', '')}" if d.on_time and d.on_time != (await dept_clock(tid))["shift_start"] else "",
                                  f"off shift {d.off_time.replace(':', '')}" if d.off_time else ""] if x) or "Time off")
    r = await enter_leave_on_behalf(OnBehalfIn(personnel_id=body.personnel_id, leave_type=lt, days=[d.date], hours=hrs, approve=True,
                                               notes=f"{what[0].upper() + what[1:]} — {hrs:g} hrs {lt} (entered from Apparatus Assignments)"), current_user)
    await remark(f"{lt.upper()} {hrs:g} hrs POSTED: {who} — {what}")
    return {"leave_request_id": r.get("id"), "leave_type": lt, "leave_hours": hrs}


class DutyTimeBody(BaseModel):
    personnel_id: str
    station_id: str
    days: List[DayTime]


@router.put("/duty-times")
async def save_duty_times(body: DutyTimeBody, current_user: dict = Depends(require_role(OFFICERS))):
    tid = get_tenant_id(current_user)
    if not await db.personnel.find_one({"id": body.personnel_id, "tenant_id": tid}, {"_id": 1}):
        raise HTTPException(status_code=404, detail="Member not found")
    if not await db.stations.find_one({"id": body.station_id, "tenant_id": tid}, {"_id": 1}):
        raise HTTPException(status_code=404, detail="Station not found")
    c = await dept_clock(tid)
    by = current_user.get("name", "")
    if any(d.leave_type for d in body.days):
        from routes.requests_routes import can_approve_leave
        if not can_approve_leave(current_user):
            raise HTTPException(status_code=403, detail="Only a Battalion Chief or Admin can enter benefit time")
    for d in body.days:
        try:
            _date.fromisoformat(d.date)
        except ValueError:
            raise HTTPException(status_code=400, detail="Dates must be YYYY-MM-DD")
        if d.not_working:
            d.on_time, d.off_time = None, None
        elif not HHMM.match(d.on_time or "") or (d.off_time and not HHMM.match(d.off_time)):
            raise HTTPException(status_code=400, detail="Use 24-hour times like 0600 or 1430")
    for i, d in enumerate(body.days):
        old = await db.duty_times.find_one({"tenant_id": tid, "date": d.date, "personnel_id": body.personnel_id, "station_id": body.station_id}, {"_id": 0}) or {}
        prev_on, prev_off = old.get("on_time") or c["shift_start"], old.get("off_time")
        leave = await sync_leave(tid, current_user, body, d, i, old)
        if leave:
            await mark(tid, d.date, body.personnel_id, body.station_id, by=by, hhmm=c["hhmm"],
                       note=f"Day {i + 1}: {leave['leave_hours']:g} hrs {leave['leave_type']} posted to benefit time" if leave.get("leave_type") else f"Day {i + 1}: benefit time removed")
            await db.duty_times.update_one({"tenant_id": tid, "date": d.date, "personnel_id": body.personnel_id, "station_id": body.station_id}, {"$set": leave})
        if d.not_working:
            if not old.get("not_working"):
                await mark(tid, d.date, body.personnel_id, body.station_id, note=f"Day {i + 1}: Not working this day", by=by, hhmm=c["hhmm"])
                await db.duty_times.update_one({"tenant_id": tid, "date": d.date, "personnel_id": body.personnel_id, "station_id": body.station_id},
                                               {"$set": {"not_working": True, "on_time": None, "off_time": None}})
            continue
        notes = []
        if old.get("not_working"):
            await db.duty_times.update_one({"tenant_id": tid, "date": d.date, "personnel_id": body.personnel_id, "station_id": body.station_id}, {"$set": {"not_working": False}})
            notes.append("Working this day")
            prev_on = None
        if d.on_time != prev_on:
            notes.append(f"On shift {prev_on.replace(':', '') + ' → ' if prev_on else ''}{d.on_time.replace(':', '')}")
        if (d.off_time or None) != prev_off:
            notes.append(f"Off shift {d.off_time.replace(':', '') if d.off_time else 'end of tour'}")
        if notes:
            await mark(tid, d.date, body.personnel_id, body.station_id, on=d.on_time, off=d.off_time, clear_off=not d.off_time,
                       note=f"Day {i + 1}: " + ", ".join(notes) if notes else "", by=by, hhmm=c["hhmm"])
    return await list_duty_times(body.days[0].date if body.days else c["duty_date"], current_user)

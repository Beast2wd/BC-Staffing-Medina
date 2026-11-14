from typing import Optional
from datetime import datetime, timezone

from database import db
from auth import get_shift_for_date
from models import UserRole
from websocket_manager import manager
from routes.user_notifications_routes import create_notification

ALERT_ROLES = [UserRole.ADMIN, UserRole.BATTALION_CHIEF]


async def projected_staffing(tenant_id: Optional[str], date: str, station_id: str) -> int:
    """Expected on-duty headcount: regular shift crew − leave − detailed out + detailed in + assigned OT."""
    scope = {"tenant_id": tenant_id} if tenant_id else {}
    shift = get_shift_for_date(date, tenant_id)
    regular_ids = [p["id"] async for p in db.personnel.find({**scope, "station_id": station_id, "shift": shift, "is_active": {"$ne": False}}, {"_id": 0, "id": 1})]
    active = {**scope, "start_date": {"$lte": date}, "end_date": {"$gte": date}}
    on_leave = await db.leave_records.count_documents({**active, "personnel_id": {"$in": regular_ids}, "status": {"$ne": "denied"}}) if regular_ids else 0
    moved_out = await db.fill_ins.count_documents({**active, "from_station_id": station_id})
    moved_in = await db.fill_ins.count_documents({**active, "to_station_id": station_id})
    ot = await db.overtime_records.count_documents({**scope, "station_id": station_id, "date": date, "status": "assigned"})
    return max(0, len(regular_ids) - on_leave - moved_out + moved_in + ot)


async def check_min_staffing(tenant_id: Optional[str], date: str, station_id: str, trigger: str = ""):
    """Alert BC+ users (who haven't opted out) when a station drops below minimum; re-alert only if it drops further."""
    if not date or not station_id:
        return
    scope = {"tenant_id": tenant_id} if tenant_id else {}
    station = await db.stations.find_one({**scope, "id": station_id}, {"_id": 0, "name": 1, "station_number": 1, "minimum_staffing": 1, "battalion_id": 1})
    if not station or not station.get("minimum_staffing"):
        return
    minimum = station["minimum_staffing"]
    projected = await projected_staffing(tenant_id, date, station_id)
    key = {**scope, "date": date, "station_id": station_id}
    existing = await db.min_staffing_alerts.find_one(key, {"_id": 0})

    if projected >= minimum:
        if existing:
            await db.min_staffing_alerts.delete_one(key)
        return
    if existing and existing.get("projected", 999) <= projected:
        return  # already alerted at this level or worse

    now = datetime.now(timezone.utc).isoformat()
    await db.min_staffing_alerts.update_one(key, {"$set": {**key, "projected": projected, "minimum": minimum, "trigger": trigger, "alerted_at": now}}, upsert=True)
    name = station.get("name") or f"Station {station.get('station_number')}"
    title = f"Below Minimum Staffing: {name}"
    msg = f"{name} is projected at {projected} of {minimum} minimum on {date}" + (f" ({trigger})." if trigger else ".")
    from routes.users_routes import resolve_user_battalion
    recipients = db.users.find({**scope, "role": {"$in": ALERT_ROLES}, "is_active": {"$ne": False}, "min_staffing_alerts": {"$ne": False}}, {"_id": 0, "id": 1, "payroll_number": 1, "tenant_id": 1, "min_staffing_alert_scope": 1})
    async for u in recipients:
        if u.get("min_staffing_alert_scope") == "battalion":
            bat = await resolve_user_battalion(u)
            if bat and bat["id"] != station.get("battalion_id"):
                continue  # chief only wants their own battalion
        await create_notification(
            u["id"], title, msg, "min_staffing", f"/battalion-chief/apparatus", "Open Apparatus Assignments",
            {"kind": "min_staffing", "station_id": station_id, "station": name, "date": date, "projected": projected, "minimum": minimum, "battalion_id": station.get("battalion_id")},
            tenant_id
        )
    await manager.broadcast({"type": "min_staffing_alert", "data": {"station_id": station_id, "station": name, "battalion_id": station.get("battalion_id"), "date": date, "projected": projected, "minimum": minimum, "trigger": trigger}}, tenant_id=tenant_id)


async def department_board(tenant_id: Optional[str], date: str) -> dict:
    """Every battalion → every station with projected vs minimum for one shift/day (Deputy Chief board)."""
    scope = {"tenant_id": tenant_id} if tenant_id else {}
    shift = get_shift_for_date(date, tenant_id)
    active = {**scope, "start_date": {"$lte": date}, "end_date": {"$gte": date}}
    battalions = {b["id"]: b async for b in db.battalions.find(scope, {"_id": 0, "id": 1, "name": 1, "battalion_number": 1, "chief_payroll": 1})}
    stations = [s async for s in db.stations.find(scope, {"_id": 0, "id": 1, "name": 1, "station_number": 1, "battalion_id": 1, "minimum_staffing": 1})]
    fill_ins = [f async for f in db.fill_ins.find(active, {"_id": 0, "from_station_id": 1, "to_station_id": 1, "personnel_name": 1})]
    ot = {}
    async for r in db.overtime_records.find({**scope, "date": date, "status": "assigned"}, {"_id": 0, "station_id": 1}):
        ot[r["station_id"]] = ot.get(r["station_id"], 0) + 1
    regular = {}
    async for p in db.personnel.find({**scope, "shift": shift, "is_active": {"$ne": False}}, {"_id": 0, "id": 1, "station_id": 1}):
        regular.setdefault(p["station_id"], []).append(p["id"])
    all_ids = [pid for ids in regular.values() for pid in ids]
    leave = {}
    async for l in db.leave_records.find({**active, "personnel_id": {"$in": all_ids}, "status": {"$ne": "denied"}}, {"_id": 0, "personnel_id": 1, "personnel_name": 1, "leave_type": 1}):
        leave[l["personnel_id"]] = f"{l.get('personnel_name') or ''}{' (' + l['leave_type'] + ')' if l.get('leave_type') else ''}".strip() or True
    chiefs = {}
    async for p in db.personnel.find({**scope, "payroll_number": {"$in": [b["chief_payroll"] for b in battalions.values() if b.get("chief_payroll")]}}, {"_id": 0, "payroll_number": 1, "name": 1}):
        chiefs[p["payroll_number"]] = p["name"]

    groups = {}
    for s in stations:
        ids = regular.get(s["id"], [])
        on_leave = sum(1 for pid in ids if pid in leave)
        out = sum(1 for f in fill_ins if f["from_station_id"] == s["id"])
        inn = sum(1 for f in fill_ins if f["to_station_id"] == s["id"])
        projected = max(0, len(ids) - on_leave - out + inn + ot.get(s["id"], 0))
        minimum = s.get("minimum_staffing") or 0
        row = {
            "id": s["id"], "station_number": s["station_number"], "name": s.get("name"), "minimum": minimum,
            "regular": len(ids), "leave": on_leave, "fill_in_out": out, "fill_in_in": inn, "overtime": ot.get(s["id"], 0),
            "projected": projected, "short": max(0, minimum - projected) if minimum else 0,
            "leave_names": [leave[pid] for pid in ids if pid in leave and leave[pid] is not True],
            "status": "no_min" if not minimum else ("below" if projected < minimum else ("at" if projected == minimum else "above")),
        }
        groups.setdefault(s.get("battalion_id") or "", []).append(row)

    out_batts = []
    for bid, rows in groups.items():
        b = battalions.get(bid, {})
        rows.sort(key=lambda r: (str(r["station_number"]).zfill(4)))
        out_batts.append({
            "id": bid, "name": b.get("name") or (f"Battalion {b.get('battalion_number')}" if b.get("battalion_number") else "Unassigned"),
            "battalion_number": b.get("battalion_number"), "chief": chiefs.get(b.get("chief_payroll")),
            "stations": rows, "below": sum(1 for r in rows if r["status"] == "below"), "short_total": sum(r["short"] for r in rows),
            "projected": sum(r["projected"] for r in rows), "minimum": sum(r["minimum"] for r in rows),
        })
    out_batts.sort(key=lambda b: (b["below"] == 0, str(b.get("battalion_number") or b["name"])))
    return {
        "date": date, "shift": shift, "battalions": out_batts,
        "totals": {"stations": len(stations), "below": sum(b["below"] for b in out_batts), "short_total": sum(b["short_total"] for b in out_batts),
                   "projected": sum(b["projected"] for b in out_batts), "minimum": sum(b["minimum"] for b in out_batts), "fill_ins": len(fill_ins), "overtime": sum(ot.values())},
    }


async def tour_projections(tenant_id: Optional[str], start_date: str, days: int = 30) -> dict:
    """Upcoming 48-h tours (Day 1 + Day 2) → per-battalion projected vs minimum, for Deputy Chief planning."""
    from datetime import timedelta
    start = datetime.strptime(start_date, "%Y-%m-%d")
    # back up to Day 1 of the tour containing start_date (reference 2026-03-24 = Day 1)
    if ((start - datetime(2026, 3, 24)).days % 6) % 2 == 1:
        start -= timedelta(days=1)
    tours = []
    d = start
    end = start + timedelta(days=max(2, days))
    while d < end:
        day1, day2 = d.strftime("%Y-%m-%d"), (d + timedelta(days=1)).strftime("%Y-%m-%d")
        b1, b2 = await department_board(tenant_id, day1), await department_board(tenant_id, day2)
        days_out = []
        for date, board in ((day1, b1), (day2, b2)):
            days_out.append({"date": date, "battalions": {b["id"]: {"name": b["name"], "projected": b["projected"], "minimum": b["minimum"], "below": b["below"], "short_total": b["short_total"], "stations": b["stations"]} for b in board["battalions"]},
                             "totals": board["totals"]})
        tours.append({
            "start_date": day1, "end_date": day2, "shift": b1["shift"], "days": days_out,
            "worst_short": max(b1["totals"]["short_total"], b2["totals"]["short_total"]),
            "worst_below": max(b1["totals"]["below"], b2["totals"]["below"]),
        })
        d += timedelta(days=2)
    battalions = {}
    for t in tours:
        for day in t["days"]:
            for bid, b in day["battalions"].items():
                battalions.setdefault(bid, b["name"])
    worst = sorted(tours, key=lambda t: (-t["worst_short"], t["start_date"]))[:5]
    return {"start_date": start.strftime("%Y-%m-%d"), "days": days, "battalions": [{"id": k, "name": v} for k, v in battalions.items()], "tours": tours,
            "worst_tours": [{"start_date": t["start_date"], "end_date": t["end_date"], "shift": t["shift"], "short": t["worst_short"], "below": t["worst_below"]} for t in worst if t["worst_short"] > 0]}

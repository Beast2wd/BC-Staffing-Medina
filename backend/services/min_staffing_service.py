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
    shift = get_shift_for_date(date)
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

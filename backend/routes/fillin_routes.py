from fastapi import APIRouter, HTTPException, Depends, BackgroundTasks
from typing import List, Optional
from datetime import datetime, timezone, timedelta
import uuid

from database import db
from models import UserRole, FillIn, FillInCreate, FillInReroute, FillInReturn, FillInMovement
from auth import get_current_user, require_role, get_shift_for_date
from features import feature_gate
from websocket_manager import manager
from tenant_utils import get_tenant_id, add_tenant_to_query, add_tenant_to_doc
from services.webhook_service import webhook_service
from services.min_staffing_service import check_min_staffing
from routes.user_notifications_routes import create_notification_for_personnel
from services.seat_rules import assert_fire_apparatus_ok, assert_crew_ok
from services.duty_times import station_move, undo_station_move

router = APIRouter(tags=["Fill-Ins"], dependencies=[Depends(feature_gate("fill_ins", writes_only=True))])

OFFICER_ROLES = [UserRole.ADMIN, UserRole.BATTALION_CHIEF, UserRole.CAPTAIN, UserRole.LIEUTENANT]


def date_range(start: str, end: str) -> List[str]:
    s, e = datetime.strptime(start, "%Y-%m-%d"), datetime.strptime(end, "%Y-%m-%d")
    return [(s + timedelta(days=i)).strftime("%Y-%m-%d") for i in range((e - s).days + 1)]


def day_before(date: str) -> str:
    return (datetime.strptime(date, "%Y-%m-%d") - timedelta(days=1)).strftime("%Y-%m-%d")


async def sync_worksheet_fillins(tenant_id: Optional[str], date: str, station_id: str):
    """Recount fill-in (+/−) cells for a station/date from fill-in records."""
    scope = {"tenant_id": tenant_id} if tenant_id else {}
    active = {**scope, "start_date": {"$lte": date}, "end_date": {"$gte": date}}
    counts = {
        "in_battalion_fill_in_minus": await db.fill_ins.count_documents({**active, "from_station_id": station_id, "scope": "in_battalion"}),
        "out_of_battalion_fill_in_minus": await db.fill_ins.count_documents({**active, "from_station_id": station_id, "scope": "out_of_battalion"}),
        "in_battalion_fill_in_plus": await db.fill_ins.count_documents({**active, "to_station_id": station_id, "scope": "in_battalion"}),
        "out_of_battalion_fill_in_plus": await db.fill_ins.count_documents({**active, "to_station_id": station_id, "scope": "out_of_battalion"}),
    }
    existing = await db.staffing_records.find_one({**scope, "date": date, "station_id": station_id}, {"_id": 0})
    now = datetime.now(timezone.utc).isoformat()
    if existing:
        current = existing.get("categories") or {}
        if all(current.get(k, 0) == v for k, v in counts.items()):
            return
        await db.staffing_records.update_one(
            {**scope, "id": existing["id"]},
            {"$set": {**{f"categories.{k}": v for k, v in counts.items()}, "updated_at": now}}
        )
        record_id = existing["id"]
    elif any(counts.values()):
        station = await db.stations.find_one({**scope, "id": station_id}, {"_id": 0, "battalion_id": 1})
        record_id = str(uuid.uuid4())
        await db.staffing_records.insert_one({
            **scope, "id": record_id, "date": date, "station_id": station_id,
            "battalion_id": station.get("battalion_id", "") if station else "",
            "shift": get_shift_for_date(date, tenant_id), "personnel_assigned": [], "categories": counts,
            "remarks": "", "created_at": now, "updated_at": now
        })
    else:
        return
    await manager.broadcast_staffing_update("updated", {"id": record_id, "categories": counts}, date, station_id, tenant_id, "system")


async def resync_fillin(doc: dict, tenant_id: Optional[str]):
    stations = {doc["from_station_id"], doc["to_station_id"]}
    if doc.get("previous_station_id"):
        stations.add(doc["previous_station_id"])
    for d in date_range(doc["start_date"], doc["end_date"]):
        for st in stations:
            await sync_worksheet_fillins(tenant_id, d, st)
            await check_min_staffing(tenant_id, d, st, "fill-in / detail")


async def drop_riding_positions(personnel_id: str, station_id: str, dates: List[str], tenant_id: Optional[str]):
    """A moved person no longer rides at the station they left on those dates."""
    scope = {"tenant_id": tenant_id} if tenant_id else {}
    for d in dates:
        async for a in db.apparatus_assignments.find({**scope, "date": d, "station_id": station_id, "personnel_ids": personnel_id}, {"_id": 0}):
            ids = [p for p in a.get("personnel_ids", []) if p != personnel_id]
            positions = {k: v for k, v in (a.get("position_assignments") or {}).items() if k != personnel_id}
            await db.apparatus_assignments.update_one({**scope, "id": a["id"]}, {"$set": {"personnel_ids": ids, "position_assignments": positions}})
            await manager.broadcast_apparatus_update("updated", {"id": a["id"], "apparatus_name": a.get("apparatus_name"), "station_id": a["station_id"], "modified_by": "fill-in"}, d, a["station_id"], tenant_id, "system")


REMARK_HEADING = "— Fill-In / Detail —"


async def append_fillin_remark(tenant_id: Optional[str], date: str, station_id: str, line: str, heading: str = REMARK_HEADING):
    """Log a timestamped line under a heading (default Fill-In / Detail) of the station's worksheet remarks."""
    REMARK_HEADING = heading  # noqa: N806
    scope = {"tenant_id": tenant_id} if tenant_id else {}
    now = datetime.now(timezone.utc).isoformat()
    existing = await db.staffing_records.find_one({**scope, "date": date, "station_id": station_id}, {"_id": 0, "id": 1, "remarks": 1})
    if existing:
        remarks = (existing.get("remarks") or "").rstrip()
        if REMARK_HEADING not in remarks:
            remarks = f"{remarks}\n\n{REMARK_HEADING}" if remarks else REMARK_HEADING
        remarks = f"{remarks}\n{line}"
        await db.staffing_records.update_one({**scope, "id": existing["id"]}, {"$set": {"remarks": remarks, "updated_at": now}})
        record_id = existing["id"]
    else:
        station = await db.stations.find_one({**scope, "id": station_id}, {"_id": 0, "battalion_id": 1})
        record_id = str(uuid.uuid4())
        remarks = f"{REMARK_HEADING}\n{line}"
        await db.staffing_records.insert_one({
            **scope, "id": record_id, "date": date, "station_id": station_id,
            "battalion_id": station.get("battalion_id", "") if station else "", "shift": get_shift_for_date(date, tenant_id),
            "personnel_assigned": [], "categories": {}, "remarks": remarks, "created_at": now, "updated_at": now
        })
    await manager.broadcast_staffing_update("updated", {"id": record_id, "remarks": remarks}, date, station_id, tenant_id, "system")


async def dept_now(tenant_id: Optional[str]) -> str:
    from zoneinfo import ZoneInfo
    tz = "America/Chicago"
    if tenant_id:
        t = await db.tenants.find_one({"id": tenant_id}, {"_id": 0, "timezone": 1, "settings": 1})
        tz = (t or {}).get("timezone") or ((t or {}).get("settings") or {}).get("timezone") or tz
    try:
        return datetime.now(ZoneInfo(tz)).strftime("%m/%d/%Y %H:%M")
    except Exception:
        return datetime.now(timezone.utc).strftime("%m/%d/%Y %H:%M UTC")


def remark_line(action: str, person: str, from_name: str, to_name: str, reason: str, by: str, apparatus: Optional[str] = None, position: Optional[str] = None, notes: str = "", stamp: str = "") -> str:
    where = f" ({apparatus}{', Seat ' + position if position else ''})" if apparatus else ""
    extra = f" — {notes}" if notes else ""
    return f"[{stamp}] {action}: {person} — {from_name} → {to_name}{where} — {reason} — by {by}{extra}"


BATTALION_TAG = "[BATTALION_FILL_IN]"


async def append_battalion_remark(tenant_id: Optional[str], date: str, battalion_id: str, line: str):
    """Append the line to the battalion's Daily Worksheet 'Battalion Fill-In' remark (editable only there)."""
    scope = {"tenant_id": tenant_id} if tenant_id else {}
    now = datetime.now(timezone.utc).isoformat()
    existing = await db.remarks.find_one({**scope, "date": date, "battalion_id": battalion_id, "content": {"$regex": r"^\[BATTALION_FILL_IN\]"}},
                                         {"_id": 0, "id": 1, "content": 1}, sort=[("created_at", -1)])
    if existing:
        content = f"{existing['content'].rstrip()}\n{line}"
        await db.remarks.update_one({**scope, "id": existing["id"]}, {"$set": {"content": content, "updated_at": now}})
    else:
        await db.remarks.insert_one({**scope, "id": str(uuid.uuid4()), "date": date, "battalion_id": battalion_id,
                                     "content": f"{BATTALION_TAG} {line}", "created_by": "system", "created_at": now})


async def log_remarks(tenant_id: Optional[str], dates: List[str], station_ids: List[str], line: str):
    scope = {"tenant_id": tenant_id} if tenant_id else {}
    ids = {s for s in station_ids if s}
    stations = await db.stations.find({**scope, "id": {"$in": list(ids)}}, {"_id": 0, "battalion_id": 1}).to_list(50)
    battalions = {s.get("battalion_id") for s in stations if s.get("battalion_id")}
    for d in dates:
        for st in ids:
            await append_fillin_remark(tenant_id, d, st, line)
        for b in battalions:
            await append_battalion_remark(tenant_id, d, b, line)


async def seat_on_apparatus(tenant_id: Optional[str], doc: dict, apparatus_name: str, position: Optional[str], by: str):
    """Place the filled-in person on an apparatus at the receiving station for every day of the fill-in."""
    scope = {"tenant_id": tenant_id} if tenant_id else {}
    station = await db.stations.find_one({**scope, "id": doc["to_station_id"]}, {"_id": 0, "battalion_id": 1})
    for d in date_range(doc["start_date"], doc["end_date"]):
        q = {**scope, "date": d, "station_id": doc["to_station_id"], "apparatus_name": apparatus_name}
        a = await db.apparatus_assignments.find_one(q, {"_id": 0})
        if a:
            ids = [p for p in a.get("personnel_ids", []) if p != doc["personnel_id"]] + [doc["personnel_id"]]
            positions = {k: v for k, v in (a.get("position_assignments") or {}).items() if k != doc["personnel_id"] and (not position or v != position)}
            if position:
                positions[doc["personnel_id"]] = position
            await db.apparatus_assignments.update_one({**scope, "id": a["id"]}, {"$set": {"personnel_ids": ids, "position_assignments": positions}})
            aid, action = a["id"], "updated"
        else:
            aid, action = str(uuid.uuid4()), "created"
            await db.apparatus_assignments.insert_one({
                **scope, "id": aid, "date": d, "station_id": doc["to_station_id"], "apparatus_name": apparatus_name,
                "battalion_id": station.get("battalion_id", "") if station else "", "shift": get_shift_for_date(d, tenant_id),
                "personnel_ids": [doc["personnel_id"]], "position_assignments": {doc["personnel_id"]: position} if position else {}
            })
        await manager.broadcast_apparatus_update(action, {"id": aid, "apparatus_name": apparatus_name, "station_id": doc["to_station_id"], "modified_by": by}, d, doc["to_station_id"], tenant_id, by)


async def min_staffing_warning(tenant_id: Optional[str], station_id: str, date: str) -> Optional[str]:
    """Warn (never block) when a station would fall below minimum on the given date."""
    scope = {"tenant_id": tenant_id} if tenant_id else {}
    station = await db.stations.find_one({**scope, "id": station_id}, {"_id": 0, "name": 1, "minimum_staffing": 1})
    if not station or not station.get("minimum_staffing"):
        return None
    shift = get_shift_for_date(date, tenant_id)
    active = {**scope, "start_date": {"$lte": date}, "end_date": {"$gte": date}}
    regular = await db.personnel.count_documents({**scope, "station_id": station_id, "shift": shift, "is_active": {"$ne": False}})
    moved_out = await db.fill_ins.count_documents({**active, "from_station_id": station_id})
    moved_in = await db.fill_ins.count_documents({**active, "to_station_id": station_id})
    ot = await db.overtime_records.count_documents({**scope, "station_id": station_id, "date": date, "status": "assigned"})
    projected = max(0, regular - moved_out + moved_in + ot)
    if projected < station["minimum_staffing"]:
        return f"{station.get('name', 'Station')} will be at {projected} of {station['minimum_staffing']} minimum staffing on {date}."
    return None


async def log_movement(tenant_id: Optional[str], doc: dict, action: str, date: str, from_station_id: str, to_station_id: str, performed_by: str, reason: str = "", notes: str = ""):
    movement = FillInMovement(
        fill_in_id=doc["id"], chain_id=doc.get("chain_id") or doc["id"], personnel_id=doc["personnel_id"],
        personnel_name=doc.get("personnel_name", ""), action=action, date=date,
        from_station_id=from_station_id, to_station_id=to_station_id, home_station_id=doc["from_station_id"],
        reason=reason, notes=notes, performed_by=performed_by
    )
    m = movement.model_dump()
    if tenant_id:
        m["tenant_id"] = tenant_id
    await db.fill_in_movements.insert_one(m)


async def station_names(tenant_id: Optional[str], *ids) -> dict:
    scope = {"tenant_id": tenant_id} if tenant_id else {}
    out = {}
    async for s in db.stations.find({**scope, "id": {"$in": [i for i in ids if i]}}, {"_id": 0, "id": 1, "name": 1}):
        out[s["id"]] = s.get("name", "")
    return out


async def notify_movement(doc: dict, tenant_id: Optional[str], action: str, from_station_id: str, to_station_id: str, date: str, by: str, reason: str = "", notes: str = ""):
    scope = {"tenant_id": tenant_id} if tenant_id else {}
    person = await db.personnel.find_one({**scope, "id": doc["personnel_id"]}, {"_id": 0}) or {}
    names = await station_names(tenant_id, from_station_id, to_station_id, doc["from_station_id"])
    from_name, to_name = names.get(from_station_id, ""), names.get(to_station_id, "")
    when = date if action != "fill_in" or doc["start_date"] == doc["end_date"] else f"{doc['start_date']} to {doc['end_date']}"
    if action == "fill_in":
        title, msg = f"Fill-In Assignment: {to_name or 'another station'}", f"You are assigned to fill in at {to_name} from {from_name} on {when}. Reason: {reason}."
    elif action == "reroute":
        title, msg = f"Fill-In Re-routed: {to_name}", f"You are re-assigned from {from_name} to fill in at {to_name} effective {when}. Reason: {reason}."
    else:
        title, msg = f"Return to {to_name}", f"You are released from {from_name} and return to your home station {to_name} effective {when}."
    await create_notification_for_personnel(
        doc["personnel_id"], title, msg, "fill_in", "/battalion-chief/apparatus", "View Assignments",
        {"action": action, "from_station": from_name, "to_station": to_name, "date": date}
    )
    if tenant_id:
        await webhook_service.send_webhook(tenant_id, "personnel.fillin", {
            "action": action, "personnel_id": doc["personnel_id"], "personnel_name": doc.get("personnel_name", ""),
            "personnel_email": person.get("contact_email") or None, "personnel_phone": person.get("contact_phone") or None,
            "from_station": from_name, "to_station": to_name, "home_station": names.get(doc["from_station_id"], ""),
            "start_date": doc["start_date"] if action == "fill_in" else date, "end_date": doc["end_date"] if action == "fill_in" else date,
            "scope": doc.get("scope"), "reason": reason, "notes": notes, "assigned_by": by
        })


@router.get("/fill-ins/movements", response_model=List[FillInMovement])
async def list_movements(
    date: Optional[str] = None,
    start_date: Optional[str] = None,
    end_date: Optional[str] = None,
    personnel_id: Optional[str] = None,
    current_user: dict = Depends(get_current_user)
):
    query = add_tenant_to_query({}, current_user)
    if date:
        query["date"] = date
    elif start_date and end_date:
        query["date"] = {"$gte": start_date, "$lte": end_date}
    if personnel_id:
        query["personnel_id"] = personnel_id
    records = await db.fill_in_movements.find(query, {"_id": 0}).to_list(5000)
    records.sort(key=lambda r: r.get("at", ""))
    return records


@router.get("/fill-ins", response_model=List[FillIn])
async def list_fill_ins(
    date: Optional[str] = None,
    start_date: Optional[str] = None,
    end_date: Optional[str] = None,
    station_id: Optional[str] = None,
    current_user: dict = Depends(get_current_user)
):
    query = add_tenant_to_query({}, current_user)
    if date:
        query["start_date"] = {"$lte": date}
        query["end_date"] = {"$gte": date}
    elif start_date and end_date:
        query["start_date"] = {"$lte": end_date}
        query["end_date"] = {"$gte": start_date}
    if station_id:
        query["$or"] = [{"from_station_id": station_id}, {"to_station_id": station_id}]
    records = await db.fill_ins.find(query, {"_id": 0}).to_list(2000)
    records.sort(key=lambda r: (r.get("start_date", ""), r.get("personnel_name", "")), reverse=True)
    return records


@router.post("/fill-ins")
async def create_fill_in(
    data: FillInCreate,
    background_tasks: BackgroundTasks,
    current_user: dict = Depends(require_role(OFFICER_ROLES))
):
    tenant_id = get_tenant_id(current_user)
    person = await db.personnel.find_one(add_tenant_to_query({"id": data.personnel_id}, current_user), {"_id": 0})
    if not person:
        raise HTTPException(status_code=404, detail="Personnel not found")
    if not person.get("station_id"):
        raise HTTPException(status_code=400, detail=f"{person.get('name')} has no home station assigned")
    if person["station_id"] == data.to_station_id:
        raise HTTPException(status_code=400, detail="Receiving station is already this person's home station")
    assert_fire_apparatus_ok([person], data.apparatus_name)
    to_station = await db.stations.find_one(add_tenant_to_query({"id": data.to_station_id}, current_user), {"_id": 0})
    if not to_station:
        raise HTTPException(status_code=404, detail="Receiving station not found")
    from_station = await db.stations.find_one(add_tenant_to_query({"id": person["station_id"]}, current_user), {"_id": 0}) or {}
    
    end_date = data.end_date or data.start_date
    if end_date < data.start_date:
        raise HTTPException(status_code=400, detail="End date cannot be before start date")
    overlap = await db.fill_ins.find_one(add_tenant_to_query({
        "personnel_id": data.personnel_id, "start_date": {"$lte": end_date}, "end_date": {"$gte": data.start_date}
    }, current_user), {"_id": 0, "to_station_id": 1})
    if overlap:
        raise HTTPException(status_code=409, detail=f"{person.get('name')} already has a fill-in covering those dates. Use Re-route or Return Home on the existing fill-in instead.")
    
    record = FillIn(
        personnel_id=data.personnel_id, personnel_name=person.get("name", ""),
        from_station_id=person["station_id"], to_station_id=data.to_station_id,
        from_battalion_id=from_station.get("battalion_id", ""), to_battalion_id=to_station.get("battalion_id", ""),
        scope="in_battalion" if from_station.get("battalion_id") == to_station.get("battalion_id") else "out_of_battalion",
        start_date=data.start_date, end_date=end_date, reason=data.reason, notes=data.notes,
        backfill_deployment_id=data.backfill_deployment_id, created_by=current_user.get("name", "")
    )
    record.chain_id = record.id
    doc = add_tenant_to_doc(record.model_dump(), current_user)
    await db.fill_ins.insert_one(doc)
    doc.pop("_id", None)
    by = current_user.get("name", "")
    warning = await min_staffing_warning(tenant_id, doc["from_station_id"], doc["start_date"])
    
    await resync_fillin(doc, tenant_id)
    await drop_riding_positions(doc["personnel_id"], doc["from_station_id"], date_range(doc["start_date"], doc["end_date"]), tenant_id)
    if data.apparatus_name:
        await seat_on_apparatus(tenant_id, doc, data.apparatus_name, data.position, by)
    names = await station_names(tenant_id, doc["from_station_id"], doc["to_station_id"])
    await log_remarks(tenant_id, date_range(doc["start_date"], doc["end_date"]), [doc["from_station_id"], doc["to_station_id"]],
                      remark_line("FILL-IN", f"{person.get('rank', '')} {person.get('name', '')}".strip(), names.get(doc["from_station_id"], "?"), names.get(doc["to_station_id"], "?"), doc["reason"], by, data.apparatus_name, data.position, doc["notes"], await dept_now(tenant_id)))
    await log_movement(tenant_id, doc, "fill_in", doc["start_date"], doc["from_station_id"], doc["to_station_id"], by, doc["reason"], doc["notes"])
    await station_move(tenant_id, doc["start_date"], doc["personnel_id"], doc["from_station_id"], doc["to_station_id"], f"fill-in {names.get(doc['from_station_id'], '?')} → {names.get(doc['to_station_id'], '?')}", by)
    background_tasks.add_task(notify_movement, doc, tenant_id, "fill_in", doc["from_station_id"], doc["to_station_id"], doc["start_date"], by, doc["reason"], doc["notes"])
    return {**doc, "warning": warning}


async def _end_or_remove(existing: dict, date: str, query: dict, tenant_id: Optional[str]) -> dict:
    """Close an active fill-in as of `date` (shorten it, or remove it if it starts that day)."""
    if date <= existing["start_date"]:
        await db.fill_ins.delete_one(query)
        closed = existing
    else:
        await db.fill_ins.update_one(query, {"$set": {"end_date": day_before(date)}})
        closed = {**existing, "end_date": day_before(date)}
    await resync_fillin(existing, tenant_id)
    return closed


@router.post("/fill-ins/{fill_in_id}/reroute")
async def reroute_fill_in(
    fill_in_id: str,
    data: FillInReroute,
    background_tasks: BackgroundTasks,
    current_user: dict = Depends(require_role(OFFICER_ROLES))
):
    """Send an already filled-in person on to a different station from `date` forward."""
    tenant_id = get_tenant_id(current_user)
    query = add_tenant_to_query({"id": fill_in_id}, current_user)
    existing = await db.fill_ins.find_one(query, {"_id": 0})
    if not existing:
        raise HTTPException(status_code=404, detail="Fill-in not found")
    if not (existing["start_date"] <= data.date <= existing["end_date"]):
        raise HTTPException(status_code=400, detail="Date is outside this fill-in's dates")
    if data.to_station_id == existing["to_station_id"]:
        raise HTTPException(status_code=400, detail="Already filling in at that station")
    if data.to_station_id == existing["from_station_id"]:
        raise HTTPException(status_code=400, detail="That is the home station — use Return Home instead")
    to_station = await db.stations.find_one(add_tenant_to_query({"id": data.to_station_id}, current_user), {"_id": 0})
    if not to_station:
        raise HTTPException(status_code=404, detail="Receiving station not found")
    
    by = current_user.get("name", "")
    await _end_or_remove(existing, data.date, query, tenant_id)
    record = FillIn(
        personnel_id=existing["personnel_id"], personnel_name=existing.get("personnel_name", ""),
        from_station_id=existing["from_station_id"], to_station_id=data.to_station_id,
        from_battalion_id=existing.get("from_battalion_id", ""), to_battalion_id=to_station.get("battalion_id", ""),
        scope="in_battalion" if existing.get("from_battalion_id") == to_station.get("battalion_id") else "out_of_battalion",
        start_date=data.date, end_date=existing["end_date"], reason=data.reason, notes=data.notes,
        backfill_deployment_id=existing.get("backfill_deployment_id"), chain_id=existing.get("chain_id") or existing["id"],
        previous_fill_in_id=existing["id"], previous_station_id=existing["to_station_id"], created_by=by
    )
    doc = add_tenant_to_doc(record.model_dump(), current_user)
    await db.fill_ins.insert_one(doc)
    doc.pop("_id", None)
    dates = date_range(doc["start_date"], doc["end_date"])
    await resync_fillin(doc, tenant_id)
    await drop_riding_positions(doc["personnel_id"], existing["to_station_id"], dates, tenant_id)
    await drop_riding_positions(doc["personnel_id"], doc["from_station_id"], dates, tenant_id)
    names = await station_names(tenant_id, existing["to_station_id"], data.to_station_id, doc["from_station_id"])
    await log_remarks(tenant_id, dates, [existing["to_station_id"], data.to_station_id, doc["from_station_id"]],
                      remark_line("RE-ROUTED", doc.get("personnel_name", ""), names.get(existing["to_station_id"], "?"), names.get(data.to_station_id, "?"), data.reason, by, notes=data.notes, stamp=await dept_now(tenant_id)))
    await log_movement(tenant_id, doc, "reroute", data.date, existing["to_station_id"], data.to_station_id, by, data.reason, data.notes)
    await station_move(tenant_id, data.date, doc["personnel_id"], existing["to_station_id"], data.to_station_id, f"re-routed {names.get(existing['to_station_id'], '?')} → {names.get(data.to_station_id, '?')}", by)
    background_tasks.add_task(notify_movement, doc, tenant_id, "reroute", existing["to_station_id"], data.to_station_id, data.date, by, data.reason, data.notes)
    warning = await min_staffing_warning(tenant_id, existing["to_station_id"], data.date)
    return {**doc, "warning": warning}


@router.post("/fill-ins/{fill_in_id}/return")
async def return_fill_in(
    fill_in_id: str,
    data: FillInReturn,
    background_tasks: BackgroundTasks,
    current_user: dict = Depends(require_role(OFFICER_ROLES))
):
    """Send a filled-in person back to their home station from `date` forward."""
    tenant_id = get_tenant_id(current_user)
    query = add_tenant_to_query({"id": fill_in_id}, current_user)
    existing = await db.fill_ins.find_one(query, {"_id": 0})
    if not existing:
        raise HTTPException(status_code=404, detail="Fill-in not found")
    if not (existing["start_date"] <= data.date <= existing["end_date"]):
        raise HTTPException(status_code=400, detail="Date is outside this fill-in's dates")
    by = current_user.get("name", "")
    closed = await _end_or_remove(existing, data.date, query, tenant_id)
    dates = date_range(data.date, existing["end_date"])
    await drop_riding_positions(existing["personnel_id"], existing["to_station_id"], dates, tenant_id)
    if data.apparatus_name:
        home = await db.stations.find_one(add_tenant_to_query({"id": existing["from_station_id"]}, current_user), {"_id": 0, "apparatus": 1})
        if not home or data.apparatus_name not in (home.get("apparatus") or []):
            raise HTTPException(status_code=400, detail=f"{data.apparatus_name} is not an apparatus at the home station")
        await assert_crew_ok(tenant_id, [existing["personnel_id"]], data.apparatus_name)
        await seat_on_apparatus(tenant_id, {"personnel_id": existing["personnel_id"], "to_station_id": existing["from_station_id"], "start_date": data.date, "end_date": existing["end_date"]}, data.apparatus_name, data.position, by)
    names = await station_names(tenant_id, existing["from_station_id"], existing["to_station_id"])
    await log_remarks(tenant_id, dates, [existing["from_station_id"], existing["to_station_id"]],
                      remark_line("RETURNED HOME", existing.get("personnel_name", ""), names.get(existing["to_station_id"], "?"), names.get(existing["from_station_id"], "?"), "Returned to home station", by, data.apparatus_name, data.position, notes=data.notes, stamp=await dept_now(tenant_id)))
    await log_movement(tenant_id, existing, "return", data.date, existing["to_station_id"], existing["from_station_id"], by, "Returned to home station", data.notes)
    await station_move(tenant_id, data.date, existing["personnel_id"], existing["to_station_id"], existing["from_station_id"], f"returned home {names.get(existing['to_station_id'], '?')} → {names.get(existing['from_station_id'], '?')}", by)
    background_tasks.add_task(notify_movement, existing, tenant_id, "return", existing["to_station_id"], existing["from_station_id"], data.date, by, "", data.notes)
    warning = await min_staffing_warning(tenant_id, existing["to_station_id"], data.date)
    return {**closed, "removed": data.date <= existing["start_date"], "warning": warning}


@router.put("/fill-ins/{fill_in_id}")
async def update_fill_in(
    fill_in_id: str,
    data: FillInCreate,
    current_user: dict = Depends(require_role(OFFICER_ROLES))
):
    tenant_id = get_tenant_id(current_user)
    query = add_tenant_to_query({"id": fill_in_id}, current_user)
    existing = await db.fill_ins.find_one(query, {"_id": 0})
    if not existing:
        raise HTTPException(status_code=404, detail="Fill-in not found")
    to_station = await db.stations.find_one(add_tenant_to_query({"id": data.to_station_id}, current_user), {"_id": 0})
    if not to_station:
        raise HTTPException(status_code=404, detail="Receiving station not found")
    end_date = data.end_date or data.start_date
    updates = {
        "to_station_id": data.to_station_id, "to_battalion_id": to_station.get("battalion_id", ""),
        "scope": "in_battalion" if existing.get("from_battalion_id") == to_station.get("battalion_id") else "out_of_battalion",
        "start_date": data.start_date, "end_date": end_date, "reason": data.reason, "notes": data.notes,
        "backfill_deployment_id": data.backfill_deployment_id
    }
    await db.fill_ins.update_one(query, {"$set": updates})
    updated = {**existing, **updates}
    await resync_fillin(existing, tenant_id)
    await resync_fillin(updated, tenant_id)
    await drop_riding_positions(updated["personnel_id"], updated["from_station_id"], date_range(updated["start_date"], updated["end_date"]), tenant_id)
    return {**updated, "warning": await min_staffing_warning(tenant_id, updated["from_station_id"], updated["start_date"])}


@router.delete("/fill-ins/{fill_in_id}")
async def delete_fill_in(fill_in_id: str, current_user: dict = Depends(require_role(OFFICER_ROLES))):
    tenant_id = get_tenant_id(current_user)
    query = add_tenant_to_query({"id": fill_in_id}, current_user)
    existing = await db.fill_ins.find_one(query, {"_id": 0})
    if not existing:
        raise HTTPException(status_code=404, detail="Fill-in not found")
    await db.fill_ins.delete_one(query)
    await resync_fillin(existing, tenant_id)
    await log_movement(tenant_id, existing, "cancelled", existing["start_date"], existing["to_station_id"], existing["from_station_id"], current_user.get("name", ""), "Fill-in removed")
    await undo_station_move(tenant_id, existing, current_user.get("name", ""))
    return {"message": "Fill-in removed and worksheet recounted"}

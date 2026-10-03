from fastapi import APIRouter, HTTPException, Depends, BackgroundTasks
from typing import List, Optional
from datetime import datetime, timezone, timedelta
import uuid

from database import db
from models import UserRole, FillIn, FillInCreate
from auth import get_current_user, require_role, get_shift_for_date
from websocket_manager import manager
from tenant_utils import get_tenant_id, add_tenant_to_query, add_tenant_to_doc
from services.webhook_service import webhook_service
from routes.user_notifications_routes import create_notification_for_personnel

router = APIRouter(tags=["Fill-Ins"])

OFFICER_ROLES = [UserRole.ADMIN, UserRole.BATTALION_CHIEF, UserRole.CAPTAIN, UserRole.LIEUTENANT]


def date_range(start: str, end: str) -> List[str]:
    s, e = datetime.strptime(start, "%Y-%m-%d"), datetime.strptime(end, "%Y-%m-%d")
    return [(s + timedelta(days=i)).strftime("%Y-%m-%d") for i in range((e - s).days + 1)]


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
            "shift": get_shift_for_date(date), "personnel_assigned": [], "categories": counts,
            "remarks": "", "created_at": now, "updated_at": now
        })
    else:
        return
    await manager.broadcast_staffing_update("updated", {"id": record_id, "categories": counts}, date, station_id, tenant_id, "system")


async def resync_fillin(doc: dict, tenant_id: Optional[str]):
    for d in date_range(doc["start_date"], doc["end_date"]):
        await sync_worksheet_fillins(tenant_id, d, doc["from_station_id"])
        await sync_worksheet_fillins(tenant_id, d, doc["to_station_id"])


async def drop_home_riding_positions(doc: dict, tenant_id: Optional[str]):
    """A moved person no longer rides at their home station on those dates."""
    scope = {"tenant_id": tenant_id} if tenant_id else {}
    for d in date_range(doc["start_date"], doc["end_date"]):
        async for a in db.apparatus_assignments.find({**scope, "date": d, "station_id": doc["from_station_id"], "personnel_ids": doc["personnel_id"]}, {"_id": 0}):
            ids = [p for p in a.get("personnel_ids", []) if p != doc["personnel_id"]]
            positions = {k: v for k, v in (a.get("position_assignments") or {}).items() if k != doc["personnel_id"]}
            await db.apparatus_assignments.update_one({**scope, "id": a["id"]}, {"$set": {"personnel_ids": ids, "position_assignments": positions}})
            await manager.broadcast_apparatus_update("updated", {"id": a["id"], "apparatus_name": a.get("apparatus_name"), "station_id": a["station_id"], "modified_by": "fill-in"}, d, a["station_id"], tenant_id, "system")


async def min_staffing_warning(tenant_id: Optional[str], doc: dict) -> Optional[str]:
    """Warn (never block) when the home station would fall below minimum on the first day."""
    scope = {"tenant_id": tenant_id} if tenant_id else {}
    station = await db.stations.find_one({**scope, "id": doc["from_station_id"]}, {"_id": 0, "name": 1, "minimum_staffing": 1})
    if not station or not station.get("minimum_staffing"):
        return None
    shift = get_shift_for_date(doc["start_date"])
    regular = await db.personnel.count_documents({**scope, "station_id": doc["from_station_id"], "shift": shift, "is_active": {"$ne": False}})
    moved_out = await db.fill_ins.count_documents({**scope, "from_station_id": doc["from_station_id"], "start_date": {"$lte": doc["start_date"]}, "end_date": {"$gte": doc["start_date"]}})
    moved_in = await db.fill_ins.count_documents({**scope, "to_station_id": doc["from_station_id"], "start_date": {"$lte": doc["start_date"]}, "end_date": {"$gte": doc["start_date"]}})
    ot = await db.overtime_records.count_documents({**scope, "station_id": doc["from_station_id"], "date": doc["start_date"], "status": "assigned"})
    projected = regular - moved_out + moved_in + ot
    if projected < station["minimum_staffing"]:
        return f"{station.get('name', 'Home station')} will be at {projected} of {station['minimum_staffing']} minimum staffing on {doc['start_date']}."
    return None


async def notify_fillin(doc: dict, tenant_id: Optional[str], created_by: str):
    scope = {"tenant_id": tenant_id} if tenant_id else {}
    person = await db.personnel.find_one({**scope, "id": doc["personnel_id"]}, {"_id": 0}) or {}
    from_st = await db.stations.find_one({**scope, "id": doc["from_station_id"]}, {"_id": 0, "name": 1}) or {}
    to_st = await db.stations.find_one({**scope, "id": doc["to_station_id"]}, {"_id": 0, "name": 1}) or {}
    when = doc["start_date"] if doc["start_date"] == doc["end_date"] else f"{doc['start_date']} to {doc['end_date']}"
    await create_notification_for_personnel(
        doc["personnel_id"],
        f"Fill-In Assignment: {to_st.get('name', 'another station')}",
        f"You are assigned to fill in at {to_st.get('name', '')} from {from_st.get('name', '')} on {when}. Reason: {doc.get('reason', '')}.",
        "fill_in",
        "/battalion-chief/apparatus",
        "View Assignments",
        {"from_station": from_st.get("name"), "to_station": to_st.get("name"), "start_date": doc["start_date"], "end_date": doc["end_date"]}
    )
    if tenant_id:
        await webhook_service.send_webhook(tenant_id, "personnel.fillin", {
            "personnel_id": doc["personnel_id"], "personnel_name": doc.get("personnel_name", ""),
            "personnel_email": person.get("contact_email") or None, "personnel_phone": person.get("contact_phone") or None,
            "from_station": from_st.get("name", ""), "to_station": to_st.get("name", ""),
            "start_date": doc["start_date"], "end_date": doc["end_date"], "scope": doc.get("scope"),
            "reason": doc.get("reason", ""), "notes": doc.get("notes", ""), "assigned_by": created_by
        })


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
        raise HTTPException(status_code=409, detail=f"{person.get('name')} already has a fill-in covering those dates")
    
    record = FillIn(
        personnel_id=data.personnel_id, personnel_name=person.get("name", ""),
        from_station_id=person["station_id"], to_station_id=data.to_station_id,
        from_battalion_id=from_station.get("battalion_id", ""), to_battalion_id=to_station.get("battalion_id", ""),
        scope="in_battalion" if from_station.get("battalion_id") == to_station.get("battalion_id") else "out_of_battalion",
        start_date=data.start_date, end_date=end_date, reason=data.reason, notes=data.notes,
        backfill_deployment_id=data.backfill_deployment_id, created_by=current_user.get("name", "")
    )
    doc = add_tenant_to_doc(record.model_dump(), current_user)
    await db.fill_ins.insert_one(doc)
    doc.pop("_id", None)
    warning = await min_staffing_warning(tenant_id, doc)
    
    await resync_fillin(doc, tenant_id)
    await drop_home_riding_positions(doc, tenant_id)
    background_tasks.add_task(notify_fillin, doc, tenant_id, current_user.get("name", ""))
    return {**doc, "warning": warning}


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
    await drop_home_riding_positions(updated, tenant_id)
    return {**updated, "warning": await min_staffing_warning(tenant_id, updated)}


@router.delete("/fill-ins/{fill_in_id}")
async def delete_fill_in(fill_in_id: str, current_user: dict = Depends(require_role(OFFICER_ROLES))):
    tenant_id = get_tenant_id(current_user)
    query = add_tenant_to_query({"id": fill_in_id}, current_user)
    existing = await db.fill_ins.find_one(query, {"_id": 0})
    if not existing:
        raise HTTPException(status_code=404, detail="Fill-in not found")
    await db.fill_ins.delete_one(query)
    await resync_fillin(existing, tenant_id)
    return {"message": "Fill-in removed and worksheet recounted"}

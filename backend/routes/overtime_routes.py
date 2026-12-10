"""
Overtime and Leave routes - Multi-tenant enabled
"""
from fastapi import APIRouter, HTTPException, Depends, BackgroundTasks
from pydantic import BaseModel
from typing import List, Optional
from datetime import datetime, timezone, timedelta
import uuid

from database import db
from models import (
    UserRole, OvertimeRecord, OvertimeRecordCreate,
    LeaveRecord, LeaveRecordCreate
)
from auth import get_current_user, require_role
from features import feature_gate, bank_types
from websocket_manager import manager
from services.min_staffing_service import check_min_staffing
from routes.user_notifications_routes import create_notification_for_personnel
from tenant_utils import get_tenant_id, add_tenant_to_query, add_tenant_to_doc
from services.webhook_service import webhook_service
from auth import get_shift_for_date

router = APIRouter(tags=["Overtime & Leave"])


def us_date(d: str) -> str:
    try:
        return datetime.strptime((d or "")[:10], "%Y-%m-%d").strftime("%m/%d/%Y")
    except ValueError:
        return d or ""


async def notify_overtime(tenant_id, record: dict, approved: bool, by: str, hours=None):
    """Tell the member their overtime was approved (with station + shift) or cancelled/removed."""
    from services.calendar_invite import shift_event, calendar, attach, station_label
    date = record.get("date") or ""
    where = await station_label(tenant_id, record.get("station_id"), date)
    station, _, shift = where.partition("-")
    shift = shift.replace(" Shift", "")
    hrs = f"{float(hours if hours is not None else record.get('hours') or 0):g}"
    if approved:
        title, msg = "Overtime Approved", f"You have been approved to work {hrs} hours of overtime on {us_date(date)} at {where}. Approved by {by}."
    else:
        title, msg = "Overtime Cancelled", f"Your overtime on {us_date(date)} at {where} has been cancelled or removed by {by}. You are no longer scheduled to work this overtime."
    ics = None
    if date:
        ev = await shift_event(tenant_id, uid=f"ot-{record.get('id')}", date=date, hours=float(hrs), summary=f"Overtime: {where}", location=where,
                               description=f"{'Cancelled' if not approved else 'Approved'} overtime ({hrs} hours) from BC Staffing 360.", cancel=not approved)
        ics = calendar([ev], cancel=not approved)
    await create_notification_for_personnel(
        record.get("personnel_id"), title, msg, "overtime", "/overtime", "View Overtime",
        {"date": date, "hours": hrs, "station": station, "shift": shift, "by": by}, tenant_id,
        attachments=attach("overtime-shift.ics", ics) if ics else None)


async def notify_overtime_changed(tenant_id, old: dict, new: dict, by: str):
    """Approved overtime edited (date, station or hours): send the new details + a calendar entry that replaces the old one."""
    from routes.user_notifications_routes import email_toggles
    from services.calendar_invite import shift_event, calendar, attach, station_label
    import time
    was = await station_label(tenant_id, old.get("station_id"), old.get("date") or "")
    now = await station_label(tenant_id, new.get("station_id"), new.get("date") or "")
    o_h, n_h = f"{float(old.get('hours') or 0):g}", f"{float(new.get('hours') or 0):g}"
    changes = []
    if old.get("date") != new.get("date"):
        changes.append(f"Date: {us_date(old.get('date'))} → {us_date(new.get('date'))}")
    if was != now:
        changes.append(f"Location: {was} → {now}")
    if o_h != n_h:
        changes.append(f"Hours: {o_h} → {n_h}")
    msg = (f"Your approved overtime has been changed by {by}. You are now scheduled to work {n_h} hours of overtime on {us_date(new.get('date'))} at {now}.\n\n"
           + "\n".join(changes) + "\n\nThe attached calendar entry replaces the old one.")
    ev = await shift_event(tenant_id, uid=f"ot-{old.get('id')}", date=new["date"], hours=float(n_h), summary=f"Overtime: {now}", location=now,
                           description=f"Approved overtime ({n_h} hours) from BC Staffing 360. Updated by {by}.", sequence=int(time.time()))
    await create_notification_for_personnel(
        old.get("personnel_id"), "Overtime Changed", msg, "overtime", "/overtime", "View Overtime",
        {"date": new.get("date"), "hours": n_h, "location": now, "by": by}, tenant_id,
        attachments=attach("overtime-shift.ics", calendar([ev])), email=(await email_toggles(tenant_id))["overtime_changed"])


async def sync_worksheet_overtime(tenant_id: Optional[str], date: str, station_id: str, battalion_id: str = ""):
    """Recount assigned overtime for a date/station and write it to the worksheet's overtime cell."""
    if not date or not station_id:
        return
    scope = {"tenant_id": tenant_id} if tenant_id else {}
    count = await db.overtime_records.count_documents({**scope, "date": date, "station_id": station_id, "status": "assigned"})
    existing = await db.staffing_records.find_one({**scope, "date": date, "station_id": station_id}, {"_id": 0})
    now = datetime.now(timezone.utc).isoformat()
    
    if existing:
        if (existing.get("categories") or {}).get("overtime", 0) == count:
            return
        await db.staffing_records.update_one(
            {**scope, "id": existing["id"]},
            {"$set": {"categories.overtime": count, "updated_at": now}}
        )
        record_id = existing["id"]
    elif count > 0:
        if not battalion_id:
            station = await db.stations.find_one({**scope, "id": station_id}, {"_id": 0, "battalion_id": 1})
            battalion_id = station.get("battalion_id", "") if station else ""
        record_id = str(uuid.uuid4())
        await db.staffing_records.insert_one({
            **scope, "id": record_id, "date": date, "station_id": station_id, "battalion_id": battalion_id,
            "shift": get_shift_for_date(date, tenant_id), "personnel_assigned": [], "categories": {"overtime": count},
            "remarks": "", "created_at": now, "updated_at": now
        })
    else:
        return
    
    await manager.broadcast_staffing_update(
        "updated", {"id": record_id, "categories": {"overtime": count}}, date, station_id, tenant_id, "system"
    )
    await check_min_staffing(tenant_id, date, station_id, "overtime change")


async def check_leave_dates(tenant_id, record: dict, trigger: str):
    """Re-check minimum staffing at the member's station for each day of a leave record (capped at 31 days)."""
    scope = {"tenant_id": tenant_id} if tenant_id else {}
    person = await db.personnel.find_one({**scope, "id": record.get("personnel_id")}, {"_id": 0, "station_id": 1})
    if not person or not person.get("station_id") or not record.get("start_date"):
        return
    start = datetime.strptime(record["start_date"], "%Y-%m-%d")
    end = datetime.strptime(record.get("end_date") or record["start_date"], "%Y-%m-%d")
    for i in range(min((end - start).days + 1, 31)):
        await check_min_staffing(tenant_id, (start + timedelta(days=i)).strftime("%Y-%m-%d"), person["station_id"], trigger)


# ===================== OVERTIME ROUTES =====================

@router.get("/overtime", response_model=List[OvertimeRecord])
async def get_overtime_records(
    date: Optional[str] = None,
    battalion_id: Optional[str] = None,
    status: Optional[str] = None,
    current_user: dict = Depends(get_current_user)
):
    query = {}
    query = add_tenant_to_query(query, current_user)
    
    if date:
        query["date"] = date
    if battalion_id:
        query["battalion_id"] = battalion_id
    if status:
        query["status"] = status
    
    records = await db.overtime_records.find(query, {"_id": 0}).to_list(500)
    return records


@router.post("/overtime", response_model=OvertimeRecord, dependencies=[Depends(feature_gate("overtime"))])
async def create_overtime_record(
    data: OvertimeRecordCreate,
    background_tasks: BackgroundTasks,
    current_user: dict = Depends(get_current_user)
):
    """Create overtime record - any user can submit their own availability"""
    tenant_id = get_tenant_id(current_user)
    
    # Verify personnel exists within tenant
    personnel_query = {"id": data.personnel_id}
    if tenant_id:
        personnel_query["tenant_id"] = tenant_id
    personnel = await db.personnel.find_one(personnel_query, {"_id": 0})
    if not personnel:
        raise HTTPException(status_code=404, detail="Personnel not found")
    
    # Check if user is submitting for themselves or has elevated permissions
    user_personnel_query = {"payroll_number": current_user["payroll_number"]}
    if tenant_id:
        user_personnel_query["tenant_id"] = tenant_id
    user_personnel = await db.personnel.find_one(user_personnel_query, {"_id": 0})
    is_own_record = user_personnel and user_personnel.get("id") == data.personnel_id
    has_permissions = current_user["role"] in [UserRole.ADMIN, UserRole.BATTALION_CHIEF, UserRole.CAPTAIN, UserRole.LIEUTENANT]
    
    if not is_own_record and not has_permissions:
        raise HTTPException(status_code=403, detail="You can only submit availability for yourself")
    
    # Personnel cannot take overtime on a day their own shift is already on duty
    on_duty_shift = get_shift_for_date(data.date, tenant_id)
    if personnel.get("shift") and personnel.get("shift") == on_duty_shift:
        raise HTTPException(
            status_code=409,
            detail=f"{personnel.get('name', 'This person')} is on {on_duty_shift} Shift, which is the regularly scheduled shift on {data.date}. Overtime can only be submitted for days off."
        )
    
    duplicate_query = add_tenant_to_query({"personnel_id": data.personnel_id, "date": data.date}, current_user)
    if await db.overtime_records.find_one(duplicate_query, {"_id": 0, "id": 1}):
        raise HTTPException(
            status_code=409,
            detail=f"{personnel.get('name', 'This person')} already has an overtime submission for {data.date}. Only one submission per calendar day is allowed."
        )
    
    record_id = str(uuid.uuid4())
    record_doc = {"id": record_id, **data.model_dump()}
    record_doc = add_tenant_to_doc(record_doc, current_user)
    
    await db.overtime_records.insert_one(record_doc)
    
    # Broadcast WebSocket update (tenant-scoped)
    tenant_id = get_tenant_id(current_user)
    if data.status == "assigned":
        await db.personnel.update_one(add_tenant_to_query({"id": data.personnel_id}, current_user), {"$inc": {"overtime_hours_worked": float(data.hours or 0)}})
        await sync_worksheet_overtime(tenant_id, data.date, data.station_id, data.battalion_id)
        background_tasks.add_task(notify_overtime, tenant_id, record_doc, True, current_user.get("name", ""))
    background_tasks.add_task(
        manager.broadcast_overtime_update,
        "created",
        {"id": record_id, "personnel_name": personnel.get("name"), "status": data.status, "modified_by": current_user.get("name")},
        data.date,
        tenant_id,
        current_user.get("name")
    )
    
    from services.payroll_sync import touch
    touch(tenant_id, record_doc.get("date"))
    return OvertimeRecord(**record_doc)


@router.post("/overtime/remove-duplicates")
async def remove_duplicate_overtime(
    current_user: dict = Depends(require_role([UserRole.ADMIN, UserRole.BATTALION_CHIEF]))
):
    """Keep one record per person per day (assigned > available > declined), delete the rest"""
    priority = {"assigned": 0, "available": 1, "declined": 2}
    query = add_tenant_to_query({}, current_user)
    records = await db.overtime_records.find(query, {"_id": 0, "id": 1, "personnel_id": 1, "date": 1, "status": 1}).to_list(10000)
    
    groups: dict = {}
    for r in records:
        groups.setdefault((r.get("personnel_id"), r.get("date")), []).append(r)
    
    to_delete = []
    for recs in groups.values():
        if len(recs) > 1:
            recs.sort(key=lambda r: priority.get(r.get("status"), 9))
            to_delete.extend(r["id"] for r in recs[1:])
    
    if to_delete:
        affected = await db.overtime_records.find(
            {**query, "id": {"$in": to_delete}, "status": "assigned"}, {"_id": 0, "date": 1, "station_id": 1}
        ).to_list(len(to_delete))
        await db.overtime_records.delete_many({**query, "id": {"$in": to_delete}})
        for date, station_id in {(a.get("date"), a.get("station_id")) for a in affected}:
            await sync_worksheet_overtime(get_tenant_id(current_user), date, station_id)
    
    return {"removed": len(to_delete), "groups_affected": sum(1 for g in groups.values() if len(g) > 1)}


@router.put("/overtime/{record_id}", response_model=OvertimeRecord, dependencies=[Depends(feature_gate("overtime"))])
async def update_overtime_record(
    record_id: str,
    data: OvertimeRecordCreate,
    background_tasks: BackgroundTasks,
    current_user: dict = Depends(require_role([UserRole.ADMIN, UserRole.BATTALION_CHIEF, UserRole.CAPTAIN, UserRole.LIEUTENANT]))
):
    tenant_id = get_tenant_id(current_user)
    
    query = {"id": record_id}
    query = add_tenant_to_query(query, current_user)
    
    # Get the existing record to check previous status
    existing = await db.overtime_records.find_one(query, {"_id": 0})
    if not existing:
        raise HTTPException(status_code=404, detail="Overtime record not found")
    
    prev_status = existing.get("status", "available")
    new_status = data.status
    hours = data.hours or existing.get("hours", 0)
    personnel_id = existing.get("personnel_id")
    
    if data.date != existing.get("date"):
        person_shift = (await db.personnel.find_one(add_tenant_to_query({"id": personnel_id}, current_user), {"_id": 0, "shift": 1}) or {}).get("shift")
        if person_shift and person_shift == get_shift_for_date(data.date, get_tenant_id(current_user)):
            raise HTTPException(status_code=409, detail=f"{person_shift} Shift is regularly scheduled on {data.date}. Overtime can only be on days off.")
    
    # Build personnel query with tenant filter
    personnel_query = {"id": personnel_id}
    if tenant_id:
        personnel_query["tenant_id"] = tenant_id
    
    # Update personnel overtime hours based on status change (or an hours edit while assigned)
    if prev_status == new_status == "assigned" and float(hours) != float(existing.get("hours") or 0):
        await db.personnel.update_one(personnel_query, {"$inc": {"overtime_hours_worked": float(hours) - float(existing.get("hours") or 0)}})
    if prev_status != new_status:
        if new_status == "assigned" and prev_status != "assigned":
            # Add hours when assigned
            await db.personnel.update_one(
                personnel_query,
                {"$inc": {"overtime_hours_worked": hours}}
            )
            personnel = await db.personnel.find_one(personnel_query, {"_id": 0})
            if personnel:
                background_tasks.add_task(notify_overtime, tenant_id, {**existing, **data.model_dump()}, True, current_user.get("name", ""), hours)
                # Send Make.com webhook notification
                if tenant_id:
                    station = await db.stations.find_one(
                        {"id": existing.get("station_id"), "tenant_id": tenant_id}, {"_id": 0, "name": 1}
                    )
                    background_tasks.add_task(
                        webhook_service.send_overtime_notification,
                        tenant_id,
                        personnel_id,
                        personnel.get("name", ""),
                        personnel.get("contact_email") or existing.get("email") or data.email or None,
                        personnel.get("contact_phone") or existing.get("phone_number") or data.phone_number or None,
                        existing.get("date"),
                        hours,
                        current_user.get("name", ""),
                        station.get("name") if station else existing.get("station_id"),
                        data.notes
                    )
        elif new_status == "declined" and prev_status == "assigned":
            # Deduct hours when declining from assigned
            await db.personnel.update_one(
                personnel_query,
                {"$inc": {"overtime_hours_worked": -hours}}
            )
            background_tasks.add_task(notify_overtime, tenant_id, existing, False, current_user.get("name", ""))
        elif new_status == "available" and prev_status == "assigned":
            # Deduct hours when going back to available from assigned
            await db.personnel.update_one(
                personnel_query,
                {"$inc": {"overtime_hours_worked": -hours}}
            )
            background_tasks.add_task(notify_overtime, tenant_id, existing, False, current_user.get("name", ""))
    
    result = await db.overtime_records.find_one_and_update(
        query,
        {"$set": data.model_dump()},
        return_document=True
    )
    if not result:
        raise HTTPException(status_code=404, detail="Overtime record not found")
    del result["_id"]
    
    from services.payroll_sync import touch
    touch(tenant_id, existing.get("date"), result.get("date"))
    if prev_status == new_status == "assigned" and (
            result.get("date") != existing.get("date") or result.get("station_id") != existing.get("station_id")
            or float(result.get("hours") or 0) != float(existing.get("hours") or 0)):
        background_tasks.add_task(notify_overtime_changed, tenant_id, existing, result, current_user.get("name", ""))

    # Keep the daily worksheet overtime cell in sync (old and new date/station)
    await sync_worksheet_overtime(tenant_id, existing.get("date"), existing.get("station_id"), existing.get("battalion_id", ""))
    if (data.date, data.station_id) != (existing.get("date"), existing.get("station_id")):
        await sync_worksheet_overtime(tenant_id, data.date, data.station_id, data.battalion_id)
    
    # Broadcast WebSocket update (tenant-scoped)
    background_tasks.add_task(
        manager.broadcast_overtime_update,
        "updated",
        {"id": record_id, "status": new_status, "prev_status": prev_status, "modified_by": current_user.get("name")},
        existing.get("date"),
        tenant_id,
        current_user.get("name")
    )
    
    return OvertimeRecord(**result)


@router.delete("/overtime/{record_id}")
async def delete_overtime_record(
    record_id: str,
    background_tasks: BackgroundTasks,
    current_user: dict = Depends(get_current_user)
):
    """Delete an overtime record from the list. Users can delete their own records, BC/Admin can delete any."""
    tenant_id = get_tenant_id(current_user)
    
    query = {"id": record_id}
    query = add_tenant_to_query(query, current_user)
    
    # Get the record first
    record = await db.overtime_records.find_one(query, {"_id": 0})
    if not record:
        raise HTTPException(status_code=404, detail="Overtime record not found")
    from services.payroll_sync import touch
    touch(tenant_id, record.get("date"))  # direct call: sync BackgroundTasks run in a threadpool with no event loop
    
    # Check permissions - users can only delete their own non-assigned records
    is_admin_or_bc = current_user["role"] in [UserRole.ADMIN, UserRole.BATTALION_CHIEF]
    
    # Find if this is the user's own record
    user_personnel_query = {"payroll_number": current_user["payroll_number"]}
    if tenant_id:
        user_personnel_query["tenant_id"] = tenant_id
    user_personnel = await db.personnel.find_one(user_personnel_query, {"_id": 0})
    is_own_record = user_personnel and user_personnel.get("id") == record.get("personnel_id")
    
    if not is_admin_or_bc and not is_own_record:
        raise HTTPException(status_code=403, detail="You can only remove your own overtime availability")
    
    # Regular users cannot remove themselves if already assigned
    if not is_admin_or_bc and record.get("status") == "assigned":
        raise HTTPException(status_code=400, detail="Cannot remove yourself after being assigned. Contact your Battalion Chief.")
    
    # If the record was assigned, deduct hours from personnel
    if record.get("status") == "assigned":
        hours = record.get("hours", 0)
        personnel_id = record.get("personnel_id")
        personnel_query = {"id": personnel_id}
        if tenant_id:
            personnel_query["tenant_id"] = tenant_id
        await db.personnel.update_one(
            personnel_query,
            {"$inc": {"overtime_hours_worked": -hours}}
        )
    
    # Delete the record
    result = await db.overtime_records.delete_one(query)
    if result.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Overtime record not found")
    
    await sync_worksheet_overtime(tenant_id, record.get("date"), record.get("station_id"), record.get("battalion_id", ""))
    if record.get("status") == "assigned":
        background_tasks.add_task(notify_overtime, tenant_id, record, False, current_user.get("name", ""))
    
    # Broadcast WebSocket update (tenant-scoped)
    background_tasks.add_task(
        manager.broadcast_overtime_update,
        "deleted",
        {"id": record_id, "modified_by": current_user.get("name")},
        record.get("date"),
        tenant_id,
        current_user.get("name")
    )
    
    return {"message": "Overtime record deleted"}


# ===================== LEAVE ROUTES =====================

class RecordFmlaIn(BaseModel):
    fmla: bool


@router.put("/leave-records/{record_id}/fmla", dependencies=[Depends(feature_gate("fmla"))])
async def set_leave_record_fmla(record_id: str, body: RecordFmlaIn, current_user: dict = Depends(require_role([UserRole.ADMIN, UserRole.BATTALION_CHIEF, UserRole.CAPTAIN, UserRole.LIEUTENANT]))):
    """FMLA? on a leave record (sick / vacation / holiday / maternity): moves it to FMLA (-) on the worksheet, out of the max-off count. Live and retroactive."""
    rec = await db.leave_records.find_one(add_tenant_to_query({"id": record_id}, current_user), {"_id": 0})
    if not rec:
        raise HTTPException(status_code=404, detail="Leave record not found")
    if rec.get("leave_type") not in ("sick", "vacation", "holiday", "maternity"):
        raise HTTPException(status_code=400, detail="FMLA applies to sick, vacation, holiday or maternity leave")
    await db.leave_records.update_one({"id": record_id}, {"$set": {"fmla": body.fmla, "fmla_by": current_user["name"]}})
    await db.member_requests.update_many(add_tenant_to_query({"leave_record_ids": record_id}, current_user), {"$set": {"fmla_used": body.fmla, "fmla_used_by": current_user["name"], "fmla_used_at": datetime.now(timezone.utc).isoformat()}})
    return {k: v for k, v in (await db.leave_records.find_one({"id": record_id}, {"_id": 0})).items() if k != "tenant_id"}


@router.get("/leave-records", response_model=List[LeaveRecord])
async def get_leave_records(
    personnel_id: Optional[str] = None,
    leave_type: Optional[str] = None,
    start_date: Optional[str] = None,
    end_date: Optional[str] = None,
    current_user: dict = Depends(get_current_user)
):
    query = {}
    query = add_tenant_to_query(query, current_user)
    
    if personnel_id:
        query["personnel_id"] = personnel_id
    if leave_type:
        query["leave_type"] = leave_type
    if start_date and end_date:
        query["$or"] = [
            {"start_date": {"$lte": end_date}, "end_date": {"$gte": start_date}}
        ]
    
    records = await db.leave_records.find(query, {"_id": 0}).to_list(1000)
    return records


@router.post("/leave-records", response_model=LeaveRecord)
async def create_leave_record(
    data: LeaveRecordCreate,
    current_user: dict = Depends(require_role([UserRole.ADMIN, UserRole.BATTALION_CHIEF, UserRole.CAPTAIN, UserRole.LIEUTENANT]))
):
    record_id = str(uuid.uuid4())
    record_doc = {
        "id": record_id,
        **data.model_dump(),
        "created_at": datetime.now(timezone.utc).isoformat()
    }
    record_doc = add_tenant_to_doc(record_doc, current_user)
    
    await db.leave_records.insert_one(record_doc)
    await check_leave_dates(get_tenant_id(current_user), record_doc, "leave entered")
    
    # Deduct hours from personnel's leave balance
    tenant_id = get_tenant_id(current_user)
    # maternity (and military days over the 15-day cap) may be paid from a chosen bank (pay_source); bereavement / training / unpaid never touch a bank
    leave_type = data.pay_source if data.leave_type in ("maternity", "military") else data.leave_type
    hours_used = data.hours if data.hours else 24  # Default to 24 hours if not specified
    
    banks = await bank_types(current_user)
    if (leave_type in ("vacation", "holiday", "sick") or leave_type in banks) and data.personnel_id:
        balance_field = f"{leave_type}_current_balance"
        no_negative = leave_type == "sick" or (leave_type in banks and not banks[leave_type].get("allow_negative", False) and not banks[leave_type].get("builtin"))
        
        # Get current balance to check if sick can go negative (with tenant isolation)
        personnel_query = {"id": data.personnel_id}
        if tenant_id:
            personnel_query["tenant_id"] = tenant_id
        personnel = await db.personnel.find_one(personnel_query)
        if personnel:
            current_balance = personnel.get(balance_field, 0)
            new_balance = current_balance - hours_used
            
            # Sick time cannot go negative per P-021 (custom banks follow their own allow_negative)
            if no_negative and new_balance < 0:
                # Still create the record but don't let balance go below 0
                new_balance = 0
            
            await db.personnel.update_one(
                personnel_query,
                {"$set": {balance_field: round(new_balance, 2)}}
            )
            deducted = round(current_balance - new_balance, 2)
            record_doc["deducted_hours"] = deducted
            await db.leave_records.update_one({"id": record_doc["id"]}, {"$set": {"deducted_hours": deducted}})
    
    from services.payroll_sync import payroll_touch_range
    payroll_touch_range(record_doc.get("tenant_id"), record_doc.get("start_date"), record_doc.get("end_date"))
    return LeaveRecord(**record_doc)


@router.put("/leave-records/{record_id}", response_model=LeaveRecord)
async def update_leave_record(
    record_id: str,
    data: LeaveRecordCreate,
    current_user: dict = Depends(require_role([UserRole.ADMIN, UserRole.BATTALION_CHIEF, UserRole.CAPTAIN, UserRole.LIEUTENANT]))
):
    query = {"id": record_id}
    query = add_tenant_to_query(query, current_user)
    
    # Get the original record to calculate balance difference
    original_record = await db.leave_records.find_one(query)
    if not original_record:
        raise HTTPException(status_code=404, detail="Leave record not found")
    
    original_hours = original_record.get("hours", 24)
    new_hours = data.hours if data.hours else 24
    hours_difference = new_hours - original_hours
    
    # Update the leave record
    result = await db.leave_records.find_one_and_update(
        query,
        {"$set": data.model_dump()},
        return_document=True
    )
    if not result:
        raise HTTPException(status_code=404, detail="Leave record not found")
    
    # Adjust balance if hours changed
    tenant_id = get_tenant_id(current_user)
    if hours_difference != 0 and data.personnel_id:
        leave_type = data.leave_type
        balance_field = f"{leave_type}_current_balance"
        
        # Query with tenant isolation
        personnel_query = {"id": data.personnel_id}
        if tenant_id:
            personnel_query["tenant_id"] = tenant_id
        personnel = await db.personnel.find_one(personnel_query)
        if personnel:
            current_balance = personnel.get(balance_field, 0)
            # Negative difference means more hours used, positive means less
            new_balance = current_balance - hours_difference
            
            # Sick time cannot go negative per P-021
            if leave_type == "sick" and new_balance < 0:
                new_balance = 0
            
            await db.personnel.update_one(
                personnel_query,
                {"$set": {balance_field: round(new_balance, 2)}}
            )
    
    del result["_id"]
    return LeaveRecord(**result)


@router.delete("/leave-records/{record_id}")
async def delete_leave_record(
    record_id: str,
    current_user: dict = Depends(require_role([UserRole.ADMIN, UserRole.BATTALION_CHIEF]))
):
    query = {"id": record_id}
    query = add_tenant_to_query(query, current_user)
    
    # Get the record first to credit back hours
    record = await db.leave_records.find_one(query)
    if not record:
        raise HTTPException(status_code=404, detail="Leave record not found")
    from services.payroll_sync import payroll_touch_range
    payroll_touch_range(record.get("tenant_id"), record.get("start_date"), record.get("end_date"))
    
    # Credit hours back to personnel's leave balance (only the three benefit banks; maternity credits its pay_source)
    leave_type = record.get("pay_source") if record.get("leave_type") in ("maternity", "military") else record.get("leave_type")
    hours_used = record.get("hours", 24)  # Default to 24 if not specified
    personnel_id = record.get("personnel_id")
    
    if (leave_type in ("vacation", "holiday", "sick") or str(leave_type).startswith("custom_")) and personnel_id:
        balance_field = f"{leave_type}_current_balance"
        
        # Get current balance with tenant isolation
        personnel_query = {"id": personnel_id}
        tenant_id = record.get("tenant_id")
        if tenant_id:
            personnel_query["tenant_id"] = tenant_id
        personnel = await db.personnel.find_one(personnel_query)
        if personnel:
            current_balance = personnel.get(balance_field, 0)
            credit = record.get("deducted_hours") if record.get("deducted_hours") is not None else hours_used
            new_balance = current_balance + credit
            
            # Respect rollover caps when crediting back
            # Get tenant settings for caps
            tenant_id = record.get("tenant_id")
            if tenant_id:
                tenant = await db.tenants.find_one({"id": tenant_id})
                if tenant:
                    pto_settings = tenant.get("settings", {}).get("pto_settings", {})
                    personnel_type = personnel.get("personnel_type", "operations")
                    is_operations = personnel_type in ["shift", "operations"]
                    
                    if leave_type == "vacation":
                        cap = pto_settings.get(
                            "vacation_rollover_cap_operations" if is_operations else "vacation_rollover_cap_admin",
                            240 if is_operations else 120
                        )
                        new_balance = min(new_balance, cap)
                    elif leave_type == "sick":
                        cap = pto_settings.get("sick_rollover_cap", 1080)
                        new_balance = min(new_balance, cap)
                    # Holiday has no cap
            
            await db.personnel.update_one(
                personnel_query,
                {"$set": {balance_field: round(new_balance, 2)}}
            )
    
    # Now delete the record
    result = await db.leave_records.delete_one(query)
    if result.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Leave record not found")
    await check_leave_dates(record.get("tenant_id"), record, "leave removed")
    
    return {"message": "Leave record deleted", "hours_credited": hours_used}


@router.get("/leave-balances")
async def get_leave_balances(
    personnel_id: Optional[str] = None,
    current_user: dict = Depends(get_current_user)
):
    """
    Get leave balances for personnel showing annual allocation vs used days.
    For 24-hour shifts, each leave record day counts as 1 shift day used.
    Uses tenant's configured leave year (fiscal year) settings.
    """
    from datetime import datetime
    from dateutil.relativedelta import relativedelta
    
    today = datetime.now()
    
    # Get tenant settings for leave year configuration
    tenant_id = current_user.get("tenant_id")
    leave_year_start_month = 1  # Default to January
    leave_year_start_day = 1    # Default to 1st
    
    if tenant_id:
        tenant = await db.tenants.find_one({"id": tenant_id}, {"_id": 0})
        if tenant and tenant.get("settings"):
            leave_year_start_month = tenant["settings"].get("leave_year_start_month", 1)
            leave_year_start_day = tenant["settings"].get("leave_year_start_day", 1)
    
    # Calculate the current leave year period based on fiscal year settings
    # If today is before the fiscal year start in current calendar year, 
    # then we're in the previous fiscal year
    fiscal_year_start_this_year = datetime(today.year, leave_year_start_month, leave_year_start_day)
    
    if today >= fiscal_year_start_this_year:
        # Current fiscal year started this calendar year
        year_start_date = fiscal_year_start_this_year
        year_end_date = year_start_date + relativedelta(years=1) - relativedelta(days=1)
        fiscal_year_label = today.year if leave_year_start_month == 1 else f"{today.year}-{today.year + 1}"
    else:
        # Current fiscal year started last calendar year
        year_start_date = datetime(today.year - 1, leave_year_start_month, leave_year_start_day)
        year_end_date = fiscal_year_start_this_year - relativedelta(days=1)
        fiscal_year_label = today.year - 1 if leave_year_start_month == 1 else f"{today.year - 1}-{today.year}"
    
    year_start = year_start_date.strftime("%Y-%m-%d")
    year_end = year_end_date.strftime("%Y-%m-%d")
    
    # Get personnel
    personnel_query = {}
    personnel_query = add_tenant_to_query(personnel_query, current_user)
    if personnel_id:
        personnel_query["id"] = personnel_id
    
    personnel_list = await db.personnel.find(personnel_query, {"_id": 0}).to_list(None)
    
    # Get all approved leave records for the current leave year
    leave_query = {
        "status": "approved",
        "$or": [
            {"start_date": {"$lte": year_end}, "end_date": {"$gte": year_start}}
        ]
    }
    leave_query = add_tenant_to_query(leave_query, current_user)
    
    leave_records = await db.leave_records.find(leave_query, {"_id": 0}).to_list(5000)
    
    # Calculate used days per person
    # For 24-hour shifts, we count the number of shift START dates (end_date - 1 day for each shift)
    balances = []
    
    for person in personnel_list:
        person_leaves = [l for l in leave_records if l.get("personnel_id") == person.get("id")]
        
        vacation_used = 0
        sick_used = 0
        holiday_used = 0
        
        for leave in person_leaves:
            start = datetime.strptime(leave["start_date"], "%Y-%m-%d")
            end = datetime.strptime(leave["end_date"], "%Y-%m-%d")
            # For 24-hour shifts: number of shift days = (end - start).days
            # Because end_date is when shift ends, not a separate day
            shift_days = (end - start).days
            if shift_days < 1:
                shift_days = 1  # Minimum 1 day
            
            leave_type = leave.get("leave_type", "")
            if leave_type == "vacation":
                vacation_used += shift_days
            elif leave_type == "sick":
                sick_used += shift_days
            elif leave_type == "holiday":
                holiday_used += shift_days
        
        # Get allocations with defaults
        annual_vacation = person.get("annual_vacation_days", 15)
        annual_sick = person.get("annual_sick_days", 12)
        annual_holiday = person.get("annual_holiday_days", 11)
        
        balances.append({
            "personnel_id": person.get("id"),
            "payroll_number": person.get("payroll_number"),
            "name": person.get("name"),
            "rank": person.get("rank"),
            "shift": person.get("shift"),
            "station_id": person.get("station_id"),
            "vacation": {
                "annual": annual_vacation,
                "used": vacation_used,
                "remaining": annual_vacation - vacation_used
            },
            "sick": {
                "annual": annual_sick,
                "used": sick_used,
                "remaining": annual_sick - sick_used
            },
            "holiday": {
                "annual": annual_holiday,
                "used": holiday_used,
                "remaining": annual_holiday - holiday_used
            },
            "year": fiscal_year_label,
            "year_start": year_start,
            "year_end": year_end
        })
    
    return balances



@router.get("/leave-balances-by-type/{leave_type}")
async def get_leave_balances_by_type(
    leave_type: str,
    current_user: dict = Depends(get_current_user)
):
    """
    Get current leave balances for all personnel filtered by leave type (vacation, sick, holiday).
    Returns real-time balances from personnel records.
    """
    if leave_type not in ["vacation", "sick", "holiday"]:
        raise HTTPException(status_code=400, detail="Invalid leave type. Must be vacation, sick, or holiday.")
    
    query = {"is_active": True}
    query = add_tenant_to_query(query, current_user)
    
    personnel_list = await db.personnel.find(query, {"_id": 0}).to_list(None)
    
    # Get tenant settings for caps
    tenant_id = current_user.get("tenant_id")
    pto_settings = {}
    if tenant_id:
        tenant = await db.tenants.find_one({"id": tenant_id})
        if tenant:
            pto_settings = tenant.get("settings", {}).get("pto_settings", {})
    
    balance_field = f"{leave_type}_current_balance"
    
    balances = []
    for person in personnel_list:
        personnel_type = person.get("personnel_type", "operations")
        is_operations = personnel_type in ["shift", "operations"]
        
        current_balance = person.get(balance_field, 0)
        
        # Get caps and rates based on leave type
        if leave_type == "vacation":
            cap = pto_settings.get(
                "vacation_rollover_cap_operations" if is_operations else "vacation_rollover_cap_admin",
                240 if is_operations else 120
            )
            allow_negative = pto_settings.get("vacation_allow_negative", True)
        elif leave_type == "sick":
            cap = pto_settings.get("sick_rollover_cap", 1080)
            allow_negative = False  # Per P-021
        else:  # holiday
            cap = None  # No cap for holiday
            allow_negative = pto_settings.get("holiday_allow_negative", True)
        
        # Determine status
        if current_balance < 0:
            status = "negative"
        elif cap and current_balance >= cap:
            status = "at_cap"
        elif cap and current_balance >= cap * 0.9:
            status = "near_cap"
        elif current_balance <= 8:  # Less than one shift
            status = "low"
        else:
            status = "normal"
        
        balances.append({
            "personnel_id": person.get("id"),
            "payroll_number": person.get("payroll_number"),
            "name": person.get("name"),
            "rank": person.get("rank"),
            "shift": person.get("shift"),
            "station_id": person.get("station_id"),
            "personnel_type": "operations" if is_operations else "administrative",
            "current_balance": current_balance,
            "cap": cap,
            "allow_negative": allow_negative,
            "status": status
        })
    
    # Sort by name
    balances.sort(key=lambda x: x["name"])
    
    return {
        "leave_type": leave_type,
        "balances": balances,
        "summary": {
            "total_personnel": len(balances),
            "negative_count": len([b for b in balances if b["status"] == "negative"]),
            "low_count": len([b for b in balances if b["status"] == "low"]),
            "at_cap_count": len([b for b in balances if b["status"] == "at_cap"]),
            "total_hours": sum(b["current_balance"] for b in balances)
        }
    }

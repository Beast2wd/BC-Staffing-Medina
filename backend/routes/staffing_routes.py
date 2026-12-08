"""
Staffing and Apparatus Assignment routes - Multi-tenant enabled
"""
from fastapi import APIRouter, HTTPException, Depends, BackgroundTasks
from typing import List, Optional
import re
from datetime import datetime, timezone
import uuid

from database import db
from models import (
    UserRole, StaffingRecord, StaffingRecordCreate, StaffingRecordUpdate,
    ApparatusAssignment, ApparatusAssignmentCreate, ApparatusAssignmentUpdate,
    RemarkEntry
)
from auth import get_current_user, require_role, get_shift_for_date
from shift_schedule import get_tour_info, next_tour_day, cached_settings
from features import feature_gate, feature_on, require_feature
from websocket_manager import manager
from routes.user_notifications_routes import create_notification_for_personnel
from tenant_utils import get_tenant_id, add_tenant_to_query, add_tenant_to_doc
from services.seat_reconcile import reconcile_open_seats
from services.seat_rules import assert_crew_ok

OFFICERS = [UserRole.ADMIN, UserRole.BATTALION_CHIEF, UserRole.CAPTAIN, UserRole.LIEUTENANT]


async def assert_station_access(user: dict, station_id: str):
    """Lt / Capt may only change riding assignments at their own station; BC and Admin anywhere."""
    if user.get("_is_super_admin") or user.get("role") in (UserRole.ADMIN, UserRole.BATTALION_CHIEF):
        return
    mine = {user.get("station_id")} if user.get("station_id") else set()
    if user.get("payroll_number"):
        me = await db.personnel.find_one(add_tenant_to_query({"payroll_number": user["payroll_number"]}, user), {"_id": 0, "station_id": 1})
        if me and me.get("station_id"):
            mine.add(me["station_id"])
    if station_id not in mine:
        raise HTTPException(status_code=403, detail="Company officers can only change riding assignments at their own station")

router = APIRouter(tags=["Staffing"])


# ===================== STAFFING ROUTES =====================

@router.get("/staffing", response_model=List[StaffingRecord])
async def get_staffing_records(
    date: Optional[str] = None,
    battalion_id: Optional[str] = None,
    station_id: Optional[str] = None,
    shift: Optional[str] = None,
    current_user: dict = Depends(get_current_user)
):
    query = {}
    query = add_tenant_to_query(query, current_user)
    
    if date:
        query["date"] = date
    if battalion_id:
        query["battalion_id"] = battalion_id
    if station_id:
        query["station_id"] = station_id
    if shift:
        query["shift"] = shift
    
    records = await db.staffing_records.find(query, {"_id": 0}).to_list(None)
    return records


@router.get("/staffing/department-board")
async def get_department_board(date: str, current_user: dict = Depends(get_current_user)):
    """Deputy Chief all-battalions board: projected vs minimum for every station on one shift/day."""
    from services.min_staffing_service import department_board
    return await department_board(get_tenant_id(current_user), date)


@router.get("/staffing/tour-projections")
async def get_tour_projections(start_date: str, days: int = 30, current_user: dict = Depends(get_current_user)):
    """Deputy Chief: projected manpower vs minimum for each upcoming tour, by battalion."""
    from services.min_staffing_service import tour_projections
    return await tour_projections(get_tenant_id(current_user), start_date, min(max(days, 2), 90))


@router.get("/staffing/{record_id}", response_model=StaffingRecord)
async def get_staffing_record(record_id: str, current_user: dict = Depends(get_current_user)):
    query = {"id": record_id}
    query = add_tenant_to_query(query, current_user)
    
    record = await db.staffing_records.find_one(query, {"_id": 0})
    if not record:
        raise HTTPException(status_code=404, detail="Staffing record not found")
    return record


@router.post("/staffing", response_model=StaffingRecord)
async def create_staffing_record(
    data: StaffingRecordCreate,
    background_tasks: BackgroundTasks,
    current_user: dict = Depends(require_role([UserRole.ADMIN, UserRole.BATTALION_CHIEF, UserRole.CAPTAIN, UserRole.LIEUTENANT]))
):
    record_id = str(uuid.uuid4())
    now = datetime.now(timezone.utc).isoformat()
    record_doc = {
        "id": record_id,
        **data.model_dump(),
        "created_at": now,
        "updated_at": now
    }
    record_doc = add_tenant_to_doc(record_doc, current_user)
    
    await db.staffing_records.insert_one(record_doc)
    
    # Broadcast WebSocket update (tenant-scoped)
    tenant_id = get_tenant_id(current_user)
    background_tasks.add_task(
        manager.broadcast_staffing_update,
        "created",
        {"id": record_id, "station_id": data.station_id, "modified_by": current_user.get("name")},
        data.date,
        data.station_id,
        tenant_id,
        current_user.get("name")
    )
    
    return StaffingRecord(**record_doc)


@router.put("/staffing/{record_id}", response_model=StaffingRecord)
async def update_staffing_record(
    record_id: str,
    data: StaffingRecordUpdate,
    background_tasks: BackgroundTasks,
    current_user: dict = Depends(require_role([UserRole.ADMIN, UserRole.BATTALION_CHIEF, UserRole.CAPTAIN, UserRole.LIEUTENANT]))
):
    query = {"id": record_id}
    query = add_tenant_to_query(query, current_user)
    
    # Get existing record for audit log
    existing = await db.staffing_records.find_one(query, {"_id": 0})
    if not existing:
        raise HTTPException(status_code=404, detail="Staffing record not found")
    
    update_data = {k: v for k, v in data.model_dump().items() if v is not None}
    update_data["updated_at"] = datetime.now(timezone.utc).isoformat()
    update_data["last_modified_by"] = current_user["payroll_number"]
    
    # Create audit log entry
    change_entry = {
        "timestamp": datetime.now(timezone.utc).isoformat(),
        "modified_by": current_user["payroll_number"],
        "modified_by_name": current_user.get("name", "Unknown"),
        "changes": {}
    }
    
    # Track what changed
    for key, new_value in update_data.items():
        if key not in ["updated_at", "last_modified_by"] and existing.get(key) != new_value:
            change_entry["changes"][key] = {
                "old": existing.get(key),
                "new": new_value
            }
    
    # Only add to history if there were actual changes
    if change_entry["changes"]:
        existing_history = existing.get("change_history", [])
        # Keep last 50 changes
        if len(existing_history) >= 50:
            existing_history = existing_history[-49:]
        existing_history.append(change_entry)
        update_data["change_history"] = existing_history
    
    result = await db.staffing_records.find_one_and_update(
        query,
        {"$set": update_data},
        return_document=True
    )
    if not result:
        raise HTTPException(status_code=404, detail="Staffing record not found")
    del result["_id"]
    
    # Broadcast WebSocket update (tenant-scoped)
    tenant_id = get_tenant_id(current_user)
    background_tasks.add_task(
        manager.broadcast_staffing_update,
        "updated",
        {"id": record_id, "station_id": existing.get("station_id"), "modified_by": current_user.get("name")},
        existing.get("date"),
        existing.get("station_id"),
        tenant_id,
        current_user.get("name")
    )
    
    return StaffingRecord(**result)


# ===================== APPARATUS ASSIGNMENT ROUTES =====================

@router.get("/apparatus-assignments", response_model=List[ApparatusAssignment])
async def get_apparatus_assignments(
    date: Optional[str] = None,
    battalion_id: Optional[str] = None,
    station_id: Optional[str] = None,
    current_user: dict = Depends(get_current_user)
):
    query = {}
    query = add_tenant_to_query(query, current_user)
    
    if date:
        query["date"] = date
    if battalion_id:
        query["battalion_id"] = battalion_id
    if station_id:
        query["station_id"] = station_id
    
    assignments = await db.apparatus_assignments.find(query, {"_id": 0}).to_list(500)
    if date:
        assignments = await reconcile_open_seats(date, add_tenant_to_query({}, current_user), assignments)
    
    tenant_id = get_tenant_id(current_user)
    
    # Enrich assignments with personnel/volunteer/part-time names for display
    for assignment in assignments:
        personnel_names = {}
        for pid in assignment.get("personnel_ids", []):
            # Check if it's a part-time employee (prefixed with pt-)
            if pid.startswith("pt-"):
                pt_availability_id = pid[3:]  # Remove 'pt-' prefix
                pt_query = {"id": pt_availability_id}
                if tenant_id:
                    pt_query["tenant_id"] = tenant_id
                pt_record = await db.part_time_availability.find_one(pt_query, {"_id": 0})
                if pt_record:
                    emp_query = {"id": pt_record.get("employee_id")}
                    if tenant_id:
                        emp_query["tenant_id"] = tenant_id
                    pt_employee = await db.part_time_employees.find_one(emp_query, {"_id": 0})
                    if pt_employee:
                        personnel_names[pid] = f"PT {pt_employee.get('name', '')}"
                    else:
                        personnel_names[pid] = f"PT {pt_record.get('employee_name', '')}"
                else:
                    personnel_names[pid] = pid
            else:
                # Check personnel first
                person_query = {"id": pid}
                if tenant_id:
                    person_query["tenant_id"] = tenant_id
                person = await db.personnel.find_one(person_query, {"_id": 0, "name": 1, "rank": 1})
                if person:
                    personnel_names[pid] = f"{person.get('rank', '')} {person.get('name', '')}"
                else:
                    # Check volunteers
                    vol_query = {"id": pid}
                    if tenant_id:
                        vol_query["tenant_id"] = tenant_id
                    volunteer = await db.volunteers.find_one(vol_query, {"_id": 0, "name": 1})
                    if volunteer:
                        personnel_names[pid] = f"Vol. {volunteer.get('name', '')}"
                    else:
                        personnel_names[pid] = pid  # Fallback to ID
        assignment["personnel_names"] = personnel_names
    
    return assignments


def tour_day(date_str: str, tenant_id: Optional[str] = None) -> int:
    """1-based day within the shift's tour under the tenant's rotation"""
    return get_tour_info(date_str, tenant_id)["day"]


def next_day(date_str: str) -> str:
    from datetime import timedelta
    return (datetime.strptime(date_str, "%Y-%m-%d") + timedelta(days=1)).strftime("%Y-%m-%d")


async def carryable_personnel(doc: dict, day2: str, tenant_id: Optional[str]) -> List[str]:
    """Regular crew of that station/shift, plus anyone with assigned overtime there on Day 2. Skips part-time/volunteer (date-specific)."""
    scope = {"tenant_id": tenant_id} if tenant_id else {}
    keep = []
    for pid in doc.get("personnel_ids", []):
        if pid.startswith("pt-"):
            continue
        person = await db.personnel.find_one({**scope, "id": pid}, {"_id": 0, "station_id": 1, "shift": 1})
        if not person:
            continue
        regular = person.get("station_id") == doc["station_id"] and person.get("shift") == doc["shift"]
        ot_day2 = await db.overtime_records.find_one({**scope, "personnel_id": pid, "date": day2, "station_id": doc["station_id"], "status": "assigned"}, {"_id": 0, "id": 1})
        if regular or ot_day2:
            keep.append(pid)
    return keep


async def carry_over_to_day2(doc: dict, current_user: dict):
    """Mirror an apparatus assignment onto the next day of the same tour (or, with the 24-hr option on, the shift's next duty day) unless that day was edited independently."""
    tenant_id = get_tenant_id(current_user)
    day2 = next_tour_day(cached_settings(tenant_id), doc["date"])
    if not day2 or get_shift_for_date(day2, tenant_id) != doc.get("shift"):
        return
    scope = {"tenant_id": tenant_id} if tenant_id else {}
    existing = await db.apparatus_assignments.find_one(
        {**scope, "date": day2, "station_id": doc["station_id"], "apparatus_name": doc["apparatus_name"]}, {"_id": 0}
    )
    if existing and existing.get("carried_from") != doc["id"]:
        return  # Day 2 exists on its own terms; leave it alone
    
    ids = await carryable_personnel(doc, day2, tenant_id)
    positions = {pid: pos for pid, pos in (doc.get("position_assignments") or {}).items() if pid in ids}
    if existing:
        await db.apparatus_assignments.update_one({**scope, "id": existing["id"]}, {"$set": {"personnel_ids": ids, "position_assignments": positions}})
        target_id = existing["id"]
        action = "updated"
    else:
        target_id = str(uuid.uuid4())
        await db.apparatus_assignments.insert_one({
            **scope, "id": target_id, "date": day2, "station_id": doc["station_id"], "apparatus_name": doc["apparatus_name"],
            "battalion_id": doc["battalion_id"], "shift": doc["shift"], "personnel_ids": ids,
            "position_assignments": positions, "carried_from": doc["id"]
        })
        action = "created"
    await manager.broadcast_apparatus_update(
        action, {"id": target_id, "apparatus_name": doc["apparatus_name"], "station_id": doc["station_id"], "modified_by": "carry-over"},
        day2, doc["station_id"], tenant_id, current_user.get("name")
    )


@router.post("/apparatus-assignments", response_model=ApparatusAssignment)
async def create_apparatus_assignment(
    data: ApparatusAssignmentCreate,
    background_tasks: BackgroundTasks,
    current_user: dict = Depends(require_role(OFFICERS))
):
    await require_feature(current_user, "apparatus_assignments")
    await assert_station_access(current_user, data.station_id)
    await assert_crew_ok(get_tenant_id(current_user), data.personnel_ids, data.apparatus_name)
    assignment_id = str(uuid.uuid4())
    assignment_doc = {"id": assignment_id, **data.model_dump()}
    assignment_doc = add_tenant_to_doc(assignment_doc, current_user)
    
    await db.apparatus_assignments.insert_one(assignment_doc)
    background_tasks.add_task(carry_over_to_day2, assignment_doc, current_user)
    from services.duty_times import apparatus_change
    background_tasks.add_task(apparatus_change, get_tenant_id(current_user), data.date, data.station_id, data.personnel_ids, [], data.apparatus_name, current_user.get("name", ""))
    
    # Broadcast WebSocket update (tenant-scoped)
    tenant_id = get_tenant_id(current_user)
    background_tasks.add_task(
        manager.broadcast_apparatus_update,
        "created",
        {"id": assignment_id, "apparatus_name": data.apparatus_name, "station_id": data.station_id, "modified_by": current_user.get("name")},
        data.date,
        data.station_id,
        tenant_id,
        current_user.get("name")
    )
    
    return ApparatusAssignment(**assignment_doc)


@router.put("/apparatus-assignments/{assignment_id}", response_model=ApparatusAssignment)
async def update_apparatus_assignment(
    assignment_id: str,
    data: ApparatusAssignmentUpdate,
    background_tasks: BackgroundTasks,
    notify: bool = True,
    current_user: dict = Depends(require_role(OFFICERS))
):
    query = {"id": assignment_id}
    query = add_tenant_to_query(query, current_user)
    
    # Only update provided fields
    update_data = {k: v for k, v in data.model_dump().items() if v is not None}
    
    if not update_data:
        raise HTTPException(status_code=400, detail="No update data provided")
    
    # Get existing for broadcast context
    existing = await db.apparatus_assignments.find_one(query, {"_id": 0})
    if not existing:
        raise HTTPException(status_code=404, detail="Assignment not found")
    await assert_station_access(current_user, existing["station_id"])
    await assert_crew_ok(get_tenant_id(current_user), update_data.get("personnel_ids", existing.get("personnel_ids")), update_data.get("apparatus_name", existing.get("apparatus_name")))
    if existing.get("carried_from"):
        update_data["carried_from"] = None  # Day 2 edited directly: detach from Day 1
    if "personnel_ids" in update_data and existing.get("open_seats"):
        update_data["open_seats"] = [s for s in existing["open_seats"] if s["personnel_id"] not in update_data["personnel_ids"]]
    
    result = await db.apparatus_assignments.find_one_and_update(
        query,
        {"$set": update_data},
        return_document=True
    )
    if not result:
        raise HTTPException(status_code=404, detail="Assignment not found")
    del result["_id"]
    background_tasks.add_task(carry_over_to_day2, result, current_user)
    
    # Broadcast WebSocket update (tenant-scoped)
    if existing:
        tenant_id = get_tenant_id(current_user)
        background_tasks.add_task(
            manager.broadcast_apparatus_update,
            "updated",
            {"id": assignment_id, "apparatus_name": existing.get("apparatus_name"), "station_id": existing.get("station_id"), "modified_by": current_user.get("name")},
            existing.get("date"),
            existing.get("station_id"),
            tenant_id,
            current_user.get("name")
        )
    
    # Create notifications for personnel assigned to this apparatus
    if "personnel_ids" in update_data:
        apparatus_name = existing.get("apparatus_name") if existing else result.get("apparatus_name")
        station_id = existing.get("station_id") if existing else result.get("station_id")
        assignment_date = existing.get("date") if existing else result.get("date")
        
        tenant_id = get_tenant_id(current_user)
        # Get station name for notification
        station_query = {"id": station_id}
        if tenant_id:
            station_query["tenant_id"] = tenant_id
        station = await db.stations.find_one(station_query, {"_id": 0})
        station_name = f"Station {station.get('station_number')}" if station else "Station"
        
        from routes.user_notifications_routes import email_toggles
        from services.mailer import us_dates as us_date
        send_email = notify and (await email_toggles(tenant_id))["riding_assignment"]
        removed = [pid for pid in (existing.get("personnel_ids") or []) if pid not in update_data["personnel_ids"] and not pid.startswith("pt-")]
        from services.duty_times import apparatus_change
        added = [pid for pid in update_data["personnel_ids"] if pid not in (existing.get("personnel_ids") or [])]
        background_tasks.add_task(apparatus_change, tenant_id, existing.get("date"), existing.get("station_id"), added, removed, existing.get("apparatus_name", ""), current_user.get("name", ""))
        removed_names = []
        if removed:
            removed_names = [p["name"] for p in await db.personnel.find({"id": {"$in": removed}}, {"_id": 0, "name": 1}).to_list(50)]
        when = us_date(assignment_date)
        meta = {"apparatus": apparatus_name, "station": station_name, "date": assignment_date, "modified_by": current_user.get("name")}
        by = current_user.get("name") or "an officer"
        # Removed members (incl. volunteers) are told they are off the crew
        for personnel_id in removed:
            background_tasks.add_task(
                create_notification_for_personnel, personnel_id, "Removed from Riding Assignment",
                f"You have been removed from {apparatus_name} at {station_name} on {when} by {by}.",
                "assignment", "/on-duty", "View On Duty", meta, tenant_id, email=send_email)
        # Remaining crew (email only when the department allows it and the editor chose Send)
        crew_msg = f"You have been assigned to {apparatus_name} at {station_name} on {when}"
        if removed_names:
            crew_msg += f". Crew change: {', '.join(removed_names)} {'was' if len(removed_names) == 1 else 'were'} removed by {by}."
        for personnel_id in update_data["personnel_ids"]:
            # Skip part-time prefixed IDs
            if personnel_id.startswith("pt-"):
                continue
            background_tasks.add_task(
                create_notification_for_personnel, personnel_id,
                "Crew Change" if removed_names else "Riding Assignment Updated", crew_msg,
                "assignment", "/on-duty", "View On Duty", meta, tenant_id, email=send_email)
    
    return ApparatusAssignment(**result)


@router.delete("/apparatus-assignments/{assignment_id}")
async def delete_apparatus_assignment(
    assignment_id: str,
    background_tasks: BackgroundTasks,
    current_user: dict = Depends(require_role(OFFICERS))
):
    query = {"id": assignment_id}
    query = add_tenant_to_query(query, current_user)
    
    # Get existing for broadcast context
    existing = await db.apparatus_assignments.find_one(query, {"_id": 0})
    if not existing:
        raise HTTPException(status_code=404, detail="Assignment not found")
    await assert_station_access(current_user, existing["station_id"])
    
    result = await db.apparatus_assignments.delete_one(query)
    if result.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Assignment not found")
    from services.duty_times import apparatus_change
    await apparatus_change(existing.get("tenant_id"), existing.get("date"), existing.get("station_id"), [], existing.get("personnel_ids") or [], existing.get("apparatus_name", ""), current_user.get("name", ""))
    
    # Remove the untouched Day-2 mirror as well
    mirror_query = add_tenant_to_query({"carried_from": assignment_id}, current_user)
    mirror = await db.apparatus_assignments.find_one(mirror_query, {"_id": 0})
    if mirror:
        await db.apparatus_assignments.delete_one(mirror_query)
        background_tasks.add_task(
            manager.broadcast_apparatus_update, "deleted",
            {"id": mirror["id"], "apparatus_name": mirror.get("apparatus_name"), "station_id": mirror.get("station_id"), "modified_by": "carry-over"},
            mirror.get("date"), mirror.get("station_id"), get_tenant_id(current_user), current_user.get("name")
        )
    
    # Broadcast WebSocket update (tenant-scoped)
    if existing:
        tenant_id = get_tenant_id(current_user)
        background_tasks.add_task(
            manager.broadcast_apparatus_update,
            "deleted",
            {"id": assignment_id, "apparatus_name": existing.get("apparatus_name"), "station_id": existing.get("station_id"), "modified_by": current_user.get("name")},
            existing.get("date"),
            existing.get("station_id"),
            tenant_id,
            current_user.get("name")
        )
    
    return {"message": "Assignment deleted"}


@router.delete("/apparatus-assignments/{assignment_id}/open-seats/{personnel_id}")
async def clear_open_seat(
    assignment_id: str,
    personnel_id: str,
    background_tasks: BackgroundTasks,
    current_user: dict = Depends(require_role(OFFICERS))
):
    """Officer accepts running the rig short: drop the 'needs fill' flag for that seat."""
    query = add_tenant_to_query({"id": assignment_id}, current_user)
    existing = await db.apparatus_assignments.find_one(query, {"_id": 0})
    if not existing:
        raise HTTPException(status_code=404, detail="Assignment not found")
    await assert_station_access(current_user, existing["station_id"])
    seats = [s for s in (existing.get("open_seats") or []) if s["personnel_id"] != personnel_id]
    if len(seats) == len(existing.get("open_seats") or []):
        raise HTTPException(status_code=404, detail="Open seat not found")
    await db.apparatus_assignments.update_one(query, {"$set": {"open_seats": seats}})
    background_tasks.add_task(
        manager.broadcast_apparatus_update, "updated",
        {"id": assignment_id, "apparatus_name": existing.get("apparatus_name"), "station_id": existing.get("station_id"), "modified_by": current_user.get("name")},
        existing.get("date"), existing.get("station_id"), get_tenant_id(current_user), current_user.get("name")
    )
    return {"ok": True, "open_seats": seats}


# ===================== REMARKS ROUTES =====================

@router.get("/remarks", response_model=List[RemarkEntry])
async def get_remarks(
    date: Optional[str] = None,
    battalion_id: Optional[str] = None,
    current_user: dict = Depends(get_current_user)
):
    query = {}
    query = add_tenant_to_query(query, current_user)
    
    if date:
        query["date"] = date
    if battalion_id:
        query["battalion_id"] = battalion_id
    
    remarks = await db.remarks.find(query, {"_id": 0}).to_list(500)
    return remarks


@router.post("/remarks", response_model=RemarkEntry)
async def create_remark(
    data: RemarkEntry,
    current_user: dict = Depends(require_role([UserRole.ADMIN, UserRole.BATTALION_CHIEF, UserRole.CAPTAIN, UserRole.LIEUTENANT]))
):
    remark_doc = data.model_dump()
    remark_doc = add_tenant_to_doc(remark_doc, current_user)
    remark_doc["created_by"] = current_user.get("name") or remark_doc.get("created_by")

    # One remark doc per date/battalion/tab: replace the previous version so edits persist
    if remark_doc["content"].startswith("["):
        tag = remark_doc["content"].split("]")[0] + "]"
        query = add_tenant_to_query({"date": remark_doc["date"], "battalion_id": remark_doc["battalion_id"],
                                     "content": {"$regex": "^" + re.escape(tag)}}, current_user)
        await db.remarks.delete_many(query)

    await db.remarks.insert_one(remark_doc)
    return RemarkEntry(**remark_doc)


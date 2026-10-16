"""Tactical Worksheet — ICS command board (Phase 1: incidents, units, groups, timer, timeline)."""
from fastapi import Response, APIRouter, HTTPException, Depends
from fastapi.responses import FileResponse
from pathlib import Path
import os
import re
from pydantic import BaseModel
from typing import Optional, List
from datetime import datetime, timezone
import uuid

from database import db
from auth import require_role, get_current_user, get_shift_for_date, hash_password, verify_password
from models import UserRole
from tenant_utils import add_tenant_to_query, get_tenant_id
from websocket_manager import manager
from services import erg_service
from services.hazmat_worksheet import build_hazmat_worksheet

router = APIRouter(prefix="/tactical", tags=["tactical"])

OFFICERS = [UserRole.ADMIN, UserRole.BATTALION_CHIEF, UserRole.CAPTAIN, UserRole.LIEUTENANT]
SETTINGS_EDITORS = [UserRole.ADMIN, UserRole.BATTALION_CHIEF]

TEMPLATES = {  # order = order shown under "Board layout"
    "minimal": ["Staging", "Fire Attack", "Search", "RIT", "Rehab"],
    "standard": ["Staging", "Fire Attack", "Search & Rescue", "Ventilation", "Water Supply", "RIT", "Rehab", "Medical", "Division A", "Division B", "Division C", "Division D"],
    "brush": ["Staging", "Left Flank", "Right Flank", "Head", "Structure Protection", "Water Supply / Tenders", "Lookout", "Rehab", "Medical"],
    "hazmat": ["Staging", "Hazmat Group / Entry", "Backup Team", "Decon", "Research & Monitoring", "Site Access / Isolation", "Medical / Rehab", "Protective Actions (Evac / Shelter)", "Fire Protection / Water Supply"],
}
BRUSH_TYPES = ("brush", "grass", "wildland", "vegetation")
HAZMAT_TYPES = ("hazmat", "hazardous", "chemical", "spill", "leak", "release")


def is_brush(inc: dict) -> bool:
    return any(w in (inc.get("incident_type") or "").lower() for w in BRUSH_TYPES)


def is_hazmat(inc: dict) -> bool:
    return any(w in (inc.get("incident_type") or "").lower() for w in HAZMAT_TYPES)


def new_hazmat_state() -> dict:
    return {"material": {}, "zones": {}, "ppe": {}, "tactics": {"checks": {}, "decon_plan": ""}, "comms": {"notifications": {}}, "entries": [], "weather_log": []}
DEFAULT_SETTINGS = {"par_interval_min": 30, "default_template": "standard", "custom_groups": []}
STRATEGIES = {"offensive", "defensive", "transitional"}


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def who(u: dict) -> str:
    return u.get("name") or u.get("payroll_number") or "officer"


def entry(kind: str, text: str, by: str) -> dict:
    return {"id": str(uuid.uuid4()), "at": now_iso(), "type": kind, "text": text, "by": by}


def clean(doc: dict) -> dict:
    doc.pop("_id", None)
    return doc


ON_SCENE = ("staging", "assigned", "command")
CHIEF_WORDS = ("chief", "battalion", "deputy", "command", "bc")


def ulabel(u: dict) -> str:
    return f"{u.get('agency') + ' ' if u.get('agency') else ''}{u['name']}"


def is_chief_unit(u: dict) -> bool:
    words = set(u["name"].lower().replace("-", " ").split())
    if any(w in words for w in CHIEF_WORDS) or any(w.startswith("bc") and w[2:].isdigit() for w in words):
        return True
    return any("chief" in str(c.get("rank") or "").lower() for c in u.get("crew", []))


def clear_officer(inc: dict, unit_id: str) -> Optional[str]:
    """Unit leaves a division → it is no longer that division's officer. Returns the group name if cleared."""
    for g in inc.get("groups", []):
        if g.get("supervisor_unit_id") == unit_id:
            g["supervisor_unit_id"], g["supervisor"] = None, None
            return g["name"]
    return None


async def get_settings(tenant_id: Optional[str]) -> dict:
    s = await db.tactical_settings.find_one({"tenant_id": tenant_id}, {"_id": 0}) or {}
    return {**DEFAULT_SETTINGS, **s}


async def load_incident(incident_id: str, user: dict) -> dict:
    doc = await db.tactical_incidents.find_one(add_tenant_to_query({"id": incident_id}, user))
    if not doc:
        raise HTTPException(status_code=404, detail="Incident not found")
    return clean(doc)


async def save(inc: dict, user: dict, log: Optional[dict] = None, allow_locked: bool = False) -> dict:
    if inc.get("locked") and not allow_locked:
        raise HTTPException(status_code=423, detail="Worksheet is locked — unlock it with the IC password first")
    if log:
        inc.setdefault("timeline", []).append(log)
    inc["updated_at"] = now_iso()
    await db.tactical_incidents.update_one(add_tenant_to_query({"id": inc["id"]}, user), {"$set": {k: v for k, v in inc.items() if k != "_id"}})
    try:  # live sync to every officer's device in this tenant
        await manager.broadcast({"type": "tactical_update", "incident_id": inc["id"], "status": inc.get("status"), "by": who(user), "event": (log or {}).get("type")}, tenant_id=get_tenant_id(user))
    except Exception as e:
        print(f"tactical broadcast failed: {e}")
    return public(inc)


def public(inc: dict) -> dict:
    """API copy — never ship the lock password hash."""
    if inc.get("lock"):
        return {**inc, "lock": {k: v for k, v in inc["lock"].items() if k != "hash"}}
    return inc


# ---------- settings ----------
class SettingsUpdate(BaseModel):
    par_interval_min: Optional[int] = None
    default_template: Optional[str] = None
    custom_groups: Optional[List[str]] = None


@router.get("/settings")
async def read_settings(user: dict = Depends(require_role(OFFICERS))):
    return {**await get_settings(get_tenant_id(user)), "templates": TEMPLATES}


@router.put("/settings")
async def write_settings(data: SettingsUpdate, user: dict = Depends(require_role(SETTINGS_EDITORS))):
    upd = {k: v for k, v in data.model_dump().items() if v is not None}
    if "par_interval_min" in upd and (upd["par_interval_min"] < 10 or upd["par_interval_min"] % 10 or upd["par_interval_min"] > 120):
        raise HTTPException(status_code=400, detail="PAR interval must be 10–120 minutes in steps of 10")
    if "default_template" in upd and upd["default_template"] not in TEMPLATES and upd["default_template"] != "custom":
        raise HTTPException(status_code=400, detail="Unknown template")
    tenant_id = get_tenant_id(user)
    await db.tactical_settings.update_one({"tenant_id": tenant_id}, {"$set": {**upd, "tenant_id": tenant_id, "updated_at": now_iso(), "updated_by": who(user)}}, upsert=True)
    return {**await get_settings(tenant_id), "templates": TEMPLATES}


# ---------- today's rigs & crews (same source as On Duty / Daily Worksheet / Day of Staffing) ----------
async def worksheet_units(date: str, user: dict) -> List[dict]:
    scope = add_tenant_to_query({}, user)
    stations = await db.stations.find(scope, {"_id": 0, "id": 1, "station_number": 1, "name": 1, "battalion_id": 1, "apparatus": 1}).to_list(1000)
    stations.sort(key=lambda s: str(s.get("station_number", "")).zfill(4))
    battalions = {b["id"]: b.get("name") for b in await db.battalions.find(scope, {"_id": 0, "id": 1, "name": 1}).to_list(200)}
    assigns = await db.apparatus_assignments.find({**scope, "date": date}, {"_id": 0}).to_list(2000)
    pids = {p for a in assigns for p in a.get("personnel_ids", []) if not p.startswith("pt-")}
    people = {p["id"]: p for p in await db.personnel.find({**scope, "id": {"$in": list(pids)}}, {"_id": 0, "id": 1, "name": 1, "rank": 1}).to_list(5000)}
    vols = {v["id"]: v for v in await db.volunteers.find({**scope, "id": {"$in": list(pids)}}, {"_id": 0, "id": 1, "name": 1}).to_list(2000)}
    by_rig = {(a["station_id"], a["apparatus_name"]): a for a in assigns}
    # Stations with no riding assignments today still get names: on-duty roster (minus leave/moved out, plus fill-ins/OT) on the primary rig.
    shift = get_shift_for_date(date)
    roster = await db.personnel.find({**scope, "is_active": {"$ne": False}, "shift": shift}, {"_id": 0, "id": 1, "name": 1, "rank": 1, "station_id": 1}).to_list(10000)
    active = {**scope, "start_date": {"$lte": date}, "end_date": {"$gte": date}}
    on_leave = {l["personnel_id"] for l in await db.leave_records.find({**active, "status": {"$ne": "denied"}}, {"_id": 0, "personnel_id": 1}).to_list(5000)}
    fill_ins = await db.fill_ins.find(active, {"_id": 0, "personnel_id": 1, "personnel_name": 1, "from_station_id": 1, "to_station_id": 1}).to_list(2000)
    moved_out = {f["personnel_id"] for f in fill_ins}
    ot = await db.overtime_records.find({**scope, "date": date, "status": "assigned"}, {"_id": 0, "personnel_id": 1, "station_id": 1}).to_list(2000)
    all_people = {p["id"]: p for p in await db.personnel.find(scope, {"_id": 0, "id": 1, "name": 1, "rank": 1}).to_list(20000)}

    def station_roster(sid: str) -> List[dict]:
        out = [{"id": p["id"], "name": p["name"], "rank": p.get("rank"), "position": None} for p in roster if p.get("station_id") == sid and p["id"] not in on_leave and p["id"] not in moved_out]
        out += [{"id": f["personnel_id"], "name": f.get("personnel_name") or all_people.get(f["personnel_id"], {}).get("name", "?"), "rank": all_people.get(f["personnel_id"], {}).get("rank"), "position": None} for f in fill_ins if f["to_station_id"] == sid]
        out += [{"id": o["personnel_id"], "name": all_people.get(o["personnel_id"], {}).get("name", "?"), "rank": all_people.get(o["personnel_id"], {}).get("rank"), "position": None} for o in ot if o["station_id"] == sid]
        return out

    units = []
    for s in stations:
        rigs = s.get("apparatus") or []
        seated = any((s["id"], rig) in by_rig and by_rig[(s["id"], rig)].get("personnel_ids") for rig in rigs)
        for idx, rig in enumerate(rigs):
            a = by_rig.get((s["id"], rig), {})
            crew = []
            crew_source = "seats"
            for pid in a.get("personnel_ids", []):
                if pid.startswith("pt-"):
                    crew.append({"id": pid, "name": "Part-time", "rank": "PT", "position": a.get("position_assignments", {}).get(pid)})
                elif pid in people:
                    crew.append({"id": pid, "name": people[pid]["name"], "rank": people[pid].get("rank"), "position": a.get("position_assignments", {}).get(pid)})
                elif pid in vols:
                    crew.append({"id": pid, "name": vols[pid]["name"], "rank": "Vol.", "position": a.get("position_assignments", {}).get(pid)})
            crew.sort(key=lambda c: str(c.get("position") or "Z"))
            if not seated and idx == 0:
                crew, crew_source = station_roster(s["id"]), "roster"
            units.append({
                "id": str(uuid.uuid4()), "name": rig, "station_id": s["id"], "station_number": s.get("station_number"),
                "battalion": battalions.get(s.get("battalion_id")), "crew": crew, "crew_count": len(crew), "crew_source": crew_source,
                "source": "worksheet", "agency": None, "group_id": None, "status": "available", "assigned_at": None, "arrived_at": None,
            })
    return units


@router.get("/available-units")
async def available_units(date: str, user: dict = Depends(require_role(OFFICERS))):
    return await worksheet_units(date, user)


# ---------- incidents ----------
class IncidentCreate(BaseModel):
    date: str
    address: str = ""
    latitude: Optional[float] = None
    longitude: Optional[float] = None
    incident_type: str = "Structure Fire"
    alarm_level: int = 1
    template: str = "standard"
    start_timer: bool = True
    ic_name: Optional[str] = None


class IncidentPatch(BaseModel):
    address: Optional[str] = None
    latitude: Optional[float] = None
    longitude: Optional[float] = None
    incident_type: Optional[str] = None
    alarm_level: Optional[int] = None
    strategy: Optional[str] = None
    ic_name: Optional[str] = None
    par_interval_min: Optional[int] = None
    command_post: Optional[str] = None
    tactical_channel: Optional[str] = None


class GroupCreate(BaseModel):
    name: str


class GroupPatch(BaseModel):
    name: Optional[str] = None
    supervisor: Optional[str] = None
    supervisor_unit_id: Optional[str] = None  # unit becomes the division officer (moves into the group)
    clear_supervisor: bool = False
    channel: Optional[str] = None


class ManualUnit(BaseModel):
    name: str
    crew_count: int = 0
    agency: Optional[str] = None
    crew_names: List[str] = []


class AssignBody(BaseModel):
    group_id: Optional[str] = None   # None → Available (off board); 'released' → released from incident
    status: Optional[str] = None


class NoteBody(BaseModel):
    text: str


def summarize(inc: dict) -> dict:
    units = inc.get("units", [])
    return {k: inc.get(k) for k in ("id", "number", "address", "incident_type", "alarm_level", "status", "ic_name", "strategy", "created_at", "started_at", "ended_at", "date", "tapped_out_at", "locked")} | {
        "units_on_scene": sum(1 for u in units if u.get("status") in ON_SCENE),
        "personnel_on_scene": sum(u.get("crew_count", 0) for u in units if u.get("status") in ON_SCENE),
    }


@router.get("/incidents")
async def list_incidents(status: Optional[str] = None, limit: int = 50, user: dict = Depends(require_role(OFFICERS))):
    q = add_tenant_to_query({}, user)
    if status:
        q["status"] = status
    docs = await db.tactical_incidents.find(q, {"_id": 0}).sort("created_at", -1).to_list(limit)
    return [summarize(d) for d in docs]


@router.post("/incidents")
async def create_incident(data: IncidentCreate, user: dict = Depends(require_role(OFFICERS))):
    tenant_id = get_tenant_id(user)
    settings = await get_settings(tenant_id)
    names = TEMPLATES.get(data.template) or (settings.get("custom_groups") if data.template == "custom" else None) or TEMPLATES["standard"]
    if data.template == "standard" and any(w in data.incident_type.lower() for w in BRUSH_TYPES):
        names = TEMPLATES["brush"]  # brush/grass boards get flank-based divisions
    if data.template == "standard" and any(w in data.incident_type.lower() for w in HAZMAT_TYPES):
        names = TEMPLATES["hazmat"]  # hazmat boards get zone / entry / decon groups
    year = datetime.now(timezone.utc).year
    last = await db.tactical_incidents.find_one({"tenant_id": tenant_id, "number": {"$regex": f"^{year}-"}}, {"_id": 0, "number": 1}, sort=[("number", -1)])
    count = int(last["number"].split("-")[1]) if last else 0
    ts = now_iso()
    by = who(user)
    inc = {
        "id": str(uuid.uuid4()), "tenant_id": tenant_id, "number": f"{year}-{count + 1:04d}", "date": data.date,
        "address": data.address.strip(), "latitude": data.latitude, "longitude": data.longitude, "incident_type": data.incident_type, "alarm_level": data.alarm_level,
        "ic_name": data.ic_name or by, "ic_user_id": user.get("id"), "status": "active", "strategy": None,
        "command_post": None, "tactical_channel": None, "par_interval_min": settings["par_interval_min"],
        "created_at": ts, "started_at": ts if data.start_timer else None, "ended_at": None, "shift": get_shift_for_date(data.date),
        "groups": [{"id": str(uuid.uuid4()), "name": n, "supervisor": None, "channel": None, "order": i} for i, n in enumerate(names)],
        "units": await worksheet_units(data.date, user),
        "timeline": [entry("board", f"Command board opened by {by}" + (f" — {data.address.strip()}" if data.address.strip() else ""), by)],
        "benchmarks": [], "par_runs": [], "mayday": None, "mayday_history": [], "strategy_history": [], "strategy_changed_at": None, "command_unit": None, "priority_focus": None, "updated_at": ts,
        "brush": {"checklist": {}, "weather_log": [], "briefing": {}} if any(w in data.incident_type.lower() for w in BRUSH_TYPES) else None,
        "hazmat": new_hazmat_state() if any(w in data.incident_type.lower() for w in HAZMAT_TYPES) else None,
    }
    if data.start_timer:
        inc["timeline"].append(entry("timer", "Incident timer started", by))
    await db.tactical_incidents.insert_one(dict(inc))
    try:
        await manager.broadcast({"type": "tactical_update", "incident_id": inc["id"], "status": "active", "by": by, "event": "board"}, tenant_id=tenant_id)
    except Exception as e:
        print(f"tactical broadcast failed: {e}")
    return clean(inc)


@router.get("/incidents/{incident_id}")
async def read_incident(incident_id: str, user: dict = Depends(require_role(OFFICERS))):
    return public(await load_incident(incident_id, user))


@router.patch("/incidents/{incident_id}")
async def patch_incident(incident_id: str, data: IncidentPatch, user: dict = Depends(require_role(OFFICERS))):
    inc = await load_incident(incident_id, user)
    upd = {k: v for k, v in data.model_dump().items() if v is not None}
    if "strategy" in upd and upd["strategy"] not in STRATEGIES:
        raise HTTPException(status_code=400, detail="Strategy must be offensive, defensive or transitional")
    if "par_interval_min" in upd and (upd["par_interval_min"] < 10 or upd["par_interval_min"] % 10):
        raise HTTPException(status_code=400, detail="PAR interval must be in steps of 10 minutes")
    log = None
    if "strategy" in upd and upd["strategy"] != inc.get("strategy"):
        prev = inc.get("strategy")
        log = entry("strategy", f"STRATEGY CHANGE — {prev.upper() + ' → ' if prev else ''}{upd['strategy'].upper()}", who(user))
        inc.setdefault("strategy_history", []).append({"from": prev, "to": upd["strategy"], "at": log["at"], "by": who(user)})
        inc["strategy_changed_at"] = log["at"]
    elif "ic_name" in upd and upd["ic_name"] != inc.get("ic_name"):
        log = entry("command", f"Command transferred to {upd['ic_name']}", who(user))
    elif "alarm_level" in upd and upd["alarm_level"] != inc.get("alarm_level"):
        log = entry("alarm", f"Alarm level {upd['alarm_level']}", who(user))
    inc.update(upd)
    return await save(inc, user, log)


@router.post("/incidents/{incident_id}/timer/start")
async def start_timer(incident_id: str, user: dict = Depends(require_role(OFFICERS))):
    inc = await load_incident(incident_id, user)
    if inc.get("status") != "active":
        raise HTTPException(status_code=400, detail="Incident is closed")
    restarted = bool(inc.get("started_at"))
    inc["started_at"] = now_iso()
    return await save(inc, user, entry("timer", "Incident timer restarted" if restarted else "Incident timer started", who(user)))


@router.post("/incidents/{incident_id}/tap-out")
async def tap_out(incident_id: str, user: dict = Depends(require_role(OFFICERS))):
    """Tap Out = fire/emergency stopped. Clock keeps running, units stay where they are, board stays live."""
    inc = await load_incident(incident_id, user)
    if inc.get("status") != "active":
        raise HTTPException(status_code=400, detail="Incident is closed")
    if inc.get("tapped_out_at"):
        return public(inc)
    ts = now_iso()
    inc["tapped_out_at"] = ts
    mins = None
    if inc.get("started_at"):
        mins = int((datetime.fromisoformat(ts) - datetime.fromisoformat(inc["started_at"])).total_seconds() // 60)
    return await save(inc, user, entry("tapout", "TAPPED OUT — fire/emergency stopped, crews remain on scene" + (f" (at {mins} min)" if mins is not None else ""), who(user)))


@router.post("/incidents/{incident_id}/terminate")
async def terminate_command(incident_id: str, user: dict = Depends(require_role(OFFICERS))):
    """Terminate Command = incident over. Clock stops, incident closes, every unit is released."""
    inc = await load_incident(incident_id, user)
    if inc.get("status") == "closed":
        return public(inc)
    ts = now_iso()
    inc["ended_at"] = ts
    inc["status"] = "closed"
    for u in inc.get("units", []):
        if u.get("status") in ON_SCENE:
            u["status"] = "released"
            u["released_at"] = ts
    inc["command_unit"] = None
    for g in inc.get("groups", []):
        g["supervisor_unit_id"] = None
    mins = None
    if inc.get("started_at"):
        mins = int((datetime.fromisoformat(ts) - datetime.fromisoformat(inc["started_at"])).total_seconds() // 60)
    return await save(inc, user, entry("tapout", "COMMAND TERMINATED — incident closed, all units released" + (f" after {mins} min" if mins is not None else ""), who(user)))


@router.post("/incidents/{incident_id}/reopen")
async def reopen(incident_id: str, user: dict = Depends(require_role(OFFICERS))):
    inc = await load_incident(incident_id, user)
    if inc.get("locked"):
        raise HTTPException(status_code=423, detail="Worksheet is locked — unlock it with the IC password first")
    inc["status"], inc["ended_at"] = "active", None
    return await save(inc, user, entry("board", "Incident reopened", who(user)))


class LockBody(BaseModel):
    password: str


@router.post("/incidents/{incident_id}/lock")
async def lock_incident(incident_id: str, data: LockBody, user: dict = Depends(require_role(OFFICERS))):
    inc = await load_incident(incident_id, user)
    if inc.get("status") != "closed":
        raise HTTPException(status_code=400, detail="Terminate command first — only a completed incident can be locked")
    if inc.get("locked"):
        raise HTTPException(status_code=400, detail="Worksheet is already locked")
    if len(data.password.strip()) < 4:
        raise HTTPException(status_code=400, detail="Lock password must be at least 4 characters")
    inc["locked"] = True
    inc["lock"] = {"hash": hash_password(data.password.strip()), "locked_at": now_iso(), "by": who(user), "by_user_id": user.get("id")}
    return await save(inc, user, entry("lock", f"WORKSHEET LOCKED by {who(user)}", who(user)), allow_locked=True)


class UnlockBody(BaseModel):
    password: Optional[str] = None
    force: bool = False


@router.post("/incidents/{incident_id}/unlock")
async def unlock_incident(incident_id: str, data: UnlockBody, user: dict = Depends(require_role(OFFICERS))):
    inc = await load_incident(incident_id, user)
    if not inc.get("locked"):
        return public(inc)
    if data.force:
        if user.get("role") != UserRole.ADMIN:
            raise HTTPException(status_code=403, detail="Only a department admin can force-unlock")
        how = "force-unlocked by admin"
    else:
        if not data.password or not verify_password(data.password.strip(), (inc.get("lock") or {}).get("hash", "")):
            raise HTTPException(status_code=403, detail="Wrong lock password")
        how = "unlocked with IC password"
    inc["locked"] = False
    inc["lock"] = None
    return await save(inc, user, entry("lock", f"WORKSHEET UNLOCKED — {how} ({who(user)})", who(user)), allow_locked=True)


@router.delete("/incidents/{incident_id}")
async def delete_incident(incident_id: str, user: dict = Depends(require_role(OFFICERS))):
    inc = await load_incident(incident_id, user)
    if inc.get("locked"):
        raise HTTPException(status_code=423, detail="This worksheet is locked — unlock it on the board before deleting")
    await db.tactical_incidents.delete_one(add_tenant_to_query({"id": incident_id}, user))
    await db.tactical_ics_forms.delete_many(add_tenant_to_query({"incident_id": incident_id}, user))
    try:
        await manager.broadcast({"type": "tactical_update", "incident_id": incident_id, "status": "deleted", "by": who(user), "event": "deleted"}, tenant_id=get_tenant_id(user))
    except Exception as e:
        print(f"tactical broadcast failed: {e}")
    return {"deleted": True, "id": incident_id}


# ---------- groups ----------
@router.post("/incidents/{incident_id}/groups")
async def add_group(incident_id: str, data: GroupCreate, user: dict = Depends(require_role(OFFICERS))):
    inc = await load_incident(incident_id, user)
    name = data.name.strip()
    if not name:
        raise HTTPException(status_code=400, detail="Group name required")
    inc["groups"].append({"id": str(uuid.uuid4()), "name": name, "supervisor": None, "channel": None, "order": len(inc["groups"])})
    return await save(inc, user, entry("group", f"Group created: {name}", who(user)))


@router.patch("/incidents/{incident_id}/groups/{group_id}")
async def patch_group(incident_id: str, group_id: str, data: GroupPatch, user: dict = Depends(require_role(OFFICERS))):
    inc = await load_incident(incident_id, user)
    g = next((g for g in inc["groups"] if g["id"] == group_id), None)
    if not g:
        raise HTTPException(status_code=404, detail="Group not found")
    upd = {k: v for k, v in data.model_dump().items() if v is not None and k not in ("supervisor_unit_id", "clear_supervisor")}
    log = entry("group", f"{g['name']} supervisor: {upd['supervisor']}", who(user)) if upd.get("supervisor") and upd["supervisor"] != g.get("supervisor") else None
    g.update(upd)
    if data.clear_supervisor:
        prev = g.get("supervisor")
        g["supervisor_unit_id"], g["supervisor"] = None, None
        log = entry("group", f"{g['name']} officer cleared" + (f" ({prev})" if prev else ""), who(user))
    elif data.supervisor_unit_id:
        if inc.get("status") != "active":
            raise HTTPException(status_code=400, detail="Incident is closed")
        u = next((u for u in inc["units"] if u["id"] == data.supervisor_unit_id), None)
        if not u or u.get("status") == "released":
            raise HTTPException(status_code=404, detail="Unit not found on the board")
        if u.get("group_id") != g["id"] and not is_chief_unit(u):
            raise HTTPException(status_code=400, detail=f"Only a unit operating in {g['name']} or a chief officer can be its officer")
        ts = now_iso()
        extra = ""
        if u.get("group_id") != g["id"]:
            if u.get("status") == "command":
                inc["command_unit"] = None
                extra = " — released command"
            clear_officer(inc, u["id"])
            u.update(group_id=g["id"], status="assigned", assigned_at=ts, arrived_at=u.get("arrived_at") or ts)
        for other in inc["groups"]:
            if other.get("supervisor_unit_id") == u["id"] and other["id"] != g["id"]:
                other["supervisor_unit_id"], other["supervisor"] = None, None
        g["supervisor_unit_id"], g["supervisor"], g["supervisor_since"] = u["id"], ulabel(u), ts
        log = entry("group", f"{g['name'].upper()} OFFICER — {ulabel(u)}{extra}", who(user))
    return await save(inc, user, log)


@router.delete("/incidents/{incident_id}/groups/{group_id}")
async def delete_group(incident_id: str, group_id: str, user: dict = Depends(require_role(OFFICERS))):
    inc = await load_incident(incident_id, user)
    g = next((g for g in inc["groups"] if g["id"] == group_id), None)
    if not g:
        raise HTTPException(status_code=404, detail="Group not found")
    staging = next((x for x in inc["groups"] if x["name"].lower() == "staging" and x["id"] != group_id), None)
    for u in inc["units"]:
        if u.get("group_id") == group_id:
            u["group_id"] = staging["id"] if staging else None
            u["status"] = "staging" if staging else "available"
    inc["groups"] = [x for x in inc["groups"] if x["id"] != group_id]
    return await save(inc, user, entry("group", f"Group removed: {g['name']}" + (" — units moved to Staging" if staging else ""), who(user)))


# ---------- units ----------
@router.post("/incidents/{incident_id}/units")
async def add_unit(incident_id: str, data: ManualUnit, user: dict = Depends(require_role(OFFICERS))):
    inc = await load_incident(incident_id, user)
    name = data.name.strip()
    if not name:
        raise HTTPException(status_code=400, detail="Unit name required")
    crew = [{"id": str(uuid.uuid4()), "name": n.strip(), "rank": None, "position": None} for n in data.crew_names if n.strip()]
    staging = next((g for g in inc["groups"] if g["name"].lower() == "staging"), None)
    unit = {"id": str(uuid.uuid4()), "name": name, "station_id": None, "station_number": None, "battalion": data.agency, "crew": crew,
            "crew_count": max(data.crew_count, len(crew)), "source": "manual", "agency": data.agency,
            "group_id": staging["id"] if staging else None, "status": "staging" if staging else "available", "assigned_at": now_iso(), "arrived_at": now_iso()}
    inc["units"].append(unit)
    label = f"{data.agency + ' ' if data.agency else ''}{name} ×{unit['crew_count']}"
    return await save(inc, user, entry("unit", f"Unit added to Staging: {label}" if staging else f"Unit added: {label}", who(user)))


@router.post("/incidents/{incident_id}/units/{unit_id}/assign")
async def assign_unit(incident_id: str, unit_id: str, data: AssignBody, user: dict = Depends(require_role(OFFICERS))):
    inc = await load_incident(incident_id, user)
    if inc.get("status") != "active":
        raise HTTPException(status_code=400, detail="Incident is closed")
    u = next((u for u in inc["units"] if u["id"] == unit_id), None)
    if not u:
        raise HTTPException(status_code=404, detail="Unit not found")
    label = ulabel(u)
    ts = now_iso()
    notes = []
    if u.get("status") == "command":
        inc["command_unit"] = None
        notes.append("released command")
    officer_of = clear_officer(inc, u["id"])
    if officer_of and data.group_id != u.get("group_id"):
        notes.append(f"no longer {officer_of} officer")
    if data.group_id == "released" or data.status == "released":
        u.update(group_id=None, status="released", released_at=ts, task=None)
        text = f"{label} released from incident"
    elif data.group_id is None:
        u.update(group_id=None, status="available", task=None)
        text = f"{label} removed from board (available)"
    else:
        g = next((g for g in inc["groups"] if g["id"] == data.group_id), None)
        if not g:
            raise HTTPException(status_code=404, detail="Group not found")
        prev = next((x["name"] for x in inc["groups"] if x["id"] == u.get("group_id")), None)
        u.update(group_id=g["id"], status="staging" if g["name"].lower() == "staging" else "assigned", assigned_at=ts, arrived_at=u.get("arrived_at") or ts)
        text = f"{label} → {g['name']}" + (f" (from {prev})" if prev and prev != g["name"] else "")
    if notes:
        text += " — " + ", ".join(notes)
    return await save(inc, user, entry("assign", text, who(user)))


class TaskBody(BaseModel):
    task: Optional[str] = None


@router.post("/incidents/{incident_id}/units/{unit_id}/task")
async def set_unit_task(incident_id: str, unit_id: str, data: TaskBody, user: dict = Depends(require_role(OFFICERS))):
    inc = await load_incident(incident_id, user)
    if inc.get("status") != "active":
        raise HTTPException(status_code=400, detail="Incident is closed")
    u = next((u for u in inc["units"] if u["id"] == unit_id), None)
    if not u:
        raise HTTPException(status_code=404, detail="Unit not found")
    task = (data.task or "").strip()[:60] or None
    u["task"], u["task_at"] = task, now_iso() if task else None
    gname = next((g["name"] for g in inc["groups"] if g["id"] == u.get("group_id")), None)
    label = f"{u.get('agency') + ' ' if u.get('agency') else ''}{u['name']}"
    return await save(inc, user, entry("assign", f"{label}{' (' + gname + ')' if gname else ''} — task: {task}" if task else f"{label} — task cleared", who(user)))


@router.post("/incidents/{incident_id}/notes")
async def add_note(incident_id: str, data: NoteBody, user: dict = Depends(require_role(OFFICERS))):
    inc = await load_incident(incident_id, user)
    text = data.text.strip()
    if not text:
        raise HTTPException(status_code=400, detail="Note text required")
    return await save(inc, user, entry("note", text, who(user)))


# ---------- address autocomplete / reverse geocode (Photon — OpenStreetMap, keyless) ----------
PHOTON = "https://photon.komoot.io"
GEO_HEADERS = {"User-Agent": "BCStaffing360-TacticalWorksheet/1.0 (fire department command board)", "Accept": "application/json"}


def fmt_place(p: dict) -> str:
    street = " ".join(x for x in [p.get("housenumber"), p.get("street")] if x)
    parts = [street or p.get("name"), p.get("city") or p.get("town") or p.get("village") or p.get("county"), p.get("state")]
    label = ", ".join(x for x in parts if x)
    return f"{label} {p.get('postcode')}".strip() if p.get("postcode") and label else label


@router.get("/geocode")
async def geocode(q: str, lat: Optional[float] = None, lon: Optional[float] = None, user: dict = Depends(require_role(OFFICERS))):
    import httpx
    if len(q.strip()) < 3:
        return []
    params = {"q": q.strip(), "limit": 6, "lang": "en"}
    if lat is not None and lon is not None:
        params.update(lat=lat, lon=lon, location_bias_scale=0.6, zoom=12)
    try:
        async with httpx.AsyncClient(timeout=6, headers=GEO_HEADERS) as c:
            r = await c.get(f"{PHOTON}/api/", params=params)
            r.raise_for_status()
    except Exception as e:
        print(f"Photon geocode failed: {e}")
        return []
    out = []
    for f in r.json().get("features", []):
        p, (x, y) = f.get("properties", {}), f["geometry"]["coordinates"]
        label = fmt_place(p)
        if label and label not in [o["label"] for o in out]:
            out.append({"label": label, "latitude": y, "longitude": x, "kind": p.get("osm_value") or p.get("type")})
    return out


@router.get("/reverse-geocode")
async def reverse_geocode(lat: float, lon: float, user: dict = Depends(require_role(OFFICERS))):
    import httpx
    try:
        async with httpx.AsyncClient(timeout=6, headers=GEO_HEADERS) as c:
            r = await c.get(f"{PHOTON}/reverse", params={"lat": lat, "lon": lon, "lang": "en"})
            r.raise_for_status()
        feats = r.json().get("features", [])
        p = feats[0]["properties"] if feats else {}
    except Exception as e:
        print(f"Photon reverse failed: {e}")
        p = {}
    return {"label": fmt_place(p) or f"{lat:.5f}, {lon:.5f}", "latitude": lat, "longitude": lon}


# ---------- benchmarks ----------
BENCHMARKS = [("360", "360° Complete"), ("supply", "Water Supply Established"), ("water", "Water on Fire"), ("primary", "Primary All Clear"),
              ("secondary", "Secondary All Clear"), ("control", "Under Control"), ("utilities", "Utilities Secured"), ("loss", "Loss Stopped")]
BENCH_LABEL = dict(BENCHMARKS)
# Brush / grass fire benchmarks — wildland tactics (anchor → flank → contain → mop-up → customer)
BRUSH_BENCHMARKS = [("recon", "Recon Done"), ("life", "Life Safety Addressed"), ("anchor", "Anchor Point Established"), ("flanks", "All Flanks Contained"),
                    ("mopup", "Mop-Up Done"), ("customer", "Customer OK")]
BRUSH_LABEL = dict(BRUSH_BENCHMARKS)
# Hazmat benchmarks — the Eight-Step Process (site management → identify → assess → PPE → coordinate → objectives → decon → terminate)
HAZMAT_BENCHMARKS = [("isolate", "Site Isolated & Zones Set"), ("identify", "Product Identified"), ("assess", "Hazard / Risk Assessed"), ("ppe", "PPE Level Selected"),
                     ("notify", "Notifications Made"), ("control", "Release Controlled"), ("decon", "Decon Operational"), ("turnover", "Scene Turned Over")]
HAZMAT_LABEL = dict(HAZMAT_BENCHMARKS)
BRUSH_CHECKLIST = [("iap", "IAP communicated"), ("staging", "Staging area established"), ("preplans", "Pre-plans / IRPG used"), ("weather", "Weather updates to all personnel"),
                   ("boundaries", "Division boundaries communicated"), ("lookouts", "Lookouts / patrol downwind"), ("complexity", "Incident complexity analysis done"),
                   ("origin", "Protect area of origin"), ("redflag", "Red-flag tactical pause (1330–1630)"), ("briefings", "Frequent briefings"), ("logistics", "Logistical support"),
                   ("projection", "30-minute projection")]
BRUSH_CHECK_LABEL = dict(BRUSH_CHECKLIST)
BRIEFING_FIELDS = ("situation", "mission", "communication", "service", "risk", "questions")


def bench_labels(inc: dict) -> dict:
    return BRUSH_LABEL if is_brush(inc) else HAZMAT_LABEL if is_hazmat(inc) else BENCH_LABEL
# A benchmark can only be stamped once a company is working the matching task (group name keywords); [] = any assigned company.
BENCH_REQUIRES = {"360": [], "supply": ["water supply", "supply"], "water": ["fire attack", "attack"], "primary": ["search"], "secondary": ["search"],
                  "control": ["fire attack", "attack"], "utilities": ["utilit"], "loss": ["salvage", "loss", "overhaul"]}


def benchmark_blocker(inc: dict, key: str) -> Optional[str]:
    groups = {g["id"]: g for g in inc.get("groups", [])}
    working = [u for u in inc.get("units", []) if u.get("status") == "assigned" and u.get("group_id") in groups]
    if not working:
        return "Assign a company to the board first"
    if is_brush(inc) or is_hazmat(inc):
        return None  # brush / hazmat benchmarks only need a company working
    keys = BENCH_REQUIRES.get(key, [])
    if not keys:
        return None
    if any(any(k in (u.get("task") or "").lower() for k in keys) for u in working):
        return None  # a company inside a division is tasked with it
    matching_groups = [g for g in groups.values() if any(k in g["name"].lower() for k in keys)]
    if not matching_groups:
        return None  # board has no such group — any working company satisfies it
    if any(u.get("group_id") in {g["id"] for g in matching_groups} for u in working):
        return None
    return f"Assign a company to {matching_groups[0]['name']} (or task one with it) before marking {BENCH_LABEL[key]}"


@router.post("/incidents/{incident_id}/benchmarks/{key}/toggle")
async def toggle_benchmark(incident_id: str, key: str, user: dict = Depends(require_role(OFFICERS))):
    inc = await load_incident(incident_id, user)
    if inc.get("status") != "active":
        raise HTTPException(status_code=400, detail="Incident is closed")
    labels = bench_labels(inc)
    if key not in labels:
        raise HTTPException(status_code=404, detail="Unknown benchmark")
    marks = inc.setdefault("benchmarks", [])
    existing = next((b for b in marks if b["key"] == key), None)
    if existing:
        marks.remove(existing)
        log = entry("benchmark", f"Benchmark cleared: {labels[key]}", who(user))
    else:
        blocker = benchmark_blocker(inc, key)
        if blocker:
            raise HTTPException(status_code=400, detail=blocker)
        marks.append({"key": key, "label": labels[key], "at": now_iso(), "by": who(user)})
        log = entry("benchmark", f"BENCHMARK — {labels[key]}", who(user))
    return await save(inc, user, log)


# ---------- brush / grass fire panel: checklist, weather log, briefing notes ----------
class WeatherObs(BaseModel):
    temp: Optional[str] = None
    rh: Optional[str] = None
    wind: Optional[str] = None
    change: Optional[str] = None


class BriefingPatch(BaseModel):
    field: str
    text: str = ""


def brush_state(inc: dict) -> dict:
    if not is_brush(inc):
        raise HTTPException(status_code=400, detail="Not a brush / grass fire board")
    if not inc.get("brush"):
        inc["brush"] = {"checklist": {}, "weather_log": [], "briefing": {}}
    return inc["brush"]


def hazmat_state(inc: dict) -> dict:
    if not is_hazmat(inc):
        raise HTTPException(status_code=400, detail="Not a hazmat board")
    if not inc.get("hazmat"):
        inc["hazmat"] = new_hazmat_state()
    return inc["hazmat"]


def wx_state(inc: dict) -> dict:
    """Weather log lives on brush and hazmat boards (wind drives both fire spread and plume direction)."""
    if is_hazmat(inc):
        return hazmat_state(inc)
    return brush_state(inc)


def has_weather(inc: dict) -> bool:
    return is_brush(inc) or is_hazmat(inc)


@router.post("/incidents/{incident_id}/brush/checklist/{key}/toggle")
async def brush_check(incident_id: str, key: str, user: dict = Depends(require_role(OFFICERS))):
    inc = await load_incident(incident_id, user)
    if inc.get("status") != "active":
        raise HTTPException(status_code=400, detail="Incident is closed")
    if key not in BRUSH_CHECK_LABEL:
        raise HTTPException(status_code=404, detail="Unknown checklist item")
    b = brush_state(inc)
    if key in b["checklist"]:
        del b["checklist"][key]
        log = entry("benchmark", f"Checklist cleared: {BRUSH_CHECK_LABEL[key]}", who(user))
    else:
        b["checklist"][key] = {"at": now_iso(), "by": who(user)}
        log = entry("benchmark", f"CHECKLIST — {BRUSH_CHECK_LABEL[key]}", who(user))
    return await save(inc, user, log)


@router.post("/incidents/{incident_id}/brush/weather")
async def brush_weather(incident_id: str, data: WeatherObs, user: dict = Depends(require_role(OFFICERS))):
    inc = await load_incident(incident_id, user)
    if inc.get("status") != "active":
        raise HTTPException(status_code=400, detail="Incident is closed")
    obs = {k: (v or "").strip()[:40] or None for k, v in data.model_dump().items()}
    if not any(obs.values()):
        raise HTTPException(status_code=400, detail="Enter at least one reading")
    b = wx_state(inc)
    b["weather_log"].append({"id": str(uuid.uuid4()), "at": now_iso(), "by": who(user), **obs})
    parts = [f"{k.upper() if k == 'rh' else k}: {v}" for k, v in obs.items() if v]
    return await save(inc, user, entry("note", "WEATHER — " + ", ".join(parts), who(user)))


class ReminderToggle(BaseModel):
    kind: str  # weather | par | all
    enabled: bool


@router.post("/incidents/{incident_id}/reminders")
async def toggle_reminders(incident_id: str, data: ReminderToggle, user: dict = Depends(require_role(OFFICERS))):
    """IC turns the 30-minute weather checks and/or PAR timer prompts off (or back on) — applies on every device."""
    inc = await load_incident(incident_id, user)
    if inc.get("status") != "active":
        raise HTTPException(status_code=400, detail="Incident is closed")
    if data.kind not in ("weather", "par", "all"):
        raise HTTPException(status_code=400, detail="kind must be weather, par or all")
    kinds = {"weather", "par"} if data.kind == "all" else {data.kind}
    if "weather" in kinds:
        if has_weather(inc):
            wx_state(inc)["weather_reminders_off"] = not data.enabled
        elif data.kind == "weather":
            raise HTTPException(status_code=400, detail="Weather checks only run on brush / grass fire and hazmat boards")
        else:
            kinds.discard("weather")
    if "par" in kinds:
        inc["par_reminders_off"] = not data.enabled
    label = {"weather": "Weather check reminders", "par": "PAR timer prompts"}
    what = " and ".join(label[k] for k in sorted(kinds))
    return await save(inc, user, entry("note", f"{what} turned {'back on' if data.enabled else 'off'}", who(user)))



@router.post("/incidents/{incident_id}/brush/weather/auto")
async def brush_weather_auto(incident_id: str, user: dict = Depends(require_role(OFFICERS))):
    """One tap: pull current temp / RH / wind for the incident location (or the department's weather city) into the log."""
    import httpx
    inc = await load_incident(incident_id, user)
    if inc.get("status") != "active":
        raise HTTPException(status_code=400, detail="Incident is closed")
    b = wx_state(inc)
    lat, lon = inc.get("latitude"), inc.get("longitude")
    if lat is None or lon is None:
        tenant = await db.tenants.find_one({"id": get_tenant_id(user)}, {"_id": 0, "settings": 1})
        s = (tenant or {}).get("settings") or {}
        lat, lon = s.get("weather_latitude"), s.get("weather_longitude")
    if lat is None or lon is None:
        raise HTTPException(status_code=400, detail="No incident location — set the address/GPS on the board first")
    key = os.environ.get("WEATHER_API_KEY", "")
    if not key:
        raise HTTPException(status_code=503, detail="Weather service not configured")
    try:
        async with httpx.AsyncClient(timeout=10) as c:
            r = await c.get("https://api.weatherapi.com/v1/current.json", params={"key": key, "q": f"{lat},{lon}", "aqi": "no"})
            r.raise_for_status()
        cur = r.json()["current"]
    except Exception as e:
        raise HTTPException(status_code=502, detail=f"Weather lookup failed: {e}")
    gust = f" g{round(cur['gust_mph'])}" if cur.get("gust_mph") and cur["gust_mph"] > cur.get("wind_mph", 0) + 3 else ""
    obs = {"temp": f"{round(cur['temp_f'])}°F", "rh": f"{cur['humidity']}%", "wind": f"{cur.get('wind_dir', '')} {round(cur['wind_mph'])}{gust} mph".strip(), "change": None,
           "source": "WeatherAPI", "condition": (cur.get("condition") or {}).get("text")}
    b["weather_log"].append({"id": str(uuid.uuid4()), "at": now_iso(), "by": who(user), **obs})
    return await save(inc, user, entry("note", f"WEATHER (auto) — temp: {obs['temp']}, RH: {obs['rh']}, wind: {obs['wind']}" + (f", {obs['condition']}" if obs["condition"] else ""), who(user)))


@router.patch("/incidents/{incident_id}/brush/briefing")
async def brush_briefing(incident_id: str, data: BriefingPatch, user: dict = Depends(require_role(OFFICERS))):
    inc = await load_incident(incident_id, user)
    if data.field not in BRIEFING_FIELDS:
        raise HTTPException(status_code=404, detail="Unknown briefing field")
    b = brush_state(inc)
    b["briefing"][data.field] = data.text.strip()[:600]
    return await save(inc, user)


# ---------- hazmat panel: material / zones / PPE / tactics / comms / entry log ----------
HAZMAT_FIELDS = {
    "material": ("product", "un", "placards", "container", "state", "source", "level", "quantity", "guide"),
    "zones": ("wind", "isolation", "protective", "cp", "staging"),
    "comms": ("command", "tactical", "entry", "evac_signal", "hospital"),
    "tactics": ("decon_plan",),
}
HAZMAT_ZONES = {"hot": "Hot zone (exclusion)", "warm": "Warm zone (decon corridor)", "cold": "Cold zone (support)"}
HAZMAT_TACTICS = [("dike", "Diking / damming / diversion", "defensive"), ("vapor", "Vapor suppression (foam / fog)", "defensive"), ("remote", "Remote valve shut-off", "defensive"),
                  ("absorb", "Absorption / containment", "defensive"), ("plug", "Plugging / patching / overpacking", "offensive"), ("transfer", "Product transfer", "offensive"),
                  ("valve", "Direct valve / flange manipulation", "offensive"), ("neutral", "Neutralization", "offensive")]
HAZMAT_TACTIC_LABEL = {k: v for k, v, _ in HAZMAT_TACTICS}
HAZMAT_NOTIFY = {"chemtrec": "CHEMTREC", "nrc": "National Response Center", "state": "State / local environmental", "epa": "EPA", "facility": "Shipper / carrier / facility rep",
                 "le": "Law enforcement (perimeter)", "hospital": "Receiving hospital", "poison": "Poison control"}
HAZMAT_PPE = ("A", "B", "C", "D")


class HazmatField(BaseModel):
    section: str
    field: str
    text: str = ""


class HazmatPpe(BaseModel):
    level: str
    team: str = ""


class HazmatEntry(BaseModel):
    team: str
    ppe: str = "A"
    air_min: int = 30
    task: str = ""


@router.patch("/incidents/{incident_id}/hazmat/field")
async def hazmat_field(incident_id: str, data: HazmatField, user: dict = Depends(require_role(OFFICERS))):
    inc = await load_incident(incident_id, user)
    if data.field not in HAZMAT_FIELDS.get(data.section, ()):
        raise HTTPException(status_code=404, detail="Unknown hazmat field")
    h = hazmat_state(inc)
    h.setdefault(data.section, {})[data.field] = data.text.strip()[:600]
    return await save(inc, user)


@router.post("/incidents/{incident_id}/hazmat/zones/{zone}/toggle")
async def hazmat_zone(incident_id: str, zone: str, user: dict = Depends(require_role(OFFICERS))):
    inc = await load_incident(incident_id, user)
    if inc.get("status") != "active":
        raise HTTPException(status_code=400, detail="Incident is closed")
    if zone not in HAZMAT_ZONES:
        raise HTTPException(status_code=404, detail="Unknown zone")
    z = hazmat_state(inc)["zones"]
    if z.get(zone):
        z[zone] = None
        log = entry("note", f"Zone cleared: {HAZMAT_ZONES[zone]}", who(user))
    else:
        z[zone] = {"at": now_iso(), "by": who(user)}
        log = entry("benchmark", f"ZONE — {HAZMAT_ZONES[zone]} established", who(user))
    return await save(inc, user, log)


@router.patch("/incidents/{incident_id}/hazmat/ppe")
async def hazmat_ppe(incident_id: str, data: HazmatPpe, user: dict = Depends(require_role(OFFICERS))):
    inc = await load_incident(incident_id, user)
    if data.level not in HAZMAT_PPE:
        raise HTTPException(status_code=404, detail="PPE level must be A, B, C or D")
    h = hazmat_state(inc)
    prev = (h["ppe"].get(data.level) or {}).get("team", "")
    team = data.team.strip()[:200]
    h["ppe"][data.level] = {"team": team, "at": now_iso(), "by": who(user)} if team else None
    log = entry("note", f"PPE — Level {data.level}: {team}", who(user)) if team and team != prev else None
    return await save(inc, user, log)


@router.post("/incidents/{incident_id}/hazmat/tactics/{key}/toggle")
async def hazmat_tactic(incident_id: str, key: str, user: dict = Depends(require_role(OFFICERS))):
    inc = await load_incident(incident_id, user)
    if inc.get("status") != "active":
        raise HTTPException(status_code=400, detail="Incident is closed")
    if key not in HAZMAT_TACTIC_LABEL:
        raise HTTPException(status_code=404, detail="Unknown tactic")
    checks = hazmat_state(inc)["tactics"].setdefault("checks", {})
    if key in checks:
        del checks[key]
        log = entry("note", f"Tactic cleared: {HAZMAT_TACTIC_LABEL[key]}", who(user))
    else:
        checks[key] = {"at": now_iso(), "by": who(user)}
        log = entry("strategy", f"TACTIC — {HAZMAT_TACTIC_LABEL[key]}", who(user))
    return await save(inc, user, log)


@router.post("/incidents/{incident_id}/hazmat/notify/{key}/toggle")
async def hazmat_notify(incident_id: str, key: str, user: dict = Depends(require_role(OFFICERS))):
    inc = await load_incident(incident_id, user)
    if key not in HAZMAT_NOTIFY:
        raise HTTPException(status_code=404, detail="Unknown agency")
    n = hazmat_state(inc)["comms"].setdefault("notifications", {})
    if key in n:
        del n[key]
        log = entry("note", f"Notification cleared: {HAZMAT_NOTIFY[key]}", who(user))
    else:
        n[key] = {"at": now_iso(), "by": who(user)}
        log = entry("note", f"NOTIFIED — {HAZMAT_NOTIFY[key]}", who(user))
    return await save(inc, user, log)


@router.post("/incidents/{incident_id}/hazmat/entry")
async def hazmat_entry_start(incident_id: str, data: HazmatEntry, user: dict = Depends(require_role(OFFICERS))):
    """Entry team goes into the hot zone — starts the air clock the board alarms on."""
    inc = await load_incident(incident_id, user)
    if inc.get("status") != "active":
        raise HTTPException(status_code=400, detail="Incident is closed")
    if data.ppe not in HAZMAT_PPE:
        raise HTTPException(status_code=400, detail="PPE level must be A, B, C or D")
    if not 5 <= data.air_min <= 120:
        raise HTTPException(status_code=400, detail="Air time must be 5–120 minutes")
    team = data.team.strip()[:120]
    if not team:
        raise HTTPException(status_code=400, detail="Who is making entry?")
    h = hazmat_state(inc)
    if not h["zones"].get("hot"):
        raise HTTPException(status_code=400, detail="Establish the hot zone before making entry")
    e = {"id": str(uuid.uuid4()), "team": team, "ppe": data.ppe, "air_min": data.air_min, "task": data.task.strip()[:200], "entered_at": now_iso(), "exited_at": None,
         "pre_vitals": None, "post_vitals": None, "by": who(user)}
    h["entries"].append(e)
    return await save(inc, user, entry("alarm", f"ENTRY — {team} into hot zone, Level {data.ppe}, {data.air_min}-min air" + (f" — {e['task']}" if e["task"] else ""), who(user)))


@router.post("/incidents/{incident_id}/hazmat/entry/{entry_id}/exit")
async def hazmat_entry_exit(incident_id: str, entry_id: str, user: dict = Depends(require_role(OFFICERS))):
    inc = await load_incident(incident_id, user)
    e = next((x for x in hazmat_state(inc)["entries"] if x["id"] == entry_id), None)
    if not e:
        raise HTTPException(status_code=404, detail="Entry not found")
    if e.get("exited_at"):
        raise HTTPException(status_code=400, detail="Team already out")
    e["exited_at"] = now_iso()
    mins = round((datetime.fromisoformat(e["exited_at"]) - datetime.fromisoformat(e["entered_at"])).total_seconds() / 60)
    return await save(inc, user, entry("par", f"EXIT — {e['team']} out of hot zone to decon after {mins} min", who(user)))


@router.post("/incidents/{incident_id}/hazmat/entry/{entry_id}/vitals/{phase}")
async def hazmat_entry_vitals(incident_id: str, entry_id: str, phase: str, user: dict = Depends(require_role(OFFICERS))):
    inc = await load_incident(incident_id, user)
    if phase not in ("pre", "post"):
        raise HTTPException(status_code=404, detail="phase must be pre or post")
    e = next((x for x in hazmat_state(inc)["entries"] if x["id"] == entry_id), None)
    if not e:
        raise HTTPException(status_code=404, detail="Entry not found")
    key = f"{phase}_vitals"
    if e.get(key):
        e[key] = None
        return await save(inc, user)
    e[key] = {"at": now_iso(), "by": who(user)}
    return await save(inc, user, entry("note", f"MEDICAL — {phase}-entry vitals done: {e['team']}", who(user)))


@router.post("/incidents/{incident_id}/hazmat/entry/{entry_id}/decon")
async def hazmat_entry_decon(incident_id: str, entry_id: str, user: dict = Depends(require_role(OFFICERS))):
    """Decon complete — closes out the suit clock (hot-zone time + decon time = total time in suit)."""
    inc = await load_incident(incident_id, user)
    e = next((x for x in hazmat_state(inc)["entries"] if x["id"] == entry_id), None)
    if not e:
        raise HTTPException(status_code=404, detail="Entry not found")
    if not e.get("exited_at"):
        raise HTTPException(status_code=400, detail="Mark the team out of the hot zone first")
    if e.get("decon_at"):
        e["decon_at"] = None
        return await save(inc, user)
    e["decon_at"] = now_iso()
    hot = round((datetime.fromisoformat(e["exited_at"]) - datetime.fromisoformat(e["entered_at"])).total_seconds() / 60)
    total = round((datetime.fromisoformat(e["decon_at"]) - datetime.fromisoformat(e["entered_at"])).total_seconds() / 60)
    return await save(inc, user, entry("par", f"DECON COMPLETE — {e['team']}: {hot} min in hot zone, {total} min total in suit", who(user)))


@router.get("/incidents/{incident_id}/hazmat/worksheet.pdf")
async def hazmat_worksheet_pdf(incident_id: str, tz: int = 0, user: dict = Depends(get_current_user)):
    """One-page hazmat tactical worksheet for the command post clipboard. `tz` = device minutes east of UTC."""
    inc = await load_incident(incident_id, user)
    hazmat_state(inc)
    pdf = build_hazmat_worksheet(inc, max(-840, min(840, tz)))
    return Response(content=pdf, media_type="application/pdf", headers={"Content-Disposition": f'inline; filename="hazmat-worksheet-{inc.get("number", incident_id)}.pdf"'})


@router.get("/erg/search")
async def erg_search(q: str, user: dict = Depends(get_current_user)):
    """ERG 2024: type a UN number or product name → matching materials with guide numbers."""
    return erg_service.search(q)


@router.get("/erg/{un}")
async def erg_lookup(un: str, user: dict = Depends(get_current_user)):
    """ERG 2024 material + guide + Table 1 / Table 3 isolation & protective-action distances (NOAA CAMEO, cached)."""
    if not re.fullmatch(r"\d{4}", un):
        raise HTTPException(status_code=400, detail="UN number is 4 digits")
    base = erg_service.lookup(un)
    if not base:
        raise HTTPException(status_code=404, detail=f"UN {un} is not in the ERG 2024 index")
    return {**base, "distances": await erg_service.distances(db, un)}


@router.delete("/incidents/{incident_id}/hazmat/entry/{entry_id}")
async def hazmat_entry_delete(incident_id: str, entry_id: str, user: dict = Depends(require_role(OFFICERS))):
    inc = await load_incident(incident_id, user)
    h = hazmat_state(inc)
    before = len(h["entries"])
    h["entries"] = [x for x in h["entries"] if x["id"] != entry_id]
    if len(h["entries"]) == before:
        raise HTTPException(status_code=404, detail="Entry not found")
    return await save(inc, user)


# ---------- PAR runner ----------
class ParUnitBody(BaseModel):
    status: str  # ok | missed | pending


def on_scene(inc: dict) -> List[dict]:
    return [u for u in inc.get("units", []) if u.get("status") in ON_SCENE]


@router.post("/incidents/{incident_id}/par/start")
async def par_start(incident_id: str, user: dict = Depends(require_role(OFFICERS))):
    inc = await load_incident(incident_id, user)
    if inc.get("status") != "active":
        raise HTTPException(status_code=400, detail="Incident is closed")
    open_run = next((r for r in inc.get("par_runs", []) if not r.get("completed_at")), None)
    if open_run:
        return public(inc)
    gname = {g["id"]: g["name"] for g in inc.get("groups", [])}
    gname[None] = None
    run = {"id": str(uuid.uuid4()), "started_at": now_iso(), "started_by": who(user), "completed_at": None, "result": None,
           "units": [{"unit_id": u["id"], "name": ulabel(u), "group": "Command" if u.get("status") == "command" else gname.get(u.get("group_id")), "crew_count": u.get("crew_count", 0), "status": "pending", "at": None} for u in on_scene(inc)]}
    inc.setdefault("par_runs", []).append(run)
    return await save(inc, user, entry("par", f"PAR started — {len(run['units'])} units to account for", who(user)))


@router.post("/incidents/{incident_id}/par/{run_id}/unit/{unit_id}")
async def par_mark(incident_id: str, run_id: str, unit_id: str, data: ParUnitBody, user: dict = Depends(require_role(OFFICERS))):
    inc = await load_incident(incident_id, user)
    run = next((r for r in inc.get("par_runs", []) if r["id"] == run_id), None)
    if not run or run.get("completed_at"):
        raise HTTPException(status_code=404, detail="No open PAR run")
    pu = next((x for x in run["units"] if x["unit_id"] == unit_id), None)
    if not pu:
        raise HTTPException(status_code=404, detail="Unit not in this PAR")
    if data.status not in ("ok", "missed", "pending"):
        raise HTTPException(status_code=400, detail="status must be ok, missed or pending")
    pu["status"], pu["at"] = data.status, now_iso() if data.status != "pending" else None
    return await save(inc, user)


@router.post("/incidents/{incident_id}/par/{run_id}/mark-all")
async def par_mark_all(incident_id: str, run_id: str, data: ParUnitBody, user: dict = Depends(require_role(OFFICERS))):
    inc = await load_incident(incident_id, user)
    run = next((r for r in inc.get("par_runs", []) if r["id"] == run_id), None)
    if not run or run.get("completed_at"):
        raise HTTPException(status_code=404, detail="No open PAR run")
    if data.status not in ("ok", "pending"):
        raise HTTPException(status_code=400, detail="status must be ok or pending")
    ts = now_iso() if data.status == "ok" else None
    for x in run["units"]:
        x["status"], x["at"] = data.status, ts
    return await save(inc, user)


@router.post("/incidents/{incident_id}/par/{run_id}/complete")
async def par_complete(incident_id: str, run_id: str, user: dict = Depends(require_role(OFFICERS))):
    inc = await load_incident(incident_id, user)
    run = next((r for r in inc.get("par_runs", []) if r["id"] == run_id), None)
    if not run or run.get("completed_at"):
        raise HTTPException(status_code=404, detail="No open PAR run")
    for x in run["units"]:
        if x["status"] == "pending":
            x["status"] = "missed"
    missed = [x["name"] for x in run["units"] if x["status"] == "missed"]
    run["completed_at"], run["result"] = now_iso(), ("missed" if missed else "complete")
    run["missed"] = missed
    for u in inc.get("units", []):
        u["par_missed"] = u["id"] in {x["unit_id"] for x in run["units"] if x["status"] == "missed"}
    total = len(run["units"])
    text = f"PAR COMPLETE — {total}/{total} accounted for" if not missed else f"PAR INCOMPLETE — {total - len(missed)}/{total} accounted — MISSING: {', '.join(missed)}"
    return await save(inc, user, entry("par", text, who(user)))


# ---------- Mayday ----------
class MaydayBody(BaseModel):
    unit_id: Optional[str] = None
    member: Optional[str] = None
    notes: Optional[str] = None


@router.post("/incidents/{incident_id}/mayday")
async def declare_mayday(incident_id: str, data: MaydayBody, user: dict = Depends(require_role(OFFICERS))):
    inc = await load_incident(incident_id, user)
    if inc.get("status") != "active":
        raise HTTPException(status_code=400, detail="Incident is closed")
    u = next((u for u in inc.get("units", []) if u["id"] == data.unit_id), None) if data.unit_id else None
    gname = {g["id"]: g["name"] for g in inc.get("groups", [])}
    rit = next((g for g in inc.get("groups", []) if g["name"].upper() in ("RIT", "RIC", "FAST")), None)
    ts = now_iso()
    inc["mayday"] = {
        "active": True, "declared_at": ts, "declared_by": who(user), "unit_id": u["id"] if u else None,
        "unit_name": (f"{u.get('agency') + ' ' if u.get('agency') else ''}{u['name']}") if u else None,
        "crew": u.get("crew", []) if u else [], "crew_count": u.get("crew_count") if u else None,
        "last_group": gname.get(u.get("group_id")) if u else None, "assigned_at": u.get("assigned_at") if u else None,
        "member": (data.member or "").strip() or None, "notes": (data.notes or "").strip() or None,
        "rit_group_id": rit["id"] if rit else None, "rit_units": [f"{x.get('agency') + ' ' if x.get('agency') else ''}{x['name']}" for x in inc.get("units", []) if rit and x.get("group_id") == rit["id"] and x.get("status") != "released"],
        "cleared_at": None, "resolution": None,
    }
    if rit:
        rit["activated_at"] = ts
    whom = inc["mayday"]["unit_name"] or inc["mayday"]["member"] or "unknown unit"
    logs = [entry("mayday", f"MAYDAY — {whom}" + (f" ({inc['mayday']['member']})" if inc["mayday"]["member"] and inc["mayday"]["unit_name"] else "") + (f" — last assignment {inc['mayday']['last_group']}" if inc["mayday"]["last_group"] else ""), who(user))]
    logs.append(entry("mayday", "RIT ACTIVATED" + (f" — {', '.join(inc['mayday']['rit_units'])}" if inc["mayday"]["rit_units"] else " — no units staged in RIT") if rit else "No RIT group on the board", who(user)))
    inc.setdefault("timeline", []).append(logs[0])
    return await save(inc, user, logs[1])


class MaydayClear(BaseModel):
    resolution: str = ""


@router.post("/incidents/{incident_id}/mayday/clear")
async def clear_mayday(incident_id: str, data: MaydayClear, user: dict = Depends(require_role(OFFICERS))):
    inc = await load_incident(incident_id, user)
    m = inc.get("mayday")
    if not m or not m.get("active"):
        return public(inc)
    m["active"], m["cleared_at"], m["resolution"] = False, now_iso(), data.resolution.strip() or None
    inc.setdefault("mayday_history", []).append(m)
    inc["mayday"] = None
    return await save(inc, user, entry("mayday", "MAYDAY CLEARED" + (f" — {m['resolution']}" if m["resolution"] else ""), who(user)))


# ---------- unit in command / tactical priority ----------
class CommandBody(BaseModel):
    unit_id: Optional[str] = None


@router.post("/incidents/{incident_id}/command")
async def set_command_unit(incident_id: str, data: CommandBody, user: dict = Depends(require_role(OFFICERS))):
    inc = await load_incident(incident_id, user)
    if inc.get("status") != "active":
        raise HTTPException(status_code=400, detail="Incident is closed")
    ts = now_iso()
    cur = inc.get("command_unit") or {}
    cur_unit = next((u for u in inc.get("units", []) if u["id"] == cur.get("unit_id")), None)
    if not data.unit_id:
        inc["command_unit"] = None
        if cur_unit and cur_unit.get("status") == "command":
            cur_unit.update(status="available", group_id=None, task=None)
        return await save(inc, user, entry("command", f"{cur.get('name')} released command — back to available" if cur else "Command unit cleared", who(user)))
    u = next((u for u in inc.get("units", []) if u["id"] == data.unit_id), None)
    if not u:
        raise HTTPException(status_code=404, detail="Unit not found")
    if u.get("status") == "released":
        raise HTTPException(status_code=400, detail=f"{ulabel(u)} was released from the incident — bring it back to available first")
    label = ulabel(u)
    if cur_unit and cur_unit["id"] != u["id"] and cur_unit.get("status") == "command":
        cur_unit.update(status="available", group_id=None)
    officer_of = clear_officer(inc, u["id"])
    prev_group = next((g["name"] for g in inc["groups"] if g["id"] == u.get("group_id")), None)
    inc["command_unit"] = {"unit_id": u["id"], "name": label, "crew": u.get("crew", []), "since": ts, "by": who(user)}
    u.update(status="command", group_id=None, task=None, arrived_at=u.get("arrived_at") or ts, assigned_at=ts)
    text = f"TRANSFER OF COMMAND — {cur['name']} to {label}; {label} is now Incident Commander" if cur.get("name") and cur["name"] != label else f"COMMAND — {label} assumed command"
    if prev_group:
        text += f" — left {prev_group}" + (" as officer" if officer_of else "")
    return await save(inc, user, entry("command", text, who(user)))


PRIORITIES = ["Rescue", "Exposure", "Confine", "Extinguish", "Overhaul", "Ventilate", "Salvage"]  # RECEO-VS


class PriorityBody(BaseModel):
    priority: Optional[str] = None


@router.post("/incidents/{incident_id}/priority")
async def set_priority(incident_id: str, data: PriorityBody, user: dict = Depends(require_role(OFFICERS))):
    inc = await load_incident(incident_id, user)
    if inc.get("status") != "active":
        raise HTTPException(status_code=400, detail="Incident is closed")
    if data.priority and data.priority not in PRIORITIES:
        raise HTTPException(status_code=400, detail="Unknown tactical priority")
    inc["priority_focus"] = data.priority
    return await save(inc, user, entry("priority", f"TACTICAL PRIORITY — {data.priority.upper()}" if data.priority else "Tactical priority cleared", who(user)))


# ---------- IRPG (NWCG PMS 461) — public-domain reference, cached locally and served from here so iPads can page through it ----------
IRPG_URL = "https://fs-prod-nwcg.s3.us-gov-west-1.amazonaws.com/s3fs-public/publication/pms461.pdf"
IRPG_PATH = Path(__file__).resolve().parent.parent / "cache" / "irpg_pms461.pdf"


@router.get("/irpg")
async def irpg_pdf(user: dict = Depends(require_role(OFFICERS))):
    import httpx
    if not IRPG_PATH.exists() or IRPG_PATH.stat().st_size < 100_000:
        IRPG_PATH.parent.mkdir(parents=True, exist_ok=True)
        try:
            async with httpx.AsyncClient(timeout=60, follow_redirects=True) as c:
                r = await c.get(IRPG_URL)
                r.raise_for_status()
            IRPG_PATH.write_bytes(r.content)
        except Exception as e:
            raise HTTPException(status_code=502, detail=f"Could not fetch the IRPG from NWCG: {e}")
    return FileResponse(str(IRPG_PATH), media_type="application/pdf", filename="IRPG-PMS461.pdf", headers={"Cache-Control": "private, max-age=86400"})



@router.get("/benchmark-keys")
async def benchmark_keys(user: dict = Depends(require_role(OFFICERS))):
    return [{"key": k, "label": v} for k, v in BENCHMARKS]

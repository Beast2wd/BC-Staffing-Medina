"""Tactical Worksheet — ICS command board (Phase 1: incidents, units, groups, timer, timeline)."""
from fastapi import APIRouter, HTTPException, Depends
from pydantic import BaseModel
from typing import Optional, List
from datetime import datetime, timezone
import uuid

from database import db
from auth import require_role, get_shift_for_date
from models import UserRole
from tenant_utils import add_tenant_to_query, get_tenant_id

router = APIRouter(prefix="/tactical", tags=["tactical"])

OFFICERS = [UserRole.ADMIN, UserRole.BATTALION_CHIEF, UserRole.CAPTAIN, UserRole.LIEUTENANT]
SETTINGS_EDITORS = [UserRole.ADMIN, UserRole.BATTALION_CHIEF]

TEMPLATES = {
    "standard": ["Staging", "Fire Attack", "Search & Rescue", "Ventilation", "Water Supply", "RIT", "Rehab", "Medical", "Division A", "Division B", "Division C", "Division D"],
    "minimal": ["Staging", "Fire Attack", "Search", "RIT", "Rehab"],
}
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


async def get_settings(tenant_id: Optional[str]) -> dict:
    s = await db.tactical_settings.find_one({"tenant_id": tenant_id}, {"_id": 0}) or {}
    return {**DEFAULT_SETTINGS, **s}


async def load_incident(incident_id: str, user: dict) -> dict:
    doc = await db.tactical_incidents.find_one(add_tenant_to_query({"id": incident_id}, user))
    if not doc:
        raise HTTPException(status_code=404, detail="Incident not found")
    return clean(doc)


async def save(inc: dict, user: dict, log: Optional[dict] = None) -> dict:
    if log:
        inc.setdefault("timeline", []).append(log)
    inc["updated_at"] = now_iso()
    await db.tactical_incidents.update_one(add_tenant_to_query({"id": inc["id"]}, user), {"$set": {k: v for k, v in inc.items() if k != "_id"}})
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
    incident_type: str = "Structure Fire"
    alarm_level: int = 1
    template: str = "standard"
    start_timer: bool = True
    ic_name: Optional[str] = None


class IncidentPatch(BaseModel):
    address: Optional[str] = None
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
    return {k: inc.get(k) for k in ("id", "number", "address", "incident_type", "alarm_level", "status", "ic_name", "strategy", "created_at", "started_at", "ended_at", "date")} | {
        "units_on_scene": sum(1 for u in units if u.get("status") in ("staging", "assigned")),
        "personnel_on_scene": sum(u.get("crew_count", 0) for u in units if u.get("status") in ("staging", "assigned")),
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
    year = datetime.now(timezone.utc).year
    count = await db.tactical_incidents.count_documents({"tenant_id": tenant_id, "created_at": {"$gte": f"{year}-01-01"}})
    ts = now_iso()
    by = who(user)
    inc = {
        "id": str(uuid.uuid4()), "tenant_id": tenant_id, "number": f"{year}-{count + 1:04d}", "date": data.date,
        "address": data.address.strip(), "incident_type": data.incident_type, "alarm_level": data.alarm_level,
        "ic_name": data.ic_name or by, "ic_user_id": user.get("id"), "status": "active", "strategy": None,
        "command_post": None, "tactical_channel": None, "par_interval_min": settings["par_interval_min"],
        "created_at": ts, "started_at": ts if data.start_timer else None, "ended_at": None, "shift": get_shift_for_date(data.date),
        "groups": [{"id": str(uuid.uuid4()), "name": n, "supervisor": None, "channel": None, "order": i} for i, n in enumerate(names)],
        "units": await worksheet_units(data.date, user),
        "timeline": [entry("board", f"Command board opened by {by}" + (f" — {data.address.strip()}" if data.address.strip() else ""), by)],
        "benchmarks": [], "par_runs": [], "updated_at": ts,
    }
    if data.start_timer:
        inc["timeline"].append(entry("timer", "Incident timer started", by))
    await db.tactical_incidents.insert_one(dict(inc))
    return clean(inc)


@router.get("/incidents/{incident_id}")
async def read_incident(incident_id: str, user: dict = Depends(require_role(OFFICERS))):
    return await load_incident(incident_id, user)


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
        log = entry("strategy", f"Strategy: {upd['strategy'].upper()}", who(user))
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
    inc = await load_incident(incident_id, user)
    if inc.get("status") == "closed":
        return inc
    ts = now_iso()
    inc["ended_at"] = ts
    inc["status"] = "closed"
    for u in inc.get("units", []):
        if u.get("status") in ("staging", "assigned"):
            u["status"] = "released"
            u["released_at"] = ts
    mins = None
    if inc.get("started_at"):
        mins = int((datetime.fromisoformat(ts) - datetime.fromisoformat(inc["started_at"])).total_seconds() // 60)
    return await save(inc, user, entry("tapout", "Incident TAPPED OUT — command terminated" + (f" after {mins} min" if mins is not None else ""), who(user)))


@router.post("/incidents/{incident_id}/reopen")
async def reopen(incident_id: str, user: dict = Depends(require_role(OFFICERS))):
    inc = await load_incident(incident_id, user)
    inc["status"], inc["ended_at"] = "active", None
    return await save(inc, user, entry("board", "Incident reopened", who(user)))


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
    upd = {k: v for k, v in data.model_dump().items() if v is not None}
    log = entry("group", f"{g['name']} supervisor: {upd['supervisor']}", who(user)) if upd.get("supervisor") and upd["supervisor"] != g.get("supervisor") else None
    g.update(upd)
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
    label = f"{u.get('agency') + ' ' if u.get('agency') else ''}{u['name']}"
    ts = now_iso()
    if data.group_id == "released" or data.status == "released":
        u.update(group_id=None, status="released", released_at=ts)
        text = f"{label} released from incident"
    elif data.group_id is None:
        u.update(group_id=None, status="available")
        text = f"{label} removed from board (available)"
    else:
        g = next((g for g in inc["groups"] if g["id"] == data.group_id), None)
        if not g:
            raise HTTPException(status_code=404, detail="Group not found")
        prev = next((x["name"] for x in inc["groups"] if x["id"] == u.get("group_id")), None)
        u.update(group_id=g["id"], status="staging" if g["name"].lower() == "staging" else "assigned", assigned_at=ts, arrived_at=u.get("arrived_at") or ts)
        text = f"{label} → {g['name']}" + (f" (from {prev})" if prev and prev != g["name"] else "")
    return await save(inc, user, entry("assign", text, who(user)))


@router.post("/incidents/{incident_id}/notes")
async def add_note(incident_id: str, data: NoteBody, user: dict = Depends(require_role(OFFICERS))):
    inc = await load_incident(incident_id, user)
    text = data.text.strip()
    if not text:
        raise HTTPException(status_code=400, detail="Note text required")
    return await save(inc, user, entry("note", text, who(user)))

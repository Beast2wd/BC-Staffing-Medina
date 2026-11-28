"""Tactical Worksheet — ICS command board (Phase 1: incidents, units, groups, timer, timeline)."""
from fastapi import Response, APIRouter, HTTPException, Depends, Body
from fastapi.responses import FileResponse
from pathlib import Path
import os
import re
from pydantic import BaseModel
from typing import Optional, List, Dict
from datetime import datetime, timezone, timedelta
import io
import uuid

from database import db
from auth import require_role, get_current_user, get_shift_for_date, hash_password, verify_password
from features import feature_gate, feature_on, require_feature
from models import UserRole
from tenant_utils import add_tenant_to_query, get_tenant_id
from websocket_manager import manager
from services import erg_service, niosh_service, pubchem_service
from services.hazmat_worksheet import build_hazmat_worksheet, HAZMAT_POSITIONS
from services.brush_worksheet import build_brush_worksheet
from services.structure_worksheet import build_structure_worksheet
from services.mvc_worksheet import build_mvc_worksheet
from services.vehicle_rescue import lookup_vehicle_rescue, cached_sheet
from services.seat_reconcile import reconcile_open_seats

router = APIRouter(prefix="/tactical", tags=["tactical"])

OFFICERS = [UserRole.ADMIN, UserRole.BATTALION_CHIEF, UserRole.CAPTAIN, UserRole.LIEUTENANT]
SETTINGS_EDITORS = [UserRole.ADMIN, UserRole.BATTALION_CHIEF]
COMMAND_ACCESS = ("all", "officers")  # who may open / run a command board (admin setting; default every rank)


async def can_run_board(user: dict) -> bool:
    if user.get("_is_super_admin") or user.get("role") in OFFICERS:
        return True
    return (await get_settings(get_tenant_id(user))).get("command_access", "all") == "all"


async def require_runner(user: dict = Depends(get_current_user)) -> dict:
    """Board runner: officers always; every rank when the department's Command Board access is set to all ranks."""
    if not await can_run_board(user):
        raise HTTPException(status_code=403, detail="Running the command board is limited to officers (Lt and above) by your department's settings")
    return user

TEMPLATES = {  # order = order shown under "Board layout"
    "minimal": ["Staging", "Fire Attack", "Search", "RIT", "Rehab"],
    "standard": ["Staging", "Division A", "Division B", "Division C", "Division D", "Search & Rescue", "Ventilation", "Water Supply", "RIT", "Rehab", "Medical"],
    "brush": ["Staging", "Left Flank", "Right Flank", "Head", "Structure Protection", "Water Supply / Tenders", "Lookout", "Rehab", "Medical"],
    "hazmat": ["Staging", "Hazmat Group / Entry", "RIT / Backup Team", "Decon", "Research & Monitoring", "Site Access / Isolation", "Medical / Rehab", "Protective Actions (Evac / Shelter)", "Fire Protection / Water Supply"],
    "mvc": ["Staging", "Extrication Group", "Medical Group / Triage", "Hazard Control / Fire", "Traffic / Blocking", "Transport", "LZ / Air Medical", "Rehab"],
}
BRUSH_TYPES = ("brush", "grass", "wildland", "vegetation")
HAZMAT_TYPES = ("hazmat", "hazardous", "chemical", "spill", "leak", "release")
MVC_TYPES = ("mvc", "mva", "extrication", "rollover", "pin-in", "pin in", "collision", "crash", "accident")


def is_brush(inc: dict) -> bool:
    return any(w in (inc.get("incident_type") or "").lower() for w in BRUSH_TYPES)


def is_hazmat(inc: dict) -> bool:
    return any(w in (inc.get("incident_type") or "").lower() for w in HAZMAT_TYPES)


def is_mvc(inc: dict) -> bool:
    """Brush and hazmat boards win over MVC when an incident type matches several keyword sets (e.g. 'hazmat spill from crash')."""
    return any(w in (inc.get("incident_type") or "").lower() for w in MVC_TYPES) and not is_hazmat(inc) and not is_brush(inc)


def new_hazmat_state() -> dict:
    return {"material": {}, "zones": {}, "ppe": {}, "tactics": {"checks": {}, "decon_plan": ""}, "comms": {"notifications": {}}, "entries": [], "weather_log": []}


def new_mvc_state() -> dict:
    return {"vehicles": [], "patients": [], "hazards": {}, "hazard_override": None, "override_log": [], "blocking": {}, "lz": {}}
DEFAULT_SETTINGS = {"command_access": "all", "par_interval_min": 30, "default_template": "standard", "custom_groups": [], "rit_clock_enabled": True, "rit_clock_min": 15, "rit_callouts_enabled": True,
                    "benchmark_order": {}, "hazmat_checklists": {}}  # board kind -> [benchmark keys] in the department's preferred order; hazmat position -> custom checklist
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


def is_rit_group(name: str) -> bool:
    """RIT / RIC / FAST — on hazmat boards the 'RIT / Backup Team' crew covers the RIT duties."""
    up = (name or "").upper()
    return up in ("RIT", "RIC", "FAST") or up.startswith("RIT ") or up.startswith("RIT/") or "RIT /" in up or "BACKUP" in up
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
    inc = clean(doc)
    h = inc.get("hazmat") or {}
    if (h.get("material") or {}).get("product") and h.get("niosh") is None:  # boards identified before the matcher improved
        h["niosh"] = await chem_lookup(h["material"].get("un"), h["material"]["product"])
    return inc


async def chem_lookup(un: Optional[str], product: str) -> dict:
    """NIOSH Pocket Guide entry, else PubChem numbers, else a 'missing' marker so we don't look it up on every load."""
    return niosh_service.find(un, product) or await pubchem_service.props(db, product) or {"missing": True, "name": product}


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
    rit_clock_enabled: Optional[bool] = None
    rit_clock_min: Optional[int] = None
    rit_callouts_enabled: Optional[bool] = None
    benchmark_order: Optional[Dict[str, List[str]]] = None
    hazmat_checklists: Optional[Dict[str, List[str]]] = None  # position key -> items (empty list = use default)
    command_access: Optional[str] = None  # all | officers — admin only


@router.get("/settings")
async def read_settings(user: dict = Depends(get_current_user)):
    return {**await get_settings(get_tenant_id(user)), "templates": TEMPLATES, "can_run": await can_run_board(user)}


@router.put("/settings")
async def write_settings(data: SettingsUpdate, user: dict = Depends(require_role(SETTINGS_EDITORS))):
    upd = {k: v for k, v in data.model_dump().items() if v is not None}
    if "command_access" in upd:
        if upd["command_access"] not in COMMAND_ACCESS:
            raise HTTPException(status_code=400, detail="command_access must be all or officers")
        if not (user.get("_is_super_admin") or user.get("role") == UserRole.ADMIN):
            raise HTTPException(status_code=403, detail="Only an admin can change who may run the command board")
    if "par_interval_min" in upd and (upd["par_interval_min"] < 10 or upd["par_interval_min"] % 10 or upd["par_interval_min"] > 120):
        raise HTTPException(status_code=400, detail="PAR interval must be 10–120 minutes in steps of 10")
    if "default_template" in upd and upd["default_template"] not in TEMPLATES and upd["default_template"] != "custom":
        raise HTTPException(status_code=400, detail="Unknown template")
    if "rit_clock_min" in upd and not 5 <= upd["rit_clock_min"] <= 60:
        raise HTTPException(status_code=400, detail="RIT air clock must be 5–60 minutes")
    if "hazmat_checklists" in upd:
        if any(k not in HAZMAT_POSITIONS for k in upd["hazmat_checklists"]):
            raise HTTPException(status_code=400, detail="Unknown hazmat position")
        upd["hazmat_checklists"] = {k: [s.strip()[:200] for s in v if s and s.strip()][:30] for k, v in upd["hazmat_checklists"].items()}
    if "benchmark_order" in upd:
        for kind, keys in upd["benchmark_order"].items():
            if kind not in BENCH_BY_KIND:
                raise HTTPException(status_code=400, detail=f"Unknown board kind {kind}")
            valid = {k for k, _ in BENCH_BY_KIND[kind]}
            if set(keys) != valid or len(keys) != len(valid):
                raise HTTPException(status_code=400, detail=f"{kind} order must list every benchmark exactly once")
    tenant_id = get_tenant_id(user)
    await db.tactical_settings.update_one({"tenant_id": tenant_id}, {"$set": {**upd, "tenant_id": tenant_id, "updated_at": now_iso(), "updated_by": who(user)}}, upsert=True)
    return {**await get_settings(tenant_id), "templates": TEMPLATES, "can_run": await can_run_board(user)}


# ---------- today's rigs & crews (same source as On Duty / Daily Worksheet / Day of Staffing) ----------
async def worksheet_units(date: str, user: dict) -> List[dict]:
    scope = add_tenant_to_query({}, user)
    stations = await db.stations.find(scope, {"_id": 0, "id": 1, "station_number": 1, "name": 1, "battalion_id": 1, "apparatus": 1}).to_list(1000)
    stations.sort(key=lambda s: str(s.get("station_number", "")).zfill(4))
    battalions = {b["id"]: b.get("name") for b in await db.battalions.find(scope, {"_id": 0, "id": 1, "name": 1}).to_list(200)}
    assigns = await db.apparatus_assignments.find({**scope, "date": date}, {"_id": 0}).to_list(2000)
    assigns = await reconcile_open_seats(date, scope, assigns)
    pids = {p for a in assigns for p in a.get("personnel_ids", []) if not p.startswith("pt-")}
    people = {p["id"]: p for p in await db.personnel.find({**scope, "id": {"$in": list(pids)}}, {"_id": 0, "id": 1, "name": 1, "rank": 1}).to_list(5000)}
    vols = {v["id"]: v for v in await db.volunteers.find({**scope, "id": {"$in": list(pids)}}, {"_id": 0, "id": 1, "name": 1}).to_list(2000)}
    by_rig = {(a["station_id"], a["apparatus_name"]): a for a in assigns}
    # Stations with no riding assignments today still get names: on-duty roster (minus leave/moved out, plus fill-ins/OT) on the primary rig.
    shift = get_shift_for_date(date, scope.get("tenant_id"))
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
            if not seated:
                # No riding assignments today: chiefs ride the station's Battalion / command vehicle, everyone else the primary rig
                chief_rig = next((r for r in rigs if re.match(r"\s*(battalion|bc\b|chief|command|car\b)", r, re.I)), None)
                is_chief = lambda c: bool(re.search(r"chief", str(c.get("rank") or ""), re.I))  # noqa: E731
                if chief_rig and rig == chief_rig:
                    crew, crew_source = [c for c in station_roster(s["id"]) if is_chief(c)], "roster"
                elif idx == 0:
                    crew, crew_source = [c for c in station_roster(s["id"]) if not (chief_rig and is_chief(c))], "roster"
            units.append({
                "id": str(uuid.uuid4()), "name": rig, "station_id": s["id"], "station_number": s.get("station_number"),
                "battalion": battalions.get(s.get("battalion_id")), "crew": crew, "crew_count": len(crew), "crew_source": crew_source,
                "source": "worksheet", "agency": None, "group_id": None, "status": "available", "assigned_at": None, "arrived_at": None,
            })
    return units


@router.get("/available-units")
async def available_units(date: str, user: dict = Depends(require_runner)):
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
    parent_id: Optional[str] = None   # place this assignment group under a division (one level deep)
    clear_parent: bool = False        # stand alone again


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
async def list_incidents(status: Optional[str] = None, limit: int = 50, user: dict = Depends(get_current_user)):
    """Every rank may watch the boards; only officers (Lt+) may open or run one."""
    q = add_tenant_to_query({}, user)
    if status:
        q["status"] = status
    docs = await db.tactical_incidents.find(q, {"_id": 0}).sort("created_at", -1).to_list(limit)
    return [summarize(d) for d in docs]


@router.get("/my-division")
async def my_division(user: dict = Depends(get_current_user)):
    """Where this member should land: the active board + division whose officer unit they're riding (division officer auto-landing)."""
    if not user.get("payroll_number"):
        return None
    me = await db.personnel.find_one(add_tenant_to_query({"payroll_number": user["payroll_number"]}, user), {"_id": 0, "id": 1})
    if not me:
        return None
    docs = await db.tactical_incidents.find(add_tenant_to_query({"status": "active"}, user), {"_id": 0, "id": 1, "address": 1, "number": 1, "groups": 1, "units": 1}).sort("created_at", -1).to_list(50)
    for inc in docs:
        units = {u["id"]: u for u in inc.get("units", []) if u.get("status") != "released"}
        for g in inc.get("groups", []):
            u = units.get(g.get("supervisor_unit_id"))
            if u and any(c.get("id") == me["id"] for c in u.get("crew", [])):
                return {"incident_id": inc["id"], "number": inc.get("number"), "address": inc.get("address"), "group_id": g["id"], "group_name": g["name"], "unit": ulabel(u)}
    return None


BOARD_FEATURE = {"structure": "tactical_structure", "hazmat": "tactical_hazmat", "brush": "tactical_wildland", "mvc": "tactical_vehicle_rescue"}


@router.post("/incidents")
async def create_incident(data: IncidentCreate, user: dict = Depends(require_runner)):
    tenant_id = get_tenant_id(user)
    settings = await get_settings(tenant_id)
    # Picking a type-specific layout with a mismatched incident type (e.g. "Structure Fire" + MVC layout) makes the board that type.
    sync_type = {"mvc": ("MVC / Extrication", is_mvc), "hazmat": ("Hazmat", is_hazmat), "brush": ("Brush / Grass Fire", is_brush)}.get(data.template)
    if sync_type and not sync_type[1]({"incident_type": data.incident_type}):
        data.incident_type = sync_type[0]
    kind = "mvc" if is_mvc({"incident_type": data.incident_type}) else "hazmat" if is_hazmat({"incident_type": data.incident_type}) else "brush" if is_brush({"incident_type": data.incident_type}) else "structure"
    await require_feature(user, BOARD_FEATURE[kind])
    names = TEMPLATES.get(data.template) or (settings.get("custom_groups") if data.template == "custom" else None) or TEMPLATES["standard"]
    if data.template == "standard" and any(w in data.incident_type.lower() for w in BRUSH_TYPES):
        names = TEMPLATES["brush"]  # brush/grass boards get flank-based divisions
    if data.template == "standard" and any(w in data.incident_type.lower() for w in HAZMAT_TYPES):
        names = TEMPLATES["hazmat"]  # hazmat boards get zone / entry / decon groups
    if data.template == "standard" and is_mvc({"incident_type": data.incident_type}):
        names = TEMPLATES["mvc"]  # MVC boards get extrication / triage / blocking / LZ groups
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
        "created_at": ts, "started_at": ts if data.start_timer else None, "ended_at": None, "shift": get_shift_for_date(data.date, tenant_id),
        "groups": [{"id": str(uuid.uuid4()), "name": n, "supervisor": None, "channel": None, "order": i} for i, n in enumerate(names)],
        "units": await worksheet_units(data.date, user),
        "timeline": [entry("board", f"Command board opened by {by}" + (f" — {data.address.strip()}" if data.address.strip() else ""), by)],
        "benchmarks": [], "par_runs": [], "mayday": None, "mayday_history": [], "strategy_history": [], "strategy_changed_at": None, "command_unit": None, "priority_focus": None, "updated_at": ts,
        "brush": {"checklist": {}, "weather_log": [], "briefing": {}} if any(w in data.incident_type.lower() for w in BRUSH_TYPES) else None,
        "hazmat": new_hazmat_state() if any(w in data.incident_type.lower() for w in HAZMAT_TYPES) else None,
        "mvc": new_mvc_state() if is_mvc({"incident_type": data.incident_type}) else None,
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
async def read_incident(incident_id: str, user: dict = Depends(get_current_user)):
    return public(await load_incident(incident_id, user))


@router.patch("/incidents/{incident_id}")
async def patch_incident(incident_id: str, data: IncidentPatch, user: dict = Depends(require_runner)):
    inc = await load_incident(incident_id, user)
    upd = {k: v for k, v in data.model_dump().items() if v is not None}
    if "strategy" in upd and upd["strategy"] not in STRATEGIES:
        raise HTTPException(status_code=400, detail="Strategy must be offensive, defensive or transitional")
    if "strategy" in upd and is_mvc(inc):
        raise HTTPException(status_code=400, detail="MVC / extrication boards do not use offensive / defensive strategy")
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
async def start_timer(incident_id: str, user: dict = Depends(require_runner)):
    inc = await load_incident(incident_id, user)
    if inc.get("status") != "active":
        raise HTTPException(status_code=400, detail="Incident is closed")
    restarted = bool(inc.get("started_at"))
    inc["started_at"] = now_iso()
    return await save(inc, user, entry("timer", "Incident timer restarted" if restarted else "Incident timer started", who(user)))


@router.post("/incidents/{incident_id}/tap-out")
async def tap_out(incident_id: str, user: dict = Depends(require_runner)):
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
async def terminate_command(incident_id: str, user: dict = Depends(require_runner)):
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
async def reopen(incident_id: str, user: dict = Depends(require_runner)):
    inc = await load_incident(incident_id, user)
    if inc.get("locked"):
        raise HTTPException(status_code=423, detail="Worksheet is locked — unlock it with the IC password first")
    inc["status"], inc["ended_at"] = "active", None
    return await save(inc, user, entry("board", "Incident reopened", who(user)))


class LockBody(BaseModel):
    password: str


@router.post("/incidents/{incident_id}/lock")
async def lock_incident(incident_id: str, data: LockBody, user: dict = Depends(require_runner)):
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
async def unlock_incident(incident_id: str, data: UnlockBody, user: dict = Depends(require_runner)):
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
async def delete_incident(incident_id: str, user: dict = Depends(require_runner)):
    inc = await load_incident(incident_id, user)
    if inc.get("locked"):
        raise HTTPException(status_code=423, detail="This worksheet is locked — unlock it on the board before deleting")
    await db.tactical_incidents.delete_one(add_tenant_to_query({"id": incident_id}, user))
    await db.tactical_ics_forms.delete_many(add_tenant_to_query({"incident_id": incident_id}, user))
    await db.tactical_locations.delete_many(add_tenant_to_query({"incident_id": incident_id}, user))
    try:
        await manager.broadcast({"type": "tactical_update", "incident_id": incident_id, "status": "deleted", "by": who(user), "event": "deleted"}, tenant_id=get_tenant_id(user))
    except Exception as e:
        print(f"tactical broadcast failed: {e}")
    return {"deleted": True, "id": incident_id}


# ---------- groups ----------
@router.post("/incidents/{incident_id}/groups")
async def add_group(incident_id: str, data: GroupCreate, user: dict = Depends(require_runner)):
    inc = await load_incident(incident_id, user)
    name = data.name.strip()
    if not name:
        raise HTTPException(status_code=400, detail="Group name required")
    inc["groups"].append({"id": str(uuid.uuid4()), "name": name, "supervisor": None, "channel": None, "order": len(inc["groups"])})
    return await save(inc, user, entry("group", f"Group created: {name}", who(user)))


class ReorderBody(BaseModel):
    order: List[str]  # group ids, siblings only (all top-level, or all children of one division)


@router.post("/incidents/{incident_id}/groups/reorder")
async def reorder_groups(incident_id: str, data: ReorderBody, user: dict = Depends(require_runner)):
    """IC arranges columns / division blocks. Only the listed siblings are renumbered; everything else keeps its place."""
    inc = await load_incident(incident_id, user)
    by_id = {g["id"]: g for g in inc["groups"]}
    ids = [i for i in data.order if i in by_id]
    if len(ids) < 2:
        raise HTTPException(status_code=400, detail="Give at least two groups to reorder")
    parents = {by_id[i].get("parent_id") for i in ids}
    if len(parents) > 1:
        raise HTTPException(status_code=400, detail="Only columns at the same level can be reordered together")
    slots = sorted(by_id[i].get("order", 0) for i in ids)
    for slot, i in zip(slots, ids):
        by_id[i]["order"] = slot
    return await save(inc, user, entry("group", "Board columns rearranged: " + " · ".join(by_id[i]["name"] for i in ids), who(user)))


@router.patch("/incidents/{incident_id}/groups/{group_id}")
async def patch_group(incident_id: str, group_id: str, data: GroupPatch, user: dict = Depends(require_runner)):
    inc = await load_incident(incident_id, user)
    g = next((g for g in inc["groups"] if g["id"] == group_id), None)
    if not g:
        raise HTTPException(status_code=404, detail="Group not found")
    upd = {k: v for k, v in data.model_dump().items() if v is not None and k not in ("supervisor_unit_id", "clear_supervisor", "parent_id", "clear_parent")}
    log = entry("group", f"{g['name']} supervisor: {upd['supervisor']}", who(user)) if upd.get("supervisor") and upd["supervisor"] != g.get("supervisor") else None
    g.update(upd)
    if data.clear_parent and g.get("parent_id"):
        prev = next((x["name"] for x in inc["groups"] if x["id"] == g["parent_id"]), "its division")
        g["parent_id"] = None
        log = entry("group", f"{g['name']} now stands alone (was under {prev})", who(user))
    elif data.parent_id:
        parent = next((x for x in inc["groups"] if x["id"] == data.parent_id), None)
        if not parent or parent["id"] == g["id"]:
            raise HTTPException(status_code=404, detail="Division not found")
        if parent.get("parent_id"):
            raise HTTPException(status_code=400, detail=f"{parent['name']} is itself under a division — divisions are one level deep")
        if any(x.get("parent_id") == g["id"] for x in inc["groups"]):
            raise HTTPException(status_code=400, detail=f"{g['name']} already has groups under it — move those out first")
        if parent["name"].lower() == "staging" or g["name"].lower() == "staging":
            raise HTTPException(status_code=400, detail="Staging can't be placed under a division")
        g["parent_id"] = parent["id"]
        log = entry("group", f"{g['name']} placed under {parent['name']}", who(user))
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
async def delete_group(incident_id: str, group_id: str, user: dict = Depends(require_runner)):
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
    for x in inc["groups"]:
        if x.get("parent_id") == group_id:
            x["parent_id"] = None
    return await save(inc, user, entry("group", f"Group removed: {g['name']}" + (" — units moved to Staging" if staging else ""), who(user)))


# ---------- outside-agency requests (structure / MVC boards): law enforcement traffic control, fire marshal, Red Cross ----------
AGENCY_REQUESTS = {"le_traffic": "Law Enforcement — Traffic Control", "fire_marshal": "Arson / Fire Marshal", "red_cross": "Red Cross"}
REQUEST_STEPS = ("requested", "on_scene")


@router.post("/incidents/{incident_id}/requests/{key}/toggle")
async def toggle_agency_request(incident_id: str, key: str, user: dict = Depends(require_runner)):
    """Tap 1: REQUESTED (stamped). Tap 2: ON SCENE. Tap 3: cleared. Every step hits the timeline."""
    inc = await load_incident(incident_id, user)
    if key not in AGENCY_REQUESTS:
        raise HTTPException(status_code=404, detail="Unknown request")
    if inc.get("status") != "active":
        raise HTTPException(status_code=400, detail="Incident is closed")
    reqs = inc.setdefault("agency_requests", {})
    cur = reqs.get(key)
    label = AGENCY_REQUESTS[key]
    if not cur:
        reqs[key] = {"step": "requested", "requested_at": now_iso(), "by": who(user)}
        log = entry("note", f"REQUESTED — {label}", who(user))
    elif cur.get("step") == "requested":
        cur.update({"step": "on_scene", "on_scene_at": now_iso()})
        log = entry("note", f"ON SCENE — {label}", who(user))
    else:
        del reqs[key]
        log = entry("note", f"Request cleared — {label}", who(user))
    return await save(inc, user, log)


# ---------- ICS expansion positions beside the IC: Operations, Safety, Accountability, PIO / Liaison ----------
ICS_POSITIONS = {"operations": "Operations", "safety": "Safety Officer", "accountability": "Accountability", "pio": "Public Information / Liaison"}


class PositionBody(BaseModel):
    unit_id: Optional[str] = None   # a unit already on the board
    name: Optional[str] = None      # or a typed name; both empty → clear the slot


@router.post("/incidents/{incident_id}/positions/{key}")
async def set_ics_position(incident_id: str, key: str, data: PositionBody, user: dict = Depends(require_runner)):
    inc = await load_incident(incident_id, user)
    if key not in ICS_POSITIONS:
        raise HTTPException(status_code=404, detail="Unknown ICS position")
    return await assign_position(inc, inc.setdefault("ics_positions", {}), key, ICS_POSITIONS[key], data, user)


async def assign_position(inc: dict, positions: dict, key: str, label: str, data: PositionBody, user: dict, prefix: str = "", mirror=None):
    """Shared by ICS command staff and Hazmat Group positions: unit on the board or a typed name; {} clears; every change is a timeline entry.
    `mirror(inc, name, unit_id)` lets the caller reflect the holder elsewhere (hazmat → column officer); called with (None, None) on clear."""
    if inc.get("status") != "active":
        raise HTTPException(status_code=400, detail="Incident is closed")
    prev = positions.get(key)
    name = (data.name or "").strip()
    unit_id = None
    if data.unit_id:
        u = next((x for x in inc.get("units", []) if x["id"] == data.unit_id), None)
        if not u:
            raise HTTPException(status_code=404, detail="Unit not found")
        if u.get("status") == "released":
            raise HTTPException(status_code=400, detail=f"{ulabel(u)} was released from the incident")
        name, unit_id = ulabel(u), u["id"]
    if not name:
        if not prev:
            raise HTTPException(status_code=400, detail="Pick a unit or type a name")
        del positions[key]
        extra = mirror(inc, None, None) if mirror else ""
        return await save(inc, user, entry("command", f"{prefix}{label.upper()} cleared — was {prev['name']}{extra or ''}", who(user)))
    if prev and prev.get("name") == name and prev.get("unit_id") == unit_id:
        return public(inc)
    positions[key] = {"name": name, "unit_id": unit_id, "since": now_iso(), "by": who(user)}
    text = f"{prefix}{label.upper()} — {prev['name']} to {name}" if prev else f"{prefix}{label.upper()} — {name} assigned"
    extra = mirror(inc, name, unit_id) if mirror else ""
    return await save(inc, user, entry("command", text + (extra or ""), who(user)))


# ---------- Hazmat Group organization (FOG-style positions + per-position checklists; wording is ours, Admin-editable) ----------
DEFAULT_HAZMAT_CHECKLISTS = {
    "hmgs": ["Report to IC — confirm objectives, strategy (offensive / defensive) and hazmat tactical channel", "Confirm zones, upwind command post and entry point with Access Control",
             "Assign Entry, Backup, Decon, Research and Hazmat Safety; brief each leader", "Approve product ID, hazard/risk assessment and PPE level before any entry",
             "Verify decon corridor is set and staffed before Entry crosses the hot line", "Hold entry briefing: objectives, time limits, air, emergency signals, abort criteria",
             "Track entry / backup air clocks and decon status; call PAR with IC", "Coordinate notifications (CHEMTREC, state, EPA, facility) through IC",
             "Terminate: turnover, debrief, exposure records, documentation"],
    "entry": ["Receive briefing: objectives, product, PPE level, time limit, abort signals", "Team size minimum two; names, air start and time in on the Entry Log",
              "Pre-entry vitals recorded and cleared by Medical", "Tools, meters and radios checked; backup team suited and ready", "Confirm decon corridor ready before crossing the hot line",
              "Work the objective; report progress and readings every 5 minutes", "Leave hot zone at alarm or time limit — never run the air down", "Enter decon; post-entry vitals; report findings to HMGS and Research"],
    "backup": ["Same PPE level as Entry, suited and on air-ready at the hot line", "Know Entry's objective, route and emergency signals", "Monitor Entry's radio traffic and air clock",
               "Rescue tools staged (drag devices, spare bottle, EMS at decon)", "Rotate to Entry only on HMGS order; a new Backup must be in place first"],
    "decon": ["Set the corridor in the warm zone: hot line → gross → technical → PPE doff → medical", "Decon staffed and in PPE one level below Entry (minimum)",
              "Decon solution / water supply and runoff containment in place", "Emergency decon ready before the first entry", "Stamp each member through decon; hold anyone over the decon clock",
              "Bag and tag contaminated PPE, tools and evidence", "Decon team decons last; document everything used"],
    "research": ["Confirm product ID from two sources (placard / UN, papers, labels, meters)", "Pull NIOSH, ERG and SDS; flash point, LEL, IDLH, vapor density, reactivity",
                 "Set ERG isolation / protective-action distances with current wind", "Recommend PPE level and air time to HMGS", "Advise on meter action levels and decon solution",
                 "Monitor weather changes and re-run the plume if wind shifts", "Record exposure data for every member who entered"],
    "hmso": ["Review the entry plan — stop any entry that is not safe", "Verify PPE, air, vitals and decon before each entry", "Walk the zones: hot line marked, warm/cold boundaries, egress clear",
             "Monitor heat stress, air clocks and rehab holds", "Authority to call ABORT / evacuation — confirm signals with all teams", "Report safety concerns to HMGS and IC"],
    "access": ["Single entry / exit point on the hot line, upwind, marked", "Log every person in and out: name, time, air, assignment", "Check PPE and briefing status before letting anyone in",
               "No one enters without Backup and Decon ready", "Count on every PAR; report to HMGS", "Keep media, bystanders and non-essential responders out of the warm zone"],
}


def effective_hazmat_checklists(settings: dict) -> dict:
    custom = settings.get("hazmat_checklists") or {}
    return {k: (custom.get(k) or DEFAULT_HAZMAT_CHECKLISTS[k]) for k in HAZMAT_POSITIONS}


@router.get("/hazmat/checklists")
async def hazmat_checklists(user: dict = Depends(get_current_user)):
    return {"positions": HAZMAT_POSITIONS, "checklists": effective_hazmat_checklists(await get_settings(get_tenant_id(user))), "defaults": DEFAULT_HAZMAT_CHECKLISTS}


@router.post("/incidents/{incident_id}/hazmat/positions/{key}")
async def set_hazmat_position(incident_id: str, key: str, data: PositionBody, user: dict = Depends(require_runner)):
    inc = await load_incident(incident_id, user)
    if key not in HAZMAT_POSITIONS:
        raise HTTPException(status_code=404, detail="Unknown hazmat position")
    h = hazmat_state(inc)
    positions = h.setdefault("positions", {})
    col = hazmat_column(inc, key)
    prev_holder = dict(positions.get(key) or {})

    def holds_column(p: dict) -> bool:
        return bool(p) and ((p.get("unit_id") and col.get("supervisor_unit_id") == p["unit_id"]) or (not p.get("unit_id") and col.get("supervisor") == p.get("name")))

    def mirror(inc_, name, unit_id):
        if key == "hmso":  # Hazmat Safety fills the ICS Safety Officer slot beside Operations
            ics = inc_.setdefault("ics_positions", {})
            cur = ics.get("safety") or {}
            if name is None:
                if cur and cur.get("name") == prev_holder.get("name"):
                    del ics["safety"]
                    return "; ICS Safety Officer cleared"
                return ""
            ics["safety"] = {"name": name, "unit_id": unit_id, "since": now_iso(), "by": who(user)}
            return "; ICS Safety Officer"
        if not col:
            return ""
        if name is None:  # position cleared → drop the column officer only if that holder still sits there
            if holds_column(prev_holder):
                col["supervisor_unit_id"], col["supervisor"] = None, None
                return f"; {col['name']} officer cleared"
            return ""
        if key == "entry" and holds_column(positions.get("hmgs") or {}):
            return ""  # the Group Supervisor keeps the Hazmat Group column; Entry Leader works under them
        set_column_officer(inc_, col, name, unit_id)
        return f"; {col['name']} officer"

    return await assign_position(inc, positions, key, HAZMAT_POSITIONS[key], data, user, prefix="HAZMAT ", mirror=mirror)


HAZMAT_COLUMN_KEYWORDS = {"hmgs": ("hazmat group", "entry"), "entry": ("entry", "hazmat group"), "backup": ("backup", "rit"), "decon": ("decon",),
                          "research": ("research", "monitoring", "science"), "access": ("access", "isolation")}


def hazmat_column(inc: dict, key: str) -> Optional[dict]:
    """Board column a Hazmat Group position runs (Decon Leader → Decon column …); Hazmat Safety has no column."""
    for kw in HAZMAT_COLUMN_KEYWORDS.get(key, ()):
        g = next((g for g in inc.get("groups", []) if kw in g["name"].lower()), None)
        if g:
            return g
    return None


def set_column_officer(inc: dict, g: dict, name: str, unit_id: Optional[str]):
    """Same rules as Set officer on the column: a board unit moves into the column (chief units stay put); a typed name is shown as-is."""
    ts = now_iso()
    if unit_id:
        u = next(x for x in inc["units"] if x["id"] == unit_id)
        if u.get("group_id") != g["id"] and not is_chief_unit(u):
            if u.get("status") == "command":
                inc["command_unit"] = None
            clear_officer(inc, u["id"])
            u.update(group_id=g["id"], status="assigned", assigned_at=ts, arrived_at=u.get("arrived_at") or ts)
        for other in inc["groups"]:
            if other.get("supervisor_unit_id") == unit_id and other["id"] != g["id"]:
                other["supervisor_unit_id"], other["supervisor"] = None, None
    g["supervisor_unit_id"], g["supervisor"], g["supervisor_since"] = unit_id, name, ts


class CheckBody(BaseModel):
    done: bool = True


@router.post("/incidents/{incident_id}/hazmat/checks/{key}/{idx}")
async def hazmat_check(incident_id: str, key: str, idx: int, data: CheckBody, user: dict = Depends(get_current_user)):
    """Position checklist tick — the member holding the position may be a firefighter, so any signed-in user on an active board."""
    inc = await load_incident(incident_id, user)
    if key not in HAZMAT_POSITIONS:
        raise HTTPException(status_code=404, detail="Unknown hazmat position")
    if inc.get("status") != "active":
        raise HTTPException(status_code=400, detail="Incident is closed")
    items = effective_hazmat_checklists(await get_settings(get_tenant_id(user)))[key]
    if not 0 <= idx < len(items):
        raise HTTPException(status_code=404, detail="Checklist item not found")
    checks = hazmat_state(inc).setdefault("checks", {}).setdefault(key, {})
    if data.done:
        checks[str(idx)] = {"at": now_iso(), "by": who(user)}
        return await save(inc, user, entry("hazmat", f"{HAZMAT_POSITIONS[key]}: ✓ {items[idx]}", who(user)))
    checks.pop(str(idx), None)
    return await save(inc, user)


# ---------- units ----------
@router.post("/incidents/{incident_id}/units")
async def add_unit(incident_id: str, data: ManualUnit, user: dict = Depends(require_runner)):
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
async def assign_unit(incident_id: str, unit_id: str, data: AssignBody, user: dict = Depends(require_runner)):
    inc = await load_incident(incident_id, user)
    if inc.get("status") != "active":
        raise HTTPException(status_code=400, detail="Incident is closed")
    u = next((u for u in inc["units"] if u["id"] == unit_id), None)
    if not u:
        raise HTTPException(status_code=404, detail="Unit not found")
    label = ulabel(u)
    ts = now_iso()
    notes = []
    was_rit = rit_staffed(inc)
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
    inc.setdefault("timeline", []).append(entry("assign", text, who(user)))
    rit_log = stamp_rit_established(inc, user, label) if u.get("status") == "assigned" and is_rit_group(next((g["name"] for g in inc["groups"] if g["id"] == u.get("group_id")), "")) else None
    if not rit_log and was_rit and not rit_staffed(inc) and any(b["key"] == "rit" for b in inc.get("benchmarks", [])):
        rit_log = entry("benchmark", "RIT VACANT — assign another company to RIT", who(user))
    return await save(inc, user, rit_log)


class TaskBody(BaseModel):
    task: Optional[str] = None


@router.post("/incidents/{incident_id}/units/{unit_id}/task")
async def set_unit_task(incident_id: str, unit_id: str, data: TaskBody, user: dict = Depends(require_runner)):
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
async def add_note(incident_id: str, data: NoteBody, user: dict = Depends(require_runner)):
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
async def geocode(q: str, lat: Optional[float] = None, lon: Optional[float] = None, user: dict = Depends(require_runner)):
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
async def reverse_geocode(lat: float, lon: float, user: dict = Depends(require_runner)):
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
BENCHMARKS = [("360", "360° Complete"), ("rit", "RIT Established"), ("supply", "Water Supply Established"), ("utilities", "Utilities Secured"), ("water", "Water on Fire"),
              ("primary", "Primary All Clear"), ("secondary", "Secondary All Clear"), ("control", "Under Control"), ("loss", "Loss Stopped")]
BENCH_LABEL = dict(BENCHMARKS)
# Brush / grass fire benchmarks — wildland tactics (anchor → flank → contain → mop-up → customer)
BRUSH_BENCHMARKS = [("recon", "Recon Done"), ("life", "Life Safety Addressed"), ("anchor", "Anchor Point Established"), ("flanks", "All Flanks Contained"),
                    ("mopup", "Mop-Up Done"), ("customer", "Customer OK")]
BRUSH_LABEL = dict(BRUSH_BENCHMARKS)
# Hazmat benchmarks — the Eight-Step Process (site management → identify → assess → PPE → coordinate → objectives → decon → terminate)
HAZMAT_BENCHMARKS = [("isolate", "Site Management & Control"), ("identify", "Identify the Problem"), ("assess", "Hazard & Risk Assessment"), ("rit", "RIT Established"), ("ppe", "Select PPE"),
                     ("notify", "Information & Resource Coordination"), ("control", "Implement Response Objectives"), ("decon", "Decontamination"), ("terminate", "Termination"), ("turnover", "Scene Turned Over")]
HAZMAT_LABEL = dict(HAZMAT_BENCHMARKS)
# MVC / extrication benchmarks — size-up → stabilize → access → disentangle → extricate → control (targets in minutes from dispatch)
MVC_BENCHMARKS = [("sizeup", "Size-Up Complete"), ("stabilized", "Vehicle Stabilized"), ("access", "Patient Access"), ("disentangle", "Disentanglement Done"),
                  ("extricated", "All Patients Extricated"), ("control", "Under Control / Terminated")]
MVC_LABEL = dict(MVC_BENCHMARKS)
BENCH_BY_KIND = {"structure": BENCHMARKS, "hazmat": HAZMAT_BENCHMARKS, "brush": BRUSH_BENCHMARKS, "mvc": MVC_BENCHMARKS}


def bench_kind(inc: dict) -> str:
    return "brush" if is_brush(inc) else "hazmat" if is_hazmat(inc) else "mvc" if is_mvc(inc) else "structure"


def ordered_bench(bench: list, order: Optional[list]) -> list:
    """Department order applies only while it still covers the same benchmark set; a stale order (benchmarks added / renamed) falls back to the default."""
    if not order or set(order) != {k for k, _ in bench}:
        return list(bench)
    by = dict(bench)
    return [(k, by[k]) for k in order if k in by] + [(k, v) for k, v in bench if k not in order]
BRUSH_CHECKLIST = [("iap", "IAP communicated"), ("staging", "Staging area established"), ("preplans", "Pre-plans / IRPG used"), ("weather", "Weather updates to all personnel"),
                   ("boundaries", "Division boundaries communicated"), ("lookouts", "Lookouts / patrol downwind"), ("complexity", "Incident complexity analysis done"),
                   ("origin", "Protect area of origin"), ("redflag", "Red-flag tactical pause (1330–1630)"), ("briefings", "Frequent briefings"), ("logistics", "Logistical support"),
                   ("projection", "30-minute projection")]
BRUSH_CHECK_LABEL = dict(BRUSH_CHECKLIST)
BRIEFING_FIELDS = ("situation", "mission", "communication", "service", "risk", "questions")


def bench_labels(inc: dict) -> dict:
    return BRUSH_LABEL if is_brush(inc) else HAZMAT_LABEL if is_hazmat(inc) else MVC_LABEL if is_mvc(inc) else BENCH_LABEL


def rit_staffed(inc: dict) -> bool:
    rit_ids = {g["id"] for g in inc.get("groups", []) if is_rit_group(g["name"])}
    return any(u.get("status") == "assigned" and u.get("group_id") in rit_ids for u in inc.get("units", []))


def stamp_rit_established(inc: dict, user: dict, label: str) -> Optional[dict]:
    """First company into RIT stamps the RIT Established benchmark (stays stamped; a vacant RIT is flagged on the board)."""
    if "rit" not in bench_labels(inc) or any(b["key"] == "rit" for b in inc.get("benchmarks", [])):
        return None
    inc.setdefault("benchmarks", []).append({"key": "rit", "label": bench_labels(inc)["rit"], "at": now_iso(), "by": who(user), "auto": True})
    return entry("benchmark", f"BENCHMARK — {bench_labels(inc)['rit']} — {label}", who(user))


def benchmark_blocker(inc: dict, key: str) -> Optional[str]:
    """Benchmarks are unlocked — the IC can stamp any of them at any time (auto-stamps still fire from the worksheet)."""
    return None


class BenchBody(BaseModel):
    agency: Optional[str] = None  # hazmat "Scene Turned Over" — agency receiving the scene


@router.post("/incidents/{incident_id}/benchmarks/{key}/toggle")
async def toggle_benchmark(incident_id: str, key: str, body: Optional[BenchBody] = None, user: dict = Depends(require_runner)):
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
        agency = (body.agency or "").strip() if body else ""
        mark = {"key": key, "label": labels[key], "at": now_iso(), "by": who(user)}
        if agency:
            mark["agency"] = agency
        marks.append(mark)
        log = entry("benchmark", f"BENCHMARK — {labels[key]}" + (f" — to {agency}" if agency else ""), who(user))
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
    """Weather log: hazmat / brush keep it on their board state; every other board (structure fire, MVC) uses incident.weather with 30-min reminders off by default."""
    if is_hazmat(inc):
        return hazmat_state(inc)
    if is_brush(inc):
        return brush_state(inc)
    if not inc.get("weather"):
        inc["weather"] = {"weather_log": [], "weather_reminders_off": True}
    return inc["weather"]


def has_weather(inc: dict) -> bool:
    return True


@router.post("/incidents/{incident_id}/brush/checklist/{key}/toggle")
async def brush_check(incident_id: str, key: str, user: dict = Depends(require_runner)):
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
async def brush_weather(incident_id: str, data: WeatherObs, tz: int = 0, user: dict = Depends(require_runner)):
    inc = await load_incident(incident_id, user)
    if inc.get("status") != "active":
        raise HTTPException(status_code=400, detail="Incident is closed")
    obs = {k: (v or "").strip()[:40] or None for k, v in data.model_dump().items()}
    if not any(obs.values()):
        raise HTTPException(status_code=400, detail="Enter at least one reading")
    b = wx_state(inc)
    b["weather_log"].append({"id": str(uuid.uuid4()), "at": now_iso(), "by": who(user), **obs})
    weather_to_zones(inc, obs, tz)
    parts = [f"{k.upper() if k == 'rh' else k}: {v}" for k, v in obs.items() if v]
    return await save(inc, user, entry("note", "WEATHER — " + ", ".join(parts), who(user)))


class ReminderToggle(BaseModel):
    kind: str  # weather | par | all
    enabled: bool


@router.post("/incidents/{incident_id}/reminders")
async def toggle_reminders(incident_id: str, data: ReminderToggle, user: dict = Depends(require_runner)):
    """IC turns the 30-minute weather checks and/or PAR timer prompts off (or back on) — applies on every device."""
    inc = await load_incident(incident_id, user)
    if inc.get("status") != "active":
        raise HTTPException(status_code=400, detail="Incident is closed")
    if data.kind not in ("weather", "par", "all"):
        raise HTTPException(status_code=400, detail="kind must be weather, par or all")
    kinds = {"weather", "par"} if data.kind == "all" else {data.kind}
    if "weather" in kinds:
        wx_state(inc)["weather_reminders_off"] = not data.enabled
    if "par" in kinds:
        inc["par_reminders_off"] = not data.enabled
    label = {"weather": "Weather check reminders", "par": "PAR timer prompts"}
    what = " and ".join(label[k] for k in sorted(kinds))
    return await save(inc, user, entry("note", f"{what} turned {'back on' if data.enabled else 'off'}", who(user)))



@router.post("/incidents/{incident_id}/brush/weather/auto")
async def brush_weather_auto(incident_id: str, tz: int = 0, user: dict = Depends(require_runner)):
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
    weather_to_zones(inc, obs, tz, bool(cur.get("is_day", 1)))
    return await save(inc, user, entry("note", f"WEATHER (auto) — temp: {obs['temp']}, RH: {obs['rh']}, wind: {obs['wind']}" + (f", {obs['condition']}" if obs["condition"] else ""), who(user)))


@router.patch("/incidents/{incident_id}/brush/briefing")
async def brush_briefing(incident_id: str, data: BriefingPatch, user: dict = Depends(require_runner)):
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
    "tactics": ("decon_plan", "decon_warn", "decon_alert", "objectives"),
}
HAZMAT_ZONES = {"hot": "Hot zone (exclusion)", "warm": "Warm zone (decon corridor)", "cold": "Cold zone (support)"}
HAZMAT_TERMINATION = {"turnover": "Scene turnover briefing given", "debrief": "Crew debrief held", "docs": "Documentation complete"}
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


def auto_stamp(inc: dict, key: str, user: dict, note: str) -> Optional[dict]:
    """Stamp a benchmark from a worksheet action (once); returns the timeline entry or None if already stamped."""
    labels = bench_labels(inc)
    if key not in labels or any(b["key"] == key for b in inc.get("benchmarks", [])):
        return None
    inc.setdefault("benchmarks", []).append({"key": key, "label": labels[key], "at": now_iso(), "by": who(user), "auto": True})
    return entry("benchmark", f"BENCHMARK — {labels[key]} — {note}", who(user))


COMPASS = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"]


def downwind(wind: str) -> Optional[str]:
    m = re.match(r"\s*([NSEW]{1,3})\b", (wind or "").upper())
    return COMPASS[(COMPASS.index(m.group(1)) + 8) % 16] if m and m.group(1) in COMPASS else None


def is_daytime(tz_min: int, is_day: Optional[bool] = None) -> bool:
    if is_day is not None:
        return is_day
    hour = (datetime.now(timezone.utc) + timedelta(minutes=max(-840, min(840, tz_min)))).hour
    return 7 <= hour < 19


def _hwy(d: dict) -> Optional[dict]:
    t3 = d.get("table3") or []
    return next((r for r in t3 if re.search("highway", r["container"], re.I)), t3[0] if t3 else None)


def erg_isolation_text(d: dict) -> str:
    small, large, hwy = d.get("small") or {}, d.get("large") or {}, _hwy(d)
    if re.search("table 3", large.get("isolate") or "", re.I) and hwy:
        rail = next((r for r in d["table3"] if re.search("rail", r["container"], re.I)), hwy)
        big = f"Large spill: see Table 3 (hwy tank {hwy['isolate']}, rail car {rail['isolate']})"
    else:
        big = f"Large spill: isolate {large.get('isolate') or '—'}"
    return f"Small spill: isolate {small.get('isolate')} all directions · {big}"


def erg_protective_text(d: dict, day: bool) -> str:
    small, large, hwy = d.get("small") or {}, d.get("large") or {}, _hwy(d)
    now = "day" if day else "night"
    if re.search("table 3", large.get("day") or "", re.I) and hwy:
        big_now, big = hwy[now]["moderate"], f"Large (Table 3, hwy tank, moderate wind): {hwy['day']['moderate']} day / {hwy['night']['moderate']} night"
    else:
        big_now, big = large.get(now) or "—", f"Large: {large.get('day') or '—'} day / {large.get('night') or '—'} night"
    return f"NOW ({now.upper()}): small {small.get(now)} · large {big_now} downwind · Small: {small.get('day')} day / {small.get('night')} night · {big}"


async def erg_autofill(inc: dict, h: dict, user: dict, tz_min: int) -> Optional[dict]:
    """Product typed or picked → UN, guide, Table 1 isolation + protective-action distances (day/night by the clock)."""
    product = h["material"].get("product") or ""
    m = re.search(r"\bUN\s*(\d{4})\b", product, re.I)
    un = m.group(1) if m else None
    if not un:
        hits = erg_service.search(product, limit=10)
        exact = {x["un"] for x in hits if x["name"].strip().lower() == product.strip().lower()}
        uns = exact or {x["un"] for x in hits}
        un = uns.pop() if len(uns) == 1 else None
    h["niosh"] = await chem_lookup(un, product)
    if not un:
        return None
    base = erg_service.lookup(un)
    if not base:
        return None
    dist = await erg_service.distances(db, un)
    h["material"]["un"] = un
    h["material"]["guide"] = f"ERG Guide {base['guide']} — {base['guide_title']}{' · TIH / PIH' if base.get('tih') else ''}"
    h["erg"] = {"un": un, "dist": dist, "at": now_iso()}
    if not dist.get("small"):
        return entry("note", f"ERG — Guide {base['guide']} for UN {un}; no green-page distances — use the guide's Public Safety section", who(user))
    h["zones"]["isolation"] = erg_isolation_text(dist)
    h["zones"]["protective"] = erg_protective_text(dist, is_daytime(tz_min))
    return entry("note", f"ERG — Guide {base['guide']} + Table 1 distances filled for UN {un} ({'day' if is_daytime(tz_min) else 'night'} values)", who(user))


def weather_to_zones(inc: dict, obs: dict, tz_min: int, is_day: Optional[bool] = None) -> None:
    """Each weather stamp on a hazmat board refreshes the wind / downwind line and the day-night protective distance."""
    if not is_hazmat(inc):
        return
    h = hazmat_state(inc)
    if obs.get("wind"):
        dw = downwind(obs["wind"])
        h["zones"]["wind"] = f"{obs['wind']}" + (f" → downwind {dw}" if dw else "") + f" ({clock_hm(now_iso())})"
    dist = (h.get("erg") or {}).get("dist") or {}
    if dist.get("small"):
        h["zones"]["protective"] = erg_protective_text(dist, is_daytime(tz_min, is_day))


def clock_hm(iso: str) -> str:
    return datetime.fromisoformat(iso).strftime("%H:%MZ")


class MeterReading(BaseModel):
    lel: Optional[float] = None    # % LEL
    ppm: Optional[float] = None    # toxic reading for the identified product
    o2: Optional[float] = None     # % oxygen
    co: Optional[float] = None     # ppm
    h2s: Optional[float] = None    # ppm
    note: str = ""                 # location / meter


def meter_flags(r: dict, niosh: Optional[dict]) -> list:
    """Action levels: 10% LEL, product IDLH (NIOSH), O2 outside 19.5–23.5%, CO 35 ppm (NIOSH REL), H2S 10 ppm (NIOSH ceiling)."""
    f = []
    if r.get("lel") is not None and r["lel"] >= 10:
        f.append(f"{r['lel']:g}% LEL — above the 10% action level")
    idlh = niosh_service.num((niosh or {}).get("idlh")) if niosh and not niosh.get("missing") else None
    if r.get("ppm") is not None and idlh and r["ppm"] >= idlh:
        f.append(f"{r['ppm']:g} ppm — at/above IDLH {niosh['idlh']} ({niosh['name']})")
    if r.get("o2") is not None and not 19.5 <= r["o2"] <= 23.5:
        f.append(f"O2 {r['o2']:g}% — {'deficient' if r['o2'] < 19.5 else 'enriched'} (19.5–23.5% safe)")
    if r.get("co") is not None and r["co"] >= 35:
        f.append(f"CO {r['co']:g} ppm — above 35 ppm REL")
    if r.get("h2s") is not None and r["h2s"] >= 10:
        f.append(f"H2S {r['h2s']:g} ppm — above 10 ppm ceiling")
    return f


@router.post("/incidents/{incident_id}/hazmat/meter")
async def hazmat_meter(incident_id: str, data: MeterReading, user: dict = Depends(require_runner)):
    inc = await load_incident(incident_id, user)
    h = hazmat_state(inc)
    vals = {k: getattr(data, k) for k in ("lel", "ppm", "o2", "co", "h2s") if getattr(data, k) is not None}
    if not vals:
        raise HTTPException(status_code=400, detail="Enter at least one reading")
    r = {"id": str(uuid.uuid4()), "at": now_iso(), "by": who(user), "note": data.note.strip()[:120], **vals}
    r["flags"] = meter_flags(r, h.get("niosh"))
    h.setdefault("meters", []).append(r)
    parts = [f"{vals['lel']:g}% LEL" if "lel" in vals else None, f"{vals['ppm']:g} ppm" if "ppm" in vals else None, f"O2 {vals['o2']:g}%" if "o2" in vals else None,
             f"CO {vals['co']:g}" if "co" in vals else None, f"H2S {vals['h2s']:g}" if "h2s" in vals else None]
    text = "METER — " + " · ".join(p for p in parts if p) + (f" @ {r['note']}" if r["note"] else "") + (" — ⚠ " + "; ".join(r["flags"]) if r["flags"] else "")
    return await save(inc, user, entry("alert" if r["flags"] else "note", text, who(user)))


@router.delete("/incidents/{incident_id}/hazmat/meter/{reading_id}")
async def hazmat_meter_delete(incident_id: str, reading_id: str, user: dict = Depends(require_runner)):
    inc = await load_incident(incident_id, user)
    h = hazmat_state(inc)
    h["meters"] = [m for m in h.get("meters", []) if m["id"] != reading_id]
    return await save(inc, user)


@router.patch("/incidents/{incident_id}/hazmat/field")
async def hazmat_field(incident_id: str, data: HazmatField, tz: int = 0, user: dict = Depends(require_runner)):
    inc = await load_incident(incident_id, user)
    if data.field not in HAZMAT_FIELDS.get(data.section, ()):
        raise HTTPException(status_code=404, detail="Unknown hazmat field")
    h = hazmat_state(inc)
    h.setdefault(data.section, {})[data.field] = data.text.strip()[:600]
    log = None
    if data.section == "material" and data.field == "product" and h["material"]["product"]:
        erg_log = await erg_autofill(inc, h, user, tz)
        if erg_log:
            inc.setdefault("timeline", []).append(erg_log)
        log = auto_stamp(inc, "identify", user, h["material"]["product"])
    return await save(inc, user, log)


@router.post("/incidents/{incident_id}/hazmat/zones/{zone}/toggle")
async def hazmat_zone(incident_id: str, zone: str, user: dict = Depends(require_runner)):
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
        if all(z.get(k) for k in HAZMAT_ZONES):
            stamp = auto_stamp(inc, "isolate", user, "hot, warm and cold zones set")
            if stamp:
                inc.setdefault("timeline", []).append(log)
                log = stamp
    return await save(inc, user, log)


@router.post("/incidents/{incident_id}/hazmat/termination/{key}/toggle")
async def hazmat_termination(incident_id: str, key: str, user: dict = Depends(require_runner)):
    """Termination mini-checklist (turnover / debrief / documentation); all three stamp the Termination benchmark."""
    inc = await load_incident(incident_id, user)
    if inc.get("status") != "active":
        raise HTTPException(status_code=400, detail="Incident is closed")
    if key not in HAZMAT_TERMINATION:
        raise HTTPException(status_code=404, detail="Unknown termination item")
    t = hazmat_state(inc).setdefault("termination", {})
    if t.get(key):
        t[key] = None
        log = entry("note", f"Termination item cleared: {HAZMAT_TERMINATION[key]}", who(user))
    else:
        t[key] = {"at": now_iso(), "by": who(user)}
        log = entry("benchmark", f"TERMINATION — {HAZMAT_TERMINATION[key]}", who(user))
        if all(t.get(k) for k in HAZMAT_TERMINATION):
            stamp = auto_stamp(inc, "terminate", user, "turnover, debrief and documentation done")
            if stamp:
                inc.setdefault("timeline", []).append(log)
                log = stamp
    return await save(inc, user, log)


@router.patch("/incidents/{incident_id}/hazmat/ppe")
async def hazmat_ppe(incident_id: str, data: HazmatPpe, user: dict = Depends(require_runner)):
    inc = await load_incident(incident_id, user)
    if data.level not in HAZMAT_PPE:
        raise HTTPException(status_code=404, detail="PPE level must be A, B, C or D")
    h = hazmat_state(inc)
    prev = (h["ppe"].get(data.level) or {}).get("team", "")
    team = data.team.strip()[:200]
    h["ppe"][data.level] = {"team": team, "at": now_iso(), "by": who(user)} if team else None
    log = entry("note", f"PPE — Level {data.level}: {team}", who(user)) if team and team != prev else None
    if team:
        stamp = auto_stamp(inc, "ppe", user, f"Level {data.level}: {team}")
        if stamp:
            if log:
                inc.setdefault("timeline", []).append(log)
            log = stamp
    return await save(inc, user, log)


@router.post("/incidents/{incident_id}/hazmat/tactics/{key}/toggle")
async def hazmat_tactic(incident_id: str, key: str, user: dict = Depends(require_runner)):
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
async def hazmat_notify(incident_id: str, key: str, user: dict = Depends(require_runner)):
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
async def hazmat_entry_start(incident_id: str, data: HazmatEntry, user: dict = Depends(require_runner)):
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
    held = held_in_team(h, team)
    if held:
        raise HTTPException(status_code=400, detail=f"{held[0]['name']} is held from entry (rehab{': ' + held[0]['reason'] if held[0].get('reason') else ''}) — release the hold first")
    e = {"id": str(uuid.uuid4()), "team": team, "ppe": data.ppe, "air_min": data.air_min, "task": data.task.strip()[:200], "entered_at": now_iso(), "exited_at": None,
         "pre_vitals": None, "post_vitals": None, "by": who(user)}
    h["entries"].append(e)
    return await save(inc, user, entry("alarm", f"ENTRY — {team} into hot zone, Level {data.ppe}, {data.air_min}-min air" + (f" — {e['task']}" if e["task"] else ""), who(user)))


@router.post("/incidents/{incident_id}/hazmat/entry/{entry_id}/exit")
async def hazmat_entry_exit(incident_id: str, entry_id: str, user: dict = Depends(require_runner)):
    inc = await load_incident(incident_id, user)
    e = next((x for x in hazmat_state(inc)["entries"] if x["id"] == entry_id), None)
    if not e:
        raise HTTPException(status_code=404, detail="Entry not found")
    if e.get("exited_at"):
        raise HTTPException(status_code=400, detail="Team already out")
    e["exited_at"] = now_iso()
    mins = round((datetime.fromisoformat(e["exited_at"]) - datetime.fromisoformat(e["entered_at"])).total_seconds() / 60)
    return await save(inc, user, entry("par", f"EXIT — {e['team']} out of hot zone to decon after {mins} min", who(user)))


class VitalsMember(BaseModel):
    name: str = ""
    bp: str = ""
    pulse: Optional[int] = None
    resp: Optional[int] = None
    temp: Optional[float] = None
    spo2: Optional[int] = None
    hold: bool = False  # IC holds this member from further entry (rehab)


class VitalsBody(BaseModel):
    members: List[VitalsMember] = []
    clear: bool = False


class RehabHold(BaseModel):
    name: str
    reason: str = ""


def active_holds(h: dict) -> List[dict]:
    return [r for r in h.get("rehab_holds") or [] if not r.get("released_at")]


def add_hold(h: dict, name: str, reason: str, team: str, user: dict) -> Optional[dict]:
    name = name.strip()[:80]
    if not name or any(r["name"].lower() == name.lower() for r in active_holds(h)):
        return None
    r = {"id": str(uuid.uuid4()), "name": name, "reason": reason.strip()[:200], "team": team, "at": now_iso(), "by": who(user), "released_at": None, "released_by": None}
    h.setdefault("rehab_holds", []).append(r)
    return r


def held_in_team(h: dict, team: str) -> List[dict]:
    low = team.lower()
    return [r for r in active_holds(h) if re.search(r"\b" + re.escape(r["name"].lower()) + r"\b", low)]


@router.post("/incidents/{incident_id}/hazmat/rehab-hold")
async def hazmat_rehab_hold(incident_id: str, data: RehabHold, user: dict = Depends(require_runner)):
    inc = await load_incident(incident_id, user)
    if inc.get("status") != "active":
        raise HTTPException(status_code=400, detail="Incident is closed")
    r = add_hold(hazmat_state(inc), data.name, data.reason, "", user)
    if not r:
        raise HTTPException(status_code=400, detail="Enter a name — or that member is already held")
    return await save(inc, user, entry("alarm", f"REHAB HOLD — {r['name']} held from entry" + (f": {r['reason']}" if r["reason"] else ""), who(user)))


@router.post("/incidents/{incident_id}/hazmat/rehab-hold/{hold_id}/release")
async def hazmat_rehab_release(incident_id: str, hold_id: str, user: dict = Depends(require_runner)):
    inc = await load_incident(incident_id, user)
    r = next((x for x in hazmat_state(inc).get("rehab_holds") or [] if x["id"] == hold_id), None)
    if not r:
        raise HTTPException(status_code=404, detail="Hold not found")
    if r.get("released_at"):
        raise HTTPException(status_code=400, detail="Already released")
    r["released_at"], r["released_by"] = now_iso(), who(user)
    return await save(inc, user, entry("note", f"REHAB RELEASE — {r['name']} cleared for entry", who(user)))


def vitals_flags(m: dict) -> List[str]:
    """NFPA 1584-style rehab flags: pulse > 100, SBP > 160 or < 90, temp > 100.4 °F, SpO2 < 95 %."""
    flags = []
    sbp = re.match(r"\s*(\d{2,3})", m.get("bp") or "")
    if sbp and (int(sbp.group(1)) > 160 or int(sbp.group(1)) < 90):
        flags.append(f"BP {m['bp'].strip()}")
    if m.get("pulse") is not None and m["pulse"] > 100:
        flags.append(f"pulse {m['pulse']}")
    if m.get("temp") is not None and m["temp"] > 100.4:
        flags.append(f"temp {m['temp']:g}")
    if m.get("spo2") is not None and m["spo2"] < 95:
        flags.append(f"SpO2 {m['spo2']}%")
    return flags


@router.post("/incidents/{incident_id}/hazmat/entry/{entry_id}/vitals/{phase}")
async def hazmat_entry_vitals(incident_id: str, entry_id: str, phase: str, body: Optional[VitalsBody] = None, user: dict = Depends(require_runner)):
    """Pre / post-entry baseline vitals per team member; out-of-range values are flagged on the board, timeline and worksheet."""
    inc = await load_incident(incident_id, user)
    if phase not in ("pre", "post"):
        raise HTTPException(status_code=404, detail="phase must be pre or post")
    e = next((x for x in hazmat_state(inc)["entries"] if x["id"] == entry_id), None)
    if not e:
        raise HTTPException(status_code=404, detail="Entry not found")
    key = f"{phase}_vitals"
    if body is None or body.clear or not body.members:
        e[key] = None
        return await save(inc, user, entry("note", f"MEDICAL — {phase}-entry vitals cleared: {e['team']}", who(user)))
    members = []
    for m in body.members:
        d = m.model_dump()
        d["name"] = d["name"].strip()[:80]
        d["bp"] = d["bp"].strip()[:12]
        if not d["name"] and not any(d[k] not in (None, "") for k in ("bp", "pulse", "resp", "temp", "spo2")):
            continue
        d["flags"] = vitals_flags(d)
        members.append(d)
    if not members:
        raise HTTPException(status_code=400, detail="Enter at least one team member")
    e[key] = {"at": now_iso(), "by": who(user), "members": members}
    flagged = [f"{m['name'] or 'member'} ({', '.join(m['flags'])})" for m in members if m["flags"]]
    text = f"MEDICAL — {phase}-entry vitals: {e['team']}, {len(members)} member{'' if len(members) == 1 else 's'}" + (f" — FLAG: {'; '.join(flagged)}" if flagged else " — all within limits")
    held = [add_hold(hazmat_state(inc), m["name"], ", ".join(m["flags"]) or f"{phase}-entry vitals", e["team"], user) for m in members if m.get("hold")]
    for r in filter(None, held):
        inc.setdefault("timeline", []).append(entry("alarm", f"REHAB HOLD — {r['name']} held from entry" + (f": {r['reason']}" if r["reason"] else ""), who(user)))
    return await save(inc, user, entry("alarm" if flagged else "note", text, who(user)))


@router.post("/incidents/{incident_id}/hazmat/entry/{entry_id}/decon")
async def hazmat_entry_decon(incident_id: str, entry_id: str, user: dict = Depends(require_runner)):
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


@router.get("/incidents/{incident_id}/structure/worksheet.pdf")
async def structure_worksheet_pdf(incident_id: str, tz: int = 0, user: dict = Depends(get_current_user)):
    """One-page structure fire tactical worksheet for the command post clipboard, with the ICS 201 box-4 sketch when one exists."""
    inc = await load_incident(incident_id, user)
    if is_brush(inc) or is_hazmat(inc) or is_mvc(inc):
        raise HTTPException(status_code=400, detail="Use this board's own worksheet print")
    sketch = None
    try:
        from routes.ics_forms_routes import ATTACH_CODE, load_image
        from routes.platform_routes import get_object
        form = await db.tactical_ics_forms.find_one(add_tenant_to_query({"incident_id": incident_id, "code": ATTACH_CODE}, user), {"_id": 0, "attachments": 1, "map_attachment_id": 1})
        images = [a for a in (form or {}).get("attachments") or [] if a.get("content_type") != "application/pdf"]
        pick = next((a for a in images if a["id"] == (form or {}).get("map_attachment_id")), images[0] if images else None)
        if pick:
            data, _ = get_object(pick["storage_path"])
            out = io.BytesIO()
            load_image(data).save(out, format="PNG")
            sketch = out.getvalue()
    except Exception as e:  # a bad image must never block the worksheet
        print(f"structure worksheet sketch skipped: {e}")
    inc["_bench_order"] = ((await get_settings(get_tenant_id(user))).get("benchmark_order") or {}).get(bench_kind(inc))
    pdf = build_structure_worksheet(inc, max(-840, min(840, tz)), sketch)
    return Response(content=pdf, media_type="application/pdf", headers={"Content-Disposition": f'inline; filename="structure-worksheet-{inc.get("number", incident_id)}.pdf"'})


@router.get("/incidents/{incident_id}/brush/worksheet.pdf")
async def brush_worksheet_pdf(incident_id: str, tz: int = 0, user: dict = Depends(get_current_user)):
    """One-page brush / wildland tactical worksheet for the command post clipboard. `tz` = device minutes east of UTC."""
    inc = await load_incident(incident_id, user)
    brush_state(inc)
    inc["_bench_order"] = ((await get_settings(get_tenant_id(user))).get("benchmark_order") or {}).get(bench_kind(inc))
    pdf = build_brush_worksheet(inc, max(-840, min(840, tz)))
    return Response(content=pdf, media_type="application/pdf", headers={"Content-Disposition": f'inline; filename="brush-worksheet-{inc.get("number", incident_id)}.pdf"'})


@router.get("/incidents/{incident_id}/hazmat/worksheet.pdf")
async def hazmat_worksheet_pdf(incident_id: str, tz: int = 0, user: dict = Depends(get_current_user)):
    """One-page hazmat tactical worksheet for the command post clipboard. `tz` = device minutes east of UTC."""
    inc = await load_incident(incident_id, user)
    h = hazmat_state(inc)
    un = (h.get("material") or {}).get("un") or ""
    erg = {"info": None, "distances": None, "guide": []}
    if re.fullmatch(r"\d{4}", un) and (info := erg_service.lookup(un)):
        erg = {"info": info, "distances": await erg_service.distances(db, un), "guide": await erg_service.guide_text(info["guide"])}
    inc["_bench_order"] = ((await get_settings(get_tenant_id(user))).get("benchmark_order") or {}).get(bench_kind(inc))
    pdf = build_hazmat_worksheet(inc, max(-840, min(840, tz)), erg)
    return Response(content=pdf, media_type="application/pdf", headers={"Content-Disposition": f'inline; filename="hazmat-worksheet-{inc.get("number", incident_id)}.pdf"'})


# ---------- MVC / extrication panel: vehicles, hazard checklist, patients w/ entrapment clock, blocking plan, LZ ----------
MVC_HAZARDS = [("blocking", "Apparatus blocking / traffic control (workspace shielded)"), ("line", "Charged protection line deployed (1¾\" or dry chem)"),
               ("battery", "12V battery disconnected"), ("hv", "High-voltage system isolated (EV / hybrid)"), ("stab", "Vehicle stabilized (4-point crib / chocks / struts)"),
               ("srs", "SRS / airbag systems checked (peel & peek)"), ("glass", "Glass management completed"), ("fuel", "Fuel / fluid leaks controlled"), ("tools", "Tool staging area established (tarp, tools idled)")]
MVC_HAZARD_LABEL = dict(MVC_HAZARDS)
MVC_CRITICAL = ("blocking", "line", "battery", "stab", "srs")  # must be verified before cutting; "hv" joins the list when an EV / hybrid is on scene
MVC_FIELDS = {"blocking": ("plan", "apparatus", "upstream", "notes"), "lz": ("requested", "location", "contact", "eta", "unit")}
MVC_TRIAGE = ("", "R", "Y", "G", "B")
MVC_VEHICLE_TYPES = ("", "Sedan", "SUV", "Pickup", "Van", "EV", "Hybrid", "Commercial / Truck", "Bus", "Motorcycle", "Other")
MVC_POSITIONS = ("", "On wheels", "On side", "On roof", "Over embankment", "Into structure / pole", "Under-ride")
ENTRAP_MIN = 20


def mvc_state(inc: dict) -> dict:
    if not is_mvc(inc):
        raise HTTPException(status_code=400, detail="Not an MVC / extrication board")
    if not inc.get("mvc"):
        inc["mvc"] = new_mvc_state()
    return inc["mvc"]


def mvc_hazards_missing(inc: dict) -> List[str]:
    m = inc.get("mvc") or {}
    if m.get("hazard_override"):
        return []
    hz = m.get("hazards") or {}
    need = list(MVC_CRITICAL) + (["hv"] if any(v.get("type") in ("EV", "Hybrid") for v in m.get("vehicles") or []) else [])
    return [MVC_HAZARD_LABEL[k].split(" (")[0] for k in need if not hz.get(k)]


def mvc_item(items: list, item_id: str, what: str) -> dict:
    x = next((i for i in items if i["id"] == item_id), None)
    if not x:
        raise HTTPException(status_code=404, detail=f"{what} not found")
    return x


def active_only(inc: dict) -> None:
    if inc.get("status") != "active":
        raise HTTPException(status_code=400, detail="Incident is closed")


class MvcField(BaseModel):
    section: str
    field: str
    text: str = ""


class MvcVehicle(BaseModel):
    type: Optional[str] = None
    stabilization: Optional[str] = None
    position: Optional[str] = None
    notes: Optional[str] = None
    make_model: Optional[str] = None


class MvcPatient(BaseModel):
    vehicle: Optional[str] = None
    location: Optional[str] = None
    condition: Optional[str] = None
    triage: Optional[str] = None
    plan: Optional[str] = None
    entrapped: Optional[bool] = None


class MvcTransport(BaseModel):
    unit: str = ""
    destination: str = ""


class MvcOverride(BaseModel):
    reason: str = ""


def _txt(v, n=200):
    return (v or "").strip()[:n]


@router.patch("/incidents/{incident_id}/mvc/field")
async def mvc_field(incident_id: str, data: MvcField, user: dict = Depends(require_runner)):
    inc = await load_incident(incident_id, user)
    if data.field not in MVC_FIELDS.get(data.section, ()):
        raise HTTPException(status_code=404, detail="Unknown MVC field")
    m = mvc_state(inc)
    prev = m.setdefault(data.section, {}).get(data.field)
    m[data.section][data.field] = _txt(data.text, 400)
    log = None
    if data.section == "lz" and data.field == "requested" and m["lz"]["requested"] != prev and m["lz"]["requested"]:
        log = entry("alarm" if m["lz"]["requested"] == "Y" else "note", "AIR MEDICAL REQUESTED — establish LZ" if m["lz"]["requested"] == "Y" else "Air medical not requested", who(user))
    elif data.section == "blocking" and data.field == "plan" and m["blocking"]["plan"] != prev and m["blocking"]["plan"]:
        log = entry("assign", f"BLOCKING PLAN — {m['blocking']['plan']}", who(user))
    return await save(inc, user, log)


@router.post("/incidents/{incident_id}/mvc/vehicles")
async def mvc_vehicle_add(incident_id: str, data: MvcVehicle, user: dict = Depends(require_runner)):
    inc = await load_incident(incident_id, user)
    active_only(inc)
    m = mvc_state(inc)
    if data.type and data.type not in MVC_VEHICLE_TYPES:
        raise HTTPException(status_code=400, detail="Unknown vehicle type")
    n = max([v.get("num", 0) for v in m["vehicles"]] + [0]) + 1
    v = {"id": str(uuid.uuid4()), "num": n, "label": f"V{n}", "type": _txt(data.type, 40), "stabilization": _txt(data.stabilization), "position": _txt(data.position, 60), "notes": _txt(data.notes, 300), "make_model": _txt(data.make_model, 80), "at": now_iso(), "by": who(user)}
    m["vehicles"].append(v)
    hv = " — HIGH-VOLTAGE: isolate before cutting" if v["type"] in ("EV", "Hybrid") else ""
    return await save(inc, user, entry("alarm" if hv else "note", f"VEHICLE {v['label']} — {v['type'] or 'type TBD'}{(' · ' + v['position']) if v['position'] else ''}{hv}", who(user)))


@router.patch("/incidents/{incident_id}/mvc/vehicles/{vid}")
async def mvc_vehicle_patch(incident_id: str, vid: str, data: MvcVehicle, user: dict = Depends(require_runner)):
    inc = await load_incident(incident_id, user)
    v = mvc_item(mvc_state(inc)["vehicles"], vid, "Vehicle")
    upd = {k: _txt(val, 300) for k, val in data.model_dump().items() if val is not None}
    if "type" in upd and upd["type"] not in MVC_VEHICLE_TYPES:
        raise HTTPException(status_code=400, detail="Unknown vehicle type")
    log = entry("alarm", f"VEHICLE {v['label']} is {upd['type']} — HIGH-VOLTAGE: isolate before cutting", who(user)) if upd.get("type") in ("EV", "Hybrid") and v.get("type") != upd["type"] else None
    v.update(upd)
    return await save(inc, user, log)


@router.delete("/incidents/{incident_id}/mvc/vehicles/{vid}")
async def mvc_vehicle_delete(incident_id: str, vid: str, user: dict = Depends(require_runner)):
    inc = await load_incident(incident_id, user)
    m = mvc_state(inc)
    v = mvc_item(m["vehicles"], vid, "Vehicle")
    m["vehicles"] = [x for x in m["vehicles"] if x["id"] != vid]
    return await save(inc, user, entry("note", f"Vehicle {v['label']} removed from the board", who(user)))


@router.post("/incidents/{incident_id}/mvc/patients")
async def mvc_patient_add(incident_id: str, data: MvcPatient, user: dict = Depends(require_runner)):
    inc = await load_incident(incident_id, user)
    active_only(inc)
    m = mvc_state(inc)
    if data.triage and data.triage not in MVC_TRIAGE:
        raise HTTPException(status_code=400, detail="Triage tag must be R, Y, G or B")
    n = max([p.get("num", 0) for p in m["patients"]] + [0]) + 1
    ts = now_iso()
    p = {"id": str(uuid.uuid4()), "num": n, "label": f"P{n}", "vehicle": _txt(data.vehicle, 20), "location": _txt(data.location, 80), "condition": _txt(data.condition, 300), "triage": data.triage or "",
         "plan": _txt(data.plan, 200), "entrapped": bool(data.entrapped), "entrapped_at": ts if data.entrapped else None, "extricated_at": None, "transported_at": None, "transport_unit": "", "destination": "", "at": ts, "by": who(user)}
    m["patients"].append(p)
    text = f"PATIENT {p['label']}" + (f" ({p['vehicle']})" if p["vehicle"] else "") + (f" — triage {p['triage']}" if p["triage"] else "") + (f" — {p['condition']}" if p["condition"] else "")
    if p["entrapped"]:
        text += f" — ENTRAPPED, {ENTRAP_MIN}-min clock started"
    return await save(inc, user, entry("alarm" if p["entrapped"] or p["triage"] == "R" else "note", text, who(user)))


@router.patch("/incidents/{incident_id}/mvc/patients/{pid}")
async def mvc_patient_patch(incident_id: str, pid: str, data: MvcPatient, user: dict = Depends(require_runner)):
    inc = await load_incident(incident_id, user)
    p = mvc_item(mvc_state(inc)["patients"], pid, "Patient")
    upd = {k: v for k, v in data.model_dump().items() if v is not None and k != "entrapped"}
    if "triage" in upd and upd["triage"] not in MVC_TRIAGE:
        raise HTTPException(status_code=400, detail="Triage tag must be R, Y, G or B")
    log = entry("alarm" if upd.get("triage") == "R" else "note", f"PATIENT {p['label']} re-triaged {p.get('triage') or '—'} → {upd['triage'] or '—'}", who(user)) if "triage" in upd and upd["triage"] != p.get("triage") else None
    p.update({k: (_txt(v, 300) if isinstance(v, str) and k != "triage" else v) for k, v in upd.items()})
    return await save(inc, user, log)


@router.post("/incidents/{incident_id}/mvc/patients/{pid}/entrapped")
async def mvc_patient_entrapped(incident_id: str, pid: str, user: dict = Depends(require_runner)):
    """Toggle entrapment — starts (or clears) the 20-minute extrication clock."""
    inc = await load_incident(incident_id, user)
    active_only(inc)
    p = mvc_item(mvc_state(inc)["patients"], pid, "Patient")
    if p.get("entrapped"):
        p["entrapped"], p["entrapped_at"] = False, None
        return await save(inc, user, entry("note", f"PATIENT {p['label']} — entrapment cleared (not trapped)", who(user)))
    p["entrapped"], p["entrapped_at"], p["extricated_at"] = True, now_iso(), None
    return await save(inc, user, entry("alarm", f"PATIENT {p['label']} ENTRAPPED — {ENTRAP_MIN}-min extrication clock started", who(user)))


@router.post("/incidents/{incident_id}/mvc/patients/{pid}/extricated")
async def mvc_patient_extricated(incident_id: str, pid: str, user: dict = Depends(require_runner)):
    inc = await load_incident(incident_id, user)
    active_only(inc)
    p = mvc_item(mvc_state(inc)["patients"], pid, "Patient")
    if p.get("extricated_at"):
        p["extricated_at"] = None
        return await save(inc, user, entry("note", f"PATIENT {p['label']} — extrication stamp cleared", who(user)))
    p["extricated_at"] = now_iso()
    mins = round((datetime.fromisoformat(p["extricated_at"]) - datetime.fromisoformat(p.get("entrapped_at") or p["at"])).total_seconds() / 60)
    over = " — OVER the 20-minute target" if p.get("entrapped") and mins > ENTRAP_MIN else ""
    return await save(inc, user, entry("par", f"PATIENT {p['label']} EXTRICATED after {mins} min{over}", who(user)))


@router.post("/incidents/{incident_id}/mvc/patients/{pid}/transported")
async def mvc_patient_transported(incident_id: str, pid: str, data: Optional[MvcTransport] = None, user: dict = Depends(require_runner)):
    inc = await load_incident(incident_id, user)
    data = data or MvcTransport()
    p = mvc_item(mvc_state(inc)["patients"], pid, "Patient")
    if p.get("transported_at"):
        p["transported_at"] = None
        return await save(inc, user, entry("note", f"PATIENT {p['label']} — transport stamp cleared", who(user)))
    p["transported_at"], p["transport_unit"], p["destination"] = now_iso(), _txt(data.unit, 60), _txt(data.destination, 120)
    return await save(inc, user, entry("par", f"PATIENT {p['label']} TRANSPORTED" + (f" by {p['transport_unit']}" if p["transport_unit"] else "") + (f" → {p['destination']}" if p["destination"] else ""), who(user)))


@router.delete("/incidents/{incident_id}/mvc/patients/{pid}")
async def mvc_patient_delete(incident_id: str, pid: str, user: dict = Depends(require_runner)):
    inc = await load_incident(incident_id, user)
    m = mvc_state(inc)
    p = mvc_item(m["patients"], pid, "Patient")
    m["patients"] = [x for x in m["patients"] if x["id"] != pid]
    return await save(inc, user, entry("note", f"Patient {p['label']} removed from the tracker", who(user)))


@router.post("/incidents/{incident_id}/mvc/hazards/{key}/toggle")
async def mvc_hazard(incident_id: str, key: str, user: dict = Depends(require_runner)):
    inc = await load_incident(incident_id, user)
    active_only(inc)
    if key not in MVC_HAZARD_LABEL:
        raise HTTPException(status_code=404, detail="Unknown hazard check")
    hz = mvc_state(inc)["hazards"]
    if hz.get(key):
        hz[key] = None
        log = entry("note", f"Hazard check cleared: {MVC_HAZARD_LABEL[key]}", who(user))
    else:
        hz[key] = {"at": now_iso(), "by": who(user)}
        log = entry("benchmark", f"HAZARD VERIFIED — {MVC_HAZARD_LABEL[key]}", who(user))
    return await save(inc, user, log)


@router.post("/incidents/{incident_id}/mvc/hazards/override")
async def mvc_override(incident_id: str, data: Optional[MvcOverride] = None, user: dict = Depends(require_runner)):
    """Emergency extrication: IC accepts the risk and cuts before every hazard is verified. Logged with reason; tap again to withdraw."""
    data = data or MvcOverride()
    inc = await load_incident(incident_id, user)
    active_only(inc)
    m = mvc_state(inc)
    if m.get("hazard_override"):
        m.setdefault("override_log", []).append({**m["hazard_override"], "withdrawn_at": now_iso(), "withdrawn_by": who(user)})
        m["hazard_override"] = None
        return await save(inc, user, entry("note", "Emergency extrication override withdrawn — hazard checklist applies again", who(user)))
    missing = mvc_hazards_missing(inc)
    m["hazard_override"] = {"at": now_iso(), "by": who(user), "reason": _txt(data.reason, 300), "unverified": missing}
    return await save(inc, user, entry("mayday", f"EMERGENCY EXTRICATION OVERRIDE by {who(user)} — cutting with unverified: {', '.join(missing) or 'none'}" + (f" — {m['hazard_override']['reason']}" if m["hazard_override"]["reason"] else ""), who(user)))


@router.get("/incidents/{incident_id}/mvc/worksheet.pdf")
async def mvc_worksheet_pdf(incident_id: str, tz: int = 0, user: dict = Depends(get_current_user)):
    """One-page vehicle extrication tactical worksheet for the command post clipboard."""
    inc = await load_incident(incident_id, user)
    m = mvc_state(inc)
    sheets = [(v, await cached_sheet(v["make_model"])) for v in m.get("vehicles") or [] if v.get("make_model")]
    inc["_bench_order"] = ((await get_settings(get_tenant_id(user))).get("benchmark_order") or {}).get(bench_kind(inc))
    pdf = build_mvc_worksheet(inc, max(-840, min(840, tz)), sheets or None)
    return Response(content=pdf, media_type="application/pdf", headers={"Content-Disposition": f'inline; filename="mvc-worksheet-{inc.get("number", incident_id)}.pdf"'})


@router.get("/vehicle-rescue")
async def vehicle_rescue(make: str, model: str, year: str = "", refresh: bool = False, user: dict = Depends(get_current_user)):
    """AI rescue summary (HV battery / cables / disconnect, 12V, SRS, no-cut zones) for a year-make-model — cached, verify with the manufacturer ERG."""
    return await lookup_vehicle_rescue(year.strip()[:6], make.strip()[:40], model.strip()[:60], refresh)


# ---------- Golden-20 report: extrication step times across MVC boards ----------
MVC_STEPS = [("sizeup", "Size-up", 2), ("stabilized", "Vehicle stabilized", 5), ("access", "Patient access", 5), ("disentangle", "Disentanglement", 20), ("extricated", "All patients extricated", None), ("control", "Under control", None)]


def _mins(a: Optional[str], b: Optional[str]) -> Optional[float]:
    try:
        return round((datetime.fromisoformat(b) - datetime.fromisoformat(a)).total_seconds() / 60, 1)
    except (TypeError, ValueError):
        return None


@router.get("/reports/extrication")
async def extrication_report(start: Optional[str] = None, end: Optional[str] = None, user: dict = Depends(require_runner)):
    """Dispatch → each extrication benchmark per MVC incident, per-patient trapped time, averages / longest / % within 20 min."""
    q = add_tenant_to_query({"mvc": {"$ne": None}}, user)
    docs = await db.tactical_incidents.find(q, {"_id": 0, "id": 1, "number": 1, "address": 1, "incident_type": 1, "status": 1, "created_at": 1, "started_at": 1, "ended_at": 1, "benchmarks": 1, "mvc": 1}).sort("created_at", -1).to_list(500)
    rows = []
    for d in docs:
        day = (d.get("created_at") or "")[:10]
        if (start and day < start) or (end and day > end):
            continue
        t0 = d.get("started_at") or d.get("created_at")
        bm = {b["key"]: b["at"] for b in d.get("benchmarks") or []}
        steps = {k: _mins(t0, bm.get(k)) for k, _, _ in MVC_STEPS}
        m = d.get("mvc") or {}
        patients = [{"label": p.get("label"), "triage": p.get("triage"), "entrapped": bool(p.get("entrapped")), "trapped_min": _mins(p.get("entrapped_at") or p.get("at"), p.get("extricated_at")) if p.get("entrapped") and p.get("extricated_at") else None,
                     "extricated": bool(p.get("extricated_at")), "transported": bool(p.get("transported_at"))} for p in m.get("patients") or []]
        rows.append({"id": d["id"], "number": d.get("number"), "address": d.get("address"), "date": day, "status": d.get("status"), "steps": steps, "vehicles": len(m.get("vehicles") or []),
                     "ev": any(v.get("type") in ("EV", "Hybrid") for v in m.get("vehicles") or []), "patients": patients, "entrapped": sum(1 for p in patients if p["entrapped"]), "override": bool(m.get("hazard_override") or m.get("override_log"))})
    # aggregates per step: average, longest, how often it was the longest leg
    agg = {}
    prev_keys = [k for k, _, _ in MVC_STEPS]
    for k, label, target in MVC_STEPS:
        vals = [r["steps"][k] for r in rows if r["steps"].get(k) is not None]
        agg[k] = {"label": label, "target": target, "n": len(vals), "avg": round(sum(vals) / len(vals), 1) if vals else None, "max": max(vals) if vals else None,
                  "within_target": (sum(1 for v in vals if v <= target) / len(vals) * 100) if vals and target else None}
    legs = {k: 0 for k in prev_keys}
    for r in rows:  # leg = time between consecutive stamped steps; count which leg ran longest per incident
        seq = [(k, r["steps"][k]) for k in prev_keys if r["steps"].get(k) is not None]
        best, best_k = -1, None
        for i, (k, v) in enumerate(seq):
            leg = v - (seq[i - 1][1] if i else 0)
            if leg > best:
                best, best_k = leg, k
        if best_k:
            legs[best_k] += 1
    trapped = [p["trapped_min"] for r in rows for p in r["patients"] if p["trapped_min"] is not None]
    return {"start": start, "end": end, "incidents": rows, "steps": agg, "longest_leg_counts": legs, "stamped_incidents": sum(legs.values()),
            "patients": {"n": len(trapped), "avg_trapped": round(sum(trapped) / len(trapped), 1) if trapped else None, "max_trapped": max(trapped) if trapped else None,
                         "within_20": (sum(1 for v in trapped if v <= 20) / len(trapped) * 100) if trapped else None}}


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


@router.get("/erg/{un}/guide")
async def erg_guide(un: str, user: dict = Depends(get_current_user)):
    """Orange-page summary for the material's guide: Potential Hazards / Public Safety / Emergency Response bullets."""
    if not re.fullmatch(r"\d{4}", un):
        raise HTTPException(status_code=400, detail="UN number is 4 digits")
    base = erg_service.lookup(un)
    if not base:
        raise HTTPException(status_code=404, detail=f"UN {un} is not in the ERG 2024 index")
    sections = await erg_service.guide_text(base["guide"])
    return {"un": un, "guide": base["guide"], "guide_title": base["guide_title"], "guide_url": base["guide_url"], "edition": base["edition"],
            "sections": [{"section": s, "sub": sub, "items": items} for s, sub, items in sections]}


@router.delete("/incidents/{incident_id}/hazmat/entry/{entry_id}")
async def hazmat_entry_delete(incident_id: str, entry_id: str, user: dict = Depends(require_runner)):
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
async def par_start(incident_id: str, user: dict = Depends(require_runner)):
    inc = await load_incident(incident_id, user)
    if inc.get("status") != "active":
        raise HTTPException(status_code=400, detail="Incident is closed")
    open_run = next((r for r in inc.get("par_runs", []) if not r.get("completed_at")), None)
    if open_run:
        return public(inc)
    run = new_par_run(inc, user)
    return await save(inc, user, entry("par", f"PAR started — {len(run['units'])} units to account for", who(user)))


def new_par_run(inc: dict, user: dict) -> dict:
    gname = {g["id"]: g["name"] for g in inc.get("groups", [])}
    gname[None] = None
    parent = {g["id"]: g.get("parent_id") for g in inc.get("groups", [])}
    run = {"id": str(uuid.uuid4()), "started_at": now_iso(), "started_by": who(user), "completed_at": None, "result": None,
           "units": [{"unit_id": u["id"], "name": ulabel(u), "group": "Command" if u.get("status") == "command" else gname.get(u.get("group_id")),
                      "group_id": None if u.get("status") == "command" else u.get("group_id"), "division_id": parent.get(u.get("group_id")),
                      "crew_count": u.get("crew_count", 0), "status": "pending", "at": None} for u in on_scene(inc)]}
    inc.setdefault("par_runs", []).append(run)
    return run


@router.post("/incidents/{incident_id}/par/{run_id}/group/{group_id}")
async def par_mark_group(incident_id: str, run_id: str, group_id: str, data: ParUnitBody, user: dict = Depends(get_current_user)):
    """Division / group officer answers PAR for just their own companies (the division's direct units plus its nested assignment groups)."""
    inc = await load_incident(incident_id, user)
    run = next((r for r in inc.get("par_runs", []) if r["id"] == run_id), None)
    if not run or run.get("completed_at"):
        raise HTTPException(status_code=404, detail="No open PAR run")
    g = next((x for x in inc.get("groups", []) if x["id"] == group_id), None)
    if not g:
        raise HTTPException(status_code=404, detail="Group not found")
    if data.status not in ("ok", "pending"):
        raise HTTPException(status_code=400, detail="status must be ok or pending")
    units = [x for x in run["units"] if x.get("group_id") == group_id or x.get("division_id") == group_id]
    if not units:
        raise HTTPException(status_code=400, detail=f"No companies in {g['name']} on this PAR")
    ts = now_iso() if data.status == "ok" else None
    for x in units:
        x["status"], x["at"], x["by"] = data.status, ts, who(user)
    text = f"PAR — {g['name']}: {len(units)}/{len(units)} accounted" if data.status == "ok" else f"PAR — {g['name']}: reset to pending"
    return await save(inc, user, entry("par", text, who(user)))


@router.post("/incidents/{incident_id}/par/{run_id}/unit/{unit_id}")
async def par_mark(incident_id: str, run_id: str, unit_id: str, data: ParUnitBody, user: dict = Depends(get_current_user)):
    inc = await load_incident(incident_id, user)
    run = next((r for r in inc.get("par_runs", []) if r["id"] == run_id), None)
    if not run or run.get("completed_at"):
        raise HTTPException(status_code=404, detail="No open PAR run")
    pu = next((x for x in run["units"] if x["unit_id"] == unit_id), None)
    if not pu:
        raise HTTPException(status_code=404, detail="Unit not in this PAR")
    if data.status not in ("ok", "missed", "pending"):
        raise HTTPException(status_code=400, detail="status must be ok, missed or pending")
    pu["status"], pu["at"], pu["by"] = data.status, now_iso() if data.status != "pending" else None, who(user)
    return await save(inc, user)


@router.post("/incidents/{incident_id}/par/{run_id}/mark-all")
async def par_mark_all(incident_id: str, run_id: str, data: ParUnitBody, user: dict = Depends(get_current_user)):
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
async def par_complete(incident_id: str, run_id: str, user: dict = Depends(get_current_user)):
    inc = await load_incident(incident_id, user)
    run = next((r for r in inc.get("par_runs", []) if r["id"] == run_id), None)
    if not run or run.get("completed_at"):
        raise HTTPException(status_code=404, detail="No open PAR run")
    for x in run["units"]:
        if x["status"] == "pending":
            x["status"] = "missed"
    missed = [x["name"] for x in run["units"] if x["status"] == "missed"]
    run["completed_at"], run["result"], run["completed_by"] = now_iso(), ("missed" if missed else "complete"), who(user)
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
async def declare_mayday(incident_id: str, data: MaydayBody, user: dict = Depends(require_runner)):
    inc = await load_incident(incident_id, user)
    if inc.get("status") != "active":
        raise HTTPException(status_code=400, detail="Incident is closed")
    u = next((u for u in inc.get("units", []) if u["id"] == data.unit_id), None) if data.unit_id else None
    gname = {g["id"]: g["name"] for g in inc.get("groups", [])}
    rit = next((g for g in inc.get("groups", []) if is_rit_group(g["name"])), None)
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
async def clear_mayday(incident_id: str, data: MaydayClear, user: dict = Depends(require_runner)):
    inc = await load_incident(incident_id, user)
    m = inc.get("mayday")
    if not m or not m.get("active"):
        return public(inc)
    m["active"], m["cleared_at"], m["resolution"] = False, now_iso(), data.resolution.strip() or None
    still_in = rit_inside(m)
    for t in still_in:
        t["out_at"] = m["cleared_at"]
    out_note = (" — " + ", ".join(f"RIT {t['n']}" for t in still_in) + " out") if still_in else ""
    inc.setdefault("timeline", []).append(entry("mayday", "MAYDAY CLEARED" + (f" — {m['resolution']}" if m["resolution"] else "") + out_note, who(user)))
    # The located firefighter's company is accounted for: mark it PAR OK (opening a PAR if none is running).
    company = mayday_company(inc, m)
    m["par_company"] = ulabel(company) if company else None
    inc.setdefault("mayday_history", []).append(m)
    inc["mayday"] = None
    if not company:
        return await save(inc, user)
    run = next((r for r in inc.get("par_runs", []) if not r.get("completed_at")), None)
    if not run:
        run = new_par_run(inc, user)
        inc["timeline"].append(entry("par", f"PAR started — {len(run['units'])} units to account for", who(user)))
    pu = next((x for x in run["units"] if x["unit_id"] == company["id"]), None)
    if pu:
        pu["status"], pu["at"] = "ok", m["cleared_at"]
    return await save(inc, user, entry("par", f"PAR COMPLETE — {ulabel(company)}" + (f" ({m['member']} located)" if m.get("member") else " (crew located)"), who(user)))


def mayday_company(inc: dict, m: dict) -> Optional[dict]:
    """The Mayday unit, or the on-scene company whose crew list carries the named firefighter."""
    units = [u for u in inc.get("units", []) if u.get("status") in ON_SCENE]
    u = next((u for u in units if u["id"] == m.get("unit_id")), None)
    if u or not m.get("member"):
        return u
    last = m["member"].strip().lower().split()[-1].strip(".,")
    if len(last) < 3:
        return None
    return next((u for u in units if any((c.get("name") or "").lower().split()[-1:] == [last] for c in u.get("crew", []))), None)


class RitTeamBody(BaseModel):
    team: Optional[int] = None
    air_min: Optional[int] = None


def rit_teams(m: dict) -> list:
    """Numbered RIT teams on a Mayday (RIT 1, RIT 2, …). Each carries its own entry/exit time and air clock."""
    return m.setdefault("rit_teams", [])


def rit_inside(m: dict) -> list:
    return [t for t in rit_teams(m) if t.get("deployed_at") and not t.get("out_at")]


def rit_mins(r: dict, until: str) -> int:
    return round((datetime.fromisoformat(until) - datetime.fromisoformat(r["deployed_at"])).total_seconds() / 60)


@router.post("/incidents/{incident_id}/mayday/rit/deploy")
async def rit_deploy(incident_id: str, data: RitTeamBody = Body(RitTeamBody()), user: dict = Depends(require_runner)):
    """A RIT team makes entry on the Mayday — logs the entry time and starts that team's air clock (if enabled).
    No team number = the next team (RIT 1, then RIT 2, …); any number of teams can be inside at once."""
    inc = await load_incident(incident_id, user)
    m = inc.get("mayday")
    if not m or not m.get("active"):
        raise HTTPException(status_code=400, detail="Declare a Mayday first — RIT deploys on a Mayday")
    teams = rit_teams(m)
    n = data.team or (max([t["n"] for t in teams], default=0) + 1)
    if n < 1 or n > 20:
        raise HTTPException(status_code=400, detail="RIT team number must be 1–20")
    if any(t["n"] == n for t in rit_inside(m)):
        raise HTTPException(status_code=400, detail=f"RIT {n} is already inside")
    s = await get_settings(get_tenant_id(user))
    air = data.air_min if data.air_min else (s["rit_clock_min"] if s.get("rit_clock_enabled", True) else None)
    if air is not None and not 5 <= air <= 60:
        raise HTTPException(status_code=400, detail="RIT air clock must be 5–60 minutes")
    teams.append({"n": n, "deployed_at": now_iso(), "air_min": air, "out_at": None, "by": who(user)})
    return await save(inc, user, entry("mayday", f"RIT {n} DEPLOYED — " + (f"{air}-minute air clock started" if air else "air clock off"), who(user)))


@router.post("/incidents/{incident_id}/mayday/rit/out")
async def rit_out(incident_id: str, data: RitTeamBody = Body(RitTeamBody()), user: dict = Depends(require_runner)):
    inc = await load_incident(incident_id, user)
    m = inc.get("mayday")
    if not m or not m.get("active"):
        raise HTTPException(status_code=400, detail="No active Mayday")
    inside = rit_inside(m)
    if data.team:
        inside = [t for t in inside if t["n"] == data.team]
    if not inside:
        raise HTTPException(status_code=400, detail=f"RIT {data.team} is not inside" if data.team else "No RIT team is inside")
    if len(inside) > 1:
        raise HTTPException(status_code=400, detail="Which team? " + " and ".join(f"RIT {t['n']}" for t in inside) + " are inside")
    r = inside[0]
    r["out_at"] = now_iso()
    return await save(inc, user, entry("mayday", f"RIT {r['n']} OUT — {rit_mins(r, r['out_at'])} min in", who(user)))


# ---------- unit in command / tactical priority ----------
class CommandBody(BaseModel):
    unit_id: Optional[str] = None


@router.post("/incidents/{incident_id}/command")
async def set_command_unit(incident_id: str, data: CommandBody, user: dict = Depends(require_runner)):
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
# MVC / extrication operational priorities — the order the worksheet works: shield the scene, kill the hazards, crib, reach, free, package, go
MVC_PRIORITIES = ["Scene Safety", "Hazard Control", "Stabilization", "Patient Access", "Disentanglement", "Patient Care", "Transport"]
HAZMAT_PRIORITIES = ["Isolate", "Identify", "Protect", "Contain", "Decon"]  # hazmat operational sequence


def priorities_for(inc: dict) -> List[str]:
    return MVC_PRIORITIES if is_mvc(inc) else HAZMAT_PRIORITIES if is_hazmat(inc) else PRIORITIES


class PriorityBody(BaseModel):
    priority: Optional[str] = None


@router.post("/incidents/{incident_id}/priority")
async def set_priority(incident_id: str, data: PriorityBody, user: dict = Depends(require_runner)):
    inc = await load_incident(incident_id, user)
    if inc.get("status") != "active":
        raise HTTPException(status_code=400, detail="Incident is closed")
    if data.priority and data.priority not in priorities_for(inc):
        raise HTTPException(status_code=400, detail="Unknown tactical priority")
    inc["priority_focus"] = data.priority
    return await save(inc, user, entry("priority", f"TACTICAL PRIORITY — {data.priority.upper()}" if data.priority else "Tactical priority cleared", who(user)))


# ---------- IRPG (NWCG PMS 461) — public-domain reference, cached locally and served from here so iPads can page through it ----------
IRPG_URL = "https://fs-prod-nwcg.s3.us-gov-west-1.amazonaws.com/s3fs-public/publication/pms461.pdf"
IRPG_PATH = Path(__file__).resolve().parent.parent / "cache" / "irpg_pms461.pdf"


@router.get("/irpg")
async def irpg_pdf(user: dict = Depends(require_runner)):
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



# ---------- NIOSH Pocket Guide (DHHS 2005-149) — public-domain, cached locally like the IRPG ----------
@router.get("/niosh")
async def niosh_lookup(un: Optional[str] = None, q: Optional[str] = None, user: dict = Depends(get_current_user)):
    """Entry for a UN / product name plus matches for a typed search; jumps for the pocket-guide viewer."""
    return {"entry": niosh_service.find(un, q) if (un or q) else None, "matches": niosh_service.search(q) if q else [], "jumps": niosh_service.JUMPS, "source": niosh_service.DATA["source"]}


@router.get("/niosh/guide.pdf")
async def niosh_pdf(user: dict = Depends(get_current_user)):
    import httpx
    path = niosh_service.PDF_PATH
    if not path.exists() or path.stat().st_size < 1_000_000:
        path.parent.mkdir(parents=True, exist_ok=True)
        try:
            async with httpx.AsyncClient(timeout=120, follow_redirects=True, headers={"User-Agent": "Mozilla/5.0 BCStaffing360"}) as c:
                r = await c.get(niosh_service.PDF_URL)
                r.raise_for_status()
            path.write_bytes(r.content)
        except Exception as e:
            raise HTTPException(status_code=502, detail=f"Could not fetch the NIOSH Pocket Guide: {e}")
    return FileResponse(str(path), media_type="application/pdf", filename="NIOSH-Pocket-Guide-2005-149.pdf", headers={"Cache-Control": "private, max-age=86400"})


@router.get("/benchmark-keys")
async def benchmark_keys(kind: str = "structure", user: dict = Depends(get_current_user)):
    if kind not in BENCH_BY_KIND:
        raise HTTPException(status_code=404, detail="Unknown board kind")
    order = ((await get_settings(get_tenant_id(user))).get("benchmark_order") or {}).get(kind)
    return [{"key": k, "label": v} for k, v in ordered_bench(BENCH_BY_KIND[kind], order)]


# ---------- voice (Chief™) completions: mark done, never un-check ----------
@router.post("/incidents/{incident_id}/benchmarks/{key}/complete")
async def complete_benchmark(incident_id: str, key: str, user: dict = Depends(require_runner)):
    inc = await load_incident(incident_id, user)
    if key not in bench_labels(inc):
        raise HTTPException(status_code=404, detail="Unknown benchmark")
    if any(b["key"] == key for b in inc.get("benchmarks", [])):
        return {**public(inc), "already_done": True}
    return await toggle_benchmark(incident_id, key, None, user)


# kind -> (label table, state getter: inc -> dict of done keys, toggle handler)
CHECK_KINDS = {
    "hazmat_tactic": (lambda: HAZMAT_TACTIC_LABEL, lambda inc: (inc.get("hazmat") or {}).get("tactics", {}).get("checks", {}), lambda i, k, u: hazmat_tactic(i, k, u)),
    "hazmat_notify": (lambda: HAZMAT_NOTIFY, lambda inc: (inc.get("hazmat") or {}).get("comms", {}).get("notifications", {}), lambda i, k, u: hazmat_notify(i, k, u)),
    "hazmat_zone": (lambda: HAZMAT_ZONES, lambda inc: {k: v for k, v in ((inc.get("hazmat") or {}).get("zones") or {}).items() if v}, lambda i, k, u: hazmat_zone(i, k, u)),
    "hazmat_term": (lambda: HAZMAT_TERMINATION, lambda inc: {k: v for k, v in ((inc.get("hazmat") or {}).get("termination") or {}).items() if v}, lambda i, k, u: hazmat_termination(i, k, u)),
    "mvc_hazard": (lambda: MVC_HAZARD_LABEL, lambda inc: {k: v for k, v in ((inc.get("mvc") or {}).get("hazards") or {}).items() if v}, lambda i, k, u: mvc_hazard(i, k, u)),
    "brush_check": (lambda: BRUSH_CHECK_LABEL, lambda inc: (inc.get("brush") or {}).get("checklist", {}), lambda i, k, u: brush_check(i, k, u)),
}


class CheckComplete(BaseModel):
    kind: str
    key: str


@router.post("/incidents/{incident_id}/checks/complete")
async def complete_check(incident_id: str, data: CheckComplete, user: dict = Depends(require_runner)):
    """Checklist item spoken to Chief ("CHEMTREC notified", "battery disconnected") — stamps it if it is still open."""
    if data.kind not in CHECK_KINDS:
        raise HTTPException(status_code=404, detail="Unknown checklist")
    labels, state, handler = CHECK_KINDS[data.kind]
    if data.key not in labels():
        raise HTTPException(status_code=404, detail="Unknown checklist item")
    inc = await load_incident(incident_id, user)
    if data.key in state(inc):
        return {**public(inc), "already_done": True}
    return await handler(incident_id, data.key, user)


class DeconAlert(BaseModel):
    stage: str  # warn | alert


@router.post("/incidents/{incident_id}/hazmat/entry/{entry_id}/decon-alert")
async def hazmat_decon_alert(incident_id: str, entry_id: str, data: DeconAlert, user: dict = Depends(require_runner)):
    """Board clock tripped the decon timer — log it once per stage on the timeline."""
    if data.stage not in ("warn", "alert"):
        raise HTTPException(status_code=400, detail="stage must be warn or alert")
    inc = await load_incident(incident_id, user)
    e = next((x for x in hazmat_state(inc)["entries"] if x["id"] == entry_id), None)
    if not e:
        raise HTTPException(status_code=404, detail="Entry not found")
    if not e.get("exited_at") or e.get("decon_at"):
        raise HTTPException(status_code=400, detail="Team is not waiting on decon")
    flag = f"decon_{data.stage}_at"
    if e.get(flag):
        return public(inc)
    e[flag] = now_iso()
    mins = round((datetime.fromisoformat(e[flag]) - datetime.fromisoformat(e["exited_at"])).total_seconds() / 60)
    text = f"DECON OVERDUE — {e['team']} out of hot zone {mins} min, decon not complete" if data.stage == "alert" else f"DECON WARNING — {e['team']} out of hot zone {mins} min without decon complete"
    return await save(inc, user, entry("alarm", text, who(user)))

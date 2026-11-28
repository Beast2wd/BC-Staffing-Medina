"""Apparatus Checks: per-rig compartments + inventory, shift/weekly/monthly/as-needed checks, failures → Officer Log open items."""
import io
import re
import uuid
from datetime import datetime, timedelta, timezone
from typing import Dict, List, Optional

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from fastapi.responses import Response, StreamingResponse
from pydantic import BaseModel
from reportlab.lib import colors
from reportlab.lib.pagesizes import letter
from reportlab.lib.units import inch
from reportlab.platypus import Image as RLImage, PageBreak, SimpleDocTemplate, Spacer, Table, TableStyle

from auth import get_current_user, get_shift_for_date
from database import db
from features import feature_gate, feature_on
from models import UserRole
from routes.platform_routes import get_object, put_object
from routes.station_log_routes import officer_access, who, now_iso, _local_hhmm, _p
from services.alerts import dispatch_alert, equipment_roster, roster_recipients
from shift_schedule import get_tour_info
from tenant_utils import add_tenant_to_query, get_tenant_id

router = APIRouter(prefix="/truck-checks", tags=["Apparatus Checks"], dependencies=[Depends(feature_gate("truck_checks", writes_only=True))])

KINDS = ("check", "number", "quantity", "expiration", "scba")   # pass/fail · reading · qty w/ minimum · date · pack+cylinder PSI
CADENCES = ("shift", "weekly", "monthly", "asneeded")
PSI_BANDS = ("4500-4300", "4200-4000", "<4000")
RETENTION_YEARS = (0, 1, 3, 5, 7, 10)   # 0 = keep forever
FILL_RETENTION_YEARS = (5, 7, 10)        # air fill log must be kept ≥ 5 years
CYLINDER_DURATIONS = (30, 45, 60)        # SCBA cylinder sizes (minutes) a department may turn on
DEFAULT_CONFIG = {"who": "anyone", "shift_cadence": "tour", "default_station": "mine", "scba_psi_min": 4000, "o2_psi_min": 500, "retention_years": 0, "fill_retention_years": 5, "cylinder_durations": [], "scba_all_pass": False, "flow_test_months": 12, "hydro_years": 5, "scba_rig_groups": [], "narcotic_enabled": False, "narcotic_cadence": "tour", "narcotic_numbers": ["control", "lot"], "narcotic_location": "apparatus", "narcotic_station_modes": {}, "narcotic_handoff": "both", "cs_recon_cadence": "monthly", "cs_biennial_form": False, "dea_registration_number": "", "narcotic_rig_groups": {"medic": True, "suppression": True, "brush": True, "tender": True, "support": True}, "ems_board_ranks": {"ems_supervisor": False, "captain": False, "lieutenant": False}, "ems_board_users": [], "cs_monthly_report": {"enabled": False, "command_staff": True, "chief_officers": True, "user_ids": []}, "cs_log_deleters": []}
CADENCE_LABELS = {"shift": "Shift check", "weekly": "Weekly", "monthly": "Monthly", "asneeded": "As-needed"}


def rig_type(name: str) -> str:
    n = name.lower()
    for k in ("engine", "ladder", "quint", "truck", "supervisor", "medic", "ambulance", "brush", "booster", "tender", "tanker", "rescue", "squad", "battalion", "chief", "boat", "utility"):
        if k in n:
            return k
    return "other"


# rigs that always carry SCBA checks, and the admin-switchable groups for everything else
SCBA_ALWAYS = {"engine", "ladder", "quint", "truck", "rescue", "squad"}
SCBA_GROUPS = {"medic": {"medic", "ambulance"}, "brush": {"brush", "booster"}, "tender": {"tender", "tanker"}, "support": {"battalion", "chief", "supervisor", "utility", "boat", "other"}}


NARC_GROUPS = {"medic": {"medic", "ambulance"}, "suppression": {"engine", "ladder", "quint", "truck", "rescue", "squad"}, "brush": {"brush", "booster"}, "tender": {"tender", "tanker"}}
# support apparatus each get their own switch; matched on the rig name, most specific first
NARC_SUPPORT = [("chief_of_ems", ("chief of ems", "ems chief", "division chief of ems", "div chief of ems")), ("division_chief", ("division chief", "div chief", "div. chief")), ("deputy_chief", ("deputy chief", "dep chief", "dep. chief")),
                ("assistant_chief", ("assistant chief", "asst chief", "asst. chief", "asst.chief")), ("ems_supervisor", ("ems supervisor", "medical supervisor", "ems sup", "med sup", "supervisor")), ("fire_chief", ("fire chief", "chief")), ("battalion", ("battalion",))]
NARC_GROUP_KEYS = tuple(NARC_GROUPS) + tuple(g for g, _ in NARC_SUPPORT) + ("support",)


def narcotic_group(name: str) -> str:
    """Which admin switch governs controlled-substance custody on this rig: medic | suppression | brush | tender | one of the support apparatus (battalion, ems_supervisor, chief_of_ems, fire_chief, assistant_chief, deputy_chief, division_chief) | support (utility, boat, other)."""
    t = rig_type(name)
    g = next((g for g, types in NARC_GROUPS.items() if t in types), None)
    if g:
        return g
    n = name.lower()
    if re.search(r"\bbc\b", n):
        return "battalion"
    return next((g for g, keys in NARC_SUPPORT if any(k in n for k in keys)), "support")


def narcotic_group_on(cfg: dict, name: str) -> bool:
    """Is this rig's switch on? Support apparatus switches inherit the old 'support' switch until set on their own."""
    groups = cfg.get("narcotic_rig_groups") or {}
    g = narcotic_group(name)
    v = groups.get(g)
    if v is None and g not in NARC_GROUPS:
        v = groups.get("support")
    return v is not False


def scba_group(name: str) -> Optional[str]:
    t = rig_type(name)
    return None if t in SCBA_ALWAYS else next((g for g, types in SCBA_GROUPS.items() if t in types), "support")


def scba_enabled(cfg: dict, name: str) -> bool:
    g = scba_group(name)
    return g is None or g in (cfg.get("scba_rig_groups") or [])


async def config_of(tid) -> dict:
    t = await db.tenants.find_one({"id": tid}, {"_id": 0, "settings.truck_checks": 1}) if tid else None
    return {**DEFAULT_CONFIG, **(((t or {}).get("settings") or {}).get("truck_checks") or {})}


def is_admin(user) -> bool:
    return bool(user.get("_is_super_admin")) or user.get("role") == UserRole.ADMIN


async def my_station_id(user: dict) -> Optional[str]:
    """The member's assigned station: the login's station_id, else their linked personnel record's."""
    if user.get("station_id"):
        return user["station_id"]
    if not user.get("payroll_number"):
        return None
    q = {"payroll_number": user["payroll_number"]}
    if get_tenant_id(user):
        q["tenant_id"] = get_tenant_id(user)
    pr = await db.personnel.find_one(q, {"_id": 0, "station_id": 1})
    return (pr or {}).get("station_id")



NARC_MODES = ["apparatus", "station", "none"]
COMMAND_RANKS = ("fire chief", "asst. chief", "assistant chief", "asst chief", "deputy chief", "chief")


def is_command(user) -> bool:
    """Admins plus command staff (Fire Chief, Asst. Chief, Deputy Chief) — who may investigate and close controlled-substance discrepancies."""
    return is_admin(user) or (user.get("rank") or "").strip().lower() in COMMAND_RANKS


def narcotic_mode(cfg: dict, station_id: str) -> str:
    """Where this station keeps controlled substances: apparatus | station (safe + rigs issued drugs) | none."""
    if not cfg.get("narcotic_enabled"):
        return "none"
    return (cfg.get("narcotic_station_modes") or {}).get(station_id) or cfg.get("narcotic_location") or "apparatus"


async def can_check(user: dict, station_id: str, apparatus_name: str, date: str) -> bool:
    if (await officer_access(user))["can_view"]:
        return True
    cfg = await config_of(get_tenant_id(user))
    if cfg["who"] == "anyone":
        return True
    scope = add_tenant_to_query({}, user)
    me = await db.personnel.find_one({**scope, "payroll_number": user.get("payroll_number")}, {"_id": 0, "id": 1, "station_id": 1})
    if not me:
        return False
    if me.get("station_id") == station_id or user.get("station_id") == station_id:
        return True
    a = await db.apparatus_assignments.find_one({**scope, "station_id": station_id, "apparatus_name": apparatus_name, "date": date, "personnel_ids": me["id"]}, {"_id": 0, "id": 1})
    return bool(a)


# ---------- models ----------

class ConfigIn(BaseModel):
    who: Optional[str] = None            # anyone | assigned
    shift_cadence: Optional[str] = None  # tour (first day of tour) | daily
    default_station: Optional[str] = None  # mine (member's assigned station) | all
    scba_psi_min: Optional[int] = None
    o2_psi_min: Optional[int] = None
    retention_years: Optional[int] = None  # 0 = forever; else checks older than N years are purged nightly
    fill_retention_years: Optional[int] = None  # air fill log: 5 | 7 | 10 years
    cylinder_durations: Optional[List[int]] = None  # which SCBA cylinder sizes (30/45/60 min) are in use
    scba_all_pass: Optional[bool] = None  # show an "All pass" shortcut inside an opened SCBA seat
    flow_test_months: Optional[int] = None  # pack flow test interval: 12 (annual) or 6 (semi-annual)
    hydro_years: Optional[int] = None  # cylinder hydrostatic test interval: 3, 5 or 7 years
    scba_rig_groups: Optional[List[str]] = None  # SCBA pack + cylinder checks also on: medic | brush | tender | support
    narcotic_enabled: Optional[bool] = None  # controlled-substance custody check-off on every apparatus
    narcotic_cadence: Optional[str] = None  # tour (first day of tour) | shift (every shift)
    narcotic_numbers: Optional[List[str]] = None  # which numbers admins fix on each unit at issue: control | lot (one or both)
    narcotic_location: Optional[str] = None  # department default: apparatus (drugs ride on rigs) | station (station safe + any rig issued drugs)
    narcotic_station_modes: Optional[Dict[str, str]] = None  # per-station override {station_id: apparatus | station | none | default}
    narcotic_handoff: Optional[str] = None  # both (off-going + on-coming sign every hand-off) | oncoming
    narcotic_rig_groups: Optional[Dict[str, bool]] = None  # which apparatus groups carry controlled substances when kept 'on the apparatus'
    ems_board_ranks: Optional[Dict[str, bool]] = None  # ranks below Battalion Chief allowed onto the main EMS Supply Board
    ems_board_users: Optional[List[str]] = None  # individual user ids allowed onto the main EMS Supply Board
    cs_monthly_report: Optional[dict] = None  # monthly controlled log PDF email: enabled, command_staff, chief_officers, user_ids
    cs_log_deleters: Optional[List[str]] = None  # user ids (besides admins) allowed to delete controlled log entries
    cs_recon_cadence: Optional[str] = None  # full controlled-substance reconciliation due: monthly | quarterly | biennial
    cs_biennial_form: Optional[bool] = None  # printable DEA-style biennial inventory form from a reconciliation (off by default)
    dea_registration_number: Optional[str] = None


class CompartmentIn(BaseModel):
    name: str
    cadence: str = "shift"
    order: Optional[int] = None


class ItemIn(BaseModel):
    name: str
    kind: str = "check"
    hint: Optional[str] = None
    asset_number: Optional[str] = None
    cylinder_asset: Optional[str] = None   # scba: cylinder paired with the pack
    quantity: Optional[float] = None
    min_quantity: Optional[float] = None
    unit: Optional[str] = None
    expires_on: Optional[str] = None
    psi_min: Optional[int] = None
    inspection_template_id: Optional[str] = None   # step-by-step inspection for this equipment ("none" = no steps, null = default for SCBA)
    cylinder_template_id: Optional[str] = None     # scba: steps for the paired cylinder
    order: Optional[int] = None


class CheckIn(BaseModel):
    date: Optional[str] = None
    cadence: str = "shift"
    readings: Dict[str, Optional[float]] = {}   # mileage / engine_hours / pump_hours
    results: Dict[str, dict] = {}               # item_id -> {status pass|fail|na, value, psi_band, note}


def rig_q(scope, station_id, name):
    return {**scope, "station_id": station_id, "apparatus_name": name}


# ---------- config / seed ----------

@router.get("/config")
async def get_config(user: dict = Depends(get_current_user)):
    cfg = await config_of(get_tenant_id(user))
    return {**cfg, "can_seed": await feature_on(user, "truck_checks_templates"), "is_admin": is_admin(user)}


@router.put("/config")
async def set_config(body: ConfigIn, user: dict = Depends(get_current_user)):
    if not is_admin(user):
        raise HTTPException(status_code=403, detail="Admin only")
    upd = {}
    if body.who is not None:
        if body.who not in ("anyone", "assigned"):
            raise HTTPException(status_code=400, detail="who must be anyone|assigned")
        upd["settings.truck_checks.who"] = body.who
    if body.shift_cadence is not None:
        if body.shift_cadence not in ("tour", "daily"):
            raise HTTPException(status_code=400, detail="shift_cadence must be tour|daily")
        upd["settings.truck_checks.shift_cadence"] = body.shift_cadence
    if body.default_station is not None:
        if body.default_station not in ("mine", "all"):
            raise HTTPException(status_code=400, detail="default_station must be mine|all")
        upd["settings.truck_checks.default_station"] = body.default_station
    for k in ("scba_psi_min", "o2_psi_min"):
        v = getattr(body, k)
        if v is not None:
            upd[f"settings.truck_checks.{k}"] = int(v)
    if body.retention_years is not None:
        if int(body.retention_years) not in RETENTION_YEARS:
            raise HTTPException(status_code=400, detail=f"retention_years must be one of {list(RETENTION_YEARS)}")
        upd["settings.truck_checks.retention_years"] = int(body.retention_years)
    if body.fill_retention_years is not None:
        if int(body.fill_retention_years) not in FILL_RETENTION_YEARS:
            raise HTTPException(status_code=400, detail=f"fill_retention_years must be one of {list(FILL_RETENTION_YEARS)}")
        upd["settings.truck_checks.fill_retention_years"] = int(body.fill_retention_years)
    if body.cylinder_durations is not None:
        durs = sorted({int(d) for d in body.cylinder_durations})
        if any(d not in CYLINDER_DURATIONS for d in durs):
            raise HTTPException(status_code=400, detail=f"cylinder_durations must be from {list(CYLINDER_DURATIONS)}")
        upd["settings.truck_checks.cylinder_durations"] = durs
    if body.scba_all_pass is not None:
        upd["settings.truck_checks.scba_all_pass"] = bool(body.scba_all_pass)
    if body.flow_test_months is not None:
        if body.flow_test_months not in (6, 12):
            raise HTTPException(status_code=400, detail="flow_test_months must be 6 or 12")
        upd["settings.truck_checks.flow_test_months"] = body.flow_test_months
    if body.hydro_years is not None:
        if body.hydro_years not in (3, 5, 7):
            raise HTTPException(status_code=400, detail="hydro_years must be 3, 5 or 7")
        upd["settings.truck_checks.hydro_years"] = body.hydro_years
    if body.scba_rig_groups is not None:
        bad = [g for g in body.scba_rig_groups if g not in SCBA_GROUPS]
        if bad:
            raise HTTPException(status_code=400, detail=f"scba_rig_groups must be from {sorted(SCBA_GROUPS)}")
        upd["settings.truck_checks.scba_rig_groups"] = sorted(set(body.scba_rig_groups))
    if body.narcotic_enabled is not None:
        upd["settings.truck_checks.narcotic_enabled"] = bool(body.narcotic_enabled)
    if body.narcotic_cadence is not None:
        if body.narcotic_cadence not in ("tour", "shift"):
            raise HTTPException(status_code=400, detail="narcotic_cadence must be tour or shift")
        upd["settings.truck_checks.narcotic_cadence"] = body.narcotic_cadence
    if body.narcotic_numbers is not None:
        nums = [n for n in body.narcotic_numbers if n in ("control", "lot")]
        if not nums:
            raise HTTPException(status_code=400, detail="Pick Control #, Lot # or both")
        upd["settings.truck_checks.narcotic_numbers"] = sorted(set(nums))
    if body.narcotic_location is not None:
        if body.narcotic_location not in NARC_MODES[:2]:
            raise HTTPException(status_code=400, detail="narcotic_location must be apparatus or station")
        upd["settings.truck_checks.narcotic_location"] = body.narcotic_location
    if body.narcotic_rig_groups is not None:
        cur = dict((await config_of(get_tenant_id(user))).get("narcotic_rig_groups") or {})
        for g, on in body.narcotic_rig_groups.items():
            if g not in NARC_GROUP_KEYS:
                raise HTTPException(status_code=400, detail=f"Unknown apparatus group {g}")
            cur[g] = bool(on)
        upd["settings.truck_checks.narcotic_rig_groups"] = cur
    if body.ems_board_ranks is not None:
        cur = dict((await config_of(get_tenant_id(user))).get("ems_board_ranks") or {})
        for g, on in body.ems_board_ranks.items():
            if g not in ("ems_supervisor", "captain", "lieutenant"):
                raise HTTPException(status_code=400, detail=f"Unknown rank {g}")
            cur[g] = bool(on)
        upd["settings.truck_checks.ems_board_ranks"] = cur
    if body.ems_board_users is not None:
        upd["settings.truck_checks.ems_board_users"] = [str(u) for u in body.ems_board_users][:500]
    if body.cs_log_deleters is not None:
        upd["settings.truck_checks.cs_log_deleters"] = [str(u) for u in body.cs_log_deleters][:200]
    if body.cs_monthly_report is not None:
        cur = dict((await config_of(get_tenant_id(user))).get("cs_monthly_report") or DEFAULT_CONFIG["cs_monthly_report"])
        for k, v in body.cs_monthly_report.items():
            if k in ("enabled", "command_staff", "chief_officers"):
                cur[k] = bool(v)
            elif k == "user_ids":
                cur[k] = [str(u) for u in (v or [])][:500]
            else:
                raise HTTPException(status_code=400, detail=f"Unknown monthly report option {k}")
        upd["settings.truck_checks.cs_monthly_report"] = cur
    if body.narcotic_handoff is not None:
        if body.narcotic_handoff not in ("both", "oncoming"):
            raise HTTPException(status_code=400, detail="narcotic_handoff must be both or oncoming")
        upd["settings.truck_checks.narcotic_handoff"] = body.narcotic_handoff
    if body.cs_biennial_form is not None:
        upd["settings.truck_checks.cs_biennial_form"] = bool(body.cs_biennial_form)
    if body.dea_registration_number is not None:
        upd["settings.truck_checks.dea_registration_number"] = body.dea_registration_number.strip()[:40]
    if body.cs_recon_cadence is not None:
        if body.cs_recon_cadence not in ("monthly", "quarterly", "biennial"):
            raise HTTPException(status_code=400, detail="cs_recon_cadence must be monthly, quarterly or biennial")
        upd["settings.truck_checks.cs_recon_cadence"] = body.cs_recon_cadence
    if body.narcotic_station_modes is not None:
        cur = dict((await config_of(get_tenant_id(user))).get("narcotic_station_modes") or {})
        for sid, m in body.narcotic_station_modes.items():
            if m not in NARC_MODES + ["default"]:
                raise HTTPException(status_code=400, detail="station mode must be apparatus, station, none or default")
            if m == "default":
                cur.pop(sid, None)
            else:
                cur[sid] = m
        upd["settings.truck_checks.narcotic_station_modes"] = cur
    if upd:
        await db.tenants.update_one({"id": get_tenant_id(user)}, {"$set": upd})
    return await config_of(get_tenant_id(user))


SEED = {
    "vehicle": [("Cab & Readings", "shift", [("Mileage", "number", "miles"), ("Engine hours", "number", "hrs"), ("Fuel level ≥ 3/4", "check", None), ("DEF level", "check", None), ("Warning lights / gauges", "check", None), ("Seat belts & SCBA brackets", "check", None), ("Radios (mobile + portables)", "check", None)]),
                ("Fluids & Engine", "shift", [("Engine oil", "check", None), ("Coolant", "check", None), ("Transmission fluid", "check", None), ("Power steering fluid", "check", None), ("Windshield washer fluid", "check", None), ("Belts & hoses", "check", None), ("Batteries — secure, no corrosion", "check", None), ("Leaks under vehicle", "check", None)]),
                ("Exterior & Tires", "shift", [("Body / compartment doors — new damage", "check", None), ("Tires — condition & PSI", "check", None), ("Headlights, brake & turn signals", "check", None), ("Emergency lights & siren", "check", None), ("Scene lights", "check", None), ("Mirrors & glass", "check", None), ("Backup camera / alarm", "check", None)])],
    "pump": [("Pump Panel", "shift", [("Pump hours", "number", "hrs"), ("Engage pump — pressure builds", "check", None), ("Tank water level full", "check", None), ("Primer operates", "check", None), ("Relief valve / governor", "check", None), ("Foam level", "check", None), ("Intake & discharge caps / gaskets", "check", None)])],
    "aerial": [("Aerial", "shift", [("Aerial hydraulic fluid", "check", None), ("Outriggers / stabilizers", "check", None), ("Aerial controls & interlocks", "check", None), ("Waterway & monitor", "check", None), ("Ground ladders secured", "check", None)])],
    "scba": [("SCBA", "shift", [("SCBA Pack 1 + cylinder", "scba", None), ("SCBA Pack 2 + cylinder", "scba", None), ("SCBA Pack 3 + cylinder", "scba", None), ("SCBA Pack 4 + cylinder", "scba", None), ("RIT pack", "scba", None)]),
             ("Spare Cylinders", "shift", [("Spare cylinder 1", "scba", None), ("Spare cylinder 2", "scba", None)])],
    "medical": [("Medical", "shift", [("Jump bag — sealed / complete", "check", None), ("O2 main cylinder PSI", "number", "psi"), ("O2 portable cylinder PSI", "number", "psi"), ("AED — green indicator", "check", None), ("Cardiac monitor — self test", "check", None), ("Suction unit", "check", None), ("Narcotics seal intact", "check", None), ("Epinephrine 1 mg/mL", "quantity", "ea"), ("Nitroglycerin spray", "expiration", None), ("Glucose gel", "expiration", None)])],
    "tools": [("Hand Tools & Equipment", "weekly", [("Halligan / flathead (irons)", "check", None), ("Pike poles", "check", None), ("Hand lights charged", "check", None), ("Thermal imaging camera", "check", None), ("Gas meter — bump test", "check", None), ("Extinguishers — gauge in green", "check", None), ("Chainsaw / rotary saw — starts, fuel, chain", "check", None), ("Hydraulic rescue tools", "check", None), ("Rope & webbing", "check", None), ("Salvage covers / tarps", "quantity", "ea")])],
}
SEED_BY_TYPE = {"engine": ["vehicle", "pump", "scba", "medical", "tools"], "quint": ["vehicle", "pump", "aerial", "scba", "tools"], "ladder": ["vehicle", "aerial", "scba", "tools"], "truck": ["vehicle", "aerial", "scba", "tools"],
                "medic": ["vehicle", "medical"], "ambulance": ["vehicle", "medical"], "brush": ["vehicle", "pump", "tools"], "tender": ["vehicle", "pump"], "tanker": ["vehicle", "pump"], "rescue": ["vehicle", "scba", "medical", "tools"], "squad": ["vehicle", "scba", "medical", "tools"], "other": ["vehicle"], "battalion": ["vehicle"], "boat": ["vehicle"], "utility": ["vehicle"]}


@router.post("/seed")
async def seed_templates(user: dict = Depends(get_current_user)):
    """Seed starter compartments for every rig that has none yet (admin; needs the super-admin 'starter templates' switch)."""
    if not is_admin(user):
        raise HTTPException(status_code=403, detail="Admin only")
    if not await feature_on(user, "truck_checks_templates"):
        raise HTTPException(status_code=403, detail="Starter templates are not enabled for your department")
    scope = add_tenant_to_query({}, user)
    tid = get_tenant_id(user)
    seeded = []
    async for st in db.stations.find(scope, {"_id": 0, "id": 1, "station_number": 1, "apparatus": 1}):
        for name in st.get("apparatus") or []:
            if await db.truck_compartments.count_documents(rig_q(scope, st["id"], name)) > 0:
                continue
            order = 0
            groups = list(SEED_BY_TYPE.get(rig_type(name), ["vehicle"]))
            if "scba" not in groups and scba_enabled(await config_of(tid), name):
                groups.append("scba")
            for group in groups:
                for cname, cad, items in SEED[group]:
                    cid = str(uuid.uuid4())
                    await db.truck_compartments.insert_one({"id": cid, "tenant_id": tid, "station_id": st["id"], "apparatus_name": name, "name": cname, "cadence": cad, "order": order})
                    order += 1
                    for i, (iname, kind, unit) in enumerate(items):
                        await db.truck_items.insert_one({"id": str(uuid.uuid4()), "tenant_id": tid, "compartment_id": cid, "station_id": st["id"], "apparatus_name": name, "name": iname, "kind": kind, "unit": unit,
                                                         "hint": None, "asset_number": None, "cylinder_asset": None, "quantity": None, "min_quantity": 1 if kind == "quantity" else None, "expires_on": None, "psi_min": None, "order": i})
            seeded.append(f"Station {st.get('station_number')} · {name}")
    return {"seeded": seeded}


# ---------- overview ----------

def _window_start(cadence: str, date: str, tid, cfg) -> str:
    """First date a check counts toward `date` for this cadence."""
    if cadence == "shift":
        info = get_tour_info(date, tid)
        tour_start = (datetime.strptime(date, "%Y-%m-%d") - timedelta(days=info["day"] - 1)).strftime("%Y-%m-%d")
        return tour_start if cfg["shift_cadence"] == "tour" else date
    span = 7 if cadence == "weekly" else 30
    return (datetime.strptime(date, "%Y-%m-%d") - timedelta(days=span - 1)).strftime("%Y-%m-%d")


def _coverage(checks: List[dict], cadence: str, comp_ids: List[str], date: str, tid, cfg) -> dict:
    """Per-compartment latest save inside the window: {compartment_id: {by, at, date, check_id}}."""
    start = _window_start(cadence, date, tid, cfg)
    cov = {}
    for c in sorted((x for x in checks if x["cadence"] == cadence and start <= x["date"] <= date), key=lambda x: x["completed_at"]):
        covered = c.get("compartment_ids") if c.get("compartment_ids") is not None else comp_ids   # legacy checks covered the whole rig
        for cid in covered:
            if cid in comp_ids:
                cov[cid] = {"by": c.get("by"), "at": c.get("completed_at"), "date": c["date"], "check_id": c["id"]}
    return cov


def _item_coverage(checks: List[dict], cadence: str, date: str, tid, cfg) -> dict:
    """Per-item latest save inside the window: {item_id: {by, at, check_id}} — lets each SCBA seat show its own 'logged' state."""
    start = _window_start(cadence, date, tid, cfg)
    cov = {}
    for c in sorted((x for x in checks if x["cadence"] == cadence and start <= x["date"] <= date), key=lambda x: x["completed_at"]):
        for iid in (c.get("item_ids") or list((c.get("results") or {}).keys())):
            cov[iid] = {"by": c.get("by"), "at": c.get("completed_at"), "check_id": c["id"]}
    return cov


def _due(cadence: str, checks: List[dict], comp_ids: List[str], date: str, tid, cfg) -> dict:
    """{state: due|partial|done|asneeded, last, done_count, total}"""
    mine = [x for x in checks if x["cadence"] == cadence]
    last = max(mine, key=lambda x: x["completed_at"]) if mine else None
    if cadence == "asneeded":
        return {"state": "asneeded", "last": last}
    cov = _coverage(checks, cadence, comp_ids, date, tid, cfg)
    out = {"last": last, "done_count": len(cov), "total": len(comp_ids)}
    if comp_ids and len(cov) >= len(comp_ids):
        out["state"] = "done"
        if cadence != "shift":
            first = min(v["date"] for v in cov.values())
            out["next"] = (datetime.strptime(first, "%Y-%m-%d") + timedelta(days=7 if cadence == "weekly" else 30)).strftime("%Y-%m-%d")
        return out
    out["state"] = "partial" if cov else "due"
    if cadence == "shift" and cfg["shift_cadence"] == "tour" and get_tour_info(date, tid)["day"] > 1 and not cov:
        out["note"] = "Not done on Day 1"
    return out


async def _ems_summary(user, station_id: Optional[str] = None) -> Optional[dict]:
    """Department EMS supply board status for the rig page banner (None when the feature is off)."""
    if not await feature_on(user, "ems_supply"):
        return None
    from routes.ems_supply_routes import board_summary
    return await board_summary(get_tenant_id(user), station_id)


def _expiring(items: List[dict], date: str) -> List[dict]:
    out = []
    for i in items:
        if i.get("kind") == "expiration" and i.get("expires_on"):
            days = (datetime.strptime(i["expires_on"], "%Y-%m-%d") - datetime.strptime(date, "%Y-%m-%d")).days
            if days <= 30:
                out.append({"item_id": i["id"], "name": i["name"], "compartment_id": i["compartment_id"], "expires_on": i["expires_on"], "days": days, "asset_number": i.get("asset_number")})
    return sorted(out, key=lambda x: x["days"])


@router.get("/overview")
async def overview(date: Optional[str] = None, user: dict = Depends(get_current_user)):
    tid = get_tenant_id(user)
    scope = add_tenant_to_query({}, user)
    cfg = await config_of(tid)
    date = date or (await _local_date(tid))
    stations = await db.stations.find(scope, {"_id": 0, "id": 1, "station_number": 1, "name": 1, "battalion_id": 1, "apparatus": 1}).to_list(500)
    stations.sort(key=lambda s: str(s.get("station_number", "")).zfill(4))
    since = (datetime.strptime(date, "%Y-%m-%d") - timedelta(days=40)).strftime("%Y-%m-%d")
    checks = await db.truck_checks.find({**scope, "date": {"$gte": since, "$lte": date}}, {"_id": 0, "id": 1, "station_id": 1, "apparatus_name": 1, "cadence": 1, "date": 1, "completed_at": 1, "by": 1, "fail_count": 1, "compartment_ids": 1}).to_list(5000)
    comps = await db.truck_compartments.find(scope, {"_id": 0, "id": 1, "name": 1, "station_id": 1, "apparatus_name": 1, "cadence": 1}).to_list(5000)
    exp_items = await db.truck_items.find({**scope, "kind": "expiration", "expires_on": {"$ne": None}}, {"_id": 0, "id": 1, "name": 1, "kind": 1, "compartment_id": 1, "expires_on": 1, "station_id": 1, "apparatus_name": 1}).to_list(5000)
    t_packs = await db.scba_packs.find({**scope, "status": "in_service", "flow_test_due": {"$ne": None}}, {"_id": 0}).to_list(5000)
    t_cyls = await db.scba_cylinders.find({**scope, "status": "in_service", "hydro_due": {"$ne": None}}, {"_id": 0}).to_list(5000)
    same_rig = lambda x, sid, name: x.get("station_id") == sid and x.get("apparatus_name") == name  # noqa: E731
    alerts = await db.station_log_entries.find({**scope, "category": {"$in": ["equipment", "apparatus"]}, "resolved": False, "source.type": "truck_check"}, {"_id": 0, "source": 1}).to_list(5000)
    out = []
    recurring: Dict[tuple, dict] = {}
    for st in stations:
        rigs = []
        for name in st.get("apparatus") or []:
            mine = [c for c in checks if c["station_id"] == st["id"] and c["apparatus_name"] == name]
            rig_comps = [c for c in comps if c["station_id"] == st["id"] and c["apparatus_name"] == name]
            cads = {c["cadence"] for c in rig_comps}
            due = {cad: _due(cad, mine, [c["id"] for c in rig_comps if c["cadence"] == cad], date, tid, cfg) for cad in ("shift", "weekly", "monthly") if cad in cads}
            start = _window_start("shift", date, tid, cfg)
            contributors = []
            for c in sorted((x for x in mine if x["cadence"] == "shift" and start <= x["date"] <= date), key=lambda x: x["completed_at"]):
                if c.get("by") and c["by"] not in contributors:
                    contributors.append(c["by"])
            for rc in rig_comps:
                if rc["cadence"] in ("weekly", "monthly"):
                    key = (rc["name"], rc["cadence"])
                    r = recurring.setdefault(key, {"name": rc["name"], "cadence": rc["cadence"], "rigs": 0, "done": 0})
                    r["rigs"] += 1
                    r["done"] += 1 if rc["id"] in _coverage(mine, rc["cadence"], [rc["id"]], date, tid, cfg) else 0
            rigs.append({"apparatus_name": name, "type": rig_type(name), "configured": bool(cads), "due": due, "contributors": contributors,
                         "alerts": sum(1 for a in alerts if (a.get("source") or {}).get("station_id") == st["id"] and a["source"].get("apparatus_name") == name),
                         "expiring": len(_expiring([i for i in exp_items if i["station_id"] == st["id"] and i["apparatus_name"] == name], date)) + len(_test_expiring([p for p in t_packs if same_rig(p, st["id"], name)], [c for c in t_cyls if same_rig(c, st["id"], name)], date)),
                         "last_check": max(mine, key=lambda x: x["completed_at"]) if mine else None})
        out.append({"id": st["id"], "station_number": st.get("station_number"), "name": st.get("name"), "rigs": rigs})
    from shift_schedule import cached_settings, schedule_of, shifts_in
    tour = get_tour_info(date, tid)
    return {"date": date, "shift": get_shift_for_date(date, tid), "shifts": shifts_in(schedule_of(cached_settings(tid))), "tour_day": tour["day"], "tour_length": tour["length"],
            "config": cfg, "is_admin": is_admin(user), "can_seed": await feature_on(user, "truck_checks_templates"), "stations": out, "my_station_id": await my_station_id(user),
            "recurring": sorted(recurring.values(), key=lambda r: (r["cadence"] != "weekly", r["name"]))}


class BulkItemIn(BaseModel):
    name: str
    kind: str = "check"
    hint: Optional[str] = None


class BulkCompartmentIn(BaseModel):
    name: str
    cadence: str
    items: List[BulkItemIn] = []
    all_rigs: bool = False
    types: List[str] = []
    rigs: List[Dict[str, str]] = []   # [{station_id, apparatus_name}]


@router.post("/bulk-compartment")
async def bulk_compartment(body: BulkCompartmentIn, user: dict = Depends(get_current_user)):
    """Admin: add one recurring (weekly / monthly / shift) checklist section to many rigs at once; rigs that already have it are skipped."""
    _admin(user)
    if body.cadence not in CADENCES:
        raise HTTPException(status_code=400, detail=f"cadence must be one of {list(CADENCES)}")
    if not body.name.strip():
        raise HTTPException(status_code=400, detail="Name the checklist section")
    for it in body.items:
        if it.kind not in KINDS:
            raise HTTPException(status_code=400, detail=f"kind must be one of {list(KINDS)}")
    tid, scope = get_tenant_id(user), add_tenant_to_query({}, user)
    stations = await db.stations.find(scope, {"_id": 0, "id": 1, "apparatus": 1}).to_list(500)
    picked = {(r["station_id"], r["apparatus_name"]) for r in body.rigs}
    targets = [(s["id"], a) for s in stations for a in (s.get("apparatus") or []) if body.all_rigs or rig_type(a) in body.types or (s["id"], a) in picked]
    created, skipped = [], 0
    for sid, name in targets:
        if await db.truck_compartments.find_one({**rig_q(scope, sid, name), "name": body.name.strip(), "cadence": body.cadence}, {"_id": 1}):
            skipped += 1
            continue
        n = await db.truck_compartments.count_documents(rig_q(scope, sid, name))
        cid = str(uuid.uuid4())
        await db.truck_compartments.insert_one({"id": cid, "tenant_id": tid, "station_id": sid, "apparatus_name": name, "name": body.name.strip(), "cadence": body.cadence, "order": n})
        for k, it in enumerate(i for i in body.items if i.name.strip()):
            await db.truck_items.insert_one({"id": str(uuid.uuid4()), "tenant_id": tid, "station_id": sid, "apparatus_name": name, "compartment_id": cid, "name": it.name.strip(), "kind": it.kind, "hint": (it.hint or "").strip() or None,
                                             "asset_number": None, "cylinder_asset": None, "quantity": None, "min_quantity": None, "unit": None, "expires_on": None, "psi_min": None,
                                             "inspection_template_id": None, "cylinder_template_id": None, "order": k})
        created.append(name)
    return {"created": created, "skipped": skipped}


async def _local_date(tid) -> str:
    from zoneinfo import ZoneInfo
    t = await db.tenants.find_one({"id": tid}, {"_id": 0, "settings.timezone": 1}) if tid else None
    return datetime.now(ZoneInfo(((t or {}).get("settings") or {}).get("timezone") or "America/Chicago")).strftime("%Y-%m-%d")


# ---------- equipment inspection templates (steps for packs, cylinders, any equipment) ----------

STEP_KINDS = ("check", "psi", "date", "number")
APPLIES = ("pack", "cylinder", "any")


class StepIn(BaseModel):
    id: Optional[str] = None
    text: str
    detail: Optional[str] = None
    kind: str = "check"
    requires_note: bool = False


class TemplateIn(BaseModel):
    name: str
    applies_to: str = "any"
    steps: List[StepIn] = []


STARTER_INSPECTIONS = [
    ("SCBA Pack — shift inspection", "pack", [
        ("Contamination check", "Soot, chemical residue, bodily fluids or other contaminants on the pack, straps or regulator — clean before continuing if found", "check", False),
        ("Cleaning performed if needed", "Note the method used (wipe-down, rinse, decon). Mark N/A when no cleaning was needed", "check", False),
        ("Harness & backframe", "No cuts, tears, abrasion, heat or chemical damage", "check", False),
        ("Buckles, fasteners & adjusters", "All operate and hold adjustment", "check", False),
        ("Hoses & fittings", "No cuts, bubbling, cracks or heat damage; every connection tight", "check", False),
        ("PASS device", "Powers on, completes self-test, alarm sounds, covers closed", "check", False),
        ("Pressure hold test", "Pressurize the system, close the cylinder valve, verify it holds per the manufacturer, then bleed down", "check", False),
        ("Regulator function", "Normal and bypass modes work; no whistling, chattering or rattling; relief device undamaged", "check", False),
        ("Low-pressure alarm / vibration alert", "Activates at the correct pressure", "check", False),
        ("HUD, electronics & battery", "HUD lights and control module power on; no low-battery warning", "check", False),
        ("Facepiece", "Lens clear, seal and straps intact, voice amplifier working if fitted", "check", False),
    ]),
    ("SCBA Cylinder — shift inspection", "cylinder", [
        ("Hydrostatic test date current", "Enter the next-due hydro date — a past date fails the cylinder", "date", False),
        ("Cylinder body", "No cracks, dents, gouges, frosty impact marks or loose composite fibers", "check", False),
        ("Heat or chemical exposure", "No charring, blistering, peeling, softened or discolored coating", "check", False),
        ("Valve, hand wheel & outlet threads", "Undamaged, aligned, secure; sealing surface clean", "check", False),
        ("Cylinder pressure", "Pick the PSI range — below the department minimum fails the cylinder", "psi", False),
        ("Gauge agreement", "Cylinder gauge and remote / HUD gauge read within 10% of each other", "check", False),
    ]),
]


async def ensure_templates(tid, scope) -> List[dict]:
    """Return the tenant's inspection templates, seeding the editable starters the first time."""
    tmpls = await db.truck_inspection_templates.find(scope, {"_id": 0}).sort("name", 1).to_list(200)
    if tmpls or not tid:
        return tmpls
    t = await db.tenants.find_one({"id": tid}, {"_id": 0, "settings.truck_checks.inspections_seeded": 1})
    if (((t or {}).get("settings") or {}).get("truck_checks") or {}).get("inspections_seeded"):
        return tmpls
    for name, applies, steps in STARTER_INSPECTIONS:
        await db.truck_inspection_templates.insert_one({"id": str(uuid.uuid4()), "tenant_id": tid, "name": name, "applies_to": applies,
                                                        "steps": [{"id": str(uuid.uuid4()), "text": s[0], "detail": s[1], "kind": s[2], "requires_note": s[3]} for s in steps], "starter": True})
    await db.tenants.update_one({"id": tid}, {"$set": {"settings.truck_checks.inspections_seeded": True}})
    return await db.truck_inspection_templates.find(scope, {"_id": 0}).sort("name", 1).to_list(200)


def _defaults(tmpls: List[dict]) -> dict:
    return {k: next((t["id"] for t in tmpls if t["applies_to"] == k), None) for k in ("pack", "cylinder")}


def _step_map(item: dict, tmpls: Dict[str, dict], defaults: dict) -> Dict[str, dict]:
    nm = item["name"].lower()
    spare = item["kind"] == "scba" and "cylinder" in nm and "pack" not in nm   # spare bottle: cylinder steps only by default
    ids = [item.get("inspection_template_id") or (defaults.get("pack") if item["kind"] == "scba" and not spare else None)]
    if item["kind"] == "scba":
        ids.append(item.get("cylinder_template_id") or defaults.get("cylinder"))
    out = {}
    for tid_ in ids:
        t = tmpls.get(tid_) if tid_ and tid_ != "none" else None
        if t:
            for s in t["steps"]:
                out[s["id"]] = {**s, "section": t["name"], "template_id": t["id"]}
    return out


@router.get("/inspections")
async def list_inspections(user: dict = Depends(get_current_user)):
    tmpls = await ensure_templates(get_tenant_id(user), add_tenant_to_query({}, user))
    return {"templates": tmpls, "defaults": _defaults(tmpls), "is_admin": is_admin(user)}


def _template_doc(body: TemplateIn) -> dict:
    if body.applies_to not in APPLIES:
        raise HTTPException(status_code=400, detail=f"applies_to must be one of {list(APPLIES)}")
    if not body.name.strip():
        raise HTTPException(status_code=400, detail="Name the inspection")
    steps = []
    for s in body.steps:
        if s.kind not in STEP_KINDS:
            raise HTTPException(status_code=400, detail=f"step kind must be one of {list(STEP_KINDS)}")
        if s.text.strip():
            steps.append({"id": s.id or str(uuid.uuid4()), "text": s.text.strip(), "detail": (s.detail or "").strip() or None, "kind": s.kind, "requires_note": bool(s.requires_note)})
    return {"name": body.name.strip(), "applies_to": body.applies_to, "steps": steps}


@router.post("/inspections")
async def add_inspection(body: TemplateIn, user: dict = Depends(get_current_user)):
    _admin(user)
    doc = {"id": str(uuid.uuid4()), "tenant_id": get_tenant_id(user), **_template_doc(body), "starter": False}
    await db.truck_inspection_templates.insert_one(dict(doc))
    return doc


@router.put("/inspections/{tmpl_id}")
async def edit_inspection(tmpl_id: str, body: TemplateIn, user: dict = Depends(get_current_user)):
    _admin(user)
    upd = _template_doc(body)
    r = await db.truck_inspection_templates.update_one(add_tenant_to_query({"id": tmpl_id}, user), {"$set": upd})
    if not r.matched_count:
        raise HTTPException(status_code=404, detail="Inspection not found")
    return {"id": tmpl_id, **upd}


@router.delete("/inspections/{tmpl_id}")
async def delete_inspection(tmpl_id: str, user: dict = Depends(get_current_user)):
    _admin(user)
    await db.truck_inspection_templates.delete_one(add_tenant_to_query({"id": tmpl_id}, user))
    return {"deleted": tmpl_id}


@router.post("/inspections/seed")
async def reseed_inspections(user: dict = Depends(get_current_user)):
    """Re-add any starter inspection the department deleted (matched by name)."""
    _admin(user)
    tid, scope = get_tenant_id(user), add_tenant_to_query({}, user)
    have = {t["name"] for t in await db.truck_inspection_templates.find(scope, {"_id": 0, "name": 1}).to_list(200)}
    added = []
    for name, applies, steps in STARTER_INSPECTIONS:
        if name not in have:
            await db.truck_inspection_templates.insert_one({"id": str(uuid.uuid4()), "tenant_id": tid, "name": name, "applies_to": applies,
                                                            "steps": [{"id": str(uuid.uuid4()), "text": s[0], "detail": s[1], "kind": s[2], "requires_note": s[3]} for s in steps], "starter": True})
            added.append(name)
    await db.tenants.update_one({"id": tid}, {"$set": {"settings.truck_checks.inspections_seeded": True}})
    return {"added": added}


# ---------- rig setup (admin) ----------

@router.get("/rig")
async def get_rig(station_id: str, apparatus_name: str, date: Optional[str] = None, user: dict = Depends(get_current_user)):
    tid = get_tenant_id(user)
    scope = add_tenant_to_query({}, user)
    date = date or (await _local_date(tid))
    await _sync_rig_cylinders(scope, tid, station_id, apparatus_name)
    cfg = await config_of(tid)
    scba_on = scba_enabled(cfg, apparatus_name)
    if scba_on and scba_group(apparatus_name):
        await _ensure_scba_sections(scope, tid, station_id, apparatus_name)
    comps = await db.truck_compartments.find(rig_q(scope, station_id, apparatus_name), {"_id": 0}).sort("order", 1).to_list(200)
    items = await db.truck_items.find(rig_q(scope, station_id, apparatus_name), {"_id": 0}).sort("order", 1).to_list(2000)
    for c in comps:
        c["items"] = [i for i in items if i["compartment_id"] == c["id"]]
    open_alerts = await db.station_log_entries.find({**scope, "category": {"$in": ["equipment", "apparatus"]}, "resolved": False, "source.type": "truck_check", "source.station_id": station_id, "source.apparatus_name": apparatus_name}, {"_id": 0}).sort("date", -1).to_list(200)
    history = await db.truck_checks.find(rig_q(scope, station_id, apparatus_name), {"_id": 0, "results": 0}).sort("completed_at", -1).to_list(20)
    since = (datetime.strptime(date, "%Y-%m-%d") - timedelta(days=40)).strftime("%Y-%m-%d")
    recent = await db.truck_checks.find({**rig_q(scope, station_id, apparatus_name), "date": {"$gte": since, "$lte": date}}, {"_id": 0, "id": 1, "cadence": 1, "date": 1, "completed_at": 1, "by": 1, "compartment_ids": 1, "item_ids": 1}).to_list(2000)
    legacy = [c["id"] for c in recent if c.get("item_ids") is None]
    if legacy:
        async for c in db.truck_checks.find({"id": {"$in": legacy}}, {"_id": 0, "id": 1, "results": 1}):
            next(x for x in recent if x["id"] == c["id"])["item_ids"] = list((c.get("results") or {}).keys())
    progress = {cad: _coverage(recent, cad, [c["id"] for c in comps if c["cadence"] == cad], date, tid, cfg) for cad in ("shift", "weekly", "monthly")}
    saved_items = {cad: _item_coverage(recent, cad, date, tid, cfg) for cad in ("shift", "weekly", "monthly")}
    due = {cad: _due(cad, recent, [c["id"] for c in comps if c["cadence"] == cad], date, tid, cfg) for cad in ("shift", "weekly", "monthly") if any(c["cadence"] == cad for c in comps)}
    tmpls = await ensure_templates(tid, scope)
    comp_names = {c["id"]: c["name"] for c in comps}
    expiring = [{**e, "compartment": comp_names.get(e["compartment_id"])} for e in _expiring(items, date)]
    expiring = sorted(expiring + _test_expiring(await db.scba_packs.find(rig_q(scope, station_id, apparatus_name), {"_id": 0}).to_list(200), await db.scba_cylinders.find(rig_q(scope, station_id, apparatus_name), {"_id": 0}).to_list(200), date), key=lambda x: x["days"])
    air_fills = await db.scba_air_fills.find(rig_q(scope, station_id, apparatus_name), {"_id": 0}).sort("at", -1).to_list(10)
    cylinders = await db.scba_cylinders.find({**rig_q(scope, station_id, apparatus_name), "status": "in_service"}, {"_id": 0}).sort("serial", 1).to_list(200)
    from routes.narcotic_routes import rig_summary as _narc
    return {"station_id": station_id, "apparatus_name": apparatus_name, "type": rig_type(apparatus_name), "scba_enabled": scba_on, "scba_group": scba_group(apparatus_name), "narcotic": await _narc(scope, tid, cfg, station_id, apparatus_name, date), "date": date, "compartments": comps, "open_alerts": open_alerts, "history": history,
            "config": cfg, "can_check": await can_check(user, station_id, apparatus_name, date), "is_admin": is_admin(user), "psi_bands": list(PSI_BANDS), "air_fills": air_fills, "cylinders": cylinders,
            "progress": progress, "saved_items": saved_items, "due": due, "inspections": tmpls, "inspection_defaults": _defaults(tmpls), "expiring": expiring, "ems_supply": await _ems_summary(user, station_id)}


def _admin(user):
    if not is_admin(user):
        raise HTTPException(status_code=403, detail="Only admins can change the rig setup")


@router.post("/rig/compartments")
async def add_compartment(station_id: str, apparatus_name: str, body: CompartmentIn, user: dict = Depends(get_current_user)):
    _admin(user)
    if body.cadence not in CADENCES:
        raise HTTPException(status_code=400, detail=f"cadence must be one of {list(CADENCES)}")
    scope = add_tenant_to_query({}, user)
    n = await db.truck_compartments.count_documents(rig_q(scope, station_id, apparatus_name))
    doc = {"id": str(uuid.uuid4()), "tenant_id": get_tenant_id(user), "station_id": station_id, "apparatus_name": apparatus_name, "name": body.name.strip(), "cadence": body.cadence, "order": body.order if body.order is not None else n}
    await db.truck_compartments.insert_one(dict(doc))
    doc["items"] = []
    return doc


@router.put("/compartments/{cid}")
async def edit_compartment(cid: str, body: CompartmentIn, user: dict = Depends(get_current_user)):
    _admin(user)
    if body.cadence not in CADENCES:
        raise HTTPException(status_code=400, detail=f"cadence must be one of {list(CADENCES)}")
    upd = {"name": body.name.strip(), "cadence": body.cadence}
    if body.order is not None:
        upd["order"] = body.order
    r = await db.truck_compartments.update_one(add_tenant_to_query({"id": cid}, user), {"$set": upd})
    if not r.matched_count:
        raise HTTPException(status_code=404, detail="Compartment not found")
    return {"id": cid, **upd}


@router.delete("/compartments/{cid}")
async def delete_compartment(cid: str, user: dict = Depends(get_current_user)):
    _admin(user)
    scope = add_tenant_to_query({"id": cid}, user)
    await db.truck_items.delete_many(add_tenant_to_query({"compartment_id": cid}, user))
    await db.truck_compartments.delete_one(scope)
    return {"deleted": cid}


def _item_fields(body: ItemIn) -> dict:
    if body.kind not in KINDS:
        raise HTTPException(status_code=400, detail=f"kind must be one of {list(KINDS)}")
    if body.expires_on:
        try:
            datetime.strptime(body.expires_on, "%Y-%m-%d")
        except ValueError:
            raise HTTPException(status_code=400, detail="expires_on must be YYYY-MM-DD")
    return {"name": body.name.strip(), "kind": body.kind, "hint": body.hint, "asset_number": (body.asset_number or "").lstrip("# ").strip() or None, "cylinder_asset": (body.cylinder_asset or "").lstrip("# ").strip() or None, "quantity": body.quantity,
            "min_quantity": body.min_quantity, "unit": body.unit, "expires_on": body.expires_on, "psi_min": body.psi_min,
            "inspection_template_id": body.inspection_template_id or None, "cylinder_template_id": body.cylinder_template_id or None}


@router.post("/compartments/{cid}/items")
async def add_item(cid: str, body: ItemIn, user: dict = Depends(get_current_user)):
    _admin(user)
    comp = await db.truck_compartments.find_one(add_tenant_to_query({"id": cid}, user), {"_id": 0})
    if not comp:
        raise HTTPException(status_code=404, detail="Compartment not found")
    n = await db.truck_items.count_documents(add_tenant_to_query({"compartment_id": cid}, user))
    doc = {"id": str(uuid.uuid4()), "tenant_id": get_tenant_id(user), "compartment_id": cid, "station_id": comp["station_id"], "apparatus_name": comp["apparatus_name"], **_item_fields(body), "order": body.order if body.order is not None else n}
    await db.truck_items.insert_one(dict(doc))
    return doc


@router.put("/items/{iid}")
async def edit_item(iid: str, body: ItemIn, user: dict = Depends(get_current_user)):
    _admin(user)
    upd = _item_fields(body)
    if body.order is not None:
        upd["order"] = body.order
    r = await db.truck_items.update_one(add_tenant_to_query({"id": iid}, user), {"$set": upd})
    if not r.matched_count:
        raise HTTPException(status_code=404, detail="Item not found")
    return {"id": iid, **upd}


@router.delete("/items/{iid}")
async def delete_item(iid: str, user: dict = Depends(get_current_user)):
    _admin(user)
    await db.truck_items.delete_one(add_tenant_to_query({"id": iid}, user))
    return {"deleted": iid}


# ---------- performing a check ----------

def _band_low(band):
    return {"4500-4300": 4300, "4200-4000": 4000, "<4000": 0}.get(band)


def _eval_steps(item: dict, res: dict, steps: Dict[str, dict], cfg: dict, date: str) -> dict:
    """Step-by-step inspection results → snapshot {step_id: {...}}; any failed step fails the item."""
    snap, fails, warn = {}, [], None
    psi_min = int(item.get("psi_min") or cfg.get("scba_psi_min") or 4000)
    for sid, sr in (res.get("steps") or {}).items():
        st = steps.get(sid)
        if not st:
            continue
        sr = sr or {}
        s_status, s_note = sr.get("status"), (sr.get("note") or "").strip()
        if st["kind"] == "psi" and sr.get("psi_band"):
            band = sr["psi_band"]
            if band not in PSI_BANDS:
                raise HTTPException(status_code=400, detail=f"psi_band must be one of {list(PSI_BANDS)}")
            if band == "<4000" or _band_low(band) < psi_min:
                s_status, s_note = "fail", s_note or f"Cylinder at {band} PSI — below department minimum of {psi_min} PSI"
            else:
                s_status = s_status or "pass"
            res["psi_band"] = band
        elif st["kind"] == "date" and sr.get("date"):
            try:
                days = (datetime.strptime(sr["date"], "%Y-%m-%d") - datetime.strptime(date, "%Y-%m-%d")).days
            except ValueError:
                raise HTTPException(status_code=400, detail=f"{st['text']}: date must be YYYY-MM-DD")
            if days < 0:
                s_status, s_note = "fail", s_note or f"{st['text']} past due ({sr['date']})"
            else:
                s_status = s_status or "pass"
                if days <= 30:
                    warn = f"{st['text']} due in {days} day{'s' if days != 1 else ''} ({sr['date']})"
        elif st["kind"] == "number" and sr.get("value") is not None:
            s_status = s_status or "pass"
        if s_status not in ("pass", "fail", "na", None):
            raise HTTPException(status_code=400, detail="step status must be pass|fail|na")
        if s_status == "fail" and not s_note:
            raise HTTPException(status_code=400, detail=f"Add a short note for the failed step: {item['name']} › {st['text']}")
        snap[sid] = {"text": st["text"], "kind": st["kind"], "section": st.get("section"), "status": s_status, "note": s_note, "psi_band": sr.get("psi_band"), "date": sr.get("date"), "value": sr.get("value")}
        if s_status == "fail":
            fails.append(snap[sid])
    if snap:
        res["steps"] = snap
        if fails:
            res["status"] = "fail"
            res["note"] = (res.get("note") or "").strip() or "; ".join(f"{f['text']} — {f['note']}" for f in fails)
        elif res.get("status") is None and all(s["status"] in ("pass", "na") for s in snap.values()):
            res["status"] = "pass"
        if warn and not res.get("warning"):
            res["warning"] = warn
    return res


def _evaluate(item: dict, res: dict, cfg: dict, date: str, steps: Optional[Dict[str, dict]] = None) -> dict:
    """Normalise a result: derive pass/fail for quantity / expiration / scba kinds (+ inspection steps)."""
    res = _eval_steps(item, dict(res), steps or {}, cfg, date)
    status = res.get("status")
    value = res.get("value")
    note = (res.get("note") or "").strip()
    kind = item["kind"]
    if kind == "quantity" and value is not None and item.get("min_quantity") is not None:
        status = "fail" if float(value) < float(item["min_quantity"]) else (status or "pass")
        if status == "fail" and not note:
            note = f"Short: {value:g} of {item['min_quantity']:g} {item.get('unit') or ''} minimum".strip()
    elif kind == "expiration":
        exp = res.get("expires_on") or item.get("expires_on")
        if exp:
            days = (datetime.strptime(exp, "%Y-%m-%d") - datetime.strptime(date, "%Y-%m-%d")).days
            if days < 0:
                status, note = "fail", note or f"Expired {exp}"
            elif days <= 30:
                res["warning"] = f"Expires in {days} day{'s' if days != 1 else ''} ({exp})"
                status = status or "pass"
    elif kind == "number" and value is not None:
        name = item["name"].lower()
        o2_min = cfg.get("o2_psi_min")
        if ("o2" in name or "oxygen" in name) and (item.get("unit") or "").lower() == "psi" and o2_min and float(value) < float(o2_min):
            status, note = "fail", note or f"O₂ cylinder at {value:g} PSI — below department minimum of {o2_min} PSI"
        elif status is None:
            status = "pass"
    elif kind == "scba":
        band = res.get("psi_band")
        if band and band not in PSI_BANDS:
            raise HTTPException(status_code=400, detail=f"psi_band must be one of {list(PSI_BANDS)}")
        band_low = {"4500-4300": 4300, "4200-4000": 4000, "<4000": 0}.get(band)
        psi_min = int(item.get("psi_min") or cfg.get("scba_psi_min") or 4000)
        if band and (band == "<4000" or band_low < psi_min):
            status, note = "fail", note or f"Cylinder below department minimum of {psi_min} PSI ({band} PSI)"
        elif band:
            status = status or "pass"
    if status not in ("pass", "fail", "na", None):
        raise HTTPException(status_code=400, detail="status must be pass|fail|na")
    return {**res, "status": status, "note": note}


@router.post("/rig/checks")
async def submit_check(station_id: str, apparatus_name: str, body: CheckIn, user: dict = Depends(get_current_user)):
    if body.cadence not in CADENCES:
        raise HTTPException(status_code=400, detail=f"cadence must be one of {list(CADENCES)}")
    tid = get_tenant_id(user)
    scope = add_tenant_to_query({}, user)
    date = body.date or (await _local_date(tid))
    if not await can_check(user, station_id, apparatus_name, date):
        raise HTTPException(status_code=403, detail="You are not assigned to this rig or station today")
    cfg = await config_of(tid)
    items = {i["id"]: i for i in await db.truck_items.find(rig_q(scope, station_id, apparatus_name), {"_id": 0}).to_list(2000)}
    comps = {c["id"]: c for c in await db.truck_compartments.find(rig_q(scope, station_id, apparatus_name), {"_id": 0}).to_list(200)}
    tmpls = {t["id"]: t for t in await ensure_templates(tid, scope)}
    defaults = _defaults(list(tmpls.values()))
    results, failures = {}, []
    readings = {k: v for k, v in body.readings.items() if v is not None}
    for iid, res in body.results.items():
        item = items.get(iid)
        if not item:
            continue
        r = _evaluate(item, res or {}, cfg, date, _step_map(item, tmpls, defaults))
        if r["status"] == "fail" and not r["note"]:
            raise HTTPException(status_code=400, detail=f"Add a short note for the failed item: {item['name']}")
        comp0 = comps.get(item["compartment_id"]) or {}
        r.update({"item_name": item["name"], "compartment": comp0.get("name"), "compartment_order": comp0.get("order", 0), "item_order": item.get("order", 0),
                  "kind": item["kind"], "unit": item.get("unit"), "asset_number": item.get("asset_number")})
        results[iid] = r
        if r["status"] == "fail":
            failures.append((item, r))
        # keep inventory current
        upd = {}
        if item["kind"] == "quantity" and r.get("value") is not None:
            upd["quantity"] = float(r["value"])
        if item["kind"] == "expiration" and r.get("expires_on"):
            upd["expires_on"] = r["expires_on"]
        if item["kind"] == "number" and r.get("value") is not None:
            nm = item["name"].lower()
            key = "mileage" if "mile" in nm else "engine_hours" if "engine" in nm else "pump_hours" if "pump" in nm else None
            if key:
                readings[key] = float(r["value"])
        if upd:
            await db.truck_items.update_one({"id": iid}, {"$set": upd})
    if not results and not any(v is not None for v in body.readings.values()):
        raise HTTPException(status_code=400, detail="Nothing was checked")
    station = await db.stations.find_one({**scope, "id": station_id}, {"_id": 0, "station_number": 1})
    check_id = str(uuid.uuid4())
    hhmm = await _local_hhmm(tid)
    log_ids = []
    for item, r in failures:
        comp = comps.get(item["compartment_id"]) or {}
        vehicle = rig_type(apparatus_name) and comp.get("name", "").lower().startswith(("cab", "fluids", "exterior", "pump", "aerial"))
        text = f"{apparatus_name} — {comp.get('name', '')}: {item['name']}" + (f" (asset {item['asset_number']})" if item.get("asset_number") else "") + f" — {r['note']}"
        photos = [p for p in (r.get("photo_ids") or []) if isinstance(p, str)][:PHOTO_LIMIT]
        doc = {"id": str(uuid.uuid4()), "tenant_id": tid, "station_id": station_id, "date": date, "shift": get_shift_for_date(date, tid), "time": hhmm, "category": "apparatus" if vehicle else "equipment", "text": text,
               "author_id": user.get("id"), "author": who(user), "created_at": now_iso(), "updated_at": None, "edited_by": None, "resolved": False, "resolved_at": None, "resolved_by": None, "photos": photos,
               "source": {"type": "truck_check", "check_id": check_id, "station_id": station_id, "apparatus_name": apparatus_name, "item_id": item["id"], "item_name": item["name"]}}
        await db.station_log_entries.insert_one(doc)
        log_ids.append(doc["id"])
        if photos:
            await db.truck_check_photos.update_many({**scope, "id": {"$in": photos}}, {"$set": {"check_id": check_id, "log_entry_id": doc["id"], "item_id": item["id"]}})
    doc = {"id": check_id, "tenant_id": tid, "station_id": station_id, "station_number": (station or {}).get("station_number"), "apparatus_name": apparatus_name, "date": date, "shift": get_shift_for_date(date, tid), "cadence": body.cadence,
           "compartment_ids": sorted({items[iid]["compartment_id"] for iid in results}), "item_ids": sorted(results),
           "readings": readings, "results": results, "pass_count": sum(1 for r in results.values() if r["status"] == "pass"), "fail_count": len(failures),
           "na_count": sum(1 for r in results.values() if r["status"] == "na"), "failures": [{"item_id": i["id"], "item": i["name"], "note": r["note"], "photo_ids": (r.get("photo_ids") or [])[:PHOTO_LIMIT]} for i, r in failures], "log_entry_ids": log_ids,
           "by": who(user), "by_id": user.get("id"), "completed_at": now_iso()}
    await db.truck_checks.insert_one(dict(doc))
    if failures:
        doc["alert"] = await _alert_failures(tid, user, station, station_id, apparatus_name, doc)
    return doc


async def _alert_failures(tid, user, station, station_id, apparatus_name, check: dict) -> dict:
    """Pre-programmed equipment alert roster → in-app now, email/SMS queued for the provider."""
    roster = await equipment_roster(tid)
    recipients = await roster_recipients(tid, station_id, exclude_user_id=user.get("id"))
    n = check["fail_count"]
    photos = sum(len(f.get("photo_ids") or []) for f in check["failures"])
    lines = [f"• {f['item']} — {f['note']}" for f in check["failures"][:8]]
    if n > 8:
        lines.append(f"…and {n - 8} more")
    msg = f"Station {(station or {}).get('station_number', '')} · {apparatus_name} · {check['date']} {check['shift']} Shift · reported by {check['by']}" + (f" · {photos} photo{'s' if photos != 1 else ''}" if photos else "") + "\n" + "\n".join(lines)
    return await dispatch_alert(tid, kind="equipment_alert", title=f"Equipment issue on {apparatus_name}: {n} item{'s' if n != 1 else ''} failed", message=msg, recipients=recipients, channels=roster["channels"],
                                link=f"/personnel/truck-checks/history?check={check['id']}&start={check['date'][:4]}-01-01", link_label="Open check record", metadata={"check_id": check["id"], "apparatus_name": apparatus_name, "station_id": station_id})


# ---------- failure photos (Emergent Object Storage) ----------

PHOTO_LIMIT = 3
PHOTO_MAX = 8 * 1024 * 1024
PHOTO_TYPES = {"image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/heic": "heic", "image/heif": "heif"}


@router.post("/photos")
async def upload_photo(file: UploadFile = File(...), user: dict = Depends(get_current_user)):
    """Crew snaps a photo of damaged gear while failing an item; returns {id} to attach to the result (photo_ids)."""
    ctype = (file.content_type or "").lower()
    if ctype not in PHOTO_TYPES:
        raise HTTPException(status_code=400, detail="Upload a photo (JPG, PNG, HEIC, WebP)")
    data = await file.read()
    if len(data) > PHOTO_MAX:
        raise HTTPException(status_code=400, detail="Photo too large — 8 MB max")
    tid = get_tenant_id(user)
    pid = str(uuid.uuid4())
    path = f"bc-staffing/truck-checks/{tid or 'default'}/{pid}.{PHOTO_TYPES[ctype]}"
    try:
        put_object(path, data, ctype)
    except Exception as e:
        raise HTTPException(status_code=502, detail=f"Could not store the photo: {e}")
    doc = {"id": pid, "tenant_id": tid, "storage_path": path, "content_type": ctype, "size": len(data), "uploaded_by": who(user), "uploaded_by_id": user.get("id"), "uploaded_at": now_iso(), "check_id": None, "log_entry_id": None, "item_id": None}
    await db.truck_check_photos.insert_one(dict(doc))
    return {"id": pid, "size": len(data), "content_type": ctype}


@router.get("/photos/{photo_id}")
async def get_photo(photo_id: str, user: dict = Depends(get_current_user)):
    p = await db.truck_check_photos.find_one(add_tenant_to_query({"id": photo_id}, user), {"_id": 0})
    if not p:
        raise HTTPException(status_code=404, detail="Photo not found")
    try:
        data, ctype = get_object(p["storage_path"])
    except Exception as e:
        raise HTTPException(status_code=502, detail=f"Could not load the photo: {e}")
    return Response(content=data, media_type=ctype or p["content_type"], headers={"Cache-Control": "private, max-age=86400"})


# ---------- equipment alert roster (admin) ----------

class RosterIn(BaseModel):
    roles: Optional[List[str]] = None
    station_officers: Optional[bool] = None
    user_ids: Optional[List[str]] = None
    channels: Optional[Dict[str, bool]] = None


@router.get("/alert-roster")
async def get_alert_roster(user: dict = Depends(get_current_user)):
    _admin(user)
    tid, scope = get_tenant_id(user), add_tenant_to_query({}, user)
    roster = await equipment_roster(tid)
    people = await db.users.find({**scope, "is_active": True}, {"_id": 0, "id": 1, "name": 1, "role": 1, "station_id": 1, "email": 1, "phone_number": 1}).sort("name", 1).to_list(1000)
    preview = await roster_recipients(tid, None)
    return {"roster": roster, "people": people, "preview_count": len(preview), "preview": [p["name"] for p in preview][:30]}


@router.put("/alert-roster")
async def set_alert_roster(body: RosterIn, user: dict = Depends(get_current_user)):
    _admin(user)
    tid = get_tenant_id(user)
    cur = await equipment_roster(tid)
    if body.roles is not None:
        bad = [r for r in body.roles if r not in (UserRole.ADMIN, UserRole.BATTALION_CHIEF, UserRole.CAPTAIN, UserRole.LIEUTENANT, UserRole.FIREFIGHTER)]
        if bad:
            raise HTTPException(status_code=400, detail=f"Unknown role(s): {bad}")
        cur["roles"] = body.roles
    if body.station_officers is not None:
        cur["station_officers"] = bool(body.station_officers)
    if body.user_ids is not None:
        cur["user_ids"] = body.user_ids
    if body.channels is not None:
        cur["channels"] = {k: bool(body.channels.get(k, cur["channels"].get(k, False))) for k in ("inapp", "email", "sms")}
    await db.tenants.update_one({"id": tid}, {"$set": {"settings.truck_checks.alert_roster": cur}})
    preview = await roster_recipients(tid, None)
    return {"roster": cur, "preview_count": len(preview), "preview": [p["name"] for p in preview][:30]}


@router.get("/alert-outbox")
async def alert_outbox(user: dict = Depends(get_current_user)):
    """Admin: what is waiting for the email / SMS provider."""
    _admin(user)
    scope = add_tenant_to_query({}, user)
    rows = await db.alert_outbox.find({**scope, "kind": "equipment_alert"}, {"_id": 0, "body": 0}).sort("created_at", -1).to_list(100)
    counts = {ch: await db.alert_outbox.count_documents({**scope, "channel": ch, "status": "queued"}) for ch in ("email", "sms")}
    return {"queued": counts, "recent": rows}


@router.get("/rig/checks/{check_id}")
async def get_check(check_id: str, user: dict = Depends(get_current_user)):
    c = await db.truck_checks.find_one(add_tenant_to_query({"id": check_id}, user), {"_id": 0})
    if not c:
        raise HTTPException(status_code=404, detail="Check not found")
    return {**(await _detail(c, add_tenant_to_query({}, user))), "can_delete": await _can_delete(user, c)}


async def _can_delete(user: dict, c: dict) -> bool:
    return is_admin(user) or (await officer_access(user))["all_stations"] or (c.get("by_id") and c.get("by_id") == user.get("id"))


@router.delete("/rig/checks/{check_id}")
async def delete_check(check_id: str, user: dict = Depends(get_current_user)):
    """Remove a mistaken / duplicate check and every Officer Log item it created; the check becomes due again."""
    scope = add_tenant_to_query({}, user)
    c = await db.truck_checks.find_one({**scope, "id": check_id}, {"_id": 0})
    if not c:
        raise HTTPException(status_code=404, detail="Check not found")
    if not await _can_delete(user, c):
        raise HTTPException(status_code=403, detail="Only the member who submitted this check, chiefs or admins can delete it")
    log_ids = c.get("log_entry_ids") or []
    removed = (await db.station_log_entries.delete_many({**scope, "id": {"$in": log_ids}})).deleted_count if log_ids else 0
    await db.truck_check_photos.delete_many({**scope, "check_id": check_id})
    await db.truck_checks.delete_one({"id": check_id})
    return {"deleted": check_id, "log_entries_removed": removed}


class FixIn(BaseModel):
    note: Optional[str] = None


@router.post("/alerts/{entry_id}/fix")
async def mark_fixed(entry_id: str, body: FixIn, user: dict = Depends(get_current_user)):
    """Anyone allowed to check that rig marks a failed item fixed → closes the Officer Log item."""
    scope = add_tenant_to_query({}, user)
    e = await db.station_log_entries.find_one({**scope, "id": entry_id, "source.type": "truck_check"}, {"_id": 0})
    if not e:
        raise HTTPException(status_code=404, detail="Open item not found")
    src = e["source"]
    tid = get_tenant_id(user)
    if not await can_check(user, src["station_id"], src["apparatus_name"], await _local_date(tid)):
        raise HTTPException(status_code=403, detail="You are not assigned to this rig or station today")
    note = (body.note or "").strip()
    upd = {"resolved": True, "resolved_at": now_iso(), "resolved_by": who(user), "resolution_note": note or None,
           "text": e["text"] + f" — FIXED {await _local_hhmm(tid)} by {who(user)}" + (f": {note}" if note else "")}
    await db.station_log_entries.update_one({"id": entry_id}, {"$set": upd})
    return {**e, **upd}


# ---------- history / records ----------

async def _detail(c: dict, scope: dict) -> dict:
    """Check + item-by-item results grouped by compartment (snapshot names first, current setup as fallback for older checks)."""
    items = {i["id"]: i for i in await db.truck_items.find(rig_q(scope, c["station_id"], c["apparatus_name"]), {"_id": 0}).to_list(2000)}
    comps = {x["id"]: x for x in await db.truck_compartments.find(rig_q(scope, c["station_id"], c["apparatus_name"]), {"_id": 0}).to_list(200)}
    groups: Dict[str, dict] = {}
    for iid, r in (c.get("results") or {}).items():
        it = items.get(iid) or {}
        comp = comps.get(it.get("compartment_id")) or {}
        cname = r.get("compartment") or comp.get("name") or "Removed from setup"
        g = groups.setdefault(cname, {"compartment": cname, "order": r.get("compartment_order", comp.get("order", 999)), "items": []})
        g["items"].append({"item_id": iid, "name": r.get("item_name") or it.get("name") or "Removed item", "kind": r.get("kind") or it.get("kind"), "unit": r.get("unit") or it.get("unit"),
                           "asset_number": r.get("asset_number") or it.get("asset_number"), "status": r.get("status"), "value": r.get("value"), "psi_band": r.get("psi_band"),
                           "expires_on": r.get("expires_on"), "note": r.get("note") or "", "warning": r.get("warning"), "order": r.get("item_order", it.get("order", 0)),
                           "photo_ids": (r.get("photo_ids") or [])[:PHOTO_LIMIT],
                           "steps": [{"id": sid, **s} for sid, s in (r.get("steps") or {}).items()]})
    out = sorted(groups.values(), key=lambda g: g["order"])
    for g in out:
        g["items"].sort(key=lambda i: i["order"])
    log_ids = c.get("log_entry_ids") or []
    logs = await db.station_log_entries.find({**scope, "id": {"$in": log_ids}}, {"_id": 0, "id": 1, "resolved": 1, "resolved_at": 1, "resolved_by": 1, "text": 1}).to_list(200) if log_ids else []
    return {**c, "groups": out, "log_entries": logs}


def _history_q(scope, station_id, apparatus_name, cadence, start, end, fails_only):
    q = dict(scope)
    if station_id:
        q["station_id"] = station_id
    if apparatus_name:
        q["apparatus_name"] = apparatus_name
    if cadence:
        if cadence not in CADENCES:
            raise HTTPException(status_code=400, detail=f"cadence must be one of {list(CADENCES)}")
        q["cadence"] = cadence
    for v, lbl in ((start, "start"), (end, "end")):
        if v:
            try:
                datetime.strptime(v, "%Y-%m-%d")
            except ValueError:
                raise HTTPException(status_code=400, detail=f"{lbl} must be YYYY-MM-DD")
    if start or end:
        q["date"] = {**({"$gte": start} if start else {}), **({"$lte": end} if end else {})}
    if fails_only:
        q["fail_count"] = {"$gt": 0}
    return q


@router.get("/history")
async def history(station_id: Optional[str] = None, apparatus_name: Optional[str] = None, cadence: Optional[str] = None, start: Optional[str] = None, end: Optional[str] = None,
                  fails_only: bool = False, page: int = 1, page_size: int = 50, user: dict = Depends(get_current_user)):
    scope = add_tenant_to_query({}, user)
    q = _history_q(scope, station_id, apparatus_name, cadence, start, end, fails_only)
    page, page_size = max(1, page), min(max(1, page_size), 200)
    total = await db.truck_checks.count_documents(q)
    checks = await db.truck_checks.find(q, {"_id": 0, "results": 0}).sort([("date", -1), ("completed_at", -1)]).skip((page - 1) * page_size).to_list(page_size)
    comp_names = {c["id"]: c["name"] for c in await db.truck_compartments.find(scope, {"_id": 0, "id": 1, "name": 1}).to_list(5000)}
    for c in checks:
        c["compartments"] = [comp_names.get(x, "Removed") for x in (c.get("compartment_ids") or [])]
    stations = await db.stations.find(scope, {"_id": 0, "id": 1, "station_number": 1, "apparatus": 1}).to_list(500)
    stations.sort(key=lambda s: str(s.get("station_number", "")).zfill(4))
    cfg = await config_of(get_tenant_id(user))
    return {"total": total, "page": page, "page_size": page_size, "checks": checks, "stations": stations, "retention_years": cfg["retention_years"], "is_admin": is_admin(user)}


async def purge_expired_checks() -> dict:
    """Nightly: delete checks older than each tenant's retention window (0 = keep forever); air fills older than the fill log window (5/7/10 yrs)."""
    removed, fills = {}, {}
    async for t in db.tenants.find({"settings.truck_checks.retention_years": {"$gt": 0}}, {"_id": 0, "id": 1, "settings.truck_checks.retention_years": 1}):
        yrs = int(t["settings"]["truck_checks"]["retention_years"])
        cutoff = (datetime.now(timezone.utc) - timedelta(days=365 * yrs)).strftime("%Y-%m-%d")
        r = await db.truck_checks.delete_many({"tenant_id": t["id"], "date": {"$lt": cutoff}})
        if r.deleted_count:
            removed[t["id"]] = r.deleted_count
    async for t in db.tenants.find({}, {"_id": 0, "id": 1, "settings.truck_checks.fill_retention_years": 1}):
        yrs = int((((t.get("settings") or {}).get("truck_checks") or {}).get("fill_retention_years")) or DEFAULT_CONFIG["fill_retention_years"])
        cutoff = (datetime.now(timezone.utc) - timedelta(days=365 * yrs)).strftime("%Y-%m-%d")
        r = await db.scba_air_fills.delete_many({"tenant_id": t["id"], "date": {"$lt": cutoff}})
        if r.deleted_count:
            fills[t["id"]] = r.deleted_count
    return {"removed": removed, "total": sum(removed.values()), "fills_removed": fills, "fills_total": sum(fills.values())}


# ---------- PDF ----------

GRID = [("GRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#94a3b8")), ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#1e293b")), ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
        ("VALIGN", (0, 0), (-1, -1), "TOP"), ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#f1f5f9")])]
RED, GREEN, GREY = colors.HexColor("#b91c1c"), colors.HexColor("#047857"), colors.HexColor("#475569")


def _result_text(i: dict) -> str:
    s = i.get("status")
    return {"pass": "PASS", "fail": "FAIL", "na": "N/A"}.get(s, "—")


def _value_text(i: dict) -> str:
    if i.get("kind") == "scba":
        return f"{i['psi_band']} PSI" if i.get("psi_band") else ""
    if i.get("kind") == "expiration":
        return i.get("expires_on") or ""
    if i.get("value") is not None:
        return f"{i['value']:g} {i.get('unit') or ''}".strip()
    return ""


def _nice(d: str) -> str:
    return datetime.strptime(d, "%Y-%m-%d").strftime("%A, %B %d, %Y")


def _photo_row(ids: List[str], photos: Dict[str, bytes]):
    imgs = []
    for pid in ids:
        data = photos.get(pid)
        if not data:
            continue
        try:
            im = RLImage(io.BytesIO(data))
            ratio = im.imageHeight / float(im.imageWidth or 1)
            im.drawWidth, im.drawHeight = 2.2 * inch, 2.2 * inch * ratio
            imgs.append(im)
        except Exception:
            continue
    return Table([imgs], colWidths=[2.3 * inch] * len(imgs), hAlign="LEFT") if imgs else None


def _check_story(c: dict, tenant_name: str, user: dict, photos: Optional[Dict[str, bytes]] = None) -> list:
    story = [_p(f"{tenant_name} — APPARATUS CHECK RECORD", 13, True, RED),
             _p(f"Station {c.get('station_number') or ''} · {c['apparatus_name']} · {_nice(c['date'])} · {c.get('shift')} Shift · {CADENCE_LABELS.get(c['cadence'], c['cadence'])}", 10, True),
             _p(f"Completed by {c.get('by')} at {c.get('completed_at', '')[:16].replace('T', ' ')} UTC", 8, color=GREY), Spacer(1, 4)]
    summary = f"{c.get('pass_count', 0)} pass · {c.get('fail_count', 0)} fail · {c.get('na_count', 0)} N/A"
    rd = c.get("readings") or {}
    if rd:
        summary += " · " + " · ".join(f"{k.replace('_', ' ').title()}: {v:g}" for k, v in rd.items())
    story += [_p(summary, 9, True, RED if c.get("fail_count") else GREEN), Spacer(1, 6)]
    for g in c.get("groups") or []:
        story.append(_p(g["compartment"].upper(), 9, True))
        rows = [[_p("Item", 8, True), _p("Result", 8, True), _p("Value", 8, True), _p("Note", 8, True)]]
        style = list(GRID)
        for i in g["items"]:
            n = len(rows)
            name = i["name"] + (f" (asset {i['asset_number']})" if i.get("asset_number") else "")
            note = i.get("note") or (i.get("warning") or "")
            rows.append([_p(name), _p(_result_text(i), 8, True, RED if i.get("status") == "fail" else GREEN if i.get("status") == "pass" else GREY), _p(_value_text(i)), _p(note, 8)])
            if i.get("status") == "fail":
                style.append(("BACKGROUND", (0, n), (-1, n), colors.HexColor("#fee2e2")))
            for s in i.get("steps") or []:
                n = len(rows)
                val = f"{s['psi_band']} PSI" if s.get("psi_band") else s.get("date") or (f"{s['value']:g}" if s.get("value") is not None else "")
                rows.append([_p(f"↳ {s.get('section') + ' · ' if s.get('section') else ''}{s['text']}", 8, color=GREY), _p(_result_text(s), 7, True, RED if s.get("status") == "fail" else GREEN if s.get("status") == "pass" else GREY), _p(val, 8), _p(s.get("note") or "", 7)])
                if s.get("status") == "fail":
                    style.append(("BACKGROUND", (0, n), (-1, n), colors.HexColor("#fee2e2")))
        t = Table(rows, colWidths=[2.9 * inch, 0.7 * inch, 1.1 * inch, 2.8 * inch], repeatRows=1)
        t.setStyle(TableStyle(style))
        story += [t, Spacer(1, 6)]
        for i in g["items"]:
            if i.get("photo_ids") and photos:
                pr = _photo_row(i["photo_ids"], photos)
                if pr:
                    story += [_p(f"Photos — {i['name']}", 8, True, RED), pr, Spacer(1, 6)]
    logs = c.get("log_entries") or []
    if logs:
        story.append(_p("OFFICER LOG ITEMS CREATED BY THIS CHECK", 9, True, colors.HexColor("#b45309")))
        rows = [[_p("Item", 8, True), _p("Status", 8, True)]] + [[_p(l.get("text", "")), _p(f"Resolved {l.get('resolved_at', '')[:10]} by {l.get('resolved_by')}" if l.get("resolved") else "OPEN", 8, True, GREEN if l.get("resolved") else RED)] for l in logs]
        t = Table(rows, colWidths=[5.7 * inch, 1.8 * inch])
        t.setStyle(TableStyle([("GRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#fcd34d")), ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#fef3c7")), ("VALIGN", (0, 0), (-1, -1), "TOP")]))
        story.append(t)
    story += [Spacer(1, 8), _p(f"Printed {datetime.now(timezone.utc).strftime('%Y-%m-%d %H:%M UTC')} by {who(user)}", 7, color=colors.grey)]
    return story


@router.get("/pdf")
async def checks_pdf(check_id: Optional[str] = None, station_id: Optional[str] = None, apparatus_name: Optional[str] = None, cadence: Optional[str] = None,
                     start: Optional[str] = None, end: Optional[str] = None, fails_only: bool = False, user: dict = Depends(get_current_user)):
    """One check (check_id) → full record. Otherwise a date-range report: summary of every check + every issue found."""
    tid = get_tenant_id(user)
    scope = add_tenant_to_query({}, user)
    tenant = await db.tenants.find_one({"id": tid}, {"_id": 0, "name": 1}) if tid else None
    tname = (tenant or {}).get("name") or "BC Staffing 360"
    buf = io.BytesIO()
    if check_id:
        c = await db.truck_checks.find_one({**scope, "id": check_id}, {"_id": 0})
        if not c:
            raise HTTPException(status_code=404, detail="Check not found")
        c = await _detail(c, scope)
        photos = {}
        for pid in [p for g in c["groups"] for i in g["items"] for p in (i.get("photo_ids") or [])]:
            pdoc = await db.truck_check_photos.find_one({**scope, "id": pid}, {"_id": 0, "storage_path": 1})
            if pdoc:
                try:
                    photos[pid] = get_object(pdoc["storage_path"])[0]
                except Exception:
                    pass
        SimpleDocTemplate(buf, pagesize=letter, leftMargin=0.5 * inch, rightMargin=0.5 * inch, topMargin=0.5 * inch, bottomMargin=0.5 * inch, title=f"{c['apparatus_name']} check {c['date']}").build(_check_story(c, tname, user, photos))
        fname = f"truck-check-{c['apparatus_name'].replace(' ', '-')}-{c['date']}.pdf"
    else:
        if not start or not end:
            raise HTTPException(status_code=400, detail="start and end are required for a range report")
        q = _history_q(scope, station_id, apparatus_name, cadence, start, end, fails_only)
        if end < start:
            raise HTTPException(status_code=400, detail="end must be on or after start")
        if (datetime.strptime(end, "%Y-%m-%d") - datetime.strptime(start, "%Y-%m-%d")).days > 366:
            raise HTTPException(status_code=400, detail="Pick a range of one year or less")
        checks = await db.truck_checks.find(q, {"_id": 0, "results": 0}).sort([("date", 1), ("station_number", 1), ("apparatus_name", 1)]).to_list(5000)
        st = await db.stations.find_one({**scope, "id": station_id}, {"_id": 0, "station_number": 1}) if station_id else None
        scope_txt = " · ".join(x for x in [f"Station {(st or {}).get('station_number', '')}" if station_id else "All stations", apparatus_name or "All rigs",
                                           CADENCE_LABELS.get(cadence, "All check types"), "Issues only" if fails_only else ""] if x)
        issues = sum(c.get("fail_count", 0) for c in checks)
        story = [_p(f"{tname} — APPARATUS CHECK REPORT", 13, True, RED), _p(f"{_nice(start)} → {_nice(end)}", 10, True), _p(scope_txt, 8, color=GREY), Spacer(1, 4),
                 _p(f"{len(checks)} check{'s' if len(checks) != 1 else ''} completed · {issues} issue{'s' if issues != 1 else ''} found", 9, True, RED if issues else GREEN), Spacer(1, 6)]
        rows = [[_p(h, 8, True) for h in ("Date", "Shift", "Sta", "Rig", "Type", "By", "Pass / Fail / N/A", "Readings")]]
        style = list(GRID)
        for n, c in enumerate(checks, start=1):
            rd = c.get("readings") or {}
            rows.append([_p(c["date"]), _p(c.get("shift") or ""), _p(c.get("station_number") or ""), _p(c["apparatus_name"]), _p(CADENCE_LABELS.get(c["cadence"], c["cadence"])), _p(c.get("by", ""), 8),
                         _p(f"{c.get('pass_count', 0)} / {c.get('fail_count', 0)} / {c.get('na_count', 0)}", 8, bool(c.get("fail_count")), RED if c.get("fail_count") else colors.black),
                         _p(" · ".join(f"{k.split('_')[0]} {v:g}" for k, v in rd.items()), 7)])
            if c.get("fail_count"):
                style.append(("BACKGROUND", (0, n), (-1, n), colors.HexColor("#fee2e2")))
        if len(rows) == 1:
            rows.append([_p("—")] + [_p("")] * 2 + [_p("No checks in this range.", color=colors.grey)] + [_p("")] * 4)
        t = Table(rows, colWidths=[0.75 * inch, 0.45 * inch, 0.4 * inch, 1.25 * inch, 0.85 * inch, 1.5 * inch, 1.1 * inch, 1.2 * inch], repeatRows=1)
        t.setStyle(TableStyle(style))
        story.append(t)
        fails = [(c, f) for c in checks for f in (c.get("failures") or [])]
        if fails:
            story += [PageBreak(), _p("ISSUES FOUND", 11, True, RED), Spacer(1, 4)]
            rows = [[_p(h, 8, True) for h in ("Date", "Sta", "Rig", "Item", "Note", "By")]] + [[_p(c["date"]), _p(c.get("station_number") or ""), _p(c["apparatus_name"]), _p(f["item"]), _p(f.get("note", ""), 8), _p(c.get("by", ""), 8)] for c, f in fails]
            t = Table(rows, colWidths=[0.75 * inch, 0.4 * inch, 1.2 * inch, 1.9 * inch, 2.1 * inch, 1.15 * inch], repeatRows=1)
            t.setStyle(TableStyle(GRID))
            story.append(t)
        story += [Spacer(1, 8), _p(f"Printed {datetime.now(timezone.utc).strftime('%Y-%m-%d %H:%M UTC')} by {who(user)}", 7, color=colors.grey)]
        SimpleDocTemplate(buf, pagesize=letter, leftMargin=0.5 * inch, rightMargin=0.5 * inch, topMargin=0.5 * inch, bottomMargin=0.5 * inch, title=f"Apparatus checks {start} to {end}").build(story)
        fname = f"truck-checks-{start}_{end}.pdf"
    buf.seek(0)
    return StreamingResponse(buf, media_type="application/pdf", headers={"Content-Disposition": f'inline; filename="{fname}"'})


# ---------- monthly shift comparison report ----------

def _month_range(month: str, today: str):
    try:
        first = datetime.strptime(month + "-01", "%Y-%m-%d")
    except ValueError:
        raise HTTPException(status_code=400, detail="month must be YYYY-MM")
    nxt = (first.replace(day=28) + timedelta(days=4)).replace(day=1)
    last = (nxt - timedelta(days=1)).strftime("%Y-%m-%d")
    return first.strftime("%Y-%m-%d"), last, min(last, today)


async def _shift_report(tid, scope, month: Optional[str]) -> dict:
    from shift_schedule import cached_settings, schedule_of, shifts_in
    cfg = await config_of(tid)
    today = await _local_date(tid)
    month = month or today[:7]
    first, last, end = _month_range(month, today)
    shifts = shifts_in(schedule_of(cached_settings(tid)))
    comps = await db.truck_compartments.find(scope, {"_id": 0, "id": 1, "station_id": 1, "apparatus_name": 1, "cadence": 1}).to_list(5000)
    rigs: Dict[tuple, List[str]] = {}
    for c in comps:
        if c["cadence"] == "shift":
            rigs.setdefault((c["station_id"], c["apparatus_name"]), []).append(c["id"])
    st_num = {s["id"]: s.get("station_number") for s in await db.stations.find(scope, {"_id": 0, "id": 1, "station_number": 1}).to_list(500)}
    since = (datetime.strptime(first, "%Y-%m-%d") - timedelta(days=10)).strftime("%Y-%m-%d")
    checks = await db.truck_checks.find({**scope, "date": {"$gte": since, "$lte": end}}, {"_id": 0, "results": 0}).to_list(20000)
    # shift-check windows in the month (tour starts or duty days), up to today
    windows = []
    d = datetime.strptime(first, "%Y-%m-%d")
    while d.strftime("%Y-%m-%d") <= end:
        ds = d.strftime("%Y-%m-%d")
        info = get_tour_info(ds, tid)
        if cfg["shift_cadence"] == "tour":
            if info["day"] == 1:
                w_end = (d + timedelta(days=info["length"] - 1)).strftime("%Y-%m-%d")
                windows.append((info["shift"], ds, min(w_end, end)))
        else:
            windows.append((info["shift"], ds, ds))
        d += timedelta(days=1)
    per_shift = {s: {"shift": s, "expected": 0, "done": 0, "partial": 0, "weekly_done": 0, "monthly_done": 0, "issues_raised": 0, "issues_fixed": 0, "open_issues": 0, "days_to_fix": []} for s in shifts}
    per_rig = {k: {"station_number": st_num.get(k[0]), "apparatus_name": k[1], "shifts": {s: {"expected": 0, "done": 0} for s in shifts}} for k in rigs}
    for shift, w_start, w_end in windows:
        if shift not in per_shift:
            continue
        for key, comp_ids in rigs.items():
            mine = [c for c in checks if c["station_id"] == key[0] and c["apparatus_name"] == key[1]]
            cov = _coverage(mine, "shift", comp_ids, w_end, tid, cfg)
            per_shift[shift]["expected"] += 1
            per_rig[key]["shifts"][shift]["expected"] += 1
            if len(cov) >= len(comp_ids):
                per_shift[shift]["done"] += 1
                per_rig[key]["shifts"][shift]["done"] += 1
            elif cov:
                per_shift[shift]["partial"] += 1
    for c in checks:
        s = per_shift.get(c.get("shift"))
        if not s or not (first <= c["date"] <= end):
            continue
        if c["cadence"] == "weekly":
            s["weekly_done"] += 1
        elif c["cadence"] == "monthly":
            s["monthly_done"] += 1
        s["issues_raised"] += c.get("fail_count", 0)
    entries = await db.station_log_entries.find({**scope, "source.type": "truck_check", "date": {"$gte": first, "$lte": end}}, {"_id": 0, "shift": 1, "date": 1, "resolved": 1, "resolved_at": 1}).to_list(20000)
    for e in entries:
        s = per_shift.get(e.get("shift"))
        if not s:
            continue
        if e.get("resolved") and e.get("resolved_at"):
            s["issues_fixed"] += 1
            s["days_to_fix"].append(max(0, (datetime.fromisoformat(e["resolved_at"]).date() - datetime.strptime(e["date"], "%Y-%m-%d").date()).days))
        elif not e.get("resolved"):
            s["open_issues"] += 1
    out = []
    for s in shifts:
        r = per_shift[s]
        r["rate"] = round(100 * r["done"] / r["expected"]) if r["expected"] else None
        r["avg_days_to_fix"] = round(sum(r["days_to_fix"]) / len(r["days_to_fix"]), 1) if r["days_to_fix"] else None
        r.pop("days_to_fix")
        out.append(r)
    rig_rows = sorted(per_rig.values(), key=lambda r: (str(r["station_number"] or "").zfill(4), r["apparatus_name"]))
    return {"month": month, "first": first, "last": last, "through": end, "shift_cadence": cfg["shift_cadence"], "shifts": out, "rigs": rig_rows, "rig_count": len(rigs)}


@router.get("/report/shifts")
async def shift_report(month: Optional[str] = None, user: dict = Depends(get_current_user)):
    return await _shift_report(get_tenant_id(user), add_tenant_to_query({}, user), month)


@router.get("/report/shifts/pdf")
async def shift_report_pdf(month: Optional[str] = None, user: dict = Depends(get_current_user)):
    tid, scope = get_tenant_id(user), add_tenant_to_query({}, user)
    rep = await _shift_report(tid, scope, month)
    tenant = await db.tenants.find_one({"id": tid}, {"_id": 0, "name": 1}) if tid else None
    tname = (tenant or {}).get("name") or "BC Staffing 360"
    mlabel = datetime.strptime(rep["month"] + "-01", "%Y-%m-%d").strftime("%B %Y")
    story = [_p(f"{tname} — SHIFT COMPARISON: APPARATUS CHECKS", 13, True, RED), _p(f"{mlabel} · through {_nice(rep['through'])} · {rep['rig_count']} rigs · shift checks {'once per tour' if rep['shift_cadence'] == 'tour' else 'every duty day'}", 9, color=GREY), Spacer(1, 8)]
    hdr = ["", *[f"{s['shift']} Shift" for s in rep["shifts"]]]
    pct = lambda v: "—" if v is None else f"{v}%"  # noqa: E731
    rows = [["Shift checks completed", *[f"{s['done']} of {s['expected']}" for s in rep["shifts"]]], ["Completion rate", *[pct(s["rate"]) for s in rep["shifts"]]], ["Started, not finished", *[str(s["partial"]) for s in rep["shifts"]]],
            ["Weekly checks done", *[str(s["weekly_done"]) for s in rep["shifts"]]], ["Monthly checks done", *[str(s["monthly_done"]) for s in rep["shifts"]]],
            ["Issues raised", *[str(s["issues_raised"]) for s in rep["shifts"]]], ["Issues fixed", *[str(s["issues_fixed"]) for s in rep["shifts"]]], ["Still open", *[str(s["open_issues"]) for s in rep["shifts"]]],
            ["Avg. days to fix", *["—" if s["avg_days_to_fix"] is None else str(s["avg_days_to_fix"]) for s in rep["shifts"]]]]
    data = [[_p(h, 9, True) for h in hdr]] + [[_p(r[0], 9, True)] + [_p(v, 9) for v in r[1:]] for r in rows]
    n = len(rep["shifts"])
    t = Table(data, colWidths=[2.3 * inch] + [(5.2 * inch) / max(n, 1)] * n)
    style = list(GRID)
    best = max((s["rate"] or 0 for s in rep["shifts"]), default=0)
    for i, s in enumerate(rep["shifts"], start=1):
        if s["rate"] and s["rate"] == best:
            style.append(("BACKGROUND", (i, 2), (i, 2), colors.HexColor("#d1fae5")))
    t.setStyle(TableStyle(style))
    story += [t, Spacer(1, 12), _p("BY RIG — shift checks completed / expected", 10, True), Spacer(1, 4)]
    data = [[_p("Sta", 8, True), _p("Rig", 8, True), *[_p(f"{s['shift']}", 8, True) for s in rep["shifts"]]]]
    for r in rep["rigs"]:
        data.append([_p(str(r["station_number"] or "")), _p(r["apparatus_name"]), *[_p(f"{r['shifts'][s['shift']]['done']} / {r['shifts'][s['shift']]['expected']}", 8, False, RED if r["shifts"][s["shift"]]["done"] < r["shifts"][s["shift"]]["expected"] else GREEN) for s in rep["shifts"]]])
    if len(data) == 1:
        data.append([_p("—"), _p("No rigs configured", color=colors.grey), *[_p("") for _ in rep["shifts"]]])
    t = Table(data, colWidths=[0.5 * inch, 2.3 * inch] + [(4.7 * inch) / max(n, 1)] * n, repeatRows=1)
    t.setStyle(TableStyle(GRID))
    story += [t, Spacer(1, 8), _p(f"Printed {datetime.now(timezone.utc).strftime('%Y-%m-%d %H:%M UTC')} by {who(user)}", 7, color=colors.grey)]
    buf = io.BytesIO()
    SimpleDocTemplate(buf, pagesize=letter, leftMargin=0.5 * inch, rightMargin=0.5 * inch, topMargin=0.5 * inch, bottomMargin=0.5 * inch, title=f"Shift comparison {rep['month']}").build(story)
    buf.seek(0)
    return StreamingResponse(buf, media_type="application/pdf", headers={"Content-Disposition": f'inline; filename="shift-comparison-{rep["month"]}.pdf"'})


# ---------- SCBA cylinder inventory + air fill log ----------

CYL_STATUS = ("in_service", "out_of_service")
EQUIP_TYPES = ("cylinder",)
FILL_BANDS = ("4500-4300", "4200-4000")


class CylinderIn(BaseModel):
    serial: str
    asset_number: Optional[str] = None
    status: str = "in_service"
    equip_type: str = "cylinder"
    station_id: Optional[str] = None       # assigned rig (optional)
    apparatus_name: Optional[str] = None
    notes: Optional[str] = None
    hydro_due: Optional[str] = None        # next hydrostatic test due (YYYY-MM-DD)
    duration_min: Optional[int] = None     # 30 | 45 | 60 minute cylinder (when the department turns sizes on)


class CylinderPatch(BaseModel):
    serial: Optional[str] = None
    asset_number: Optional[str] = None
    status: Optional[str] = None
    station_id: Optional[str] = None
    apparatus_name: Optional[str] = None
    notes: Optional[str] = None
    hydro_due: Optional[str] = None
    clear_hydro: bool = False
    unassign: bool = False
    duration_min: Optional[int] = None
    clear_duration: bool = False


HYDRO_WARN_DAYS = 90


def _hydro_date(v: Optional[str]) -> Optional[str]:
    if not v or not v.strip():
        return None
    try:
        datetime.strptime(v.strip(), "%Y-%m-%d")
    except ValueError:
        raise HTTPException(status_code=400, detail="Hydro due date must be YYYY-MM-DD")
    return v.strip()


def _hydro_days(c: dict, today: str) -> Optional[int]:
    return (datetime.strptime(c["hydro_due"], "%Y-%m-%d") - datetime.strptime(today, "%Y-%m-%d")).days if c.get("hydro_due") else None


def _add_months(date: str, months: int) -> str:
    d = datetime.strptime(date, "%Y-%m-%d")
    y, m = divmod(d.month - 1 + months, 12)
    y, m = d.year + y, m + 1
    last = (datetime(y + (m == 12), (m % 12) + 1, 1) - timedelta(days=1)).day
    return datetime(y, m, min(d.day, last)).strftime("%Y-%m-%d")


def _test_expiring(packs: List[dict], cyls: List[dict], date: str) -> List[dict]:
    """Pack flow tests and cylinder hydro tests due within the warning window, shaped like checklist expirations."""
    out = []
    for p in packs:
        if p.get("status") == "in_service" and p.get("flow_test_due"):
            days = _hydro_days({"hydro_due": p["flow_test_due"]}, date)
            if days <= HYDRO_WARN_DAYS:
                out.append({"item_id": f"flow-{p['id']}", "kind": "flow", "name": f"SCBA pack {p['serial']} — flow test", "expires_on": p["flow_test_due"], "days": days, "asset_number": p.get("asset_number"), "compartment": p.get("seat") or "SCBA pack", "equip_id": p["id"]})
    for c in cyls:
        if c.get("status") == "in_service" and c.get("hydro_due"):
            days = _hydro_days(c, date)
            if days <= HYDRO_WARN_DAYS:
                out.append({"item_id": f"hydro-{c['id']}", "kind": "hydro", "name": f"Cylinder {c['serial']} — hydrostatic test", "expires_on": c["hydro_due"], "days": days, "asset_number": c.get("asset_number"), "compartment": c.get("seat") or "Spare cylinder", "equip_id": c["id"]})
    return sorted(out, key=lambda x: x["days"])


class TestedIn(BaseModel):
    date: Optional[str] = None  # test date (YYYY-MM-DD); defaults to today
    note: Optional[str] = None  # tester / vendor / result for the inspector's log


async def _log_test(scope: dict, tid, user: dict, kind: str, equip: dict, date: str, due: str, interval: str, note: Optional[str]) -> dict:
    """Permanent dated entry for every flow / hydro test reset (printable for ISO or the state inspector)."""
    st = await db.stations.find_one({**scope, "id": equip.get("station_id")}, {"_id": 0, "station_number": 1}) if equip.get("station_id") else None
    entry = {"id": str(uuid.uuid4()), "tenant_id": tid, "kind": kind, "equip_id": equip["id"], "serial": equip.get("serial"), "asset_number": equip.get("asset_number"),
             "station_id": equip.get("station_id"), "station_number": (st or {}).get("station_number"), "apparatus_name": equip.get("apparatus_name"), "seat": equip.get("seat"),
             "duration_min": equip.get("duration_min"), "test_date": date, "next_due": due, "interval": interval, "note": (note or "").strip() or None,
             "by": who(user), "by_id": user.get("id"), "at": datetime.now(timezone.utc).isoformat()}
    await db.scba_test_log.insert_one(dict(entry))
    return entry


class CylindersBulkIn(BaseModel):
    serials: List[str]
    station_id: Optional[str] = None
    apparatus_name: Optional[str] = None
    duration_min: Optional[int] = None


def _duration(v: Optional[int]) -> Optional[int]:
    if v is None:
        return None
    if int(v) not in CYLINDER_DURATIONS:
        raise HTTPException(status_code=400, detail=f"duration_min must be one of {list(CYLINDER_DURATIONS)}")
    return int(v)


class AirFillIn(BaseModel):
    cylinder_id: str
    psi_band: Optional[str] = None         # quick band, or…
    psi: Optional[int] = None              # …exact PSI typed / picked on the wheel (band is derived)
    start_psi: Optional[int] = None        # gauge reading before the fill
    issue: bool = False
    issue_note: Optional[str] = None
    station_id: Optional[str] = None       # where it was filled / which rig it rides on
    apparatus_name: Optional[str] = None
    note: Optional[str] = None


PSI_MAX = 6000


def _band_of_psi(psi: int) -> str:
    return "4500-4300" if psi >= 4300 else "4200-4000" if psi >= 4000 else "<4000"


def fill_label(f: dict) -> str:
    end = f"{f['psi']} PSI" if f.get("psi") else f"{f.get('psi_band')} PSI"
    return (f"{f['start_psi']} → " if f.get("start_psi") is not None else "") + end + (" ⚠" if f.get("issue") else "")


def _cyl_doc(tid, body: CylinderIn) -> dict:
    if body.status not in CYL_STATUS:
        raise HTTPException(status_code=400, detail=f"status must be one of {list(CYL_STATUS)}")
    if body.equip_type not in EQUIP_TYPES:
        raise HTTPException(status_code=400, detail=f"equip_type must be one of {list(EQUIP_TYPES)}")
    if not body.serial.strip():
        raise HTTPException(status_code=400, detail="Serial number is required")
    return {"id": str(uuid.uuid4()), "tenant_id": tid, "equip_type": body.equip_type, "serial": body.serial.strip(), "asset_number": (body.asset_number or "").strip() or None, "status": body.status,
            "station_id": body.station_id or None, "apparatus_name": (body.apparatus_name or "").strip() or None, "notes": (body.notes or "").strip() or None, "hydro_due": _hydro_date(body.hydro_due),
            "duration_min": _duration(body.duration_min), "last_fill": None, "created_at": now_iso()}


async def _rig_list(scope) -> List[dict]:
    stations = await db.stations.find(scope, {"_id": 0, "id": 1, "station_number": 1, "apparatus": 1}).to_list(500)
    stations.sort(key=lambda s: str(s.get("station_number", "")).zfill(4))
    return [{"station_id": s["id"], "station_number": s.get("station_number"), "apparatus_name": a} for s in stations for a in (s.get("apparatus") or [])]


@router.get("/cylinders")
async def list_cylinders(user: dict = Depends(get_current_user)):
    scope = add_tenant_to_query({}, user)
    tid = get_tenant_id(user)
    cyls = await db.scba_cylinders.find(scope, {"_id": 0}).to_list(5000)
    cyls.sort(key=lambda c: (c["status"] != "in_service", c["serial"]))
    nums = {r["station_id"]: r["station_number"] for r in await _rig_list(scope)}
    today = await _local_date(get_tenant_id(user))
    for c in cyls:
        c["station_number"] = nums.get(c.get("station_id"))
        c["hydro_days"] = _hydro_days(c, today)
        c["hydro_flag"] = c["hydro_days"] is not None and c["hydro_days"] <= HYDRO_WARN_DAYS
    return {"cylinders": cyls, "rigs": await _rig_list(scope), "is_admin": is_admin(user), "fill_bands": list(FILL_BANDS), "hydro_warn_days": HYDRO_WARN_DAYS, "today": today,
            "cylinder_durations": (await config_of(tid))["cylinder_durations"], "hydro_years": (await config_of(tid))["hydro_years"],
            "hydro_due_count": sum(1 for c in cyls if c["hydro_flag"] and c["status"] == "in_service")}


@router.post("/cylinders")
async def add_cylinder(body: CylinderIn, user: dict = Depends(get_current_user)):
    _admin(user)
    tid, scope = get_tenant_id(user), add_tenant_to_query({}, user)
    doc = _cyl_doc(tid, body)
    if await db.scba_cylinders.find_one({**scope, "serial": doc["serial"]}, {"_id": 1}):
        raise HTTPException(status_code=409, detail=f"Serial {doc['serial']} is already in the inventory")
    await db.scba_cylinders.insert_one(dict(doc))
    await _sync_cylinder_items(scope, tid, [doc])
    return doc


@router.post("/cylinders/bulk")
async def add_cylinders_bulk(body: CylindersBulkIn, user: dict = Depends(get_current_user)):
    """Paste a list of serials (one per line); existing serials are skipped."""
    _admin(user)
    tid, scope = get_tenant_id(user), add_tenant_to_query({}, user)
    have = {c["serial"] for c in await db.scba_cylinders.find(scope, {"_id": 0, "serial": 1}).to_list(10000)}
    added, skipped = [], 0
    for s in dict.fromkeys(x.strip() for x in body.serials if x.strip()):
        if s in have:
            skipped += 1
            continue
        doc = _cyl_doc(tid, CylinderIn(serial=s, station_id=body.station_id, apparatus_name=body.apparatus_name, duration_min=body.duration_min))
        await db.scba_cylinders.insert_one(dict(doc))
        await _sync_cylinder_items(scope, tid, [doc])
        added.append(s)
    return {"added": added, "skipped": skipped}


@router.put("/cylinders/{cyl_id}")
async def edit_cylinder(cyl_id: str, body: CylinderPatch, user: dict = Depends(get_current_user)):
    _admin(user)
    scope = add_tenant_to_query({}, user)
    upd = {}
    if body.serial is not None:
        s = body.serial.strip()
        if not s:
            raise HTTPException(status_code=400, detail="Serial number is required")
        if await db.scba_cylinders.find_one({**scope, "serial": s, "id": {"$ne": cyl_id}}, {"_id": 1}):
            raise HTTPException(status_code=409, detail=f"Serial {s} is already in the inventory")
        upd["serial"] = s
    if body.asset_number is not None:
        upd["asset_number"] = body.asset_number.strip() or None
    if body.status is not None:
        if body.status not in CYL_STATUS:
            raise HTTPException(status_code=400, detail=f"status must be one of {list(CYL_STATUS)}")
        upd["status"] = body.status
    if body.notes is not None:
        upd["notes"] = body.notes.strip() or None
    if body.clear_duration:
        upd["duration_min"] = None
    elif body.duration_min is not None:
        upd["duration_min"] = _duration(body.duration_min)
    if body.clear_hydro:
        upd["hydro_due"] = None
    elif body.hydro_due is not None:
        upd["hydro_due"] = _hydro_date(body.hydro_due)
    if body.unassign:
        upd["station_id"], upd["apparatus_name"] = None, None
    elif body.station_id is not None or body.apparatus_name is not None:
        upd["station_id"], upd["apparatus_name"] = body.station_id or None, (body.apparatus_name or "").strip() or None
    r = await db.scba_cylinders.find_one_and_update({**scope, "id": cyl_id}, {"$set": upd}, projection={"_id": 0}, return_document=True)
    if not r:
        raise HTTPException(status_code=404, detail="Cylinder not found")
    await _sync_cylinder_items(scope, get_tenant_id(user), [r])
    return r


@router.post("/cylinders/{cyl_id}/tested")
async def cylinder_tested(cyl_id: str, body: TestedIn, user: dict = Depends(get_current_user)):
    """Reset after a hydrostatic test: records the test date and rolls hydro_due forward by the department's 3/5/7-year interval."""
    _admin(user)
    scope, tid = add_tenant_to_query({}, user), get_tenant_id(user)
    date = _hydro_date(body.date) or await _local_date(tid)
    years = (await config_of(tid))["hydro_years"]
    due = _add_months(date, 12 * years)
    r = await db.scba_cylinders.find_one_and_update({**scope, "id": cyl_id}, {"$set": {"last_hydro": date, "hydro_due": due}}, projection={"_id": 0}, return_document=True)
    if not r:
        raise HTTPException(status_code=404, detail="Cylinder not found")
    await _sync_cylinder_items(scope, tid, [r])
    r["log"] = await _log_test(scope, tid, user, "hydro", r, date, due, f"{years} yr", body.note)
    return r


@router.delete("/cylinders/{cyl_id}")
async def delete_cylinder(cyl_id: str, user: dict = Depends(get_current_user)):
    _admin(user)
    scope = add_tenant_to_query({}, user)
    r = await db.scba_cylinders.delete_one({**scope, "id": cyl_id})
    if not r.deleted_count:
        raise HTTPException(status_code=404, detail="Cylinder not found")
    await db.truck_items.delete_many({**scope, "cylinder_id": cyl_id})
    await _prune_managed(scope)
    return {"deleted": cyl_id}


class FillLine(BaseModel):
    cylinder_id: str
    start_psi: Optional[int] = None      # gauge reading BEFORE the fill
    psi: Optional[int] = None            # per-cylinder ending PSI (defaults to the batch's)


class AirFillBatchIn(BaseModel):
    lines: List[FillLine]
    psi: Optional[int] = None            # ending PSI for every line unless overridden
    station_id: Optional[str] = None     # cascade / station used to fill
    apparatus_name: Optional[str] = None
    note: Optional[str] = None
    issue: bool = False                  # problems noticed while filling → Officer Log item + equipment roster alert per bottle
    issue_note: Optional[str] = None


def _psi(v: Optional[int], label: str = "PSI") -> Optional[int]:
    if v is None:
        return None
    v = int(v)
    if not 0 <= v <= PSI_MAX:
        raise HTTPException(status_code=400, detail=f"{label} must be between 0 and {PSI_MAX}")
    return v


async def _record_fill(user, tid, scope, cyl: dict, psi: Optional[int], band: str, start_psi: Optional[int], station_id, apparatus, station, note, issue: bool, issue_note: Optional[str]) -> dict:
    date = await _local_date(tid)
    doc = {"id": str(uuid.uuid4()), "tenant_id": tid, "cylinder_id": cyl["id"], "serial": cyl["serial"], "asset_number": cyl.get("asset_number"), "psi_band": band, "psi": psi, "start_psi": start_psi,
           "station_id": station_id, "station_number": (station or {}).get("station_number"), "apparatus_name": apparatus, "date": date, "shift": get_shift_for_date(date, tid),
           "time": await _local_hhmm(tid), "note": (note or "").strip() or None, "issue": bool(issue), "issue_note": (issue_note or "").strip() or None, "by": who(user), "by_id": user.get("id"), "at": now_iso()}
    if issue:
        text = f"SCBA cylinder SN {cyl['serial']}" + (f" (asset {cyl['asset_number']})" if cyl.get("asset_number") else "") + f" — issue noted during air fill: {doc['issue_note'] or 'see fill log'}"
        log = {"id": str(uuid.uuid4()), "tenant_id": tid, "station_id": station_id, "date": date, "shift": doc["shift"], "time": doc["time"], "category": "equipment", "text": text, "author_id": user.get("id"), "author": who(user),
               "created_at": now_iso(), "updated_at": None, "edited_by": None, "resolved": False, "resolved_at": None, "resolved_by": None, "photos": [],
               "source": {"type": "air_fill", "fill_id": doc["id"], "cylinder_id": cyl["id"], "serial": cyl["serial"], "station_id": station_id, "apparatus_name": apparatus}}
        await db.station_log_entries.insert_one(log)
        doc["log_entry_id"] = log["id"]
    await db.scba_air_fills.insert_one(dict(doc))
    cyl_upd = {"last_fill": {k: doc[k] for k in ("psi_band", "psi", "start_psi", "date", "time", "by", "at", "apparatus_name", "note", "issue")}}
    if issue:
        cyl_upd["issue_flag"] = {"note": doc["issue_note"], "at": now_iso(), "by": who(user), "fill_id": doc["id"], "log_entry_id": doc["log_entry_id"]}
    await db.scba_cylinders.update_one({"id": cyl["id"]}, {"$set": cyl_upd})
    return doc


async def _alert_fill_issues(tid, user, station_id, station, fills: List[dict]) -> dict:
    roster = await equipment_roster(tid)
    recipients = await roster_recipients(tid, station_id, exclude_user_id=user.get("id"))
    lines = [f"• SN {f['serial']}" + (f" (asset {f['asset_number']})" if f.get("asset_number") else "") + f": {f.get('issue_note') or 'issue noted'}" + (f" · {f['start_psi']} → {f['psi']} PSI" if f.get("start_psi") is not None and f.get("psi") else "") for f in fills]
    msg = f"Station {(station or {}).get('station_number', '')} · {fills[0]['date']} {fills[0]['shift']} Shift · reported by {who(user)} during air fill\n" + "\n".join(lines)
    return await dispatch_alert(tid, kind="equipment_alert", title=f"SCBA cylinder issue during air fill: {len(fills)} bottle{'s' if len(fills) != 1 else ''}", message=msg, recipients=recipients, channels=roster["channels"],
                                link="/personnel/truck-checks/air-fills", link_label="Open Air Fill Log", metadata={"fill_ids": [f["id"] for f in fills], "station_id": station_id})


async def _fill_batch(user, lines: List[FillLine], psi_default: Optional[int], band_default: Optional[str], station_id_in, apparatus_in, note, issue, issue_note) -> List[dict]:
    tid, scope = get_tenant_id(user), add_tenant_to_query({}, user)
    if not lines:
        raise HTTPException(status_code=400, detail="Pick at least one cylinder")
    if issue and not (issue_note or "").strip():
        raise HTTPException(status_code=400, detail="Describe the issue noticed while filling")
    ids = [ln.cylinder_id for ln in lines]
    cyls = {c["id"]: c for c in await db.scba_cylinders.find({**scope, "id": {"$in": ids}}, {"_id": 0}).to_list(200)}
    if len(cyls) != len(set(ids)):
        raise HTTPException(status_code=404, detail="Pick cylinders from the SCBA inventory")
    out = []
    first = cyls[ids[0]]
    station_id = station_id_in or first.get("station_id")
    station = await db.stations.find_one({**scope, "id": station_id}, {"_id": 0, "station_number": 1}) if station_id else None
    for ln in lines:
        cyl = cyls[ln.cylinder_id]
        psi = _psi(ln.psi if ln.psi is not None else psi_default, "Ending PSI")
        start = _psi(ln.start_psi, "Starting PSI")
        if psi is not None and psi <= 0:
            raise HTTPException(status_code=400, detail="Ending PSI must be above 0")
        if psi is not None and start is not None and start > psi:
            raise HTTPException(status_code=400, detail=f"SN {cyl['serial']}: starting PSI ({start}) can't be higher than the ending PSI ({psi})")
        if psi is not None:
            band = _band_of_psi(psi)
        else:
            band = band_default or "4500-4300"
            if band not in FILL_BANDS:
                raise HTTPException(status_code=400, detail=f"psi_band must be one of {list(FILL_BANDS)}")
        apparatus = (apparatus_in or "").strip() or cyl.get("apparatus_name")
        out.append(await _record_fill(user, tid, scope, cyl, psi, band, start, station_id, apparatus, station, note, issue, issue_note))
    if issue:
        alert = await _alert_fill_issues(tid, user, station_id, station, out)
        for f in out:
            f["alert"] = alert
    return out


@router.post("/air-fills")
async def log_air_fill(body: AirFillIn, user: dict = Depends(get_current_user)):
    """One cylinder; shows in the rig history, the cylinder's inventory row and the admin Air Fill Log."""
    return (await _fill_batch(user, [FillLine(cylinder_id=body.cylinder_id, start_psi=body.start_psi)], body.psi, body.psi_band, body.station_id, body.apparatus_name, body.note, body.issue, body.issue_note))[0]


@router.post("/air-fills/batch")
async def log_air_fill_batch(body: AirFillBatchIn, user: dict = Depends(get_current_user)):
    """Several cylinders in one go — each with its own starting PSI, shared ending PSI / station / notes / issue flag."""
    fills = await _fill_batch(user, body.lines, body.psi, None, body.station_id, body.apparatus_name, body.note, body.issue, body.issue_note)
    return {"fills": fills, "count": len(fills)}


@router.get("/air-fills")
async def list_air_fills(cylinder_id: Optional[str] = None, station_id: Optional[str] = None, apparatus_name: Optional[str] = None, limit: int = 50, user: dict = Depends(get_current_user)):
    q = add_tenant_to_query({}, user)
    if cylinder_id:
        q["cylinder_id"] = cylinder_id
    if station_id:
        q["station_id"] = station_id
    if apparatus_name:
        q["apparatus_name"] = apparatus_name
    rows = await db.scba_air_fills.find(q, {"_id": 0}).sort("at", -1).to_list(min(max(limit, 1), 500))
    return {"fills": rows}


@router.delete("/air-fills/{fill_id}")
async def delete_air_fill(fill_id: str, user: dict = Depends(get_current_user)):
    """Admin only: remove a mistaken fill entry and recompute the cylinder's last fill."""
    if not is_admin(user):
        raise HTTPException(status_code=403, detail="Only admins can delete air fill entries")
    scope = add_tenant_to_query({}, user)
    f = await db.scba_air_fills.find_one({**scope, "id": fill_id}, {"_id": 0})
    if not f:
        raise HTTPException(status_code=404, detail="Fill entry not found")
    await db.scba_air_fills.delete_one({"id": fill_id})
    last = await db.scba_air_fills.find({**scope, "cylinder_id": f["cylinder_id"]}, {"_id": 0}).sort("at", -1).to_list(1)
    await db.scba_cylinders.update_one({"id": f["cylinder_id"]}, {"$set": {"last_fill": {k: last[0].get(k) for k in ("psi_band", "psi", "start_psi", "date", "time", "by", "at", "apparatus_name", "note", "issue")} if last else None}})
    return {"deleted": fill_id, "serial": f.get("serial")}


# ---------- air fill log (admin): every fill, per-cylinder history, printable record kept 5 / 7 / 10 years ----------

def _fill_q(scope, start, end, cylinder_id, station_id, apparatus_name) -> dict:
    q = dict(scope)
    for v, lbl in ((start, "start"), (end, "end")):
        if v:
            try:
                datetime.strptime(v, "%Y-%m-%d")
            except ValueError:
                raise HTTPException(status_code=400, detail=f"{lbl} must be YYYY-MM-DD")
    if start and end and end < start:
        raise HTTPException(status_code=400, detail="end must be on or after start")
    if start or end:
        q["date"] = {**({"$gte": start} if start else {}), **({"$lte": end} if end else {})}
    if cylinder_id:
        q["cylinder_id"] = cylinder_id
    if station_id:
        q["station_id"] = station_id
    if apparatus_name:
        q["apparatus_name"] = apparatus_name
    return q


@router.get("/air-fills/log")
async def air_fill_log(start: Optional[str] = None, end: Optional[str] = None, cylinder_id: Optional[str] = None, station_id: Optional[str] = None, apparatus_name: Optional[str] = None,
                       page: int = 1, page_size: int = 100, user: dict = Depends(get_current_user)):
    """Admin only: the department's air fill log with filters + per-cylinder totals for the range."""
    if not is_admin(user):
        raise HTTPException(status_code=403, detail="Only admins can open the air fill log")
    tid, scope = get_tenant_id(user), add_tenant_to_query({}, user)
    q = _fill_q(scope, start, end, cylinder_id, station_id, apparatus_name)
    page, page_size = max(1, page), min(max(1, page_size), 500)
    total = await db.scba_air_fills.count_documents(q)
    fills = await db.scba_air_fills.find(q, {"_id": 0}).sort([("date", -1), ("at", -1)]).skip((page - 1) * page_size).to_list(page_size)
    per_cyl: Dict[str, dict] = {}
    async for f in db.scba_air_fills.find(q, {"_id": 0, "cylinder_id": 1, "serial": 1, "asset_number": 1, "date": 1, "time": 1, "by": 1, "psi_band": 1, "psi": 1}):
        c = per_cyl.setdefault(f["cylinder_id"], {"cylinder_id": f["cylinder_id"], "serial": f.get("serial"), "asset_number": f.get("asset_number"), "fills": 0, "last": None})
        c["fills"] += 1
        if not c["last"] or (f["date"], f.get("time") or "") > (c["last"]["date"], c["last"].get("time") or ""):
            c["last"] = {"date": f["date"], "time": f.get("time"), "by": f.get("by"), "psi_band": f.get("psi_band"), "psi": f.get("psi")}
    today = await _local_date(tid)
    cyls = await db.scba_cylinders.find(scope, {"_id": 0, "id": 1, "serial": 1, "asset_number": 1, "status": 1, "hydro_due": 1, "station_id": 1, "apparatus_name": 1, "duration_min": 1}).sort("serial", 1).to_list(5000)
    for c in cyls:
        c["hydro_days"] = _hydro_days(c, today)
    cfg = await config_of(tid)
    return {"total": total, "page": page, "page_size": page_size, "fills": fills, "by_cylinder": sorted(per_cyl.values(), key=lambda c: c["serial"] or ""), "cylinders": cyls, "rigs": await _rig_list(scope),
            "fill_retention_years": cfg["fill_retention_years"], "today": today}


@router.get("/air-fills/pdf")
async def air_fill_pdf(start: str, end: str, cylinder_id: Optional[str] = None, station_id: Optional[str] = None, apparatus_name: Optional[str] = None, user: dict = Depends(get_current_user)):
    """Admin only: printable air fill log — every fill in the range, then each cylinder's own fill history."""
    if not is_admin(user):
        raise HTTPException(status_code=403, detail="Only admins can print the air fill log")
    tid, scope = get_tenant_id(user), add_tenant_to_query({}, user)
    q = _fill_q(scope, start, end, cylinder_id, station_id, apparatus_name)
    if (datetime.strptime(end, "%Y-%m-%d") - datetime.strptime(start, "%Y-%m-%d")).days > 366 * 10:
        raise HTTPException(status_code=400, detail="Pick a range of ten years or less")
    fills = await db.scba_air_fills.find(q, {"_id": 0}).sort([("date", 1), ("at", 1)]).to_list(50000)
    tenant = await db.tenants.find_one({"id": tid}, {"_id": 0, "name": 1}) if tid else None
    tname = (tenant or {}).get("name") or "BC Staffing 360"
    cfg = await config_of(tid)
    cyl_docs = {c["id"]: c for c in await db.scba_cylinders.find(scope, {"_id": 0}).to_list(5000)}
    st = await db.stations.find_one({**scope, "id": station_id}, {"_id": 0, "station_number": 1}) if station_id else None
    only = cyl_docs.get(cylinder_id) if cylinder_id else None
    scope_txt = " · ".join(x for x in [f"Cylinder SN {only['serial']}" if only else "All cylinders", f"Station {(st or {}).get('station_number', '')}" if station_id else "All stations", apparatus_name or "All rigs"] if x)
    story = [_p(f"{tname} — SCBA AIR FILL LOG", 13, True, RED), _p(f"{_nice(start)} → {_nice(end)}", 10, True), _p(scope_txt, 8, color=GREY), Spacer(1, 4),
             _p(f"{len(fills)} fill{'s' if len(fills) != 1 else ''} · {len({f['cylinder_id'] for f in fills})} cylinder{'s' if len({f['cylinder_id'] for f in fills}) != 1 else ''} · log retained {cfg['fill_retention_years']} years", 9, True, GREEN), Spacer(1, 6),
             _p("ALL FILLS (chronological)", 9, True)]
    rows = [[_p(h, 8, True) for h in ("Date", "Time", "Shift", "Serial", "Asset", "Filled to", "Filled at", "Rig", "Filled by", "Note")]]
    for f in fills:
        rows.append([_p(f["date"]), _p(f.get("time") or ""), _p(f.get("shift") or ""), _p(f.get("serial") or "", 8, True), _p(f.get("asset_number") or ""), _p(fill_label(f), 8, True, GREEN),
                     _p(f"Station {f['station_number']}" if f.get("station_number") else "—", 8, True), _p(f.get("apparatus_name") or "Spare", 8), _p(f.get("by") or "", 8), _p(" · ".join(x for x in [f"ISSUE: {f['issue_note']}" if f.get("issue") else "", f.get("note") or ""] if x), 7, bool(f.get("issue")), RED if f.get("issue") else colors.black)])
    if len(rows) == 1:
        rows.append([_p("—")] + [_p("")] * 3 + [_p("No fills in this range.", color=colors.grey)] + [_p("")] * 5)
    t = Table(rows, colWidths=[0.85 * inch, 0.5 * inch, 0.45 * inch, 0.9 * inch, 0.55 * inch, 0.7 * inch, 0.7 * inch, 0.8 * inch, 1.1 * inch, 0.95 * inch], repeatRows=1)
    t.setStyle(TableStyle(GRID))
    story += [t, Spacer(1, 10)]
    by_cyl: Dict[str, List[dict]] = {}
    for f in fills:
        by_cyl.setdefault(f["cylinder_id"], []).append(f)
    if by_cyl:
        story += [PageBreak(), _p(f"{tname} — FILL HISTORY BY CYLINDER", 13, True, RED), _p(f"{_nice(start)} → {_nice(end)}", 9, color=GREY), Spacer(1, 6)]
    for cid, fl in sorted(by_cyl.items(), key=lambda kv: kv[1][0].get("serial") or ""):
        c = cyl_docs.get(cid) or {}
        meta = " · ".join(x for x in [f"Asset {c.get('asset_number')}" if c.get("asset_number") else "", (c.get("status") or "").replace("_", " ").title() if c.get("status") else "Removed from inventory",
                                       f"{c['duration_min']}-minute" if c.get("duration_min") else "", f"Hydro due {c['hydro_due']}" if c.get("hydro_due") else "", f"Assigned {c['apparatus_name']}" if c.get("apparatus_name") else ("Spare" if c else "")] if x)
        story += [_p(f"CYLINDER SN {fl[0].get('serial') or c.get('serial') or '?'} — {len(fl)} fill{'s' if len(fl) != 1 else ''}", 9, True), _p(meta, 8, color=GREY)]
        rows = [[_p(h, 8, True) for h in ("Date", "Time", "Shift", "Filled to", "Filled at", "Rig", "Filled by", "Note")]]
        for f in fl:
            rows.append([_p(f["date"]), _p(f.get("time") or ""), _p(f.get("shift") or ""), _p(fill_label(f), 8, True, GREEN), _p(f"Station {f['station_number']}" if f.get("station_number") else "—", 8, True), _p(f.get("apparatus_name") or "Spare", 8), _p(f.get("by") or "", 8), _p(" · ".join(x for x in [f"ISSUE: {f['issue_note']}" if f.get("issue") else "", f.get("note") or ""] if x), 7, bool(f.get("issue")), RED if f.get("issue") else colors.black)])
        t = Table(rows, colWidths=[0.85 * inch, 0.5 * inch, 0.45 * inch, 0.8 * inch, 0.9 * inch, 1.2 * inch, 1.4 * inch, 1.4 * inch], repeatRows=1)
        t.setStyle(TableStyle(GRID))
        story += [t, Spacer(1, 8)]
    story += [Spacer(1, 6), _p(f"Printed {datetime.now(timezone.utc).strftime('%Y-%m-%d %H:%M UTC')} by {who(user)} · fills are recorded under the member logged in at the time of the fill", 7, color=colors.grey)]
    buf = io.BytesIO()
    SimpleDocTemplate(buf, pagesize=letter, leftMargin=0.5 * inch, rightMargin=0.5 * inch, topMargin=0.5 * inch, bottomMargin=0.5 * inch, title=f"Air fill log {start} to {end}").build(story)
    buf.seek(0)
    return StreamingResponse(buf, media_type="application/pdf", headers={"Content-Disposition": f'inline; filename="air-fill-log-{start}_{end}.pdf"'})


# ---------- inventory → checklist sync: an in-service cylinder assigned to a rig shows up on that rig's shift check ----------

SCBA_COMP_NAME = "Spare Cylinders"


async def _prune_managed(scope: dict) -> None:
    """Drop inventory-managed compartments that no longer hold any cylinder."""
    async for comp in db.truck_compartments.find({**scope, "managed": "cylinders"}, {"_id": 0, "id": 1}):
        if not await db.truck_items.count_documents({**scope, "compartment_id": comp["id"]}):
            await db.truck_compartments.delete_one({"id": comp["id"]})


async def _sync_cylinder_items(scope: dict, tid, cyls: List[dict]) -> None:
    await _sync_items(scope, tid, cyls)
    await _prune_managed(scope)


async def _sync_items(scope: dict, tid, cyls: List[dict]) -> None:
    for cyl in cyls:
        existing = await db.truck_items.find_one({**scope, "cylinder_id": cyl["id"]}, {"_id": 0})
        want = cyl.get("status") == "in_service" and cyl.get("station_id") and cyl.get("apparatus_name")
        if not want:
            if existing:
                await db.truck_items.delete_one({"id": existing["id"]})
            continue
        if existing and (existing["station_id"] != cyl["station_id"] or existing["apparatus_name"] != cyl["apparatus_name"]):
            await db.truck_items.delete_one({"id": existing["id"]})
            existing = None
        comp = await (_scba_compartment if cyl.get("seat") else _spare_compartment)(scope, tid, cyl["station_id"], cyl["apparatus_name"])
        name = (f"{cyl['seat']} — cylinder SN {cyl['serial']}" if cyl.get("seat") else f"SCBA cylinder SN {cyl['serial']}") + (f" · {cyl['duration_min']} min" if cyl.get("duration_min") else "")
        if existing:
            if existing["name"] != name or existing.get("asset_number") != cyl.get("asset_number") or existing["compartment_id"] != comp["id"]:
                order = (await _seat_order(scope, cyl, 1)) if cyl.get("seat") else await db.truck_items.count_documents({**scope, "compartment_id": comp["id"]})
                await db.truck_items.update_one({"id": existing["id"]}, {"$set": {"name": name, "asset_number": cyl.get("asset_number"), "cylinder_asset": cyl["serial"], "compartment_id": comp["id"], "order": order}})
                await _reorder_seat_items(scope, comp["id"])
        else:
            await db.truck_items.insert_one({"id": str(uuid.uuid4()), "tenant_id": tid, "station_id": cyl["station_id"], "apparatus_name": cyl["apparatus_name"], "compartment_id": comp["id"], "name": name, "kind": "scba",
                                             "hint": "From the SCBA inventory — inspect this cylinder step by step", "asset_number": cyl.get("asset_number"), "cylinder_asset": cyl["serial"], "quantity": None, "min_quantity": None,
                                             "unit": None, "expires_on": None, "psi_min": None, "inspection_template_id": "none", "cylinder_template_id": None, "cylinder_id": cyl["id"],
                                             "order": (await _seat_order(scope, cyl, 1)) if cyl.get("seat") else await db.truck_items.count_documents({**scope, "compartment_id": comp["id"]})})
        if cyl.get("seat"):
            await _reorder_seat_items(scope, comp["id"])


async def _spare_compartment(scope: dict, tid, station_id: str, apparatus_name: str) -> dict:
    """The rig's 'Spare Cylinders' section — created right under 'SCBA' when missing."""
    rq = rig_q(scope, station_id, apparatus_name)
    comp = await db.truck_compartments.find_one({**rq, "name": SCBA_COMP_NAME}, {"_id": 0})
    if comp:
        return comp
    comps = await db.truck_compartments.find(rq, {"_id": 0, "id": 1, "name": 1, "order": 1}).sort("order", 1).to_list(200)
    scba = next((c for c in comps if c["name"].strip().lower() == "scba"), None)
    pos = (comps.index(scba) + 1) if scba else len(comps)
    comp = {"id": str(uuid.uuid4()), "tenant_id": tid, "station_id": station_id, "apparatus_name": apparatus_name, "name": SCBA_COMP_NAME, "cadence": "shift", "order": pos, "managed": "cylinders"}
    await db.truck_compartments.insert_one(dict(comp))
    for i, c in enumerate([*comps[:pos], comp, *comps[pos:]]):
        await db.truck_compartments.update_one({"id": c["id"]}, {"$set": {"order": i}})
    return comp


async def _split_spares(scope: dict, tid, station_id: str, apparatus_name: str) -> None:
    """One-time tidy for rigs seeded before the split: spare-cylinder items living in 'SCBA' move to 'Spare Cylinders'."""
    rq = rig_q(scope, station_id, apparatus_name)
    scba = await db.truck_compartments.find_one({**rq, "name": {"$regex": "^scba$", "$options": "i"}}, {"_id": 0, "id": 1})
    if not scba:
        return
    spares = [i async for i in db.truck_items.find({**rq, "compartment_id": scba["id"], "kind": "scba", "cylinder_id": None}, {"_id": 0, "id": 1, "name": 1})
              if "cylinder" in i["name"].lower() and "pack" not in i["name"].lower()]
    if not spares:
        return
    comp = await _spare_compartment(scope, tid, station_id, apparatus_name)
    base = await db.truck_items.count_documents({**scope, "compartment_id": comp["id"]})
    for k, it in enumerate(spares):
        await db.truck_items.update_one({"id": it["id"]}, {"$set": {"compartment_id": comp["id"], "order": base + k}})


class OrderIn(BaseModel):
    ids: List[str]


@router.put("/rig/compartments/order")
async def reorder_compartments(body: OrderIn, station_id: str, apparatus_name: str, user: dict = Depends(get_current_user)):
    """Admin drag-and-drop: ids in the new top-to-bottom order."""
    _admin(user)
    scope = add_tenant_to_query({}, user)
    rq = rig_q(scope, station_id, apparatus_name)
    have = {c["id"] for c in await db.truck_compartments.find(rq, {"_id": 0, "id": 1}).to_list(200)}
    if set(body.ids) != have:
        raise HTTPException(status_code=400, detail="Send every compartment of this rig exactly once")
    for i, cid in enumerate(body.ids):
        await db.truck_compartments.update_one({"id": cid}, {"$set": {"order": i}})
    return {"order": body.ids}


async def _sync_rig_cylinders(scope: dict, tid, station_id: str, apparatus_name: str) -> None:
    """Idempotent: called when a rig is opened so assigned cylinders always appear (also picks up older assignments)."""
    await _split_spares(scope, tid, station_id, apparatus_name)
    cyls = await db.scba_cylinders.find({**rig_q(scope, station_id, apparatus_name)}, {"_id": 0}).to_list(500)
    await _sync_items(scope, tid, cyls)
    # items whose cylinder was deleted or moved elsewhere
    ids = {c["id"] for c in cyls}
    async for it in db.truck_items.find({**rig_q(scope, station_id, apparatus_name), "cylinder_id": {"$ne": None}}, {"_id": 0, "id": 1, "cylinder_id": 1}):
        if it["cylinder_id"] not in ids:
            await db.truck_items.delete_one({"id": it["id"]})
    await _prune_managed(scope)


# ---------- SCBA packs inventory + seat positions (Driver / Officer / Backseat …) with pack + cylinder pickers, spares at the bottom ----------

DEFAULT_SEATS = {"medic": ["Driver SCBA", "Officer SCBA"], "ambulance": ["Driver SCBA", "Officer SCBA"], "battalion": ["Chief SCBA"], "chief": ["Chief SCBA"], "utility": ["Driver SCBA"],
                 "brush": ["Driver SCBA", "Officer SCBA"], "tender": ["Driver SCBA", "Officer SCBA"], "tanker": ["Driver SCBA", "Officer SCBA"], "boat": ["Driver SCBA"], "other": ["Driver SCBA"],
                 "_": ["Driver SCBA", "Officer SCBA", "Backseat Driver Side SCBA", "Backseat Officer Side SCBA"]}
PACK_STATUSES = ("in_service", "out_of_service")


class PackIn(BaseModel):
    serial: str
    asset_number: Optional[str] = None
    status: str = "in_service"
    flow_test_due: Optional[str] = None
    station_id: Optional[str] = None
    apparatus_name: Optional[str] = None
    notes: Optional[str] = None


class PackPatch(BaseModel):
    asset_number: Optional[str] = None
    status: Optional[str] = None
    flow_test_due: Optional[str] = None
    clear_flow: bool = False
    station_id: Optional[str] = None
    apparatus_name: Optional[str] = None
    unassign: bool = False
    notes: Optional[str] = None


class SeatsIn(BaseModel):
    station_id: str
    apparatus_name: str
    seats: Optional[List[dict]] = None     # [{id?, name}]
    spare_count: Optional[int] = None


class AssignIn(BaseModel):
    station_id: str
    apparatus_name: str
    seat_id: Optional[str] = None
    pack_id: Optional[str] = None          # "" / None with clear_pack → empty the seat's pack
    cylinder_id: Optional[str] = None
    clear_pack: bool = False
    clear_cylinder: bool = False
    spare_cylinder_ids: Optional[List[str]] = None


def _pack_doc(tid, body: PackIn, user) -> dict:
    if body.status not in PACK_STATUSES:
        raise HTTPException(status_code=400, detail="status must be in_service or out_of_service")
    if not body.serial.strip():
        raise HTTPException(status_code=400, detail="Serial is required")
    return {"id": str(uuid.uuid4()), "tenant_id": tid, "equip_type": "pack", "serial": body.serial.strip(), "asset_number": (body.asset_number or "").strip() or None, "status": body.status,
            "flow_test_due": _hydro_date(body.flow_test_due), "station_id": body.station_id or None, "apparatus_name": (body.apparatus_name or "").strip() or None, "seat": None,
            "notes": (body.notes or "").strip() or None, "created_at": now_iso(), "created_by": who(user)}


@router.get("/packs")
async def list_packs(user: dict = Depends(get_current_user)):
    scope, tid = add_tenant_to_query({}, user), get_tenant_id(user)
    today = await _local_date(tid)
    packs = await db.scba_packs.find(scope, {"_id": 0}).to_list(5000)
    for p in packs:
        p["flow_days"] = _hydro_days({"hydro_due": p.get("flow_test_due")}, today)
        p["flow_flag"] = p["flow_days"] is not None and p["flow_days"] <= HYDRO_WARN_DAYS
    packs.sort(key=lambda p: (p["status"] != "in_service", p["serial"]))
    cfg = await config_of(tid)
    return {"packs": packs, "rigs": await _rig_list(scope), "is_admin": is_admin(user), "today": today, "flow_warn_days": HYDRO_WARN_DAYS, "flow_test_months": cfg["flow_test_months"], "hydro_years": cfg["hydro_years"],
            "flow_due_count": sum(1 for p in packs if p["flow_flag"] and p["status"] == "in_service")}


@router.post("/packs")
async def add_pack(body: PackIn, user: dict = Depends(get_current_user)):
    _admin(user)
    scope, tid = add_tenant_to_query({}, user), get_tenant_id(user)
    if await db.scba_packs.find_one({**scope, "serial": body.serial.strip()}):
        raise HTTPException(status_code=400, detail=f"Pack serial {body.serial.strip()} is already in the inventory")
    doc = _pack_doc(tid, body, user)
    await db.scba_packs.insert_one(dict(doc))
    await _sync_pack_items(scope, tid, [doc])
    return doc


class PacksBulkIn(BaseModel):
    serials: List[str]
    station_id: Optional[str] = None
    apparatus_name: Optional[str] = None
    flow_test_due: Optional[str] = None


@router.post("/packs/bulk")
async def add_packs_bulk(body: PacksBulkIn, user: dict = Depends(get_current_user)):
    """Paste a list of pack serials (one per line); serials already in the inventory are skipped."""
    _admin(user)
    scope, tid = add_tenant_to_query({}, user), get_tenant_id(user)
    have = {p["serial"] for p in await db.scba_packs.find(scope, {"_id": 0, "serial": 1}).to_list(10000)}
    added, skipped = [], 0
    for s in dict.fromkeys(x.strip() for x in body.serials if x.strip()):
        if s in have:
            skipped += 1
            continue
        doc = _pack_doc(tid, PackIn(serial=s, station_id=body.station_id, apparatus_name=body.apparatus_name, flow_test_due=body.flow_test_due), user)
        await db.scba_packs.insert_one(dict(doc))
        await _sync_pack_items(scope, tid, [doc])
        added.append(s)
    return {"added": added, "skipped": skipped}


@router.post("/packs/{pack_id}/tested")
async def pack_tested(pack_id: str, body: TestedIn, user: dict = Depends(get_current_user)):
    """Reset after a flow test: records the test date and rolls flow_test_due forward by the annual / semi-annual interval."""
    _admin(user)
    scope, tid = add_tenant_to_query({}, user), get_tenant_id(user)
    date = _hydro_date(body.date) or await _local_date(tid)
    months = (await config_of(tid))["flow_test_months"]
    due = _add_months(date, months)
    r = await db.scba_packs.find_one_and_update({**scope, "id": pack_id}, {"$set": {"last_flow_test": date, "flow_test_due": due}}, projection={"_id": 0}, return_document=True)
    if not r:
        raise HTTPException(status_code=404, detail="Pack not found")
    await _sync_pack_items(scope, tid, [r])
    r["log"] = await _log_test(scope, tid, user, "flow", r, date, due, "annual" if months == 12 else "semi-annual", body.note)
    return r


# ---------- flow / hydro test log (admin): filterable list + printable PDF ----------

def _test_log_q(scope: dict, start: str, end: str, kind: Optional[str], equip_id: Optional[str]) -> dict:
    for d in (start, end):
        if not _hydro_date(d):
            raise HTTPException(status_code=400, detail="start and end must be YYYY-MM-DD")
    if kind and kind not in ("flow", "hydro"):
        raise HTTPException(status_code=400, detail="kind must be flow or hydro")
    q = {**scope, "test_date": {"$gte": start, "$lte": end}}
    if kind:
        q["kind"] = kind
    if equip_id:
        q["equip_id"] = equip_id
    return q


@router.get("/test-log")
async def test_log(start: str, end: str, kind: Optional[str] = None, equip_id: Optional[str] = None, page: int = 1, user: dict = Depends(get_current_user)):
    if not is_admin(user):
        raise HTTPException(status_code=403, detail="Only admins can view the test log")
    tid, scope = get_tenant_id(user), add_tenant_to_query({}, user)
    q = _test_log_q(scope, start, end, kind, equip_id)
    size = 100
    total = await db.scba_test_log.count_documents(q)
    entries = await db.scba_test_log.find(q, {"_id": 0}).sort([("test_date", -1), ("at", -1)]).skip(max(page - 1, 0) * size).limit(size).to_list(size)
    by: Dict[str, dict] = {}
    async for e in db.scba_test_log.find(q, {"_id": 0, "equip_id": 1, "kind": 1, "serial": 1, "test_date": 1, "next_due": 1}).sort("test_date", 1):
        b = by.setdefault(e["equip_id"], {"equip_id": e["equip_id"], "kind": e["kind"], "serial": e["serial"], "tests": 0, "last": None, "next_due": None})
        b["tests"] += 1
        b["last"], b["next_due"] = e["test_date"], e["next_due"]
    today = await _local_date(tid)
    cfg = await config_of(tid)
    packs = [{"id": p["id"], "serial": p["serial"], "asset_number": p.get("asset_number"), "kind": "flow", "status": p.get("status"), "due": p.get("flow_test_due"), "last": p.get("last_flow_test")} for p in await db.scba_packs.find(scope, {"_id": 0}).sort("serial", 1).to_list(5000)]
    cyls = [{"id": c["id"], "serial": c["serial"], "asset_number": c.get("asset_number"), "kind": "hydro", "status": c.get("status"), "due": c.get("hydro_due"), "last": c.get("last_hydro")} for c in await db.scba_cylinders.find(scope, {"_id": 0}).sort("serial", 1).to_list(5000)]
    for x in packs + cyls:
        x["days"] = _hydro_days({"hydro_due": x["due"]}, today) if x["due"] else None
    return {"entries": entries, "total": total, "page": page, "page_size": size, "by_equipment": sorted(by.values(), key=lambda b: (b["kind"], b["serial"] or "")),
            "equipment": packs + cyls, "today": today, "flow_test_months": cfg["flow_test_months"], "hydro_years": cfg["hydro_years"]}


@router.delete("/test-log/{entry_id}")
async def delete_test_log(entry_id: str, user: dict = Depends(get_current_user)):
    """Admin: remove a mistaken log entry (does not change the equipment's current due date)."""
    _admin(user)
    r = await db.scba_test_log.delete_one({**add_tenant_to_query({}, user), "id": entry_id})
    if not r.deleted_count:
        raise HTTPException(status_code=404, detail="Entry not found")
    return {"deleted": entry_id}


@router.get("/test-log/pdf")
async def test_log_pdf(start: str, end: str, kind: Optional[str] = None, equip_id: Optional[str] = None, user: dict = Depends(get_current_user)):
    """Admin only: printable flow / hydro test record — every test in the range, then each pack's / cylinder's own history, then current due dates."""
    if not is_admin(user):
        raise HTTPException(status_code=403, detail="Only admins can print the test log")
    tid, scope = get_tenant_id(user), add_tenant_to_query({}, user)
    q = _test_log_q(scope, start, end, kind, equip_id)
    entries = await db.scba_test_log.find(q, {"_id": 0}).sort([("test_date", 1), ("at", 1)]).to_list(50000)
    tenant = await db.tenants.find_one({"id": tid}, {"_id": 0, "name": 1}) if tid else None
    tname = (tenant or {}).get("name") or "BC Staffing 360"
    cfg = await config_of(tid)
    kind_txt = {"flow": "SCBA pack flow tests", "hydro": "Cylinder hydrostatic tests", None: "SCBA pack flow tests and cylinder hydrostatic tests"}[kind]
    label = lambda e: "Flow test" if e["kind"] == "flow" else "Hydro test"  # noqa: E731
    story = [_p(f"{tname} — SCBA TEST RECORD", 13, True, RED), _p(f"{_nice(start)} → {_nice(end)}", 10, True), _p(kind_txt, 8, color=GREY), Spacer(1, 4),
             _p(f"{len(entries)} test{'s' if len(entries) != 1 else ''} · {len({e['equip_id'] for e in entries})} unit{'s' if len({e['equip_id'] for e in entries}) != 1 else ''} · flow tests every {cfg['flow_test_months']} months · hydro every {cfg['hydro_years']} years", 9, True, GREEN), Spacer(1, 6),
             _p("ALL TESTS (chronological)", 9, True)]
    rows = [[_p(h, 8, True) for h in ("Test date", "Test", "Serial", "Asset", "Location", "Next due", "Interval", "Logged by", "Note")]]
    for e in entries:
        loc = " · ".join(x for x in [f"Sta {e['station_number']}" if e.get("station_number") else "", e.get("apparatus_name") or "", e.get("seat") or ""] if x) or "Unassigned"
        rows.append([_p(e["test_date"], 8, True), _p(label(e), 8, True, GREEN if e["kind"] == "flow" else colors.HexColor("#0369a1")), _p(e.get("serial") or "", 8, True), _p(e.get("asset_number") or ""), _p(loc, 7), _p(e.get("next_due") or "", 8), _p(e.get("interval") or "", 7), _p(e.get("by") or "", 7), _p(e.get("note") or "", 7)])
    if len(rows) == 1:
        rows.append([_p("—")] + [_p("")] * 3 + [_p("No tests in this range.", color=colors.grey)] + [_p("")] * 4)
    t = Table(rows, colWidths=[0.75 * inch, 0.7 * inch, 0.9 * inch, 0.55 * inch, 1.3 * inch, 0.75 * inch, 0.7 * inch, 1.0 * inch, 0.85 * inch], repeatRows=1)
    t.setStyle(TableStyle(GRID))
    story += [t, Spacer(1, 10)]
    by: Dict[str, List[dict]] = {}
    for e in entries:
        by.setdefault(e["equip_id"], []).append(e)
    if by:
        story += [PageBreak(), _p(f"{tname} — TEST HISTORY BY UNIT", 13, True, RED), _p(f"{_nice(start)} → {_nice(end)}", 9, color=GREY), Spacer(1, 6)]
    for eid, el in sorted(by.items(), key=lambda kv: (kv[1][0]["kind"], kv[1][0].get("serial") or "")):
        story += [_p(f"{'SCBA PACK' if el[0]['kind'] == 'flow' else 'CYLINDER'} SN {el[0].get('serial') or '?'} — {len(el)} {label(el[0]).lower()}{'s' if len(el) != 1 else ''}", 9, True)]
        rows = [[_p(h, 8, True) for h in ("Test date", "Next due", "Interval", "Location", "Logged by", "Note")]]
        for e in el:
            loc = " · ".join(x for x in [f"Sta {e['station_number']}" if e.get("station_number") else "", e.get("apparatus_name") or "", e.get("seat") or ""] if x) or "Unassigned"
            rows.append([_p(e["test_date"], 8, True), _p(e.get("next_due") or "", 8), _p(e.get("interval") or "", 7), _p(loc, 7), _p(e.get("by") or "", 7), _p(e.get("note") or "", 7)])
        t = Table(rows, colWidths=[0.9 * inch, 0.9 * inch, 0.8 * inch, 1.8 * inch, 1.3 * inch, 1.8 * inch], repeatRows=1)
        t.setStyle(TableStyle(GRID))
        story += [t, Spacer(1, 8)]
    today = await _local_date(tid)
    units = [("Pack", p) for p in await db.scba_packs.find({**scope, "status": "in_service"}, {"_id": 0}).sort("serial", 1).to_list(5000) if kind != "hydro"] + [("Cylinder", c) for c in await db.scba_cylinders.find({**scope, "status": "in_service"}, {"_id": 0}).sort("serial", 1).to_list(5000) if kind != "flow"]
    if units and not equip_id:
        story += [PageBreak(), _p(f"{tname} — CURRENT TEST STATUS (in-service inventory as of {_nice(today)})", 13, True, RED), Spacer(1, 6)]
        rows = [[_p(h, 8, True) for h in ("Unit", "Serial", "Asset", "Location", "Last test", "Next due", "Status")]]
        for u, x in units:
            due = x.get("flow_test_due") if u == "Pack" else x.get("hydro_due")
            days = _hydro_days({"hydro_due": due}, today) if due else None
            status = "No due date" if days is None else (f"OVERDUE {-days}d" if days < 0 else (f"Due in {days}d" if days <= HYDRO_WARN_DAYS else "Current"))
            loc = " · ".join(y for y in [f"Sta {x.get('station_id', '')[-2:]}" if x.get("station_id") else "", x.get("apparatus_name") or "", x.get("seat") or ""] if y) or "Unassigned"
            rows.append([_p(u, 8, True), _p(x.get("serial") or "", 8, True), _p(x.get("asset_number") or ""), _p(loc, 7), _p((x.get("last_flow_test") if u == "Pack" else x.get("last_hydro")) or "—", 8), _p(due or "—", 8), _p(status, 8, days is not None and days <= HYDRO_WARN_DAYS, RED if days is not None and days <= HYDRO_WARN_DAYS else GREEN)])
        t = Table(rows, colWidths=[0.7 * inch, 1.0 * inch, 0.6 * inch, 1.9 * inch, 0.9 * inch, 0.9 * inch, 1.5 * inch], repeatRows=1)
        t.setStyle(TableStyle(GRID))
        story += [t]
    story += [Spacer(1, 6), _p(f"Printed {datetime.now(timezone.utc).strftime('%Y-%m-%d %H:%M UTC')} by {who(user)} · each entry is recorded under the admin logged in when the test was entered", 7, color=colors.grey)]
    buf = io.BytesIO()
    SimpleDocTemplate(buf, pagesize=letter, leftMargin=0.5 * inch, rightMargin=0.5 * inch, topMargin=0.5 * inch, bottomMargin=0.5 * inch, title=f"SCBA test record {start} to {end}").build(story)
    buf.seek(0)
    return StreamingResponse(buf, media_type="application/pdf", headers={"Content-Disposition": f'inline; filename="scba-test-record-{start}_{end}.pdf"'})


@router.put("/packs/{pack_id}")
async def update_pack(pack_id: str, body: PackPatch, user: dict = Depends(get_current_user)):
    _admin(user)
    scope, tid = add_tenant_to_query({}, user), get_tenant_id(user)
    p = await db.scba_packs.find_one({**scope, "id": pack_id}, {"_id": 0})
    if not p:
        raise HTTPException(status_code=404, detail="Pack not found")
    upd = {}
    if body.asset_number is not None:
        upd["asset_number"] = body.asset_number.strip() or None
    if body.status is not None:
        if body.status not in PACK_STATUSES:
            raise HTTPException(status_code=400, detail="status must be in_service or out_of_service")
        upd["status"] = body.status
    if body.clear_flow:
        upd["flow_test_due"] = None
    elif body.flow_test_due is not None:
        upd["flow_test_due"] = _hydro_date(body.flow_test_due)
    if body.notes is not None:
        upd["notes"] = body.notes.strip() or None
    if body.unassign:
        upd.update({"station_id": None, "apparatus_name": None, "seat": None})
    elif body.station_id is not None or body.apparatus_name is not None:
        upd.update({"station_id": body.station_id or p.get("station_id"), "apparatus_name": (body.apparatus_name or "").strip() or None})
        if upd["apparatus_name"] != p.get("apparatus_name"):
            upd["seat"] = None
    await db.scba_packs.update_one({"id": pack_id}, {"$set": upd})
    new = {**p, **upd}
    await _sync_pack_items(scope, tid, [new])
    return new


@router.delete("/packs/{pack_id}")
async def delete_pack(pack_id: str, user: dict = Depends(get_current_user)):
    _admin(user)
    scope = add_tenant_to_query({}, user)
    r = await db.scba_packs.delete_one({**scope, "id": pack_id})
    if not r.deleted_count:
        raise HTTPException(status_code=404, detail="Pack not found")
    await db.truck_items.delete_many({**scope, "pack_id": pack_id})
    return {"deleted": pack_id}


async def _ensure_scba_sections(scope: dict, tid, station_id: str, apparatus_name: str) -> None:
    """When an admin switches SCBA on for a rig group, rigs in it get the starter SCBA + Spare Cylinders sections once (only if the rig already has a checklist)."""
    rq = rig_q(scope, station_id, apparatus_name)
    n = await db.truck_compartments.count_documents(rq)
    if n == 0 or await db.truck_compartments.count_documents({**rq, "name": {"$regex": "^(scba|spare cylinders)$", "$options": "i"}}):
        return
    seats = len(DEFAULT_SEATS.get(rig_type(apparatus_name), DEFAULT_SEATS["_"]))
    sections = [("SCBA", "shift", [(f"SCBA Pack {i + 1} + cylinder", "scba", None) for i in range(seats)]),
                ("Spare Cylinders", "shift", [(f"Spare cylinder {i + 1}", "scba", None) for i in range(1 if scba_group(apparatus_name) == "support" else 2)])]
    for cname, cad, items in sections:
        cid = str(uuid.uuid4())
        await db.truck_compartments.insert_one({"id": cid, "tenant_id": tid, "station_id": station_id, "apparatus_name": apparatus_name, "name": cname, "cadence": cad, "order": n})
        n += 1
        for i, (iname, kind, unit) in enumerate(items):
            await db.truck_items.insert_one({"id": str(uuid.uuid4()), "tenant_id": tid, "compartment_id": cid, "station_id": station_id, "apparatus_name": apparatus_name, "name": iname, "kind": kind, "unit": unit,
                                             "hint": None, "asset_number": None, "cylinder_asset": None, "quantity": None, "min_quantity": None, "expires_on": None, "psi_min": None, "order": i})


async def _scba_compartment(scope: dict, tid, station_id: str, apparatus_name: str) -> dict:
    rq = rig_q(scope, station_id, apparatus_name)
    comp = await db.truck_compartments.find_one({**rq, "name": {"$regex": "^scba$", "$options": "i"}}, {"_id": 0})
    if comp:
        return comp
    comps = await db.truck_compartments.find(rq, {"_id": 0, "id": 1}).to_list(200)
    comp = {"id": str(uuid.uuid4()), "tenant_id": tid, "station_id": station_id, "apparatus_name": apparatus_name, "name": "SCBA", "cadence": "shift", "order": len(comps)}
    await db.truck_compartments.insert_one(dict(comp))
    return comp


async def _sync_pack_items(scope: dict, tid, packs: List[dict]) -> None:
    """A seated, in-service pack becomes a checklist item in the rig's SCBA section (pack inspection steps)."""
    for p in packs:
        existing = await db.truck_items.find_one({**scope, "pack_id": p["id"]}, {"_id": 0})
        want = p.get("status") == "in_service" and p.get("station_id") and p.get("apparatus_name") and p.get("seat")
        if not want:
            if existing:
                await db.truck_items.delete_one({"id": existing["id"]})
            continue
        comp = await _scba_compartment(scope, tid, p["station_id"], p["apparatus_name"])
        name = f"{p['seat']} — pack SN {p['serial']}"
        if existing:
            await db.truck_items.update_one({"id": existing["id"]}, {"$set": {"name": name, "asset_number": p.get("asset_number"), "compartment_id": comp["id"], "station_id": p["station_id"], "apparatus_name": p["apparatus_name"]}})
        else:
            await db.truck_items.insert_one({"id": str(uuid.uuid4()), "tenant_id": tid, "station_id": p["station_id"], "apparatus_name": p["apparatus_name"], "compartment_id": comp["id"], "name": name,
                                             "hint": "From the SCBA pack inventory — inspect this pack step by step", "kind": "scba", "asset_number": p.get("asset_number"), "quantity": None, "min_quantity": None,
                                             "unit": None, "expires_on": None, "psi_min": None, "inspection_template_id": None, "cylinder_template_id": "none", "pack_id": p["id"],
                                             "order": await _seat_order(scope, p, 0)})
        await _reorder_seat_items(scope, comp["id"])


async def _seat_order(scope, unit: dict, sub: int) -> int:
    d = await db.truck_rig_scba.find_one(rig_q(scope, unit["station_id"], unit["apparatus_name"]), {"_id": 0, "seats": 1})
    idx = next((i for i, s in enumerate((d or {}).get("seats", [])) if s["name"] == unit.get("seat")), 99)
    return -1000 + idx * 2 + sub   # seat gear sits at the top of the SCBA section: pack, then its cylinder


async def _reorder_seat_items(scope, comp_id: str) -> None:
    items = await db.truck_items.find({**scope, "compartment_id": comp_id}, {"_id": 0, "id": 1, "order": 1, "pack_id": 1, "cylinder_id": 1, "name": 1}).to_list(500)
    items.sort(key=lambda i: (i.get("order", 0), i["name"]))
    for n, it in enumerate(items):
        if it.get("order") != n:
            await db.truck_items.update_one({"id": it["id"]}, {"$set": {"order": n}})


async def _seats_doc(scope, tid, station_id, apparatus_name) -> dict:
    d = await db.truck_rig_scba.find_one(rig_q(scope, station_id, apparatus_name), {"_id": 0})
    if d:
        return d
    names = DEFAULT_SEATS.get(rig_type(apparatus_name), DEFAULT_SEATS["_"])
    d = {"id": str(uuid.uuid4()), "tenant_id": tid, "station_id": station_id, "apparatus_name": apparatus_name, "seats": [{"id": str(uuid.uuid4()), "name": n} for n in names], "spare_count": 2}
    await db.truck_rig_scba.insert_one(dict(d))
    return d


@router.get("/rig-scba")
async def rig_scba(station_id: str, apparatus_name: str, user: dict = Depends(get_current_user)):
    """Seats with their pack + cylinder, spares on the rig, and what is available in inventory to swap in."""
    scope, tid = add_tenant_to_query({}, user), get_tenant_id(user)
    d = await _seats_doc(scope, tid, station_id, apparatus_name)
    today = await _local_date(tid)
    packs = await db.scba_packs.find({**scope, "status": "in_service"}, {"_id": 0}).to_list(5000)
    cyls = await db.scba_cylinders.find({**scope, "status": "in_service"}, {"_id": 0}).to_list(5000)
    for c in cyls:
        c["hydro_days"] = _hydro_days(c, today)
    for p in packs:
        p["flow_days"] = _hydro_days({"hydro_due": p.get("flow_test_due")}, today)
    on_rig = lambda x: x.get("station_id") == station_id and x.get("apparatus_name") == apparatus_name  # noqa: E731
    seats = [{**s, "pack": next((p for p in packs if on_rig(p) and p.get("seat") == s["name"]), None), "cylinder": next((c for c in cyls if on_rig(c) and c.get("seat") == s["name"]), None)} for s in d["seats"]]
    # template checklist rows (e.g. "SCBA Pack 1 + cylinder") that a seat can carry when no inventory pack/cylinder is seated
    tmpl_items = [i async for i in db.truck_items.find({**rig_q(scope, station_id, apparatus_name), "kind": "scba", "pack_id": None, "cylinder_id": None}, {"_id": 0, "id": 1, "name": 1, "compartment_id": 1, "order": 1}).sort("order", 1)]
    comp_order = {c["id"]: c.get("order", 0) async for c in db.truck_compartments.find(rig_q(scope, station_id, apparatus_name), {"_id": 0, "id": 1, "order": 1})}
    tmpl_items.sort(key=lambda i: (comp_order.get(i["compartment_id"], 0), i.get("order", 0)))
    tmpl_ids = {i["id"] for i in tmpl_items}
    taken = {s.get("item_id") for s in seats if s.get("item_id") and s.get("item_id") in tmpl_ids}
    auto = [i["id"] for i in tmpl_items if i["id"] not in taken and re.search(r"pack\s*\d", i["name"], re.I)]
    for s in seats:   # explicit link, 'none' = no template, else default Pack 1 → seat 1, Pack 2 → seat 2 …
        if s.get("item_id") == "none":
            s["template_item_id"] = None
        elif s.get("item_id") in tmpl_ids:
            s["template_item_id"] = s["item_id"]
        else:
            s["template_item_id"] = auto.pop(0) if auto else None
    spares = [c for c in cyls if on_rig(c) and not c.get("seat")]
    lbl = lambda x: {"id": x["id"], "serial": x["serial"], "asset_number": x.get("asset_number"), "where": (f"Sta {x.get('station_id', '')[-2:]} · {x['apparatus_name']}" + (f" · {x['seat']}" if x.get("seat") else " · spare")) if x.get("apparatus_name") else "unassigned", "duration_min": x.get("duration_min"), "hydro_days": x.get("hydro_days"), "flow_days": x.get("flow_days")}  # noqa: E731
    return {"seats": seats, "spares": spares, "spare_count": d.get("spare_count", 2), "template_options": [{"id": i["id"], "name": i["name"]} for i in tmpl_items], "packs_available": sorted([lbl(p) for p in packs], key=lambda p: (p["where"] != "unassigned", p["serial"])),
            "cylinders_available": sorted([lbl(c) for c in cyls], key=lambda c: (c["where"] != "unassigned", c["serial"])), "is_admin": is_admin(user), "can_assign": await can_check(user, station_id, apparatus_name, today)}


@router.put("/rig-scba")
async def rig_scba_config(body: SeatsIn, user: dict = Depends(get_current_user)):
    _admin(user)
    scope, tid = add_tenant_to_query({}, user), get_tenant_id(user)
    d = await _seats_doc(scope, tid, body.station_id, body.apparatus_name)
    upd = {}
    if body.seats is not None:
        seats = [{"id": s.get("id") or str(uuid.uuid4()), "name": (s.get("name") or "").strip(), "item_id": (s.get("item_id") or None)} for s in body.seats if (s.get("name") or "").strip()]
        if len({s["name"].lower() for s in seats}) != len(seats):
            raise HTTPException(status_code=400, detail="Seat names must be unique")
        linked = [s["item_id"] for s in seats if s["item_id"] and s["item_id"] != "none"]
        if len(set(linked)) != len(linked):
            raise HTTPException(status_code=400, detail="A checklist item can only be linked to one seat")
        if linked and await db.truck_items.count_documents({**rig_q(scope, body.station_id, body.apparatus_name), "id": {"$in": linked}}) != len(linked):
            raise HTTPException(status_code=400, detail="Linked checklist item is not on this rig")
        old = {s["id"]: s["name"] for s in d["seats"]}
        for s in seats:   # renamed seat keeps its pack / cylinder
            if s["id"] in old and old[s["id"]] != s["name"]:
                for coll in (db.scba_packs, db.scba_cylinders):
                    await coll.update_many({**rig_q(scope, body.station_id, body.apparatus_name), "seat": old[s["id"]]}, {"$set": {"seat": s["name"]}})
        gone = [old[i] for i in old if i not in {s["id"] for s in seats}]
        if gone:   # removed seat → its gear becomes spare on the rig
            for coll in (db.scba_packs, db.scba_cylinders):
                await coll.update_many({**rig_q(scope, body.station_id, body.apparatus_name), "seat": {"$in": gone}}, {"$set": {"seat": None}})
        upd["seats"] = seats
    if body.spare_count is not None:
        upd["spare_count"] = max(0, min(20, int(body.spare_count)))
    await db.truck_rig_scba.update_one({"id": d["id"]}, {"$set": upd})
    await _sync_pack_items(scope, tid, await db.scba_packs.find({**scope, "station_id": body.station_id}, {"_id": 0}).to_list(500))
    await _sync_items(scope, tid, await db.scba_cylinders.find({**scope, "station_id": body.station_id}, {"_id": 0}).to_list(500))
    return {**d, **upd}


@router.post("/rig-scba/assign")
async def rig_scba_assign(body: AssignIn, user: dict = Depends(get_current_user)):
    """Crew swap: put a pack / cylinder on a seat (or set the rig's spares). Inventory follows; whatever is on the seat stays until swapped again."""
    scope, tid = add_tenant_to_query({}, user), get_tenant_id(user)
    if not await can_check(user, body.station_id, body.apparatus_name, await _local_date(tid)):
        raise HTTPException(status_code=403, detail="You're not allowed to change SCBA assignments on this rig")
    d = await _seats_doc(scope, tid, body.station_id, body.apparatus_name)
    rq = rig_q(scope, body.station_id, body.apparatus_name)
    touched_p, touched_c = [], []

    async def place(coll, item_id, seat_name, touched):
        it = await coll.find_one({**scope, "id": item_id}, {"_id": 0})
        if not it or it.get("status") != "in_service":
            raise HTTPException(status_code=404, detail="Pick an in-service unit from the inventory")
        prev = await coll.find_one({**rq, "seat": seat_name}, {"_id": 0}) if seat_name else None
        if prev and prev["id"] != item_id:   # whoever was on the seat becomes a spare on this rig
            await coll.update_one({"id": prev["id"]}, {"$set": {"seat": None}})
            touched.append({**prev, "seat": None})
        await coll.update_one({"id": item_id}, {"$set": {"station_id": body.station_id, "apparatus_name": body.apparatus_name, "seat": seat_name}})
        touched.append({**it, "station_id": body.station_id, "apparatus_name": body.apparatus_name, "seat": seat_name})
        await db.scba_assign_log.insert_one({"id": str(uuid.uuid4()), "tenant_id": tid, "kind": "pack" if coll is db.scba_packs else "cylinder", "item_id": item_id, "serial": it["serial"], "station_id": body.station_id,
                                             "apparatus_name": body.apparatus_name, "seat": seat_name, "from": {k: it.get(k) for k in ("station_id", "apparatus_name", "seat")}, "by": who(user), "by_id": user.get("id"), "at": now_iso()})

    if body.seat_id:
        seat = next((s for s in d["seats"] if s["id"] == body.seat_id), None)
        if not seat:
            raise HTTPException(status_code=404, detail="Seat not found")
        if body.clear_pack:
            prev = await db.scba_packs.find_one({**rq, "seat": seat["name"]}, {"_id": 0})
            if prev:
                await db.scba_packs.update_one({"id": prev["id"]}, {"$set": {"seat": None}})
                touched_p.append({**prev, "seat": None})
        elif body.pack_id:
            await place(db.scba_packs, body.pack_id, seat["name"], touched_p)
        if body.clear_cylinder:
            prev = await db.scba_cylinders.find_one({**rq, "seat": seat["name"]}, {"_id": 0})
            if prev:
                await db.scba_cylinders.update_one({"id": prev["id"]}, {"$set": {"seat": None}})
                touched_c.append({**prev, "seat": None})
        elif body.cylinder_id:
            await place(db.scba_cylinders, body.cylinder_id, seat["name"], touched_c)
    if body.spare_cylinder_ids is not None:
        cur = await db.scba_cylinders.find({**rq, "seat": None}, {"_id": 0}).to_list(200)
        for c in cur:   # spares no longer on the rig go back to the station as unassigned
            if c["id"] not in body.spare_cylinder_ids:
                await db.scba_cylinders.update_one({"id": c["id"]}, {"$set": {"apparatus_name": None, "seat": None}})
                touched_c.append({**c, "apparatus_name": None, "seat": None})
        for cid in body.spare_cylinder_ids:
            await place(db.scba_cylinders, cid, None, touched_c)
    if touched_p:
        await _sync_pack_items(scope, tid, touched_p)
    if touched_c:
        await _sync_items(scope, tid, touched_c)
    return await rig_scba(body.station_id, body.apparatus_name, user)

"""Per-tenant feature catalog. Every switch defaults ON; tenants store overrides in settings.features {key: bool}. Super admin only."""
import re
from typing import Dict, List, Optional

from fastapi import Depends, HTTPException, Request

from auth import get_current_user
from database import db

# (key, label, group, description)
FEATURE_CATALOG = [
    # Leave & trades
    ("leave_vacation", "Vacation time", "leave", "Vacation bank: requests, balances, worksheet Vacation (-) row."),
    ("leave_holiday", "Holiday time", "leave", "Holiday bank: requests, balances, accrual, worksheet Holiday (-) row."),
    ("leave_sick", "Sick time", "leave", "Sick bank: requests, balances, worksheet Sick (-) row. Sick never goes negative."),
    ("fmla", "FMLA tracking", "leave", "FMLA-offered checkbox, FMLA designation on records, FMLA (-) worksheet bucket and the HR FMLA report."),
    ("military", "Military leave", "leave", "Military-member flag, 15 paid workdays per fiscal year, over-cap pay source."),
    ("bereavement", "Bereavement leave", "leave", "District-paid bereavement with relationship and supporting note."),
    ("maternity", "Maternity leave", "leave", "Maternity paid from Sick / Vacation / Holiday / unpaid; never counts toward max off."),
    ("training_leave", "Training leave", "leave", "Department-paid training while on duty, Admin + Battalion Chief approval."),
    ("shift_trades", "Shift trades", "leave", "Member-to-member shift trades with coworker acceptance, BC approval and reminders."),
    ("leave_calendar", "Leave calendar & projections", "leave", "Leave calendar, leave balances view and tour projections for chiefs."),
    # Staffing
    ("apparatus_assignments", "Apparatus riding assignments", "staffing", "Seat members on rigs by tour, Day-2 carry-over, open-seat flags."),
    ("fill_ins", "Fill-ins / details", "staffing", "Move members between stations for the day and track fill-in history."),
    ("overtime", "Overtime", "staffing", "Overtime availability, hiring lists and broadcasts."),
    ("part_time", "Part-time staff", "staffing", "Part-time roster, availability and scheduling."),
    ("volunteers", "Volunteers", "staffing", "Volunteer roster, availability and scheduling."),
    ("deployments", "Deployment tracker", "staffing", "TIFMAS / EMTF deployment rosters, rank lists, logs and history."),
    ("min_staffing_alerts", "Minimum-staffing alerts", "staffing", "Alerts when a station drops below its minimum."),
    ("weather_widget", "Weather on the Daily Worksheet", "staffing", "Current conditions, wind and NWS alerts banner above the Daily Worksheet (the station TVs and wildland map keep their own weather)."),
    # Command
    ("tactical_structure", "Structure fire board", "command", "Structure fire tactical worksheet with Divisions, benchmarks and PAR."),
    ("tactical_hazmat", "Hazmat board", "command", "Hazmat worksheet, ERG / NIOSH / PubChem lookups, Hazmat Group positions and checklists."),
    ("tactical_wildland", "Wildland / brush board", "command", "Brush board with live map, perimeters, satellite heat, LCES markers and offline tiles."),
    ("tactical_vehicle_rescue", "Vehicle rescue board", "command", "MVC / extrication worksheet with vehicle rescue sheets."),
    ("ics_forms", "ICS forms", "command", "Fill, save and share FEMA ICS forms."),
    ("chief_voice", "Chief voice assistant", "command", "Voice commands, spoken announcements and Chief Q&A."),
    # Admin
    ("station_display", "Station display boards", "admin", "TV screen per station: today's riders, open seats, who's off, weather, announcements and live incident banners."),
    ("station_log", "Daily Officer Log (Officer tab)", "admin", "Per-station officer logbook: timestamped events, visitors, equipment, training and maintenance entries with a printable PDF. Shows the OFFICER tab to chiefs, Lt/Capt, Engineers and members approved to ride officer."),
    ("truck_checks", "Apparatus Checks (rig & inventory checks)", "admin", "Per-rig compartments and inventory, shift/weekly/monthly checks; failed, damaged or missing items flow into the Officer Log as open items."),
    ("truck_checks_templates", "Apparatus Checks: starter templates", "admin", "Lets the department admin seed editable starter checklists (vehicle, pump, aerial, SCBA, medical, tools) for every rig."),
    ("ems_supply", "EMS Supply & Expiration Board", "admin", "Department-wide EMS stock: par levels, 30/60/90-day expiration bands, controlled-substance sign-out trail, CSV import; expiring/low items flag on rig checks and alert the equipment roster."),
    ("station_log_carry", "Officer Log: open equipment items roll forward", "admin", "Unresolved equipment notes carry to the next shift's log until an officer marks them resolved."),
    ("reports", "Reports & analytics", "admin", "Reports hub, exports and analytics."),
]
FEATURE_KEYS = [f[0] for f in FEATURE_CATALOG]

PRESETS = {
    "career": {"label": "Career department", "description": "Everything on.", "off": []},
    "combination": {"label": "Combination department", "description": "Career features plus volunteers; no deployments or part-time by default.", "off": ["part_time", "deployments"]},
    "volunteer": {"label": "Volunteer department", "description": "Volunteer roster and command boards; no FMLA, benefit-leave extras, overtime, part-time, trades or deployments.",
                  "off": ["fmla", "military", "maternity", "training_leave", "shift_trades", "overtime", "part_time", "deployments", "fill_ins", "min_staffing_alerts"]},
}


BUILTIN_BANKS = ("vacation", "holiday", "sick")
BANK_FEATURE = {"vacation": "leave_vacation", "holiday": "leave_holiday", "sick": "leave_sick"}


def slug_key(label: str) -> str:
    s = re.sub(r"[^a-z0-9]+", "_", label.lower()).strip("_")[:24]
    return f"custom_{s}" if s else ""


async def custom_leave_types(tenant_id: Optional[str]) -> List[dict]:
    """Department-defined benefit banks: [{key, label, annual_hours, allow_negative}] — each has its own <key>_current_balance on personnel."""
    if not tenant_id:
        return []
    t = await db.tenants.find_one({"id": tenant_id}, {"_id": 0, "settings.custom_leave_types": 1})
    return list(((t or {}).get("settings") or {}).get("custom_leave_types") or [])


async def bank_types(user: dict) -> Dict[str, dict]:
    """Enabled benefit banks for the caller's tenant: built-ins that are switched on + custom types."""
    tid = user.get("_tenant_id") or user.get("tenant_id")
    feats = await tenant_features(tid)
    out = {k: {"key": k, "label": k.title(), "allow_negative": k != "sick", "builtin": True} for k in BUILTIN_BANKS if feats.get(BANK_FEATURE[k], True)}
    for c in await custom_leave_types(tid):
        out[c["key"]] = {**c, "builtin": False}
    return out


def preset_features(preset: Optional[str]) -> Dict[str, bool]:
    off = set(PRESETS.get(preset or "career", PRESETS["career"])["off"])
    return {k: k not in off for k in FEATURE_KEYS}


# Switches the department Admin may turn on/off themselves (Tools → Admin Settings) once the super admin has made them available
ADMIN_TOGGLEABLE = ("station_display", "truck_checks", "ems_supply")


def effective_features(tenant: Optional[dict]) -> Dict[str, bool]:
    """Super-admin switch AND (for admin-toggleable keys) the department's own toggle."""
    settings = (tenant or {}).get("settings") or {}
    stored = settings.get("features") or {}
    admin = settings.get("admin_toggles") or {}
    return {k: bool(stored.get(k, True)) and (k not in ADMIN_TOGGLEABLE or bool(admin.get(k, True))) for k in FEATURE_KEYS}


def available_features(tenant: Optional[dict]) -> Dict[str, bool]:
    """Super-admin switch only — what the department is allowed to use."""
    stored = ((tenant or {}).get("settings") or {}).get("features") or {}
    return {k: bool(stored.get(k, True)) for k in FEATURE_KEYS}


async def tenant_features(tenant_id: Optional[str]) -> Dict[str, bool]:
    if not tenant_id:
        return {k: True for k in FEATURE_KEYS}
    tenant = await db.tenants.find_one({"id": tenant_id}, {"_id": 0, "settings.features": 1, "settings.admin_toggles": 1})
    return effective_features(tenant)


async def feature_on(user: dict, key: str) -> bool:
    tid = user.get("_tenant_id") or user.get("tenant_id")
    if not tid and user.get("_is_super_admin"):
        return True
    return (await tenant_features(tid)).get(key, True)


async def require_feature(user: dict, key: Optional[str]):
    """Inline check for handlers that pick the feature from the payload (leave type, board kind)."""
    if key and not await feature_on(user, key):
        label = next((f[1] for f in FEATURE_CATALOG if f[0] == key), key)
        raise HTTPException(status_code=403, detail=f"{label} is not enabled for your department")


def feature_gate(key: str, writes_only: bool = False):
    """Route/router dependency: 403 when the tenant has `key` switched off. `writes_only` lets GETs through so shared screens keep loading."""
    label = next((f[1] for f in FEATURE_CATALOG if f[0] == key), key)

    async def _dep(request: Request, current_user: dict = Depends(get_current_user)):
        if writes_only and request.method in ("GET", "HEAD", "OPTIONS"):
            return current_user
        if not await feature_on(current_user, key):
            raise HTTPException(status_code=403, detail=f"{label} is not enabled for your department")
        return current_user
    return _dep

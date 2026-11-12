"""Per-tenant feature catalog. Every switch defaults ON; tenants store overrides in settings.features {key: bool}. Super admin only."""
from typing import Dict, Optional

from fastapi import Depends, HTTPException, Request

from auth import get_current_user
from database import db

# (key, label, group, description)
FEATURE_CATALOG = [
    # Leave & trades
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
    # Command
    ("tactical_structure", "Structure fire board", "command", "Structure fire tactical worksheet with Divisions, benchmarks and PAR."),
    ("tactical_hazmat", "Hazmat board", "command", "Hazmat worksheet, ERG / NIOSH / PubChem lookups, Hazmat Group positions and checklists."),
    ("tactical_wildland", "Wildland / brush board", "command", "Brush board with live map, perimeters, satellite heat, LCES markers and offline tiles."),
    ("tactical_vehicle_rescue", "Vehicle rescue board", "command", "MVC / extrication worksheet with vehicle rescue sheets."),
    ("ics_forms", "ICS forms", "command", "Fill, save and share FEMA ICS forms."),
    ("chief_voice", "Chief voice assistant", "command", "Voice commands, spoken announcements and Chief Q&A."),
    # Admin
    ("reports", "Reports & analytics", "admin", "Reports hub, exports and analytics."),
]
FEATURE_KEYS = [f[0] for f in FEATURE_CATALOG]

PRESETS = {
    "career": {"label": "Career department", "description": "Everything on.", "off": []},
    "combination": {"label": "Combination department", "description": "Career features plus volunteers; no deployments or part-time by default.", "off": ["part_time", "deployments"]},
    "volunteer": {"label": "Volunteer department", "description": "Volunteer roster and command boards; no FMLA, benefit-leave extras, overtime, part-time, trades or deployments.",
                  "off": ["fmla", "military", "maternity", "training_leave", "shift_trades", "overtime", "part_time", "deployments", "fill_ins", "min_staffing_alerts"]},
}


def preset_features(preset: Optional[str]) -> Dict[str, bool]:
    off = set(PRESETS.get(preset or "career", PRESETS["career"])["off"])
    return {k: k not in off for k in FEATURE_KEYS}


def effective_features(tenant: Optional[dict]) -> Dict[str, bool]:
    stored = ((tenant or {}).get("settings") or {}).get("features") or {}
    return {k: bool(stored.get(k, True)) for k in FEATURE_KEYS}


async def tenant_features(tenant_id: Optional[str]) -> Dict[str, bool]:
    if not tenant_id:
        return {k: True for k in FEATURE_KEYS}
    tenant = await db.tenants.find_one({"id": tenant_id}, {"_id": 0, "settings.features": 1})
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

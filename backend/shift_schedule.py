"""Per-tenant shift rotation: a cycle of shift letters anchored to a date (with dated history), shift colors, paydays, 24-hr carry-over."""
import calendar
from datetime import datetime, timedelta
from typing import Dict, List, Optional

SHIFT_LETTERS = "ABCDEF"
DEFAULT_COLORS = {"A": "#ef4444", "B": "#22c55e", "C": "#3b82f6", "D": "#daa520", "E": "#a855f7", "F": "#14b8a6"}
PRESETS = {
    "48_96": {"label": "48/96", "description": "3 shifts · 2 on / 4 off", "cycle": ["A", "A", "B", "B", "C", "C"]},
    "24_48": {"label": "24/48", "description": "3 shifts · 1 on / 2 off", "cycle": ["A", "B", "C"]},
    "24_72": {"label": "24/72", "description": "4 shifts · 1 on / 3 off", "cycle": ["A", "B", "C", "D"]},
    "kelly": {"label": "Kelly (3 shifts)", "description": "1 on, 1 off, 1 on, 1 off, 1 on, 4 off", "cycle": ["A", "C", "A", "B", "A", "B", "C", "B", "C"]},
    "24_24_24_120": {"label": "24/24/24/120", "description": "4 shifts · 1 on, 1 off, 1 on, 5 off", "cycle": ["A", "B", "A", "B", "C", "D", "C", "D"]},
    "custom": {"label": "Custom", "description": "Type the cycle day by day", "cycle": []},
}
PAYDAY_FREQUENCIES = ("weekly", "biweekly", "semimonthly", "monthly")

_cache: Dict[str, dict] = {}


def _d(s: str):
    return datetime.strptime(s, "%Y-%m-%d").date()


def rotate(cycle: List[str], anchor_shift: Optional[str]) -> List[str]:
    """Rotate so the anchor shift's first tour day sits at index 0 (the anchor date is Day 1 of that shift)."""
    n = len(cycle)
    for i in range(n):
        if cycle[i] == anchor_shift and cycle[(i - 1) % n] != anchor_shift:
            return cycle[i:] + cycle[:i]
    return list(cycle)


def legacy_pattern(settings: dict) -> dict:
    ref_shift = (settings.get("shift_reference_shift") or "C").upper()[:1]
    return {"effective_from": None, "preset": "48_96", "cycle": rotate(PRESETS["48_96"]["cycle"], ref_shift),
            "anchor_date": settings.get("shift_reference_date") or "2026-03-24", "anchor_shift": ref_shift}


def schedule_of(settings: Optional[dict]) -> dict:
    settings = settings or {}
    sch = dict(settings.get("shift_schedule") or {})
    if not sch.get("patterns"):
        sch["patterns"] = [legacy_pattern(settings)]
    sch["colors"] = {**DEFAULT_COLORS, **(sch.get("colors") or {})}
    sch["paydays"] = {"enabled": False, "frequency": "biweekly", "reference_date": None, **(sch.get("paydays") or {})}
    sch["carry_over_24hr"] = bool(sch.get("carry_over_24hr", False))
    sch["shifts"] = shifts_in(sch)
    return sch


def pattern_for(settings: Optional[dict], date_str: str) -> dict:
    pats = sorted(schedule_of(settings)["patterns"], key=lambda p: p.get("effective_from") or "")
    cur = pats[0]
    for p in pats:
        if (p.get("effective_from") or "") <= date_str:
            cur = p
    return cur


def shifts_in(sch: dict) -> List[str]:
    newest = sorted(sch["patterns"], key=lambda p: p.get("effective_from") or "")[-1]
    return sorted(set(newest["cycle"]))


def shift_for_date(settings: Optional[dict], date_str: str) -> str:
    p = pattern_for(settings, date_str)
    c = p["cycle"]
    return c[(_d(date_str) - _d(p["anchor_date"])).days % len(c)]


def tour_info(settings: Optional[dict], date_str: str) -> dict:
    """{shift, day (1-based within the tour), length (days in this tour)}."""
    p = pattern_for(settings, date_str)
    c, n = p["cycle"], len(p["cycle"])
    i = (_d(date_str) - _d(p["anchor_date"])).days % n
    s = c[i]
    back = fwd = 0
    while back < n - 1 and c[(i - back - 1) % n] == s:
        back += 1
    while fwd < n - 1 and c[(i + fwd + 1) % n] == s:
        fwd += 1
    return {"shift": s, "day": back + 1, "length": back + fwd + 1}


def next_tour_day(settings: Optional[dict], date_str: str) -> Optional[str]:
    """Date a rig assignment carries to: the next day of the same tour, or (24-hr option on) the shift's next duty day."""
    info = tour_info(settings, date_str)
    d = _d(date_str)
    if info["day"] < info["length"]:
        return (d + timedelta(days=1)).isoformat()
    if info["length"] == 1 and schedule_of(settings)["carry_over_24hr"]:
        for k in range(1, 60):
            nd = (d + timedelta(days=k)).isoformat()
            if shift_for_date(settings, nd) == info["shift"]:
                return nd
    return None


def is_payday(settings: Optional[dict], date_str: str) -> bool:
    pd = schedule_of(settings)["paydays"]
    if not pd.get("enabled") or not pd.get("reference_date"):
        return False
    ref, d = _d(pd["reference_date"]), _d(date_str)
    freq = pd.get("frequency") or "biweekly"
    if freq in ("weekly", "biweekly"):
        return (d - ref).days % (7 if freq == "weekly" else 14) == 0
    last = calendar.monthrange(d.year, d.month)[1]
    days = {min(ref.day, last)}
    if freq == "semimonthly":
        days.add(min(ref.day + 15 if ref.day <= 15 else ref.day - 15, last))
    return d.day in days


def validate_cycle(cycle: List[str]) -> List[str]:
    out = [str(x).strip().upper() for x in cycle if str(x).strip()]
    if not 1 <= len(out) <= 60:
        raise ValueError("Cycle must be 1–60 days long")
    bad = [x for x in out if x not in SHIFT_LETTERS or len(x) != 1]
    if bad:
        raise ValueError(f"Shift letters must be A–F (got {', '.join(bad)})")
    return out


async def load_cache():
    from database import db
    async for t in db.tenants.find({}, {"_id": 0, "id": 1, "settings": 1}):
        _cache[t["id"]] = t.get("settings") or {}


async def refresh_cache(tenant_id: Optional[str]):
    if not tenant_id:
        return
    from database import db
    t = await db.tenants.find_one({"id": tenant_id}, {"_id": 0, "settings": 1})
    _cache[tenant_id] = (t or {}).get("settings") or {}


def cached_settings(tenant_id: Optional[str]) -> dict:
    return _cache.get(tenant_id) or {} if tenant_id else {}


def get_shift_for_date(date_str: str, tenant_id: Optional[str] = None) -> str:
    return shift_for_date(cached_settings(tenant_id), date_str)


def get_tour_info(date_str: str, tenant_id: Optional[str] = None) -> dict:
    return tour_info(cached_settings(tenant_id), date_str)

"""Apparatus Checks: per-rig compartments + inventory, shift/weekly/monthly/as-needed checks, failures → Officer Log open items."""
import io
import uuid
from datetime import datetime, timedelta, timezone
from typing import Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import StreamingResponse
from pydantic import BaseModel
from reportlab.lib import colors
from reportlab.lib.pagesizes import letter
from reportlab.lib.units import inch
from reportlab.platypus import PageBreak, SimpleDocTemplate, Spacer, Table, TableStyle

from auth import get_current_user, get_shift_for_date
from database import db
from features import feature_gate, feature_on
from models import UserRole
from routes.station_log_routes import officer_access, who, now_iso, _local_hhmm, _p
from shift_schedule import get_tour_info
from tenant_utils import add_tenant_to_query, get_tenant_id

router = APIRouter(prefix="/truck-checks", tags=["Apparatus Checks"], dependencies=[Depends(feature_gate("truck_checks", writes_only=True))])

KINDS = ("check", "number", "quantity", "expiration", "scba")   # pass/fail · reading · qty w/ minimum · date · pack+cylinder PSI
CADENCES = ("shift", "weekly", "monthly", "asneeded")
PSI_BANDS = ("4500-4300", "4200-4000", "<4000")
RETENTION_YEARS = (0, 1, 3, 5, 7, 10)   # 0 = keep forever
DEFAULT_CONFIG = {"who": "anyone", "shift_cadence": "tour", "scba_psi_min": 4000, "o2_psi_min": 500, "retention_years": 0}
CADENCE_LABELS = {"shift": "Shift check", "weekly": "Weekly", "monthly": "Monthly", "asneeded": "As-needed"}


def rig_type(name: str) -> str:
    n = name.lower()
    for k in ("engine", "ladder", "quint", "truck", "medic", "ambulance", "brush", "tender", "tanker", "rescue", "squad", "battalion", "boat", "utility"):
        if k in n:
            return k
    return "other"


async def config_of(tid) -> dict:
    t = await db.tenants.find_one({"id": tid}, {"_id": 0, "settings.truck_checks": 1}) if tid else None
    return {**DEFAULT_CONFIG, **(((t or {}).get("settings") or {}).get("truck_checks") or {})}


def is_admin(user) -> bool:
    return bool(user.get("_is_super_admin")) or user.get("role") == UserRole.ADMIN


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
    scba_psi_min: Optional[int] = None
    o2_psi_min: Optional[int] = None
    retention_years: Optional[int] = None  # 0 = forever; else checks older than N years are purged nightly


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
    for k in ("scba_psi_min", "o2_psi_min"):
        v = getattr(body, k)
        if v is not None:
            upd[f"settings.truck_checks.{k}"] = int(v)
    if body.retention_years is not None:
        if int(body.retention_years) not in RETENTION_YEARS:
            raise HTTPException(status_code=400, detail=f"retention_years must be one of {list(RETENTION_YEARS)}")
        upd["settings.truck_checks.retention_years"] = int(body.retention_years)
    if upd:
        await db.tenants.update_one({"id": get_tenant_id(user)}, {"$set": upd})
    return await config_of(get_tenant_id(user))


SEED = {
    "vehicle": [("Cab & Readings", "shift", [("Mileage", "number", "miles"), ("Engine hours", "number", "hrs"), ("Fuel level ≥ 3/4", "check", None), ("DEF level", "check", None), ("Warning lights / gauges", "check", None), ("Seat belts & SCBA brackets", "check", None), ("Radios (mobile + portables)", "check", None)]),
                ("Fluids & Engine", "shift", [("Engine oil", "check", None), ("Coolant", "check", None), ("Transmission fluid", "check", None), ("Power steering fluid", "check", None), ("Windshield washer fluid", "check", None), ("Belts & hoses", "check", None), ("Batteries — secure, no corrosion", "check", None), ("Leaks under vehicle", "check", None)]),
                ("Exterior & Tires", "shift", [("Body / compartment doors — new damage", "check", None), ("Tires — condition & PSI", "check", None), ("Headlights, brake & turn signals", "check", None), ("Emergency lights & siren", "check", None), ("Scene lights", "check", None), ("Mirrors & glass", "check", None), ("Backup camera / alarm", "check", None)])],
    "pump": [("Pump Panel", "shift", [("Pump hours", "number", "hrs"), ("Engage pump — pressure builds", "check", None), ("Tank water level full", "check", None), ("Primer operates", "check", None), ("Relief valve / governor", "check", None), ("Foam level", "check", None), ("Intake & discharge caps / gaskets", "check", None)])],
    "aerial": [("Aerial", "shift", [("Aerial hydraulic fluid", "check", None), ("Outriggers / stabilizers", "check", None), ("Aerial controls & interlocks", "check", None), ("Waterway & monitor", "check", None), ("Ground ladders secured", "check", None)])],
    "scba": [("SCBA", "shift", [("SCBA Pack 1 + cylinder", "scba", None), ("SCBA Pack 2 + cylinder", "scba", None), ("SCBA Pack 3 + cylinder", "scba", None), ("SCBA Pack 4 + cylinder", "scba", None), ("Spare cylinder 1", "scba", None), ("Spare cylinder 2", "scba", None), ("RIT pack", "scba", None)])],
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
            for group in SEED_BY_TYPE.get(rig_type(name), ["vehicle"]):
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

def _last_done(checks: List[dict], cadence: str) -> Optional[dict]:
    c = [x for x in checks if x["cadence"] == cadence]
    return max(c, key=lambda x: x["completed_at"]) if c else None


def _due(cadence: str, last: Optional[dict], date: str, tid, cfg) -> dict:
    """{state: due|done|upcoming|asneeded, last}"""
    if cadence == "asneeded":
        return {"state": "asneeded", "last": last}
    if cadence == "shift":
        info = get_tour_info(date, tid)
        tour_start = (datetime.strptime(date, "%Y-%m-%d") - timedelta(days=info["day"] - 1)).strftime("%Y-%m-%d")
        if last and last["date"] >= (tour_start if cfg["shift_cadence"] == "tour" else date):
            return {"state": "done", "last": last}
        if cfg["shift_cadence"] == "tour" and info["day"] > 1:
            return {"state": "due", "last": last, "note": "Not done on Day 1"}
        return {"state": "due", "last": last}
    span = 7 if cadence == "weekly" else 30
    if last and (datetime.strptime(date, "%Y-%m-%d") - datetime.strptime(last["date"], "%Y-%m-%d")).days < span:
        return {"state": "done", "last": last, "next": (datetime.strptime(last["date"], "%Y-%m-%d") + timedelta(days=span)).strftime("%Y-%m-%d")}
    return {"state": "due", "last": last}


@router.get("/overview")
async def overview(date: Optional[str] = None, user: dict = Depends(get_current_user)):
    tid = get_tenant_id(user)
    scope = add_tenant_to_query({}, user)
    cfg = await config_of(tid)
    date = date or (await _local_date(tid))
    stations = await db.stations.find(scope, {"_id": 0, "id": 1, "station_number": 1, "name": 1, "battalion_id": 1, "apparatus": 1}).to_list(500)
    stations.sort(key=lambda s: str(s.get("station_number", "")).zfill(4))
    since = (datetime.strptime(date, "%Y-%m-%d") - timedelta(days=40)).strftime("%Y-%m-%d")
    checks = await db.truck_checks.find({**scope, "date": {"$gte": since, "$lte": date}}, {"_id": 0, "station_id": 1, "apparatus_name": 1, "cadence": 1, "date": 1, "completed_at": 1, "by": 1, "fail_count": 1}).to_list(5000)
    comps = await db.truck_compartments.find(scope, {"_id": 0, "station_id": 1, "apparatus_name": 1, "cadence": 1}).to_list(5000)
    alerts = await db.station_log_entries.find({**scope, "category": {"$in": ["equipment", "apparatus"]}, "resolved": False, "source.type": "truck_check"}, {"_id": 0, "source": 1}).to_list(5000)
    out = []
    for st in stations:
        rigs = []
        for name in st.get("apparatus") or []:
            mine = [c for c in checks if c["station_id"] == st["id"] and c["apparatus_name"] == name]
            cads = {c["cadence"] for c in comps if c["station_id"] == st["id"] and c["apparatus_name"] == name}
            due = {cad: _due(cad, _last_done(mine, cad), date, tid, cfg) for cad in ("shift", "weekly", "monthly") if cad in cads}
            rigs.append({"apparatus_name": name, "type": rig_type(name), "configured": bool(cads), "due": due,
                         "alerts": sum(1 for a in alerts if (a.get("source") or {}).get("station_id") == st["id"] and a["source"].get("apparatus_name") == name),
                         "last_check": max(mine, key=lambda x: x["completed_at"]) if mine else None})
        out.append({"id": st["id"], "station_number": st.get("station_number"), "name": st.get("name"), "rigs": rigs})
    return {"date": date, "shift": get_shift_for_date(date, tid), "config": cfg, "is_admin": is_admin(user), "can_seed": await feature_on(user, "truck_checks_templates"), "stations": out}


async def _local_date(tid) -> str:
    from zoneinfo import ZoneInfo
    t = await db.tenants.find_one({"id": tid}, {"_id": 0, "settings.timezone": 1}) if tid else None
    return datetime.now(ZoneInfo(((t or {}).get("settings") or {}).get("timezone") or "America/Chicago")).strftime("%Y-%m-%d")


# ---------- rig setup (admin) ----------

@router.get("/rig")
async def get_rig(station_id: str, apparatus_name: str, date: Optional[str] = None, user: dict = Depends(get_current_user)):
    tid = get_tenant_id(user)
    scope = add_tenant_to_query({}, user)
    date = date or (await _local_date(tid))
    comps = await db.truck_compartments.find(rig_q(scope, station_id, apparatus_name), {"_id": 0}).sort("order", 1).to_list(200)
    items = await db.truck_items.find(rig_q(scope, station_id, apparatus_name), {"_id": 0}).sort("order", 1).to_list(2000)
    for c in comps:
        c["items"] = [i for i in items if i["compartment_id"] == c["id"]]
    open_alerts = await db.station_log_entries.find({**scope, "category": {"$in": ["equipment", "apparatus"]}, "resolved": False, "source.type": "truck_check", "source.station_id": station_id, "source.apparatus_name": apparatus_name}, {"_id": 0}).sort("date", -1).to_list(200)
    history = await db.truck_checks.find(rig_q(scope, station_id, apparatus_name), {"_id": 0, "results": 0}).sort("completed_at", -1).to_list(20)
    cfg = await config_of(tid)
    return {"station_id": station_id, "apparatus_name": apparatus_name, "type": rig_type(apparatus_name), "date": date, "compartments": comps, "open_alerts": open_alerts, "history": history,
            "config": cfg, "can_check": await can_check(user, station_id, apparatus_name, date), "is_admin": is_admin(user), "psi_bands": list(PSI_BANDS)}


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
            "min_quantity": body.min_quantity, "unit": body.unit, "expires_on": body.expires_on, "psi_min": body.psi_min}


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

def _evaluate(item: dict, res: dict, cfg: dict, date: str) -> dict:
    """Normalise a result: derive pass/fail for quantity / expiration / scba kinds."""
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
    results, failures = {}, []
    readings = {k: v for k, v in body.readings.items() if v is not None}
    for iid, res in body.results.items():
        item = items.get(iid)
        if not item:
            continue
        r = _evaluate(item, res or {}, cfg, date)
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
        doc = {"id": str(uuid.uuid4()), "tenant_id": tid, "station_id": station_id, "date": date, "shift": get_shift_for_date(date, tid), "time": hhmm, "category": "apparatus" if vehicle else "equipment", "text": text,
               "author_id": user.get("id"), "author": who(user), "created_at": now_iso(), "updated_at": None, "edited_by": None, "resolved": False, "resolved_at": None, "resolved_by": None,
               "source": {"type": "truck_check", "check_id": check_id, "station_id": station_id, "apparatus_name": apparatus_name, "item_id": item["id"], "item_name": item["name"]}}
        await db.station_log_entries.insert_one(doc)
        log_ids.append(doc["id"])
    doc = {"id": check_id, "tenant_id": tid, "station_id": station_id, "station_number": (station or {}).get("station_number"), "apparatus_name": apparatus_name, "date": date, "shift": get_shift_for_date(date, tid), "cadence": body.cadence,
           "readings": readings, "results": results, "pass_count": sum(1 for r in results.values() if r["status"] == "pass"), "fail_count": len(failures),
           "na_count": sum(1 for r in results.values() if r["status"] == "na"), "failures": [{"item_id": i["id"], "item": i["name"], "note": r["note"]} for i, r in failures], "log_entry_ids": log_ids,
           "by": who(user), "by_id": user.get("id"), "completed_at": now_iso()}
    await db.truck_checks.insert_one(dict(doc))
    return doc


@router.get("/rig/checks/{check_id}")
async def get_check(check_id: str, user: dict = Depends(get_current_user)):
    c = await db.truck_checks.find_one(add_tenant_to_query({"id": check_id}, user), {"_id": 0})
    if not c:
        raise HTTPException(status_code=404, detail="Check not found")
    return await _detail(c, add_tenant_to_query({}, user))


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
                           "expires_on": r.get("expires_on"), "note": r.get("note") or "", "warning": r.get("warning"), "order": r.get("item_order", it.get("order", 0))})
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
    stations = await db.stations.find(scope, {"_id": 0, "id": 1, "station_number": 1, "apparatus": 1}).to_list(500)
    stations.sort(key=lambda s: str(s.get("station_number", "")).zfill(4))
    cfg = await config_of(get_tenant_id(user))
    return {"total": total, "page": page, "page_size": page_size, "checks": checks, "stations": stations, "retention_years": cfg["retention_years"], "is_admin": is_admin(user)}


async def purge_expired_checks() -> dict:
    """Nightly: delete checks older than each tenant's retention window (0 = keep forever)."""
    removed = {}
    async for t in db.tenants.find({"settings.truck_checks.retention_years": {"$gt": 0}}, {"_id": 0, "id": 1, "settings.truck_checks.retention_years": 1}):
        yrs = int(t["settings"]["truck_checks"]["retention_years"])
        cutoff = (datetime.now(timezone.utc) - timedelta(days=365 * yrs)).strftime("%Y-%m-%d")
        r = await db.truck_checks.delete_many({"tenant_id": t["id"], "date": {"$lt": cutoff}})
        if r.deleted_count:
            removed[t["id"]] = r.deleted_count
    return {"removed": removed, "total": sum(removed.values())}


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


def _check_story(c: dict, tenant_name: str, user: dict) -> list:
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
        for n, i in enumerate(g["items"], start=1):
            name = i["name"] + (f" (asset {i['asset_number']})" if i.get("asset_number") else "")
            note = i.get("note") or (i.get("warning") or "")
            rows.append([_p(name), _p(_result_text(i), 8, True, RED if i.get("status") == "fail" else GREEN if i.get("status") == "pass" else GREY), _p(_value_text(i)), _p(note, 8)])
            if i.get("status") == "fail":
                style.append(("BACKGROUND", (0, n), (-1, n), colors.HexColor("#fee2e2")))
        t = Table(rows, colWidths=[2.9 * inch, 0.7 * inch, 1.1 * inch, 2.8 * inch], repeatRows=1)
        t.setStyle(TableStyle(style))
        story += [t, Spacer(1, 6)]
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
        SimpleDocTemplate(buf, pagesize=letter, leftMargin=0.5 * inch, rightMargin=0.5 * inch, topMargin=0.5 * inch, bottomMargin=0.5 * inch, title=f"{c['apparatus_name']} check {c['date']}").build(_check_story(c, tname, user))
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

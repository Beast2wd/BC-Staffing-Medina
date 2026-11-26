"""EMS Supply & Expiration Board — department-wide stock with par levels, expiration color bands, controlled-substance sign-out trail."""
import csv
import io
import uuid
from datetime import datetime, timedelta, timezone
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import Response
from pydantic import BaseModel

from auth import get_current_user, get_shift_for_date
from database import db
from features import feature_gate
from models import UserRole
from routes.station_log_routes import officer_access, who, now_iso, _local_hhmm
from services.alerts import dispatch_alert, equipment_roster, roster_recipients
from tenant_utils import add_tenant_to_query, get_tenant_id

router = APIRouter(prefix="/ems-supply", tags=["EMS Supply"], dependencies=[Depends(feature_gate("ems_supply", writes_only=True))])

CATEGORIES = ("Medication", "Controlled Substance", "Airway / Oxygen", "IV / Fluids", "Cardiac", "Trauma / Bleeding", "Splinting / Immobilization", "Diagnostics", "PPE / Infection Control", "Other")
KINDS = ("restock", "use", "waste", "adjust", "signout")
BANDS = (30, 60, 90)
STARTER = [
    ("Epinephrine 1 mg/mL (1:1,000)", "Medication", "amp", 4), ("Epinephrine 0.1 mg/mL (1:10,000)", "Medication", "syringe", 6), ("Amiodarone 150 mg", "Medication", "vial", 3),
    ("Adenosine 6 mg", "Medication", "vial", 4), ("Atropine 1 mg", "Medication", "syringe", 3), ("Naloxone 2 mg", "Medication", "dose", 4), ("Albuterol 2.5 mg", "Medication", "neb", 6),
    ("Ipratropium 0.5 mg", "Medication", "neb", 4), ("Nitroglycerin 0.4 mg SL", "Medication", "bottle", 2), ("Aspirin 81 mg chewable", "Medication", "bottle", 2), ("Ondansetron 4 mg", "Medication", "vial", 4),
    ("Dextrose 10% 250 mL", "Medication", "bag", 2), ("Glucagon 1 mg", "Medication", "kit", 2), ("Diphenhydramine 50 mg", "Medication", "vial", 2), ("Methylprednisolone 125 mg", "Medication", "vial", 2),
    ("Magnesium sulfate 2 g", "Medication", "vial", 2), ("Calcium chloride 1 g", "Medication", "syringe", 2), ("Sodium bicarbonate 50 mEq", "Medication", "syringe", 2), ("Tranexamic acid 1 g", "Medication", "vial", 2),
    ("Fentanyl 100 mcg", "Controlled Substance", "vial", 4), ("Midazolam 5 mg", "Controlled Substance", "vial", 4), ("Ketamine 500 mg", "Controlled Substance", "vial", 2), ("Morphine 10 mg", "Controlled Substance", "vial", 2),
    ("i-gel supraglottic airway (adult sizes)", "Airway / Oxygen", "each", 6), ("ET tube 7.5", "Airway / Oxygen", "each", 4), ("Nasopharyngeal airway kit", "Airway / Oxygen", "kit", 2), ("Non-rebreather mask adult", "Airway / Oxygen", "each", 10),
    ("Nasal cannula adult", "Airway / Oxygen", "each", 10), ("BVM adult", "Airway / Oxygen", "each", 2), ("Suction catheter 14 Fr", "Airway / Oxygen", "each", 6), ("CPAP mask / circuit", "Airway / Oxygen", "each", 2),
    ("Normal saline 1000 mL", "IV / Fluids", "bag", 8), ("Normal saline 250 mL", "IV / Fluids", "bag", 4), ("IV catheter 18 ga", "IV / Fluids", "each", 10), ("IV catheter 20 ga", "IV / Fluids", "each", 10),
    ("IV start kit", "IV / Fluids", "kit", 10), ("Macro drip set", "IV / Fluids", "each", 6), ("IO needle 15 mm / 25 mm", "IV / Fluids", "each", 2), ("Saline flush 10 mL", "IV / Fluids", "syringe", 12),
    ("Defib pads adult", "Cardiac", "set", 4), ("Defib pads pediatric", "Cardiac", "set", 2), ("12-lead electrodes", "Cardiac", "pack", 6), ("Chest decompression needle 14 ga 3.25\"", "Cardiac", "each", 2),
    ("Tourniquet (CAT)", "Trauma / Bleeding", "each", 4), ("Hemostatic gauze", "Trauma / Bleeding", "pack", 4), ("Chest seal (vented)", "Trauma / Bleeding", "pack", 4), ("Trauma dressing 10x30", "Trauma / Bleeding", "each", 6),
    ("Gauze 4x4", "Trauma / Bleeding", "pack", 20), ("Kerlix roll", "Trauma / Bleeding", "each", 10), ("Burn sheet", "Trauma / Bleeding", "each", 2), ("Pelvic binder", "Splinting / Immobilization", "each", 1),
    ("SAM splint", "Splinting / Immobilization", "each", 4), ("C-collar adjustable", "Splinting / Immobilization", "each", 4), ("Traction splint", "Splinting / Immobilization", "each", 1),
    ("Glucometer test strips", "Diagnostics", "bottle", 2), ("Lancets", "Diagnostics", "box", 1), ("EtCO2 nasal cannula", "Diagnostics", "each", 4), ("SpO2 sensor adult", "Diagnostics", "each", 2),
    ("Nitrile gloves L", "PPE / Infection Control", "box", 4), ("N95 respirators", "PPE / Infection Control", "box", 2), ("Eye protection", "PPE / Infection Control", "each", 6), ("Sharps container", "PPE / Infection Control", "each", 2),
]


def is_admin(user) -> bool:
    return bool(user.get("_is_super_admin")) or user.get("role") == UserRole.ADMIN


# Main EMS Supply Board: admins and Battalion Chief & above, plus the ranks an admin switches on
BOARD_RANKS = {"ems_supervisor": ("ems supervisor", "medical supervisor", "ems sup", "med sup", "supervisor"), "captain": ("captain", "capt"), "lieutenant": ("lieutenant", "lt")}


async def _rank_of(user) -> str:
    rank = (user.get("rank") or "").strip().lower()
    if not rank and user.get("payroll_number"):
        me = await db.personnel.find_one(add_tenant_to_query({"payroll_number": user["payroll_number"]}, user), {"_id": 0, "rank": 1})
        rank = ((me or {}).get("rank") or "").strip().lower()
    return rank


async def board_access(user) -> bool:
    """Who may open the main EMS Supply Board (department stock, issue slips, DEA compliance)."""
    if is_admin(user):
        return True
    rank = await _rank_of(user)
    if "chief" in rank:
        return True
    from routes.truck_check_routes import config_of
    cfg = await config_of(get_tenant_id(user))
    if user.get("id") in (cfg.get("ems_board_users") or []):
        return True
    on = cfg.get("ems_board_ranks") or {}
    toks = rank.replace(".", " ").split()
    return any(on.get(k) and any((w in toks) if len(w) <= 4 else (w in rank) for w in words) for k, words in BOARD_RANKS.items())


async def can_edit(user) -> bool:
    return await board_access(user)


async def officer_edit(user) -> bool:
    """Station-level corrections (pars, counts, safe → apparatus): officers and admins, as before."""
    return is_admin(user) or (await officer_access(user))["can_view"]


async def _editor(user):
    if not await board_access(user):
        raise HTTPException(status_code=403, detail="The EMS Supply Board is limited to Battalion Chief and above (admins can add EMS Supervisor, Captain and Lieutenant under Apparatus Check settings)")


async def _officer(user):
    if not await officer_edit(user):
        raise HTTPException(status_code=403, detail="Only officers and admins can change station stock")


async def _local_date(tid) -> str:
    from zoneinfo import ZoneInfo
    t = await db.tenants.find_one({"id": tid}, {"_id": 0, "settings.timezone": 1}) if tid else None
    return datetime.now(ZoneInfo(((t or {}).get("settings") or {}).get("timezone") or "America/Chicago")).strftime("%Y-%m-%d")


def _date(v: Optional[str]) -> Optional[str]:
    v = (v or "").strip()
    if not v:
        return None
    for fmt in ("%Y-%m-%d", "%m/%d/%Y", "%m/%d/%y", "%Y-%m"):
        try:
            d = datetime.strptime(v, fmt)
            if fmt == "%Y-%m":   # month-only expirations are good through the end of that month
                d = (d.replace(day=28) + timedelta(days=4)).replace(day=1) - timedelta(days=1)
            return d.strftime("%Y-%m-%d")
        except ValueError:
            continue
    raise HTTPException(status_code=400, detail=f"Bad expiration date '{v}' — use YYYY-MM-DD or MM/DD/YYYY")


def decorate(item: dict, today: str) -> dict:
    days = (datetime.strptime(item["expiration"], "%Y-%m-%d") - datetime.strptime(today, "%Y-%m-%d")).days if item.get("expiration") else None
    level = "none" if days is None else "expired" if days < 0 else next((str(b) for b in BANDS if days <= b), "ok")
    par, oh = int(item.get("par_level") or 0), int(item.get("on_hand") or 0)
    return {**item, "days_to_expiry": days, "expiry_level": level, "low": par > 0 and oh < par, "out": oh <= 0, "short_by": max(0, par - oh)}


def summarize(items: List[dict]) -> dict:
    return {"total": len(items), "expired": sum(1 for i in items if i["expiry_level"] == "expired"), "d30": sum(1 for i in items if i["expiry_level"] == "30"),
            "d60": sum(1 for i in items if i["expiry_level"] == "60"), "d90": sum(1 for i in items if i["expiry_level"] == "90"), "low": sum(1 for i in items if i["low"]),
            "out": sum(1 for i in items if i["out"]), "controlled": sum(1 for i in items if i.get("controlled"))}


async def board_summary(tid: Optional[str], station_id: Optional[str] = None) -> dict:
    """Used by Apparatus Checks rig pages: what is expired / expiring ≤30d / low department-wide, plus this station's own low stock."""
    today = await _local_date(tid)
    scope = {"tenant_id": tid} if tid else {}
    items = [decorate(i, today) for i in await db.ems_supply_items.find(scope, {"_id": 0}).to_list(5000)]
    s = summarize(items)
    return {"expired": s["expired"], "d30": s["d30"], "low": s["low"], "out": s["out"], "total": s["total"],
            "items": [{"name": i["name"], "expiration": i["expiration"], "days_to_expiry": i["days_to_expiry"], "expiry_level": i["expiry_level"], "low": i["low"], "on_hand": i["on_hand"], "par_level": i["par_level"], "unit": i.get("unit")}
                      for i in sorted(items, key=lambda i: ({"expired": 0, "30": 1}.get(i["expiry_level"], 2), i["name"].lower())) if i["expiry_level"] in ("expired", "30") or i["low"]][:200],
            "station": await station_low(tid, station_id) if station_id else None}


# ---------- models ----------

class ItemIn(BaseModel):
    name: str
    category: str = "Other"
    unit: Optional[str] = None
    par_level: int = 0
    on_hand: int = 0
    expiration: Optional[str] = None
    lot_number: Optional[str] = None
    control_number: Optional[str] = None  # controlled substances: agency control / tracking number
    controlled: bool = False
    location: Optional[str] = None
    notes: Optional[str] = None


class ItemPatch(BaseModel):
    name: Optional[str] = None
    category: Optional[str] = None
    unit: Optional[str] = None
    par_level: Optional[int] = None
    on_hand: Optional[int] = None
    expiration: Optional[str] = None
    clear_expiration: bool = False
    lot_number: Optional[str] = None
    control_number: Optional[str] = None
    controlled: Optional[bool] = None
    location: Optional[str] = None
    notes: Optional[str] = None


class AdjustIn(BaseModel):
    kind: str                       # restock | use | waste | adjust | signout
    qty: Optional[int] = None       # amount for restock/use/waste/signout
    set_on_hand: Optional[int] = None  # for adjust (physical count)
    lot_number: Optional[str] = None
    expiration: Optional[str] = None
    witness: Optional[str] = None   # required for controlled signout / waste
    issued_by_name: Optional[str] = None  # controlled: printed name of the person taking it from inventory
    signature: Optional[str] = None       # controlled: their e-signature (PNG data URL)
    witness_signature: Optional[str] = None  # controlled waste: the witness signs too
    control_number: Optional[str] = None     # controlled: control # of the vial / box handled
    note: Optional[str] = None


def _not_expired(item: dict, today: str, verb: str = "issue") -> None:
    """DEA lockout: an expired controlled substance cannot be issued, moved or administered — only destroyed (DEA 41)."""
    exp = item.get("expiration")
    if item.get("controlled", True) and exp and exp < today:
        raise HTTPException(status_code=400, detail=f"{item['name']} (lot {item.get('lot_number') or '—'}) expired {exp} — you cannot {verb} it. Record its destruction under DEA Compliance → Destruction (DEA 41).")


def _custody_ok(name: Optional[str], sig: Optional[str]) -> None:
    if not (name or "").strip():
        raise HTTPException(status_code=400, detail="Enter the name of the person issuing the controlled substance")
    if not (sig or "").startswith("data:image/") or len(sig or "") < 200:
        raise HTTPException(status_code=400, detail="The person issuing the controlled substance must sign")
    if len(sig) > 300_000:
        raise HTTPException(status_code=400, detail="Signature image is too large")


class ImportIn(BaseModel):
    csv: str
    replace_counts: bool = True


def _clean_item(body: ItemIn, tid, user) -> dict:
    if not body.name.strip():
        raise HTTPException(status_code=400, detail="Item name is required")
    cat = body.category if body.category in CATEGORIES else "Other"
    controlled = bool(body.controlled) or cat == "Controlled Substance"
    return {"id": str(uuid.uuid4()), "tenant_id": tid, "name": body.name.strip(), "category": cat, "unit": (body.unit or "").strip() or None, "par_level": max(0, int(body.par_level or 0)),
            "on_hand": max(0, int(body.on_hand or 0)), "expiration": _date(body.expiration), "lot_number": (body.lot_number or "").strip() or None, "control_number": (body.control_number or "").strip() or None, "controlled": controlled,
            "location": (body.location or "").strip() or None, "notes": (body.notes or "").strip() or None, "alerted": {}, "created_at": now_iso(), "updated_at": now_iso(), "updated_by": who(user)}


async def _log(tid, user, item: dict, kind: str, change: int, note: Optional[str] = None, witness: Optional[str] = None, lot: Optional[str] = None, issued_by: Optional[str] = None, signature: Optional[str] = None,
               witness_signature: Optional[str] = None, control_number: Optional[str] = None):
    date = await _local_date(tid)
    doc = {"id": str(uuid.uuid4()), "tenant_id": tid, "item_id": item["id"], "item_name": item["name"], "controlled": bool(item.get("controlled")), "kind": kind, "change": change,
           "on_hand_after": item["on_hand"], "lot_number": lot or item.get("lot_number"), "control_number": (control_number or "").strip() or item.get("control_number"), "witness": (witness or "").strip() or None, "note": (note or "").strip() or None,
           "issued_by": (issued_by or "").strip() or None, "signature": signature or None, "witness_signature": witness_signature or None,
           "by": who(user), "by_id": user.get("id"), "date": date, "time": await _local_hhmm(tid), "shift": get_shift_for_date(date, tid), "at": now_iso()}
    await db.ems_supply_log.insert_one(dict(doc))
    await _audit(tid, user, kind, f"{item['name']} {change:+d}" + (f" · {doc['note']}" if doc.get("note") else ""))
    return doc


AUDIT_LABEL = {"opened": "Opened board", "restock": "Restocked", "use": "Marked used", "adjust": "Edited count", "signout": "Signed out controlled", "issue": "Issued to station / apparatus", "item_added": "Added item", "item_updated": "Edited item",
               "item_deleted": "Removed item", "import": "Imported CSV", "export": "Exported CSV", "request_declined": "Declined request", "safe_to_rig": "Safe → apparatus", "receipt": "Recorded receipt", "destruction": "Recorded destruction", "transfer": "Transferred"}


async def _audit(tid, user, action: str, detail: Optional[str] = None):
    """Access audit for the main EMS Supply Board: who opened or changed it, with their rank and shift."""
    date = await _local_date(tid)
    await db.ems_board_audit.insert_one({"id": str(uuid.uuid4()), "tenant_id": tid, "action": action, "detail": (detail or "")[:300] or None, "user_id": user.get("id"), "name": who(user), "rank": user.get("rank") or "", "payroll_number": user.get("payroll_number"),
                                         "shift": user.get("shift") or "", "duty_shift": get_shift_for_date(date, tid), "date": date, "time": await _local_hhmm(tid), "at": now_iso()})


async def _audit_open(tid, user):
    """One 'opened' row per person per 15 minutes — the board refreshes itself after every action."""
    since = (datetime.now(timezone.utc) - timedelta(minutes=15)).isoformat()
    if not await db.ems_board_audit.find_one({"tenant_id": tid, "user_id": user.get("id"), "action": "opened", "at": {"$gte": since}}, {"_id": 1}):
        await _audit(tid, user, "opened")


# ---------- board ----------

@router.get("/access-log")
async def access_log(rank: Optional[str] = None, shift: Optional[str] = None, action: Optional[str] = None, start: Optional[str] = None, end: Optional[str] = None, limit: int = 300, user: dict = Depends(get_current_user)):
    """Who opened or changed the main board — filter by rank, shift (the person's assigned shift) and action."""
    await _editor(user)
    scope = add_tenant_to_query({}, user)
    q = dict(scope)
    if rank:
        q["rank"] = rank
    if shift:
        q["shift"] = shift
    if action:
        q["action"] = action
    if start or end:
        q["date"] = {k: v for k, v in (("$gte", start), ("$lte", end)) if v}
    rows = await db.ems_board_audit.find(q, {"_id": 0}).sort("at", -1).to_list(max(1, min(limit, 2000)))
    for r in rows:
        r["label"] = AUDIT_LABEL.get(r["action"], r["action"].replace("_", " ").title())
    ranks = sorted(filter(None, await db.ems_board_audit.distinct("rank", scope)), key=str.lower)
    shifts = sorted(filter(None, await db.ems_board_audit.distinct("shift", scope)))
    actions = [{"key": k, "label": AUDIT_LABEL.get(k, k)} for k in sorted(await db.ems_board_audit.distinct("action", scope))]
    return {"entries": rows, "ranks": ranks, "shifts": shifts, "actions": actions}


def _rank_key(rank: str) -> Optional[str]:
    r = (rank or "").strip().lower()
    toks = r.replace(".", " ").split()
    return next((k for k, words in BOARD_RANKS.items() if any((w in toks) if len(w) <= 4 else (w in r) for w in words)), None)


@router.get("/access")
async def access_overview(user: dict = Depends(get_current_user)):
    """Admin: how many people each rank switch would let onto the board, who is allowed individually, and who could be added."""
    if not is_admin(user):
        raise HTTPException(status_code=403, detail="Admins only")
    from routes.truck_check_routes import config_of
    tid, scope = get_tenant_id(user), add_tenant_to_query({}, user)
    cfg = await config_of(tid)
    allowed_ids = cfg.get("ems_board_users") or []
    users = await db.users.find({**scope, "is_active": {"$ne": False}}, {"_id": 0, "id": 1, "name": 1, "rank": 1, "shift": 1, "role": 1, "station_id": 1}).sort("name", 1).to_list(5000)
    counts = {"admins": 0, "chiefs": 0, "ems_supervisor": 0, "captain": 0, "lieutenant": 0}
    allowed, candidates = [], []
    for u in users:
        rank = (u.get("rank") or "")
        row = {"id": u["id"], "name": u.get("name") or "", "rank": rank, "shift": u.get("shift") or ""}
        if u.get("role") == UserRole.ADMIN:
            counts["admins"] += 1
            continue
        if "chief" in rank.lower():
            counts["chiefs"] += 1
            continue
        k = _rank_key(rank)
        if k:
            counts[k] += 1
        if u["id"] in allowed_ids:
            allowed.append(row)
        else:
            candidates.append(row)
    return {"counts": counts, "ranks": cfg.get("ems_board_ranks") or {}, "allowed": allowed, "candidates": candidates}


@router.get("/board")
async def board(user: dict = Depends(get_current_user)):
    from routes.truck_check_routes import config_of
    await _editor(user)
    tid, scope = get_tenant_id(user), add_tenant_to_query({}, user)
    await _audit_open(tid, user)
    today = await _local_date(tid)
    items = [decorate(i, today) for i in await db.ems_supply_items.find(scope, {"_id": 0}).to_list(5000)]
    order = {"expired": 0, "30": 1, "60": 2, "90": 3, "ok": 4, "none": 5}
    items.sort(key=lambda i: (not i["out"], not i["low"], order[i["expiry_level"]], i["category"], i["name"].lower()))
    return {"items": items, "summary": summarize(items), "categories": list(CATEGORIES), "bands": list(BANDS), "can_edit": await can_edit(user), "is_admin": is_admin(user), "today": today, "narcotic_enabled": bool((await config_of(tid)).get("narcotic_enabled")),
            "recent": await db.ems_supply_log.find(scope, {"_id": 0}).sort("at", -1).to_list(12), "open_requests": await db.ems_requests.count_documents({**scope, "status": "open"})}


@router.post("/items")
async def add_item(body: ItemIn, user: dict = Depends(get_current_user)):
    await _editor(user)
    tid, scope = get_tenant_id(user), add_tenant_to_query({}, user)
    if await db.ems_supply_items.find_one({**scope, "name": {"$regex": f"^{__import__('re').escape(body.name.strip())}$", "$options": "i"}}):
        raise HTTPException(status_code=400, detail=f"'{body.name.strip()}' is already on the board — adjust its count instead")
    doc = _clean_item(body, tid, user)
    await db.ems_supply_items.insert_one(dict(doc))
    await _audit(tid, user, "item_added", doc["name"])
    if doc["on_hand"]:
        await _log(tid, user, doc, "restock", doc["on_hand"], "Added to board")
    return decorate(doc, await _local_date(tid))


@router.put("/items/{item_id}")
async def update_item(item_id: str, body: ItemPatch, user: dict = Depends(get_current_user)):
    await _editor(user)
    tid, scope = get_tenant_id(user), add_tenant_to_query({}, user)
    it = await db.ems_supply_items.find_one({**scope, "id": item_id}, {"_id": 0})
    if not it:
        raise HTTPException(status_code=404, detail="Item not found")
    upd = {"updated_at": now_iso(), "updated_by": who(user)}
    if body.name is not None and body.name.strip():
        upd["name"] = body.name.strip()
    if body.category is not None:
        upd["category"] = body.category if body.category in CATEGORIES else "Other"
    for k in ("unit", "lot_number", "control_number", "location", "notes"):
        v = getattr(body, k)
        if v is not None:
            upd[k] = v.strip() or None
    if body.par_level is not None:
        upd["par_level"] = max(0, int(body.par_level))
    if body.controlled is not None:
        upd["controlled"] = bool(body.controlled)
    if upd.get("category") == "Controlled Substance":
        upd["controlled"] = True
    if body.clear_expiration:
        upd["expiration"] = None
    elif body.expiration is not None:
        upd["expiration"] = _date(body.expiration)
    if body.on_hand is not None and int(body.on_hand) != int(it["on_hand"]):
        upd["on_hand"] = max(0, int(body.on_hand))
    await db.ems_supply_items.update_one({"id": item_id}, {"$set": upd})
    new = {**it, **upd}
    if "on_hand" in upd:
        await _log(tid, user, new, "adjust", new["on_hand"] - it["on_hand"], "Count edited")
    else:
        await _audit(tid, user, "item_updated", f"{new['name']} · {', '.join(k for k in upd if k not in ('updated_at', 'updated_by'))}")
    return decorate(new, await _local_date(tid))


@router.delete("/items/{item_id}")
async def delete_item(item_id: str, user: dict = Depends(get_current_user)):
    if not is_admin(user):
        raise HTTPException(status_code=403, detail="Only admins can remove items from the board")
    scope = add_tenant_to_query({}, user)
    r = await db.ems_supply_items.delete_one({**scope, "id": item_id})
    if not r.deleted_count:
        raise HTTPException(status_code=404, detail="Item not found")
    await db.ems_station_stock.delete_many({**scope, "item_id": item_id})
    await _audit(get_tenant_id(user), user, "item_deleted", item_id)
    return {"deleted": item_id}


@router.post("/items/{item_id}/adjust")
async def adjust_item(item_id: str, body: AdjustIn, user: dict = Depends(get_current_user)):
    await _editor(user)
    tid, scope = get_tenant_id(user), add_tenant_to_query({}, user)
    it = await db.ems_supply_items.find_one({**scope, "id": item_id}, {"_id": 0})
    if not it:
        raise HTTPException(status_code=404, detail="Item not found")
    if body.kind not in KINDS:
        raise HTTPException(status_code=400, detail=f"kind must be one of {list(KINDS)}")
    if it.get("controlled") and body.kind in ("signout", "waste") and not (body.witness or "").strip():
        raise HTTPException(status_code=400, detail="A witness is required to sign out or waste a controlled substance")
    if it.get("controlled") and body.kind in ("signout", "waste"):
        _custody_ok(body.issued_by_name, body.signature)
    if it.get("controlled") and body.kind == "waste":
        if not (body.witness_signature or "").startswith("data:image/") or len(body.witness_signature or "") < 200:
            raise HTTPException(status_code=400, detail="The witness must sign when a controlled substance is wasted")
        if len(body.witness_signature) > 300_000:
            raise HTTPException(status_code=400, detail="Witness signature image is too large")
        if not (body.lot_number or "").strip() or not (body.control_number or "").strip():
            raise HTTPException(status_code=400, detail="Enter the lot # and control # of the wasted controlled substance")
    if body.kind == "adjust":
        if body.set_on_hand is None:
            raise HTTPException(status_code=400, detail="Enter the physical count")
        new_oh = max(0, int(body.set_on_hand))
    else:
        qty = int(body.qty or 0)
        if qty <= 0:
            raise HTTPException(status_code=400, detail="Quantity must be at least 1")
        if body.kind != "restock" and qty > int(it["on_hand"]):
            raise HTTPException(status_code=400, detail=f"Only {it['on_hand']} on hand — use 'Physical count' to correct the count first")
        new_oh = it["on_hand"] + qty if body.kind == "restock" else it["on_hand"] - qty
    upd = {"on_hand": new_oh, "updated_at": now_iso(), "updated_by": who(user)}
    if body.kind == "restock":
        if body.expiration:
            new_exp = _date(body.expiration)
            # board tracks the EARLIEST lot on the shelf; a later-dated lot only replaces the date once the old stock is gone
            upd["expiration"] = new_exp if (not it.get("expiration") or int(it["on_hand"]) <= 0 or new_exp < it["expiration"]) else it["expiration"]
            if upd["expiration"] != new_exp:
                upd["next_expiration"] = new_exp
        if body.lot_number:
            upd["lot_number"] = body.lot_number.strip()
    await db.ems_supply_items.update_one({"id": item_id}, {"$set": upd})
    new = {**it, **upd}
    ctl = it.get("controlled")
    log = await _log(tid, user, new, body.kind, new_oh - it["on_hand"], body.note, body.witness, upd.get("lot_number") or (body.lot_number if ctl else None), body.issued_by_name if ctl else None, body.signature if ctl else None,
                     body.witness_signature if ctl and body.kind == "waste" else None, body.control_number if ctl else None)
    return {"item": decorate(new, await _local_date(tid)), "log": log}


@router.get("/log")
async def supply_log(item_id: Optional[str] = None, controlled_only: bool = False, start: Optional[str] = None, end: Optional[str] = None, limit: int = 200, user: dict = Depends(get_current_user)):
    await _editor(user)
    q = add_tenant_to_query({}, user)
    if item_id:
        q["item_id"] = item_id
    if controlled_only:
        q["controlled"] = True
    if start or end:
        q["date"] = {**({"$gte": start} if start else {}), **({"$lte": end} if end else {})}
    return {"entries": await db.ems_supply_log.find(q, {"_id": 0}).sort("at", -1).to_list(min(max(limit, 1), 2000))}


# ---------- load: starter catalog, CSV import/export ----------

@router.post("/seed-starter")
async def seed_starter(user: dict = Depends(get_current_user)):
    if not is_admin(user):
        raise HTTPException(status_code=403, detail="Only admins can load the starter catalog")
    tid, scope = get_tenant_id(user), add_tenant_to_query({}, user)
    have = {i["name"].lower() for i in await db.ems_supply_items.find(scope, {"_id": 0, "name": 1}).to_list(5000)}
    docs = [_clean_item(ItemIn(name=n, category=c, unit=u, par_level=p), tid, user) for n, c, u, p in STARTER if n.lower() not in have]
    if docs:
        await db.ems_supply_items.insert_many([dict(d) for d in docs])
    return {"added": len(docs), "skipped": len(STARTER) - len(docs)}


CSV_COLS = ("name", "category", "unit", "par_level", "on_hand", "expiration", "lot_number", "control_number", "controlled", "location", "notes")


@router.post("/import")
async def import_csv(body: ImportIn, user: dict = Depends(get_current_user)):
    """Paste/upload CSV with a header row (name, category, unit, par_level, on_hand, expiration, lot_number, controlled, location, notes). Upserts by name."""
    await _editor(user)
    tid, scope = get_tenant_id(user), add_tenant_to_query({}, user)
    text = body.csv.strip().lstrip("\ufeff")
    if not text:
        raise HTTPException(status_code=400, detail="Paste the CSV text first")
    rows = list(csv.DictReader(io.StringIO(text)))
    if not rows or "name" not in {k.strip().lower() for k in rows[0].keys()}:
        raise HTTPException(status_code=400, detail="The first row must be a header that includes 'name'")
    existing = {i["name"].lower(): i for i in await db.ems_supply_items.find(scope, {"_id": 0}).to_list(5000)}
    added, updated, errors = 0, 0, []
    for n, raw in enumerate(rows, start=2):
        r = {(k or "").strip().lower().replace(" ", "_"): (v or "").strip() for k, v in raw.items()}
        name = r.get("name") or r.get("item")
        if not name:
            continue
        try:
            def _int(v): return int(float(v)) if v not in ("", None) else 0
            cat = next((c for c in CATEGORIES if c.lower() == (r.get("category") or "").lower()), None) or next((c for c in CATEGORIES if (r.get("category") or "zzz").lower() in c.lower()), "Other")
            fields = {"category": cat, "unit": r.get("unit") or None, "par_level": max(0, _int(r.get("par_level") or r.get("par"))), "expiration": _date(r.get("expiration") or r.get("exp") or r.get("expires")),
                      "lot_number": r.get("lot_number") or r.get("lot") or None, "control_number": r.get("control_number") or r.get("control") or None, "controlled": (r.get("controlled") or "").lower() in ("1", "true", "yes", "y", "x") or cat == "Controlled Substance",
                      "location": r.get("location") or None, "notes": r.get("notes") or None}
            oh = max(0, _int(r.get("on_hand") or r.get("qty") or r.get("quantity")))
            if name.lower() in existing:
                it = existing[name.lower()]
                upd = {k: v for k, v in fields.items() if v not in (None, "", 0) or k in ("controlled",)}
                if body.replace_counts:
                    upd["on_hand"] = oh
                upd.update({"updated_at": now_iso(), "updated_by": who(user)})
                await db.ems_supply_items.update_one({"id": it["id"]}, {"$set": upd})
                if body.replace_counts and oh != it["on_hand"]:
                    await _log(tid, user, {**it, **upd}, "adjust", oh - it["on_hand"], "CSV import")
                updated += 1
            else:
                doc = {**_clean_item(ItemIn(name=name, on_hand=oh, **{k: v for k, v in fields.items() if k != "expiration"}), tid, user), "expiration": fields["expiration"]}
                await db.ems_supply_items.insert_one(dict(doc))
                existing[name.lower()] = doc
                added += 1
        except HTTPException as e:
            errors.append(f"Row {n} ({name}): {e.detail}")
        except Exception as e:  # bad number etc.
            errors.append(f"Row {n} ({name}): {e}")
    await _audit(tid, user, "import", f"{added} added, {updated} updated")
    return {"added": added, "updated": updated, "errors": errors[:50]}


@router.get("/export")
async def export_csv(user: dict = Depends(get_current_user)):
    await _editor(user)
    scope = add_tenant_to_query({}, user)
    items = await db.ems_supply_items.find(scope, {"_id": 0}).sort([("category", 1), ("name", 1)]).to_list(5000)
    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow(CSV_COLS)
    for i in items:
        w.writerow([i.get("name"), i.get("category"), i.get("unit") or "", i.get("par_level", 0), i.get("on_hand", 0), i.get("expiration") or "", i.get("lot_number") or "", i.get("control_number") or "", "yes" if i.get("controlled") else "", i.get("location") or "", i.get("notes") or ""])
    return Response(buf.getvalue(), media_type="text/csv", headers={"Content-Disposition": 'attachment; filename="ems-supply-board.csv"'})


# ---------- daily alert digest (cron): expired / ≤30 days / below par → equipment roster (in-app + email) ----------

async def run_supply_alerts() -> dict:
    out = {}
    async for t in db.tenants.find({}, {"_id": 0, "id": 1}):
        tid = t["id"]
        today = await _local_date(tid)
        items = [decorate(i, today) for i in await db.ems_supply_items.find({"tenant_id": tid}, {"_id": 0}).to_list(5000)]
        due = []
        for i in items:
            al = i.get("alerted") or {}
            exp_key = i["expiry_level"] if i["expiry_level"] in ("expired", "30") else None
            fresh = (exp_key and al.get(exp_key) != i.get("expiration")) or (i["low"] and al.get("low") != f"{today}:{i['on_hand']}")
            if fresh:
                due.append(i)
        if not due:
            continue
        roster = await equipment_roster(tid)
        recipients = await roster_recipients(tid, None)
        lines = [f"• {i['name']}: " + ", ".join(x for x in [("EXPIRED" if i["expiry_level"] == "expired" else f"expires {i['expiration']} ({i['days_to_expiry']}d)") if i["expiry_level"] in ("expired", "30") else "",
                                                             f"{i['on_hand']} on hand / par {i['par_level']}" if i["low"] else ""] if x) for i in due[:40]]
        title = f"EMS supplies: {sum(1 for i in due if i['expiry_level'] in ('expired', '30'))} expiring/expired · {sum(1 for i in due if i['low'])} below par"
        res = await dispatch_alert(tid, kind="ems_supply", title=title, message="\n".join(lines), recipients=recipients, channels={**roster["channels"], "sms": False},
                                   link="/personnel/ems-supply", link_label="Open EMS Supply Board", metadata={"count": len(due)}) if recipients else {"inapp": 0, "email": 0}
        for i in due:
            al = dict(i.get("alerted") or {})
            if i["expiry_level"] in ("expired", "30"):
                al[i["expiry_level"]] = i.get("expiration")
            if i["low"]:
                al["low"] = f"{today}:{i['on_hand']}"
            await db.ems_supply_items.update_one({"id": i["id"]}, {"$set": {"alerted": al}})
        out[tid] = {"items": len(due), **{k: res.get(k) for k in ("inapp", "email")}}
    return out


# ---------- issuing to stations: issue slips deduct the board, stations keep their own on-hand, crews log use, stations request restock ----------

class Line(BaseModel):
    item_id: str
    qty: int
    control_number: Optional[str] = None  # controlled, when delivered to a rig: fixed on that unit's check-off
    asset_number: Optional[str] = None
    lot_number: Optional[str] = None


class IssueIn(BaseModel):
    station_id: str
    lines: List[Line]
    note: Optional[str] = None
    request_id: Optional[str] = None
    issued_by_name: Optional[str] = None  # required when the slip carries a controlled substance
    signature: Optional[str] = None
    witness: Optional[str] = None
    witness_signature: Optional[str] = None  # controlled slips: the witness signs too
    apparatus_name: Optional[str] = None  # deliver straight to a rig at that station — controlled lines land on its custody check-off


class StationUseIn(BaseModel):
    item_id: str
    qty: int = 1
    note: Optional[str] = None


class StationStockPatch(BaseModel):
    par: Optional[int] = None
    on_hand: Optional[int] = None


class RequestIn(BaseModel):
    station_id: str
    lines: List[Line]
    note: Optional[str] = None


async def _station(scope, station_id: str) -> dict:
    st = await db.stations.find_one({**scope, "id": station_id}, {"_id": 0, "id": 1, "station_number": 1, "name": 1, "apparatus": 1})
    if not st:
        raise HTTPException(status_code=404, detail="Station not found")
    return st


def _station_rows(rows: List[dict]) -> List[dict]:
    for r in rows:
        par, oh = int(r.get("par") or 0), int(r.get("on_hand") or 0)
        r["low"], r["out"], r["short_by"] = par > 0 and oh < par, oh <= 0, max(0, par - oh)
    rows.sort(key=lambda r: (not r["low"], r["item_name"].lower()))
    return rows


async def _par_template(scope) -> List[dict]:
    return await db.ems_supply_items.find({**scope, "station_par": {"$gt": 0}}, {"_id": 0, "id": 1, "name": 1, "unit": 1, "category": 1, "controlled": 1, "station_par": 1}).to_list(2000)


def _apply_template(rows: List[dict], tmpl: List[dict], station_id: str, mode: str) -> List[dict]:
    """Department par template: fills any station par left at 0 and lists template items the station has not stocked yet.
    Controlled items only apply to stations that keep a controlled-substance safe (mode == station)."""
    if mode != "station":  # controlled substances are tracked on the units, not in this station's stock list
        rows = [r for r in rows if not r.get("controlled")]
    have = {r["item_id"]: r for r in rows}
    for t in tmpl:
        if t.get("controlled") and mode != "station":
            continue
        r = have.get(t["id"])
        if r:
            if not int(r.get("par") or 0):
                r["par"], r["par_from_template"] = int(t["station_par"]), True
        else:
            rows.append({"id": f"tmpl-{t['id']}", "station_id": station_id, "item_id": t["id"], "item_name": t["name"], "unit": t.get("unit"), "category": t["category"], "controlled": bool(t.get("controlled")),
                         "on_hand": 0, "par": int(t["station_par"]), "par_from_template": True, "template_only": True})
    return _station_rows(rows)


async def _station_rows_full(tid, scope, station_id: str, rows: List[dict], tmpl: Optional[List[dict]] = None, cfg: Optional[dict] = None) -> List[dict]:
    from routes.truck_check_routes import config_of, narcotic_mode
    cfg = cfg if cfg is not None else await config_of(tid)
    tmpl = tmpl if tmpl is not None else await _par_template(scope)
    return _apply_template(rows, tmpl, station_id, narcotic_mode(cfg, station_id))


async def station_low(tid: Optional[str], station_id: str) -> dict:
    """For the rig page banner: this station's own stock that is below its par."""
    scope = {"tenant_id": tid} if tid else {}
    rows = await _station_rows_full(tid, scope, station_id, await db.ems_station_stock.find({**scope, "station_id": station_id}, {"_id": 0}).to_list(2000))
    return {"count": len(rows), "low": [{"item_name": r["item_name"], "on_hand": r["on_hand"], "par": r.get("par") or 0, "unit": r.get("unit")} for r in rows if r["low"]]}


class ParTemplateIn(BaseModel):
    pars: dict  # {item_id: station par every station inherits (0 clears)}


@router.get("/par-template")
async def get_par_template(user: dict = Depends(get_current_user)):
    """Department-wide station par template: every station inherits these pars unless it sets its own."""
    await _editor(user)
    scope = add_tenant_to_query({}, user)
    items = await db.ems_supply_items.find(scope, {"_id": 0, "id": 1, "name": 1, "unit": 1, "category": 1, "controlled": 1, "station_par": 1}).sort([("category", 1), ("name", 1)]).to_list(5000)
    return {"items": [{**i, "station_par": int(i.get("station_par") or 0)} for i in items], "stations": await db.stations.count_documents(scope), "is_admin": is_admin(user)}


@router.put("/par-template")
async def set_par_template(body: ParTemplateIn, user: dict = Depends(get_current_user)):
    if not is_admin(user):
        raise HTTPException(status_code=403, detail="Only admins set the station par template")
    scope = add_tenant_to_query({}, user)
    n = 0
    for item_id, par in (body.pars or {}).items():
        r = await db.ems_supply_items.update_one({**scope, "id": item_id}, {"$set": {"station_par": max(0, int(par or 0)), "updated_at": now_iso(), "updated_by": who(user)}})
        n += r.matched_count
    return {"updated": n}


@router.get("/stations")
async def stations_overview(user: dict = Depends(get_current_user)):
    scope = add_tenant_to_query({}, user)
    sts = await db.stations.find(scope, {"_id": 0, "id": 1, "station_number": 1, "name": 1, "apparatus": 1}).to_list(500)
    sts.sort(key=lambda s: str(s.get("station_number", "")).zfill(4))
    stock = await db.ems_station_stock.find(scope, {"_id": 0}).to_list(20000)
    open_req = await db.ems_requests.find({**scope, "status": "open"}, {"_id": 0, "station_id": 1}).to_list(2000)
    from routes.narcotic_routes import STATION_UNIT, rig_summary
    from routes.truck_check_routes import config_of, narcotic_mode
    tid = get_tenant_id(user)
    cfg, tmpl, today = await config_of(tid), await _par_template(scope), await _local_date(tid)
    out = []
    for s in sts:
        mode = narcotic_mode(cfg, s["id"])
        rows = _apply_template([r for r in stock if r["station_id"] == s["id"]], tmpl, s["id"], mode)
        narc = await rig_summary(scope, tid, cfg, s["id"], STATION_UNIT, today)
        out.append({"station_id": s["id"], "station_number": s.get("station_number"), "name": s.get("name"), "apparatus": s.get("apparatus") or [], "items": sum(1 for r in rows if int(r.get("on_hand") or 0) > 0), "low": sum(1 for r in rows if r["low"]), "out": sum(1 for r in rows if r["out"]),
                    "open_requests": sum(1 for r in open_req if r["station_id"] == s["id"]), "narcotic_mode": mode, "narcotic": narc})
    return {"stations": out, "can_issue": await can_edit(user), "my_station_id": user.get("station_id")}


@router.get("/stations/{station_id}/stock")
async def station_stock(station_id: str, user: dict = Depends(get_current_user)):
    scope = add_tenant_to_query({}, user)
    st = await _station(scope, station_id)
    from routes.truck_check_routes import config_of, narcotic_mode
    cfg = await config_of(get_tenant_id(user))
    rows = await _station_rows_full(get_tenant_id(user), scope, station_id, await db.ems_station_stock.find({**scope, "station_id": station_id}, {"_id": 0}).to_list(2000), cfg=cfg)
    st["narcotic_mode"] = narcotic_mode(cfg, station_id)
    issues = await db.ems_issues.find({**scope, "station_id": station_id}, {"_id": 0}).sort("at", -1).to_list(25)
    # controlled rows: which rigs at this station carry the drug (from the custody check-off assignments)
    rigs = await db.narcotic_rig_items.find({**scope, "station_id": station_id}, {"_id": 0, "apparatus_name": 1, "items": 1}).to_list(200)
    for r in rows:
        if not r.get("controlled"):
            continue
        r["apparatus"] = [{"apparatus_name": g.get("apparatus_name"), "assigned": int(a.get("expected") or 0), "control_number": a.get("control_number"), "lot": a.get("lot"), "asset_number": a.get("asset_number")}
                          for g in rigs for k, a in (g.get("items") or {}).items() if k == r["item_id"] and a.get("carried")]
    return {"station": st, "rows": rows, "issues": issues, "can_edit": await officer_edit(user), "can_issue": await board_access(user)}


@router.post("/issues")
async def issue_to_station(body: IssueIn, user: dict = Depends(get_current_user)):
    """Issue slip: several items to one station; the board deducts, the station's on-hand grows, every line is logged."""
    await _editor(user)
    tid, scope = get_tenant_id(user), add_tenant_to_query({}, user)
    st = await _station(scope, body.station_id)
    merged: dict = {}
    nums: dict = {}
    for ln in body.lines:
        if int(ln.qty) <= 0:
            raise HTTPException(status_code=400, detail="Every quantity must be at least 1")
        merged[ln.item_id] = merged.get(ln.item_id, 0) + int(ln.qty)
        if (ln.control_number or ln.asset_number or ln.lot_number):
            nums[ln.item_id] = {k: v for k, v in {"control_number": (ln.control_number or "").strip() or None, "asset_number": (ln.asset_number or "").strip() or None, "lot_number": (ln.lot_number or "").strip() or None}.items() if v}
    rig = (body.apparatus_name or "").strip() or None
    if rig and rig not in (st.get("apparatus") or []):
        raise HTTPException(status_code=400, detail=f"{rig} is not an apparatus at Station {st.get('station_number')}")
    if not merged:
        raise HTTPException(status_code=400, detail="Add at least one item to the slip")
    items = {i["id"]: i for i in await db.ems_supply_items.find({**scope, "id": {"$in": list(merged)}}, {"_id": 0}).to_list(500)}
    short = [f"{items[k]['name']} ({items[k]['on_hand']} on hand, {q} requested)" for k, q in merged.items() if k in items and int(items[k]["on_hand"]) < q]
    missing = [k for k in merged if k not in items]
    if missing:
        raise HTTPException(status_code=404, detail="An item on the slip is no longer on the board")
    if short:
        raise HTTPException(status_code=400, detail="Not enough on the board: " + "; ".join(short))
    has_controlled = any(items[k].get("controlled") for k in merged)
    _today = await _local_date(tid)
    for k in merged:
        _not_expired(items[k], _today)
    if has_controlled:
        from routes.truck_check_routes import config_of, narcotic_group_on, narcotic_mode
        _cfg = await config_of(tid)
        if not rig and narcotic_mode(_cfg, st["id"]) != "station":
            raise HTTPException(status_code=400, detail=f"Station {st.get('station_number')} tracks controlled substances on its apparatus — pick the apparatus this slip goes to")
        if rig and narcotic_mode(_cfg, st["id"]) == "apparatus" and not narcotic_group_on(_cfg, rig):
            raise HTTPException(status_code=400, detail=f"{rig} is in an apparatus group that does not carry controlled substances (Apparatus Checks settings)")
    if has_controlled:
        _custody_ok(body.issued_by_name, body.signature)
        if not (body.witness or "").strip():
            raise HTTPException(status_code=400, detail="A witness is required when a controlled substance leaves the board")
        if not (body.witness_signature or "").startswith("data:image/") or len(body.witness_signature or "") < 200:
            raise HTTPException(status_code=400, detail="The witness must sign when a controlled substance leaves the board")
        if len(body.witness_signature) > 300_000:
            raise HTTPException(status_code=400, detail="Witness signature image is too large")
    date = await _local_date(tid)
    slip = {"id": str(uuid.uuid4()), "tenant_id": tid, "station_id": st["id"], "station_number": st.get("station_number"), "lines": [], "note": (body.note or "").strip() or None, "request_id": body.request_id,
            "controlled": has_controlled, "issued_by": (body.issued_by_name or "").strip() or None, "signature": body.signature if has_controlled else None, "witness": (body.witness or "").strip() or None,
            "witness_signature": body.witness_signature if has_controlled else None, "apparatus_name": rig,
            "by": who(user), "by_id": user.get("id"), "date": date, "time": await _local_hhmm(tid), "shift": get_shift_for_date(date, tid), "at": now_iso()}
    for item_id, qty in merged.items():
        it = items[item_id]
        new_oh = int(it["on_hand"]) - qty
        await db.ems_supply_items.update_one({"id": item_id}, {"$set": {"on_hand": new_oh, "updated_at": now_iso(), "updated_by": who(user)}})
        log = await _log(tid, user, {**it, "on_hand": new_oh}, "issue", -qty, f"Issued to Station {st.get('station_number')}" + (f" — {slip['note']}" if slip["note"] else ""),
                         body.witness if it.get("controlled") else None, None, slip["issued_by"] if it.get("controlled") else None, slip["signature"] if it.get("controlled") else None,
                         slip["witness_signature"] if it.get("controlled") else None)
        await db.ems_supply_log.update_one({"id": log["id"]}, {"$set": {"station_id": st["id"], "station_number": st.get("station_number"), "issue_id": slip["id"], "apparatus_name": rig}})
        row = await db.ems_station_stock.find_one({**scope, "station_id": st["id"], "item_id": item_id}, {"_id": 0})
        if row:
            await db.ems_station_stock.update_one({"id": row["id"]}, {"$set": {"on_hand": int(row["on_hand"]) + qty, "item_name": it["name"], "unit": it.get("unit"), "category": it["category"], "controlled": bool(it.get("controlled")), "updated_at": now_iso()}})
        else:
            await db.ems_station_stock.insert_one({"id": str(uuid.uuid4()), "tenant_id": tid, "station_id": st["id"], "station_number": st.get("station_number"), "item_id": item_id, "item_name": it["name"], "unit": it.get("unit"),
                                                   "category": it["category"], "controlled": bool(it.get("controlled")), "on_hand": qty, "par": 0, "updated_at": now_iso()})
        slip["lines"].append({"item_id": item_id, "item_name": it["name"], "unit": it.get("unit"), "qty": qty, "board_after": new_oh, "controlled": bool(it.get("controlled")), **nums.get(item_id, {})})
        if rig and it.get("controlled"):
            # land the drug on that unit's custody check-off: assigned count grows, control # / asset # / lot fixed from the slip (or the item)
            rq = {**scope, "station_id": st["id"], "apparatus_name": rig}
            cur = (await db.narcotic_rig_items.find_one(rq, {"_id": 0, "items": 1}) or {}).get("items", {}).get(item_id, {})
            fixed = {"carried": True, "expected": int(cur.get("expected") or 0) + qty,
                     "control_number": nums.get(item_id, {}).get("control_number") or it.get("control_number") or cur.get("control_number"),
                     "asset_number": nums.get(item_id, {}).get("asset_number") or cur.get("asset_number"), "lot": nums.get(item_id, {}).get("lot_number") or it.get("lot_number") or cur.get("lot")}
            await db.narcotic_rig_items.update_one(rq, {"$set": {f"items.{item_id}": fixed, "updated_by": who(user), "updated_at": now_iso()}, "$setOnInsert": {"id": str(uuid.uuid4()), "tenant_id": tid, "station_id": st["id"], "apparatus_name": rig}}, upsert=True)
            slip["lines"][-1]["unit_assigned"] = fixed["expected"]
    await db.ems_issues.insert_one(dict(slip))
    await _audit(tid, user, "issue", f"{sum(ln['qty'] for ln in slip['lines'])} × to Station {st.get('station_number')}" + (f" — {rig}" if rig else ""))
    if body.request_id:
        await db.ems_requests.update_one({**scope, "id": body.request_id}, {"$set": {"status": "filled", "filled_by": who(user), "filled_at": now_iso(), "issue_id": slip["id"]}})
    return slip


@router.get("/issues")
async def list_issues(station_id: Optional[str] = None, limit: int = 100, user: dict = Depends(get_current_user)):
    await _editor(user)
    q = add_tenant_to_query({}, user)
    if station_id:
        q["station_id"] = station_id
    return {"issues": await db.ems_issues.find(q, {"_id": 0}).sort("at", -1).to_list(min(max(limit, 1), 1000))}


@router.get("/witnesses")
async def witnesses(date: Optional[str] = None, user: dict = Depends(get_current_user)):
    """Names for the witness picker: personnel riding apparatus on this date first, then everyone else active."""
    tid, scope = get_tenant_id(user), add_tenant_to_query({}, user)
    date = date or await _local_date(tid)
    on = {}
    for a in await db.apparatus_assignments.find({**scope, "date": date}, {"_id": 0, "personnel_ids": 1, "apparatus_name": 1}).to_list(2000):
        for pid in a.get("personnel_ids") or []:
            on.setdefault(pid, a.get("apparatus_name"))
    users = await db.users.find({**scope, "is_active": True}, {"_id": 0, "id": 1, "name": 1, "rank": 1}).sort("name", 1).to_list(3000)
    out = [{"id": u["id"], "name": u.get("name") or "", "rank": u.get("rank"), "apparatus": on.get(u["id"]), "on_duty": u["id"] in on} for u in users if u.get("name")]
    out.sort(key=lambda u: (not u["on_duty"], u["name"].lower()))
    return {"date": date, "people": out}


class SafeMoveIn(BaseModel):
    item_id: str
    qty: int
    apparatus_name: str
    control_number: Optional[str] = None
    asset_number: Optional[str] = None
    lot_number: Optional[str] = None
    issued_by_name: Optional[str] = None
    signature: Optional[str] = None
    witness: Optional[str] = None
    witness_signature: Optional[str] = None
    note: Optional[str] = None


@router.post("/stations/{station_id}/safe-to-apparatus")
async def safe_to_apparatus(station_id: str, body: SafeMoveIn, user: dict = Depends(get_current_user)):
    """One tap: move a controlled drug from the station safe onto a rig — control # / lot ride along onto that unit's check-off."""
    await _officer(user)
    tid, scope = get_tenant_id(user), add_tenant_to_query({}, user)
    from routes.narcotic_routes import STATION_UNIT, _rig_cfg
    from routes.truck_check_routes import config_of, narcotic_mode
    st = await _station(scope, station_id)
    if narcotic_mode(await config_of(tid), station_id) != "station":
        raise HTTPException(status_code=400, detail="This station does not keep a controlled-substance safe")
    rig = (body.apparatus_name or "").strip()
    if rig not in (st.get("apparatus") or []):
        raise HTTPException(status_code=400, detail=f"{rig} is not an apparatus at Station {st.get('station_number')}")
    if int(body.qty) <= 0:
        raise HTTPException(status_code=400, detail="Quantity must be at least 1")
    it = await db.ems_supply_items.find_one({**scope, "id": body.item_id}, {"_id": 0})
    if not it or not it.get("controlled"):
        raise HTTPException(status_code=404, detail="Controlled substance not found")
    _not_expired(it, await _local_date(tid), "move")
    safe = (await _rig_cfg(scope, station_id, STATION_UNIT))["items"].get(body.item_id, {})
    if int(safe.get("expected") or 0) < int(body.qty):
        raise HTTPException(status_code=400, detail=f"Only {int(safe.get('expected') or 0)} {it['name']} in the Station {st.get('station_number')} safe")
    _custody_ok(body.issued_by_name, body.signature)
    if not (body.witness or "").strip():
        raise HTTPException(status_code=400, detail="A witness is required to move a controlled substance")
    if not (body.witness_signature or "").startswith("data:image/") or len(body.witness_signature or "") < 200:
        raise HTTPException(status_code=400, detail="The witness must sign")
    rq = {**scope, "station_id": station_id, "apparatus_name": rig}
    cur = (await db.narcotic_rig_items.find_one(rq, {"_id": 0, "items": 1}) or {}).get("items", {}).get(body.item_id, {})
    fixed = {"carried": True, "expected": int(cur.get("expected") or 0) + int(body.qty),
             "control_number": (body.control_number or "").strip() or safe.get("control_number") or cur.get("control_number"),
             "asset_number": (body.asset_number or "").strip() or cur.get("asset_number"), "lot": (body.lot_number or "").strip() or safe.get("lot") or cur.get("lot")}
    await db.narcotic_rig_items.update_one(rq, {"$set": {f"items.{body.item_id}": fixed, "updated_by": who(user), "updated_at": now_iso()}, "$setOnInsert": {"id": str(uuid.uuid4()), "tenant_id": tid, "station_id": station_id, "apparatus_name": rig}}, upsert=True)
    date = await _local_date(tid)
    slip = {"id": str(uuid.uuid4()), "tenant_id": tid, "kind": "safe_to_rig", "station_id": station_id, "station_number": st.get("station_number"), "apparatus_name": rig, "controlled": True,
            "lines": [{"item_id": it["id"], "item_name": it["name"], "unit": it.get("unit"), "qty": int(body.qty), "controlled": True, "control_number": fixed["control_number"], "asset_number": fixed["asset_number"], "lot_number": fixed["lot"], "unit_assigned": fixed["expected"]}],
            "note": (body.note or "").strip() or None, "issued_by": body.issued_by_name.strip(), "signature": body.signature, "witness": body.witness.strip(), "witness_signature": body.witness_signature,
            "by": who(user), "by_id": user.get("id"), "date": date, "time": await _local_hhmm(tid), "shift": get_shift_for_date(date, tid), "at": now_iso()}
    await db.ems_issues.insert_one(dict(slip))
    log = await _log(tid, user, it, "safe_to_rig", 0, f"Moved {body.qty} from Station {st.get('station_number')} safe to {rig}" + (f" — {slip['note']}" if slip["note"] else ""),
                     body.witness, fixed["lot"], slip["issued_by"], body.signature, body.witness_signature, fixed["control_number"])
    await db.ems_supply_log.update_one({"id": log["id"]}, {"$set": {"station_id": station_id, "station_number": st.get("station_number"), "issue_id": slip["id"], "apparatus_name": rig}})
    return slip


@router.post("/stations/{station_id}/use")
async def station_use(station_id: str, body: StationUseIn, user: dict = Depends(get_current_user)):
    """Any member: mark items used from the station's stock (no board change)."""
    tid, scope = get_tenant_id(user), add_tenant_to_query({}, user)
    st = await _station(scope, station_id)
    row = await db.ems_station_stock.find_one({**scope, "station_id": station_id, "item_id": body.item_id}, {"_id": 0})
    if not row:
        raise HTTPException(status_code=404, detail="That item has not been issued to this station")
    if row.get("controlled"):
        raise HTTPException(status_code=400, detail="Controlled substances are logged as used by the person holding custody, on the unit's check-off, with the EMS incident number")
    qty = int(body.qty or 0)
    if qty <= 0 or qty > int(row["on_hand"]):
        raise HTTPException(status_code=400, detail=f"Quantity must be 1–{row['on_hand']}")
    new_oh = int(row["on_hand"]) - qty
    await db.ems_station_stock.update_one({"id": row["id"]}, {"$set": {"on_hand": new_oh, "updated_at": now_iso()}})
    date = await _local_date(tid)
    await db.ems_supply_log.insert_one({"id": str(uuid.uuid4()), "tenant_id": tid, "item_id": row["item_id"], "item_name": row["item_name"], "controlled": bool(row.get("controlled")), "kind": "station_use", "change": -qty,
                                        "on_hand_after": new_oh, "station_id": station_id, "station_number": st.get("station_number"), "note": (body.note or "").strip() or None, "by": who(user), "by_id": user.get("id"),
                                        "date": date, "time": await _local_hhmm(tid), "shift": get_shift_for_date(date, tid), "at": now_iso()})
    return {**row, "on_hand": new_oh}


@router.put("/stations/{station_id}/stock/{item_id}")
async def station_stock_patch(station_id: str, item_id: str, body: StationStockPatch, user: dict = Depends(get_current_user)):
    """Officers/admins: set a station par or correct its count."""
    await _officer(user)
    tid, scope = get_tenant_id(user), add_tenant_to_query({}, user)
    st = await _station(scope, station_id)
    row = await db.ems_station_stock.find_one({**scope, "station_id": station_id, "item_id": item_id}, {"_id": 0})
    if not row:
        it = await db.ems_supply_items.find_one({**scope, "id": item_id}, {"_id": 0})
        if not it:
            raise HTTPException(status_code=404, detail="Item not found")
        row = {"id": str(uuid.uuid4()), "tenant_id": tid, "station_id": station_id, "station_number": st.get("station_number"), "item_id": item_id, "item_name": it["name"], "unit": it.get("unit"), "category": it["category"],
               "controlled": bool(it.get("controlled")), "on_hand": 0, "par": 0, "updated_at": now_iso()}
        await db.ems_station_stock.insert_one(dict(row))
    upd = {"updated_at": now_iso()}
    if body.par is not None:
        upd["par"] = max(0, int(body.par))
    if body.on_hand is not None and int(body.on_hand) != int(row["on_hand"]):
        upd["on_hand"] = max(0, int(body.on_hand))
        date = await _local_date(tid)
        await db.ems_supply_log.insert_one({"id": str(uuid.uuid4()), "tenant_id": tid, "item_id": item_id, "item_name": row["item_name"], "controlled": bool(row.get("controlled")), "kind": "station_adjust", "change": upd["on_hand"] - int(row["on_hand"]),
                                            "on_hand_after": upd["on_hand"], "station_id": station_id, "station_number": st.get("station_number"), "note": "Station count corrected", "by": who(user), "by_id": user.get("id"),
                                            "date": date, "time": await _local_hhmm(tid), "shift": get_shift_for_date(date, tid), "at": now_iso()})
    await db.ems_station_stock.update_one({"id": row["id"]}, {"$set": upd})
    return _station_rows([{**row, **upd}])[0]


@router.post("/requests")
async def create_request(body: RequestIn, user: dict = Depends(get_current_user)):
    """Any member: ask the board for supplies for a station."""
    tid, scope = get_tenant_id(user), add_tenant_to_query({}, user)
    st = await _station(scope, body.station_id)
    lines = [ln for ln in body.lines if int(ln.qty) > 0]
    if not lines:
        raise HTTPException(status_code=400, detail="Add at least one item")
    items = {i["id"]: i for i in await db.ems_supply_items.find({**scope, "id": {"$in": [ln.item_id for ln in lines]}}, {"_id": 0, "id": 1, "name": 1, "unit": 1}).to_list(500)}
    date = await _local_date(tid)
    doc = {"id": str(uuid.uuid4()), "tenant_id": tid, "station_id": st["id"], "station_number": st.get("station_number"), "status": "open", "note": (body.note or "").strip() or None,
           "lines": [{"item_id": ln.item_id, "item_name": items[ln.item_id]["name"], "unit": items[ln.item_id].get("unit"), "qty": int(ln.qty)} for ln in lines if ln.item_id in items],
           "by": who(user), "by_id": user.get("id"), "date": date, "time": await _local_hhmm(tid), "shift": get_shift_for_date(date, tid), "at": now_iso()}
    if not doc["lines"]:
        raise HTTPException(status_code=404, detail="Those items are not on the board")
    await db.ems_requests.insert_one(dict(doc))
    return doc


@router.get("/requests")
async def list_requests(status: str = "open", station_id: Optional[str] = None, limit: int = 200, user: dict = Depends(get_current_user)):
    await _editor(user)
    q = add_tenant_to_query({}, user)
    if status != "all":
        q["status"] = status
    if station_id:
        q["station_id"] = station_id
    return {"requests": await db.ems_requests.find(q, {"_id": 0}).sort("at", -1).to_list(min(max(limit, 1), 1000)), "can_fill": await can_edit(user)}


@router.put("/requests/{request_id}/decline")
async def decline_request(request_id: str, user: dict = Depends(get_current_user)):
    await _editor(user)
    scope = add_tenant_to_query({}, user)
    r = await db.ems_requests.update_one({**scope, "id": request_id, "status": "open"}, {"$set": {"status": "declined", "filled_by": who(user), "filled_at": now_iso()}})
    if not r.matched_count:
        raise HTTPException(status_code=404, detail="Open request not found")
    return {"declined": request_id}

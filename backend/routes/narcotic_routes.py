"""Controlled-substance (narcotic) custody check-off on apparatus: counts per item, printed name + e-signature, change-of-custody or shift, printable log."""
import io
import base64
import uuid
from datetime import datetime, timedelta, timezone
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import StreamingResponse
from pydantic import BaseModel
from reportlab.lib import colors
from reportlab.lib.pagesizes import letter
from reportlab.lib.units import inch
from reportlab.platypus import Image as RLImage, PageBreak, SimpleDocTemplate, Spacer, Table, TableStyle

from auth import get_current_user, get_shift_for_date
from database import db
from routes.station_log_routes import who, now_iso, _local_hhmm, _p
from routes.truck_check_routes import GREEN, GREY, GRID, RED, _admin, _hydro_date, _local_date, _nice, config_of, is_admin, narcotic_group, narcotic_mode, rig_q, rig_type
from services.alerts import dispatch_alert, roster_recipients
from shift_schedule import get_tour_info
from tenant_utils import add_tenant_to_query, get_tenant_id

router = APIRouter(prefix="/truck-checks/narcotics", tags=["Narcotic custody"])

SIG_MIN, SIG_MAX = 200, 300_000
STATION_UNIT = "EMS Station Supply"  # pseudo-apparatus: the station's own controlled-substance safe


def _sig_ok(sig: Optional[str], label: str) -> None:
    if not (sig or "").startswith("data:image/") or len(sig or "") < SIG_MIN:
        raise HTTPException(status_code=400, detail=f"{label} must sign")
    if len(sig) > SIG_MAX:
        raise HTTPException(status_code=400, detail=f"{label} signature image is too large")


def _window_start(cfg: dict, date: str, tid) -> str:
    """First date a custody check counts toward `date`: the tour's first day, or the date itself when every shift must sign."""
    if cfg.get("narcotic_cadence", "tour") == "shift":
        return date
    info = get_tour_info(date, tid)
    return (datetime.strptime(date, "%Y-%m-%d") - timedelta(days=info["day"] - 1)).strftime("%Y-%m-%d")


async def _controlled_items(scope: dict) -> List[dict]:
    return await db.ems_supply_items.find({**scope, "controlled": True}, {"_id": 0, "id": 1, "name": 1, "unit": 1, "category": 1, "lot_number": 1, "control_number": 1, "expiration": 1, "on_hand": 1}).sort("name", 1).to_list(500)


async def _rig_cfg(scope: dict, station_id: str, apparatus_name: str) -> dict:
    """What this unit should have on board. For the station safe it is the station's controlled stock (count = on hand, numbers from the catalog)."""
    if apparatus_name == STATION_UNIT:
        rows = await db.ems_station_stock.find({**scope, "station_id": station_id, "controlled": True}, {"_id": 0, "item_id": 1, "on_hand": 1}).to_list(500)
        cat = {i["id"]: i for i in await db.ems_supply_items.find({**scope, "id": {"$in": [r["item_id"] for r in rows]}}, {"_id": 0, "id": 1, "control_number": 1, "lot_number": 1}).to_list(500)}
        on_rigs: dict = {}  # station stock includes what rides on the rigs; the safe holds the rest
        for g in await db.narcotic_rig_items.find({**scope, "station_id": station_id}, {"_id": 0, "items": 1}).to_list(200):
            for k, v in (g.get("items") or {}).items():
                if v.get("carried"):
                    on_rigs[k] = on_rigs.get(k, 0) + int(v.get("expected") or 0)
        items = {}
        for r in rows:
            safe = max(0, int(r.get("on_hand") or 0) - on_rigs.get(r["item_id"], 0))
            items[r["item_id"]] = {"carried": safe > 0, "expected": safe, "on_rigs": on_rigs.get(r["item_id"], 0), "control_number": cat.get(r["item_id"], {}).get("control_number"), "lot": cat.get(r["item_id"], {}).get("lot_number"), "asset_number": None}
        return {"station": True, "default_carried": False, "items": items}
    return await db.narcotic_rig_items.find_one(rig_q(scope, station_id, apparatus_name), {"_id": 0}) or {"items": {}}


def _carries(rc: dict) -> bool:
    return any(v.get("carried") for v in (rc.get("items") or {}).values())


async def rig_summary(scope: dict, tid, cfg: dict, station_id: str, apparatus_name: str, date: str) -> dict:
    """Small block for GET /rig and the overview: enabled, due, last check."""
    mode = narcotic_mode(cfg, station_id)
    if apparatus_name == STATION_UNIT:
        on = mode == "station"
    elif mode == "station":
        on = _carries(await _rig_cfg(scope, station_id, apparatus_name))  # only rigs that were issued drugs
    else:
        on = mode == "apparatus" and (cfg.get("narcotic_rig_groups") or {}).get(narcotic_group(apparatus_name), True)
    if not on:
        return {"enabled": False, "mode": mode, "group": narcotic_group(apparatus_name)}
    start = _window_start(cfg, date, tid)
    last = await db.narcotic_checks.find_one(rig_q(scope, station_id, apparatus_name), {"_id": 0, "signatures": 0, "items": 0}, sort=[("completed_at", -1)])
    covered = await db.narcotic_checks.find_one({**rig_q(scope, station_id, apparatus_name), "date": {"$gte": start, "$lte": date}}, {"_id": 0, "id": 1, "by": 1, "oncoming_name": 1, "completed_at": 1, "discrepancy": 1}, sort=[("completed_at", -1)])
    return {"enabled": True, "mode": mode, "cadence": cfg.get("narcotic_cadence", "tour"), "due": covered is None, "covered_by": covered, "last": last, "custody_holder": (last or {}).get("oncoming_name"), "handoff_both": cfg.get("narcotic_handoff", "both") == "both"}


@router.get("/rig")
async def narcotic_rig(station_id: str, apparatus_name: str, date: Optional[str] = None, user: dict = Depends(get_current_user)):
    tid, scope = get_tenant_id(user), add_tenant_to_query({}, user)
    cfg = await config_of(tid)
    date = _hydro_date(date) or await _local_date(tid)
    items = await _controlled_items(scope)
    rc = await _rig_cfg(scope, station_id, apparatus_name)
    last = await db.narcotic_checks.find_one(rig_q(scope, station_id, apparatus_name), {"_id": 0}, sort=[("completed_at", -1)])
    last_counts = {i["item_id"]: i for i in (last or {}).get("items", [])}
    out = []
    for it in items:
        c = rc["items"].get(it["id"], {})
        out.append({**it, "expired": bool(it.get("expiration") and it["expiration"] < date), "carried": c.get("carried", rc.get("default_carried", True)), "expected": c.get("expected"), "unit_control_number": c.get("control_number"), "unit_asset_number": c.get("asset_number"), "unit_lot": c.get("lot"), "on_rigs": c.get("on_rigs"),
                    "last_count": last_counts.get(it["id"], {}).get("count"), "last_lot": last_counts.get(it["id"], {}).get("lot"), "last_control": last_counts.get(it["id"], {}).get("control_number")})
    recent = await db.narcotic_checks.find(rig_q(scope, station_id, apparatus_name), {"_id": 0, "signatures": 0}).sort("completed_at", -1).to_list(10)
    return {**(await rig_summary(scope, tid, cfg, station_id, apparatus_name, date)), "date": date, "items": out, "recent": recent, "is_admin": is_admin(user), "type": "station" if rc.get("station") else rig_type(apparatus_name), "station": bool(rc.get("station")),
            "has_catalog": len(items) > 0, "numbers": cfg.get("narcotic_numbers") or ["control", "lot"]}


class RigItemsIn(BaseModel):
    station_id: str
    apparatus_name: str
    items: dict  # {item_id: {carried: bool, expected: int|null, control_number?, asset_number?, lot?}} — the assignment fixed on this unit


@router.put("/rig-items")
async def set_rig_items(body: RigItemsIn, user: dict = Depends(get_current_user)):
    """Admin: which controlled items this rig carries and the count that should be on board."""
    _admin(user)
    if body.apparatus_name == STATION_UNIT:
        raise HTTPException(status_code=400, detail="The station safe follows the station's stock — issue or count it on the EMS Supply Board")
    tid, scope = get_tenant_id(user), add_tenant_to_query({}, user)
    clean = {}
    for k, v in (body.items or {}).items():
        exp = v.get("expected")
        clean[k] = {"carried": bool(v.get("carried", True)), "expected": None if exp in (None, "") else max(0, int(exp)),
                    "control_number": (v.get("control_number") or "").strip() or None, "asset_number": (v.get("asset_number") or "").strip() or None, "lot": (v.get("lot") or "").strip() or None}
    await db.narcotic_rig_items.update_one(rig_q(scope, body.station_id, body.apparatus_name), {"$set": {"items": clean, "updated_by": who(user), "updated_at": now_iso()}, "$setOnInsert": {"id": str(uuid.uuid4()), "tenant_id": tid, "station_id": body.station_id, "apparatus_name": body.apparatus_name}}, upsert=True)
    return {"items": clean}


class CountIn(BaseModel):
    item_id: str
    count: int
    lot: Optional[str] = None            # lot #
    control_number: Optional[str] = None  # agency control #
    accounted: Optional[bool] = None      # swipe: green = accounted for, red = not accounted for
    note: Optional[str] = None


class CheckIn(BaseModel):
    station_id: str
    apparatus_name: str
    date: Optional[str] = None
    reason: str = "shift"  # shift | custody
    items: List[CountIn]
    seal_number: Optional[str] = None
    note: Optional[str] = None
    oncoming_name: str
    oncoming_signature: str
    offgoing_name: Optional[str] = None
    offgoing_signature: Optional[str] = None


@router.post("/checks")
async def log_check(body: CheckIn, user: dict = Depends(get_current_user)):
    """Count every carried controlled item, print your name and sign; on a change of custody the off-going person signs too."""
    tid, scope = get_tenant_id(user), add_tenant_to_query({}, user)
    cfg = await config_of(tid)
    if not cfg.get("narcotic_enabled"):
        raise HTTPException(status_code=400, detail="Controlled substance check-off is turned off in settings")
    date = _hydro_date(body.date) or await _local_date(tid)
    if not (await rig_summary(scope, tid, cfg, body.station_id, body.apparatus_name, date)).get("enabled"):
        raise HTTPException(status_code=400, detail="Controlled substances are not kept on this unit under the department's settings")
    if body.reason not in ("shift", "custody"):
        raise HTTPException(status_code=400, detail="reason must be shift or custody")
    if not (body.oncoming_name or "").strip():
        raise HTTPException(status_code=400, detail="Enter the name of the person taking custody")
    _sig_ok(body.oncoming_signature, "The person taking custody")
    prev = await db.narcotic_checks.find_one(rig_q(scope, body.station_id, body.apparatus_name), {"_id": 0, "oncoming_name": 1}, sort=[("completed_at", -1)])
    both = body.reason == "custody" or (cfg.get("narcotic_handoff", "both") == "both" and prev is not None)
    if both:
        if not (body.offgoing_name or "").strip():
            raise HTTPException(status_code=400, detail=f"Enter the name of the person handing off custody{' (' + prev['oncoming_name'] + ' holds it)' if prev else ''}")
        _sig_ok(body.offgoing_signature, "The person handing off custody")
    items = {i["id"]: i for i in await _controlled_items(scope)}
    rc = await _rig_cfg(scope, body.station_id, body.apparatus_name)
    carried = [iid for iid in items if rc["items"].get(iid, {}).get("carried", rc.get("default_carried", True))]
    counted = {c.item_id: c for c in body.items}
    missing = [items[i]["name"] for i in carried if i not in counted]
    if missing:
        raise HTTPException(status_code=400, detail="Count every item: " + ", ".join(missing))
    rows, discrepancy = [], False
    for iid, c in counted.items():
        if iid not in items:
            raise HTTPException(status_code=404, detail="An item is no longer in the controlled catalog")
        if c.count < 0:
            raise HTTPException(status_code=400, detail="Counts cannot be negative")
        unit = rc["items"].get(iid, {})
        exp = unit.get("expected")
        mismatch = exp is not None and int(exp) != int(c.count)
        if c.accounted is False and not (c.note or "").strip():
            raise HTTPException(status_code=400, detail=f"{items[iid]['name']}: marked not accounted for — add a note explaining it")
        if c.accounted is not False and mismatch:
            raise HTTPException(status_code=400, detail=f"{items[iid]['name']}: count {c.count} must match the {exp} assigned to this unit — or swipe it red and add a note")
        off = mismatch or c.accounted is False
        discrepancy = discrepancy or off
        nums = cfg.get("narcotic_numbers") or ["control", "lot"]
        # numbers are fixed on the unit by the admin at issue — the crew never types them
        rows.append({"item_id": iid, "name": items[iid]["name"], "unit": items[iid].get("unit"), "count": int(c.count), "expected": exp, "accounted": c.accounted if c.accounted is not None else not off,
                     "lot": unit.get("lot") if "lot" in nums else None, "control_number": unit.get("control_number") if "control" in nums else None, "asset_number": unit.get("asset_number"),
                     "note": (c.note or "").strip() or None, "discrepancy": off})
    st = await db.stations.find_one({**scope, "id": body.station_id}, {"_id": 0, "station_number": 1})
    doc = {"id": str(uuid.uuid4()), "tenant_id": tid, "station_id": body.station_id, "station_number": (st or {}).get("station_number"), "apparatus_name": body.apparatus_name, "date": date,
           "shift": get_shift_for_date(date, tid), "time": await _local_hhmm(tid), "reason": body.reason, "items": rows, "seal_number": (body.seal_number or "").strip() or None, "note": (body.note or "").strip() or None,
           "oncoming_name": body.oncoming_name.strip(), "offgoing_name": (body.offgoing_name or "").strip() or None, "discrepancy": discrepancy,
           "signatures": {"oncoming": body.oncoming_signature, "offgoing": body.offgoing_signature if both else None}, "handoff_both": both,
           "by": who(user), "by_id": user.get("id"), "completed_at": datetime.now(timezone.utc).isoformat()}
    await db.narcotic_checks.insert_one(dict(doc))
    if discrepancy:
        bad = ", ".join(f"{r['name']} {r['count']}/{r['expected']}" for r in rows if r["discrepancy"])
        label = f"Station {doc['station_number']} supply" if body.apparatus_name == STATION_UNIT else body.apparatus_name
        from routes.cs_compliance_routes import open_discrepancy
        for r in rows:
            if r["discrepancy"]:
                await open_discrepancy(tid, user, source="custody_check", source_id=doc["id"], location=label, station_id=body.station_id, apparatus_name=body.apparatus_name, item_id=r["item_id"], item_name=r["name"],
                                       expected=r.get("expected"), counted=r["count"], control_number=r.get("control_number"), lot=r.get("lot"), note=r.get("note"), found_by=doc["oncoming_name"], date=date)
        await dispatch_alert(tid, kind="narcotic_discrepancy", title=f"Controlled substance count off — {label}", message=f"{doc['oncoming_name']} counted {bad} on {label} ({date} {doc['shift']}). {doc['note'] or ''}".strip(),
                             recipients=await roster_recipients(tid, body.station_id, exclude_user_id=None), channels={"inapp": True, "email": True, "sms": False}, link="/personnel/truck-checks/narcotics", link_label="Open custody log")
    doc.pop("signatures")
    return doc


class UseIn(BaseModel):
    station_id: str
    apparatus_name: str
    item_id: str
    qty: int
    incident_number: str  # EMS incident number the drug was given on
    note: Optional[str] = None
    waste_amount: Optional[str] = None  # partial dose wasted at patient side, e.g. "50 mcg" — needs a witness + signature
    waste_witness: Optional[str] = None
    waste_witness_signature: Optional[str] = None


def _same_person(a: Optional[str], b: Optional[str]) -> bool:
    return " ".join((a or "").lower().split()) == " ".join((b or "").lower().split()) and bool((a or "").strip())


@router.post("/use")
async def use_controlled(body: UseIn, user: dict = Depends(get_current_user)):
    """Only the person holding custody (took it on the latest count & sign) can log a controlled substance as used — with the EMS incident #."""
    tid, scope = get_tenant_id(user), add_tenant_to_query({}, user)
    cfg = await config_of(tid)
    date = await _local_date(tid)
    if not (await rig_summary(scope, tid, cfg, body.station_id, body.apparatus_name, date)).get("enabled"):
        raise HTTPException(status_code=400, detail="Controlled substances are not kept on this unit under the department's settings")
    if not (body.incident_number or "").strip():
        raise HTTPException(status_code=400, detail="Enter the EMS incident number")
    if int(body.qty) <= 0:
        raise HTTPException(status_code=400, detail="Quantity must be at least 1")
    waste = (body.waste_amount or "").strip()
    if waste:
        if not (body.waste_witness or "").strip():
            raise HTTPException(status_code=400, detail="A witness must be named for the wasted dose")
        if not (body.waste_witness_signature or "").startswith("data:image/") or not (SIG_MIN <= len(body.waste_witness_signature) <= SIG_MAX):
            raise HTTPException(status_code=400, detail="The witness must sign for the wasted dose")
    last = await db.narcotic_checks.find_one(rig_q(scope, body.station_id, body.apparatus_name), {"_id": 0, "oncoming_name": 1, "by_id": 1, "completed_at": 1, "date": 1}, sort=[("completed_at", -1)])
    if not last:
        raise HTTPException(status_code=400, detail="No one has taken custody of this unit's controlled substances yet — count & sign first")
    if not (_same_person(last.get("oncoming_name"), user.get("name")) or last.get("by_id") == user.get("id")):
        raise HTTPException(status_code=403, detail=f"Only {last['oncoming_name']}, who holds custody of this unit's controlled substances, can log them as used")
    items = {i["id"]: i for i in await _controlled_items(scope)}
    if body.item_id not in items:
        raise HTTPException(status_code=404, detail="Controlled substance not found")
    from routes.ems_supply_routes import _not_expired
    _not_expired(items[body.item_id], date, "administer")
    rc = await _rig_cfg(scope, body.station_id, body.apparatus_name)
    cur = rc["items"].get(body.item_id, {})
    have = int(cur.get("expected") or 0)
    if not cur.get("carried", rc.get("default_carried", True)) or have < int(body.qty):
        raise HTTPException(status_code=400, detail=f"Only {have} {items[body.item_id]['name']} on this unit")
    if body.apparatus_name != STATION_UNIT:
        await db.narcotic_rig_items.update_one(rig_q(scope, body.station_id, body.apparatus_name), {"$set": {f"items.{body.item_id}.expected": have - int(body.qty), "updated_by": who(user), "updated_at": now_iso()}})
    row = await db.ems_station_stock.find_one({**scope, "station_id": body.station_id, "item_id": body.item_id}, {"_id": 0, "id": 1, "on_hand": 1})
    if row:
        await db.ems_station_stock.update_one({"id": row["id"]}, {"$set": {"on_hand": max(0, int(row.get("on_hand") or 0) - int(body.qty)), "updated_at": now_iso()}})
    st = await db.stations.find_one({**scope, "id": body.station_id}, {"_id": 0, "station_number": 1})
    it = items[body.item_id]
    unit = f"Station {(st or {}).get('station_number')} safe" if body.apparatus_name == STATION_UNIT else body.apparatus_name
    log = {"id": str(uuid.uuid4()), "tenant_id": tid, "item_id": it["id"], "item_name": it["name"], "controlled": True, "kind": "custody_use", "change": -int(body.qty), "on_hand_after": have - int(body.qty),
           "station_id": body.station_id, "station_number": (st or {}).get("station_number"), "apparatus_name": body.apparatus_name, "incident_number": body.incident_number.strip(), "custody_holder": last["oncoming_name"],
           "control_number": cur.get("control_number") or it.get("control_number"), "lot_number": cur.get("lot") or it.get("lot_number"), "note": (body.note or "").strip() or None,
           "by": who(user), "by_id": user.get("id"), "date": date, "time": await _local_hhmm(tid), "shift": get_shift_for_date(date, tid), "at": now_iso(), "unit_label": unit}
    await db.ems_supply_log.insert_one(dict(log))
    if waste:
        await db.ems_supply_log.insert_one({**log, "id": str(uuid.uuid4()), "kind": "custody_waste", "change": 0, "waste_amount": waste, "witness": body.waste_witness.strip(), "witness_signature": body.waste_witness_signature,
                                            "use_log_id": log["id"], "note": f"Partial dose wasted after use on EMS #{log['incident_number']}" + (f" — {log['note']}" if log.get("note") else "")})
    return {"item_id": it["id"], "name": it["name"], "expected": have - int(body.qty), "incident_number": log["incident_number"], "custody_holder": last["oncoming_name"], "unit": unit, "waste_amount": waste or None}


@router.get("/checks")
async def list_checks(start: str, end: str, station_id: Optional[str] = None, apparatus_name: Optional[str] = None, page: int = 1, user: dict = Depends(get_current_user)):
    if not is_admin(user):
        raise HTTPException(status_code=403, detail="Only admins can view the controlled substance log")
    scope = add_tenant_to_query({}, user)
    for d in (start, end):
        if not _hydro_date(d):
            raise HTTPException(status_code=400, detail="start and end must be YYYY-MM-DD")
    q = {**scope, "date": {"$gte": start, "$lte": end}}
    if station_id:
        q["station_id"] = station_id
    if apparatus_name:
        q["apparatus_name"] = apparatus_name
    size = 50
    total = await db.narcotic_checks.count_documents(q)
    rows = await db.narcotic_checks.find(q, {"_id": 0, "signatures": 0}).sort([("date", -1), ("completed_at", -1)]).skip(max(page - 1, 0) * size).limit(size).to_list(size)
    rigs = await db.narcotic_checks.distinct("apparatus_name", scope)
    return {"checks": rows, "total": total, "page": page, "page_size": size, "rigs": sorted(rigs), "discrepancies": await db.narcotic_checks.count_documents({**q, "discrepancy": True})}


@router.get("/checks/{check_id}/signatures")
async def signatures(check_id: str, user: dict = Depends(get_current_user)):
    if not is_admin(user):
        raise HTTPException(status_code=403, detail="Only admins can view signatures")
    d = await db.narcotic_checks.find_one({**add_tenant_to_query({}, user), "id": check_id}, {"_id": 0, "signatures": 1, "oncoming_name": 1, "offgoing_name": 1})
    if not d:
        raise HTTPException(status_code=404, detail="Check not found")
    return d


@router.delete("/checks/{check_id}")
async def delete_check(check_id: str, user: dict = Depends(get_current_user)):
    _admin(user)
    r = await db.narcotic_checks.delete_one({**add_tenant_to_query({}, user), "id": check_id})
    if not r.deleted_count:
        raise HTTPException(status_code=404, detail="Check not found")
    return {"deleted": check_id}


def _sig_img(data_url: Optional[str], w=1.6 * inch, h=0.55 * inch):
    try:
        raw = base64.b64decode((data_url or "").split(",", 1)[1])
        return RLImage(io.BytesIO(raw), width=w, height=h, kind="proportional")
    except Exception:
        return _p("(no signature)", 7, color=colors.grey)


@router.get("/pdf")
async def custody_pdf(start: str, end: str, station_id: Optional[str] = None, apparatus_name: Optional[str] = None, user: dict = Depends(get_current_user)):
    """Admin: printable controlled-substance custody record with counts, names and signatures."""
    if not is_admin(user):
        raise HTTPException(status_code=403, detail="Only admins can print the controlled substance log")
    tid, scope = get_tenant_id(user), add_tenant_to_query({}, user)
    for d in (start, end):
        if not _hydro_date(d):
            raise HTTPException(status_code=400, detail="start and end must be YYYY-MM-DD")
    q = {**scope, "date": {"$gte": start, "$lte": end}}
    if station_id:
        q["station_id"] = station_id
    if apparatus_name:
        q["apparatus_name"] = apparatus_name
    checks = await db.narcotic_checks.find(q, {"_id": 0}).sort([("date", 1), ("completed_at", 1)]).to_list(5000)
    tenant = await db.tenants.find_one({"id": tid}, {"_id": 0, "name": 1}) if tid else None
    tname = (tenant or {}).get("name") or "BC Staffing 360"
    story = [_p(f"{tname} — CONTROLLED SUBSTANCE CUSTODY RECORD", 13, True, RED), _p(f"{_nice(start)} → {_nice(end)}" + (f" · {apparatus_name}" if apparatus_name else ""), 10, True),
             _p(f"{len(checks)} check{'s' if len(checks) != 1 else ''} · {sum(1 for c in checks if c.get('discrepancy'))} with a count discrepancy", 9, True, GREEN), Spacer(1, 8)]
    if not checks:
        story.append(_p("No custody checks in this range.", 9, color=colors.grey))
    for i, c in enumerate(checks):
        if i:
            story.append(Spacer(1, 10))
        loc = f"Sta {c['station_number']} · " if c.get("station_number") else ""
        story += [_p(f"{c['date']} {c.get('time') or ''} · {c.get('shift') or ''} · {loc}{c['apparatus_name']} · {'CHANGE OF CUSTODY' if c['reason'] == 'custody' else 'SHIFT COUNT'}" + (f" · seal {c['seal_number']}" if c.get("seal_number") else ""), 9, True, RED if c.get("discrepancy") else colors.black)]
        rows = [[_p(h, 8, True) for h in ("Controlled substance", "Accounted", "Count", "Assigned", "Control #", "Asset #", "Lot #", "Note")]]
        for r in c["items"]:
            ok = r.get("accounted", not r.get("discrepancy"))
            rows.append([_p(r["name"], 8, True), _p("YES" if ok else "NO", 8, True, GREEN if ok else RED), _p(f"{r['count']} {r.get('unit') or ''}", 8, r.get("discrepancy"), RED if r.get("discrepancy") else colors.black), _p("" if r.get("expected") is None else str(r["expected"]), 8), _p(r.get("control_number") or "", 7), _p(r.get("asset_number") or "", 7), _p(r.get("lot") or "", 7), _p(r.get("note") or "", 7)])
        t = Table(rows, colWidths=[1.8 * inch, 0.7 * inch, 0.7 * inch, 0.65 * inch, 0.9 * inch, 0.8 * inch, 0.8 * inch, 1.15 * inch], repeatRows=1)
        t.setStyle(TableStyle(GRID))
        story.append(t)
        sig = c.get("signatures") or {}
        srow = [[_p(f"Taking custody: {c['oncoming_name']}", 8, True), _sig_img(sig.get("oncoming"))]]
        if c["reason"] == "custody":
            srow.append([_p(f"Handing off: {c.get('offgoing_name') or ''}", 8, True), _sig_img(sig.get("offgoing"))])
        st = Table(srow, colWidths=[3.2 * inch, 2.2 * inch])
        st.setStyle(TableStyle([("VALIGN", (0, 0), (-1, -1), "MIDDLE")]))
        story += [Spacer(1, 3), st, _p(f"Logged by {c['by']} · {c['completed_at'][:16].replace('T', ' ')} UTC" + (f" · {c['note']}" if c.get("note") else ""), 7, color=GREY)]
    # issue slips that moved controlled substances (board → station / rig, safe → rig), with both signatures
    sq = {**scope, "controlled": True, "date": {"$gte": start, "$lte": end}}
    if station_id:
        sq["station_id"] = station_id
    if apparatus_name:
        sq["apparatus_name"] = apparatus_name
    slips = await db.ems_issues.find(sq, {"_id": 0}).sort([("date", 1), ("at", 1)]).to_list(5000)
    story += [Spacer(1, 14), _p("CONTROLLED SUBSTANCE ISSUE SLIPS", 11, True, RED), _p(f"{len(slips)} slip{'s' if len(slips) != 1 else ''} — issuer and witness signatures", 8, color=GREY), Spacer(1, 4)]
    if not slips:
        story.append(_p("No controlled issue slips in this range.", 9, color=colors.grey))
    for i, sl in enumerate(slips):
        if i:
            story.append(Spacer(1, 8))
        dest = f"Station {sl.get('station_number')}" + (f" · {sl['apparatus_name']}" if sl.get("apparatus_name") else " (station stock)")
        kind = "SAFE → APPARATUS" if sl.get("kind") == "safe_to_rig" else "ISSUED FROM BOARD"
        story.append(_p(f"{sl['date']} {sl.get('time') or ''} · {sl.get('shift') or ''} · {dest} · {kind}" + (f" · {sl['note']}" if sl.get("note") else ""), 9, True))
        rows = [[_p(h, 8, True) for h in ("Controlled substance", "Qty", "Control #", "Asset #", "Lot #", "On unit after")]]
        for ln in sl.get("lines") or []:
            if not ln.get("controlled"):
                continue
            rows.append([_p(ln["item_name"], 8, True), _p(f"{ln['qty']} {ln.get('unit') or ''}", 8), _p(ln.get("control_number") or "", 7), _p(ln.get("asset_number") or "", 7), _p(ln.get("lot_number") or "", 7), _p("" if ln.get("unit_assigned") is None else str(ln["unit_assigned"]), 8)])
        t = Table(rows, colWidths=[2.2 * inch, 0.8 * inch, 1.1 * inch, 0.9 * inch, 0.9 * inch, 1.0 * inch], repeatRows=1)
        t.setStyle(TableStyle(GRID))
        story.append(t)
        srow = [[_p(f"Issued by: {sl.get('issued_by') or ''}", 8, True), _sig_img(sl.get("signature")), _p(f"Witness: {sl.get('witness') or ''}", 8, True), _sig_img(sl.get("witness_signature"))]]
        st = Table(srow, colWidths=[1.6 * inch, 1.9 * inch, 1.6 * inch, 1.9 * inch])
        st.setStyle(TableStyle([("VALIGN", (0, 0), (-1, -1), "MIDDLE")]))
        story += [Spacer(1, 3), st, _p(f"Logged by {sl['by']} · {sl['at'][:16].replace('T', ' ')} UTC", 7, color=GREY)]
    story += [Spacer(1, 8), _p(f"Printed {datetime.now(timezone.utc).strftime('%Y-%m-%d %H:%M UTC')} by {who(user)}", 7, color=colors.grey)]
    buf = io.BytesIO()
    SimpleDocTemplate(buf, pagesize=letter, leftMargin=0.5 * inch, rightMargin=0.5 * inch, topMargin=0.5 * inch, bottomMargin=0.5 * inch, title=f"Controlled substance custody {start} to {end}").build(story)
    buf.seek(0)
    return StreamingResponse(buf, media_type="application/pdf", headers={"Content-Disposition": f'inline; filename="controlled-substance-custody-{start}_{end}.pdf"'})

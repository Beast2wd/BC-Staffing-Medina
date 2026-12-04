"""Controlled-substance compliance (DEA PPAEMA): receipt (DEA 222), destruction (DEA 41), unit-to-unit transfers, full reconciliation,
discrepancy & loss register (DEA 106) and readily-retrievable reports (register PDF/CSV, cradle-to-grave history)."""
import csv
import io
import uuid
from datetime import date as date_cls, timedelta
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import StreamingResponse
from pydantic import BaseModel
from reportlab.lib import colors
from reportlab.lib.pagesizes import letter
from reportlab.lib.units import inch
from reportlab.platypus import SimpleDocTemplate, Spacer, Table, TableStyle

from auth import get_current_user, get_shift_for_date
from database import db
from routes.ems_supply_routes import _editor, _log, _not_expired, _station, is_admin
from routes.narcotic_routes import STATION_UNIT, _controlled_items, _rig_cfg, _sig_img, _sig_ok
from routes.station_log_routes import _local_hhmm, _p, now_iso, who
from routes.truck_check_routes import GREEN, GREY, GRID, RED, _local_date, config_of, is_command, narcotic_mode, rig_q
from services.alerts import dispatch_alert, roster_recipients
from tenant_utils import add_tenant_to_query, get_tenant_id

router = APIRouter(prefix="/controlled", tags=["controlled-substances"])
CADENCE_DAYS = {"monthly": 31, "quarterly": 92, "biennial": 731}


def _command(user):
    if not is_command(user):
        raise HTTPException(status_code=403, detail="Only admins and command staff (Fire Chief, Asst. Chief, Deputy Chief) can do that")


def _two_sigs(name1, sig1, name2, sig2, what: str):
    if not (name1 or "").strip():
        raise HTTPException(status_code=400, detail=f"Enter the printed name of the person {what}")
    _sig_ok(sig1, f"The person {what}")
    if not (name2 or "").strip():
        raise HTTPException(status_code=400, detail="Enter the witness's printed name")
    _sig_ok(sig2, "The witness")


async def _item(scope, item_id):
    it = await db.ems_supply_items.find_one({**scope, "id": item_id}, {"_id": 0})
    if not it or not it.get("controlled"):
        raise HTTPException(status_code=404, detail="Controlled substance not found")
    return it


async def _stamp(tid, user):
    d = await _local_date(tid)
    return {"by": who(user), "by_id": user.get("id"), "date": d, "time": await _local_hhmm(tid), "shift": get_shift_for_date(d, tid), "at": now_iso()}


# ---------------------------------------------------------------- discrepancy & loss register
async def open_discrepancy(tid, user, *, source, source_id, location, station_id, apparatus_name, item_id, item_name, expected, counted, control_number=None, lot=None, note=None, found_by=None, date=None):
    diff = (int(counted) if counted is not None else 0) - (int(expected) if expected is not None else 0)
    doc = {"id": str(uuid.uuid4()), "tenant_id": tid, "source": source, "source_id": source_id, "location": location, "station_id": station_id, "apparatus_name": apparatus_name,
           "item_id": item_id, "item_name": item_name, "expected": expected, "counted": counted, "difference": diff, "control_number": control_number, "lot": lot, "found_by": found_by,
           "status": "open", "loss_or_theft": False, "dea106_number": None, "resolution": None, "notes": [], "opened_by": who(user), "opened_at": now_iso(), "date": date or await _local_date(tid),
           "closed_by": None, "closed_at": None}
    if note:
        doc["notes"].append({"at": now_iso(), "by": found_by or who(user), "text": note})
    await db.cs_discrepancies.insert_one(dict(doc))
    doc.pop("_id", None)
    return doc


class DiscrepancyIn(BaseModel):
    item_id: str
    location: str
    station_id: Optional[str] = None
    apparatus_name: Optional[str] = None
    expected: Optional[int] = None
    counted: Optional[int] = None
    note: Optional[str] = None


class DiscrepancyPatch(BaseModel):
    status: Optional[str] = None  # open | investigating | closed
    note: Optional[str] = None
    resolution: Optional[str] = None
    loss_or_theft: Optional[bool] = None
    dea106_number: Optional[str] = None


@router.get("/discrepancies")
async def list_discrepancies(status: Optional[str] = None, user: dict = Depends(get_current_user)):
    await _editor(user)
    q = add_tenant_to_query({}, user)
    if status:
        q["status"] = status
    rows = await db.cs_discrepancies.find(q, {"_id": 0}).sort("opened_at", -1).to_list(2000)
    return {"cases": rows, "open": sum(1 for r in rows if r["status"] != "closed"), "can_close": is_command(user)}


@router.post("/discrepancies")
async def add_discrepancy(body: DiscrepancyIn, user: dict = Depends(get_current_user)):
    await _editor(user)
    tid, scope = get_tenant_id(user), add_tenant_to_query({}, user)
    it = await _item(scope, body.item_id)
    return await open_discrepancy(tid, user, source="manual", source_id=None, location=body.location, station_id=body.station_id, apparatus_name=body.apparatus_name, item_id=it["id"], item_name=it["name"],
                                  expected=body.expected, counted=body.counted, control_number=it.get("control_number"), lot=it.get("lot_number"), note=body.note, found_by=user.get("name"))


@router.patch("/discrepancies/{case_id}")
async def patch_discrepancy(case_id: str, body: DiscrepancyPatch, user: dict = Depends(get_current_user)):
    _command(user)
    scope = add_tenant_to_query({}, user)
    cur = await db.cs_discrepancies.find_one({**scope, "id": case_id}, {"_id": 0})
    if not cur:
        raise HTTPException(status_code=404, detail="Case not found")
    upd, push = {}, None
    if body.status:
        if body.status not in ("open", "investigating", "closed"):
            raise HTTPException(status_code=400, detail="status must be open, investigating or closed")
        upd["status"] = body.status
        if body.status == "closed":
            if not ((body.resolution or cur.get("resolution") or "").strip()):
                raise HTTPException(status_code=400, detail="Write the resolution before closing the case")
            upd["closed_by"], upd["closed_at"] = who(user), now_iso()
        else:
            upd["closed_by"], upd["closed_at"] = None, None
    if body.resolution is not None:
        upd["resolution"] = body.resolution.strip() or None
    if body.loss_or_theft is not None:
        upd["loss_or_theft"] = body.loss_or_theft
    if body.dea106_number is not None:
        upd["dea106_number"] = body.dea106_number.strip() or None
    if body.note and body.note.strip():
        push = {"at": now_iso(), "by": who(user), "text": body.note.strip()}
    ops = {}
    if upd:
        ops["$set"] = upd
    if push:
        ops["$push"] = {"notes": push}
    if ops:
        await db.cs_discrepancies.update_one({"id": case_id}, ops)
    return await db.cs_discrepancies.find_one({"id": case_id}, {"_id": 0})


# ---------------------------------------------------------------- receipt / acquisition (DEA 222)
class ReceiptIn(BaseModel):
    item_id: str
    qty: int
    supplier: str
    dea222_number: Optional[str] = None
    invoice_number: Optional[str] = None
    lot_number: Optional[str] = None
    control_number: Optional[str] = None
    expiration: Optional[str] = None
    received_by_name: str
    signature: str
    witness: str
    witness_signature: str
    note: Optional[str] = None


@router.get("/receipts")
async def list_receipts(user: dict = Depends(get_current_user)):
    await _editor(user)
    return {"receipts": await db.cs_receipts.find(add_tenant_to_query({}, user), {"_id": 0, "signature": 0, "witness_signature": 0}).sort("at", -1).to_list(1000)}


@router.post("/receipts")
async def add_receipt(body: ReceiptIn, user: dict = Depends(get_current_user)):
    await _editor(user)
    tid, scope = get_tenant_id(user), add_tenant_to_query({}, user)
    it = await _item(scope, body.item_id)
    if int(body.qty) <= 0:
        raise HTTPException(status_code=400, detail="Quantity must be at least 1")
    if not (body.supplier or "").strip():
        raise HTTPException(status_code=400, detail="Enter the supplier / distributor")
    _two_sigs(body.received_by_name, body.signature, body.witness, body.witness_signature, "receiving")
    upd = {"on_hand": int(it.get("on_hand") or 0) + int(body.qty), "updated_at": now_iso(), "updated_by": who(user)}
    for k, v in (("lot_number", body.lot_number), ("control_number", body.control_number), ("expiration", body.expiration)):
        if (v or "").strip():
            upd[k] = v.strip()
    await db.ems_supply_items.update_one({"id": it["id"]}, {"$set": upd})
    rec = {"id": str(uuid.uuid4()), "tenant_id": tid, "item_id": it["id"], "item_name": it["name"], "unit": it.get("unit"), "qty": int(body.qty), "supplier": body.supplier.strip(), "dea222_number": (body.dea222_number or "").strip() or None,
           "invoice_number": (body.invoice_number or "").strip() or None, "lot_number": upd.get("lot_number") or it.get("lot_number"), "control_number": upd.get("control_number") or it.get("control_number"), "expiration": upd.get("expiration") or it.get("expiration"),
           "received_by": body.received_by_name.strip(), "signature": body.signature, "witness": body.witness.strip(), "witness_signature": body.witness_signature, "note": (body.note or "").strip() or None, "on_hand_after": upd["on_hand"], **(await _stamp(tid, user))}
    await db.cs_receipts.insert_one(dict(rec))
    log = await _log(tid, user, {**it, **upd}, "receipt", int(body.qty), f"Received from {rec['supplier']}" + (f" · DEA 222 #{rec['dea222_number']}" if rec["dea222_number"] else "") + (f" · inv {rec['invoice_number']}" if rec["invoice_number"] else "") + (f" — {rec['note']}" if rec["note"] else ""),
                     rec["witness"], rec["lot_number"], rec["received_by"], body.signature, body.witness_signature, rec["control_number"])
    await db.ems_supply_log.update_one({"id": log["id"]}, {"$set": {"receipt_id": rec["id"], "supplier": rec["supplier"], "dea222_number": rec["dea222_number"]}})
    rec.pop("signature"), rec.pop("witness_signature")
    return rec


# ---------------------------------------------------------------- destruction (DEA 41)
class Location(BaseModel):
    type: str  # board | safe | rig
    station_id: Optional[str] = None
    apparatus_name: Optional[str] = None


class DestructionIn(BaseModel):
    item_id: str
    qty: int
    location: Location
    method: str  # reverse_distributor | witnessed_destruction
    reason: str  # expired | damaged | recalled | unused | other
    dea41_number: Optional[str] = None
    reverse_distributor: Optional[str] = None
    destroyed_by_name: str
    signature: str
    witness: str
    witness_signature: str
    note: Optional[str] = None


async def _take_from(scope, loc: Location, item: dict, qty: int, user) -> str:
    """Remove qty of a controlled item from a location; returns the human label. Raises when the location does not hold that many."""
    if loc.type == "board":
        have = int(item.get("on_hand") or 0)
        if have < qty:
            raise HTTPException(status_code=400, detail=f"Only {have} {item['name']} on the board")
        await db.ems_supply_items.update_one({"id": item["id"]}, {"$set": {"on_hand": have - qty, "updated_at": now_iso(), "updated_by": who(user)}})
        return "EMS Supply Board"
    st = await _station(scope, loc.station_id or "")
    if loc.type == "safe":
        rc = await _rig_cfg(scope, st["id"], STATION_UNIT)
        have = int(rc["items"].get(item["id"], {}).get("expected") or 0)
        if have < qty:
            raise HTTPException(status_code=400, detail=f"Only {have} {item['name']} in the Station {st.get('station_number')} safe")
        label = f"Station {st.get('station_number')} safe"
    elif loc.type == "rig":
        rq = rig_q(scope, st["id"], loc.apparatus_name or "")
        cur = (await db.narcotic_rig_items.find_one(rq, {"_id": 0, "items": 1}) or {}).get("items", {}).get(item["id"], {})
        have = int(cur.get("expected") or 0) if cur.get("carried") else 0
        if have < qty:
            raise HTTPException(status_code=400, detail=f"Only {have} {item['name']} on {loc.apparatus_name}")
        await db.narcotic_rig_items.update_one(rq, {"$set": {f"items.{item['id']}.expected": have - qty, "updated_by": who(user), "updated_at": now_iso()}})
        label = loc.apparatus_name
    else:
        raise HTTPException(status_code=400, detail="location.type must be board, safe or rig")
    row = await db.ems_station_stock.find_one({**scope, "station_id": st["id"], "item_id": item["id"]}, {"_id": 0, "id": 1, "on_hand": 1})
    if row:
        await db.ems_station_stock.update_one({"id": row["id"]}, {"$set": {"on_hand": max(0, int(row.get("on_hand") or 0) - qty), "updated_at": now_iso()}})
    return label


@router.get("/destructions")
async def list_destructions(user: dict = Depends(get_current_user)):
    await _editor(user)
    return {"destructions": await db.cs_destructions.find(add_tenant_to_query({}, user), {"_id": 0, "signature": 0, "witness_signature": 0}).sort("at", -1).to_list(1000)}


@router.post("/destructions")
async def add_destruction(body: DestructionIn, user: dict = Depends(get_current_user)):
    _command(user)
    tid, scope = get_tenant_id(user), add_tenant_to_query({}, user)
    it = await _item(scope, body.item_id)
    if int(body.qty) <= 0:
        raise HTTPException(status_code=400, detail="Quantity must be at least 1")
    if body.method not in ("reverse_distributor", "witnessed_destruction"):
        raise HTTPException(status_code=400, detail="method must be reverse_distributor or witnessed_destruction")
    if body.method == "reverse_distributor" and not (body.reverse_distributor or "").strip():
        raise HTTPException(status_code=400, detail="Name the reverse distributor")
    _two_sigs(body.destroyed_by_name, body.signature, body.witness, body.witness_signature, "destroying / surrendering")
    label = await _take_from(scope, body.location, it, int(body.qty), user)
    rec = {"id": str(uuid.uuid4()), "tenant_id": tid, "item_id": it["id"], "item_name": it["name"], "unit": it.get("unit"), "qty": int(body.qty), "location": body.location.model_dump(), "location_label": label, "method": body.method, "reason": body.reason,
           "dea41_number": (body.dea41_number or "").strip() or None, "reverse_distributor": (body.reverse_distributor or "").strip() or None, "control_number": it.get("control_number"), "lot_number": it.get("lot_number"),
           "destroyed_by": body.destroyed_by_name.strip(), "signature": body.signature, "witness": body.witness.strip(), "witness_signature": body.witness_signature, "note": (body.note or "").strip() or None, **(await _stamp(tid, user))}
    await db.cs_destructions.insert_one(dict(rec))
    fresh = await db.ems_supply_items.find_one({"id": it["id"]}, {"_id": 0})
    log = await _log(tid, user, fresh, "destruction", -int(body.qty) if body.location.type == "board" else 0, f"{'Sent to reverse distributor ' + rec['reverse_distributor'] if body.method == 'reverse_distributor' else 'Witnessed destruction'} from {label} · {body.reason}" + (f" · DEA 41 #{rec['dea41_number']}" if rec["dea41_number"] else "") + (f" — {rec['note']}" if rec["note"] else ""),
                     rec["witness"], rec["lot_number"], rec["destroyed_by"], body.signature, body.witness_signature, rec["control_number"])
    await db.ems_supply_log.update_one({"id": log["id"]}, {"$set": {"destruction_id": rec["id"], "unit_label": label, "station_id": body.location.station_id, "apparatus_name": body.location.apparatus_name, "dea41_number": rec["dea41_number"], "qty": int(body.qty)}})
    rec.pop("signature"), rec.pop("witness_signature")
    return rec


# ---------------------------------------------------------------- transfers rig → rig / rig → safe
class TransferIn(BaseModel):
    station_id: str
    from_apparatus: str
    to_apparatus: str  # another rig at the station, or STATION_UNIT for the safe
    item_id: str
    qty: int
    issued_by_name: str
    signature: str
    witness: str
    witness_signature: str
    note: Optional[str] = None


@router.post("/transfers")
async def transfer(body: TransferIn, user: dict = Depends(get_current_user)):
    """Move a controlled substance between units at a station; control # / lot travel with it and both people sign."""
    tid, scope = get_tenant_id(user), add_tenant_to_query({}, user)
    st = await _station(scope, body.station_id)
    rigs = st.get("apparatus") or []
    if body.from_apparatus not in rigs:
        raise HTTPException(status_code=400, detail=f"{body.from_apparatus} is not an apparatus at Station {st.get('station_number')}")
    if body.to_apparatus != STATION_UNIT and body.to_apparatus not in rigs:
        raise HTTPException(status_code=400, detail=f"{body.to_apparatus} is not an apparatus at Station {st.get('station_number')}")
    if body.to_apparatus == body.from_apparatus:
        raise HTTPException(status_code=400, detail="Pick a different destination")
    if body.to_apparatus == STATION_UNIT and narcotic_mode(await config_of(tid), st["id"]) != "station":
        raise HTTPException(status_code=400, detail=f"Station {st.get('station_number')} does not keep a controlled-substance safe")
    if int(body.qty) <= 0:
        raise HTTPException(status_code=400, detail="Quantity must be at least 1")
    it = await _item(scope, body.item_id)
    _not_expired(it, await _local_date(tid), "transfer")
    _two_sigs(body.issued_by_name, body.signature, body.witness, body.witness_signature, "handing over")
    fq = rig_q(scope, st["id"], body.from_apparatus)
    src = (await db.narcotic_rig_items.find_one(fq, {"_id": 0, "items": 1}) or {}).get("items", {}).get(it["id"], {})
    have = int(src.get("expected") or 0) if src.get("carried") else 0
    if have < int(body.qty):
        raise HTTPException(status_code=400, detail=f"Only {have} {it['name']} on {body.from_apparatus}")
    await db.narcotic_rig_items.update_one(fq, {"$set": {f"items.{it['id']}.expected": have - int(body.qty), "updated_by": who(user), "updated_at": now_iso()}})
    fixed = {"control_number": src.get("control_number"), "asset_number": src.get("asset_number"), "lot": src.get("lot")}
    after = None
    if body.to_apparatus != STATION_UNIT:
        tq = rig_q(scope, st["id"], body.to_apparatus)
        dst = (await db.narcotic_rig_items.find_one(tq, {"_id": 0, "items": 1}) or {}).get("items", {}).get(it["id"], {})
        after = int(dst.get("expected") or 0) + int(body.qty)
        await db.narcotic_rig_items.update_one(tq, {"$set": {f"items.{it['id']}": {"carried": True, "expected": after, **{k: fixed[k] or dst.get(k) for k in fixed}}, "updated_by": who(user), "updated_at": now_iso()},
                                                    "$setOnInsert": {"id": str(uuid.uuid4()), "tenant_id": tid, "station_id": st["id"], "apparatus_name": body.to_apparatus}}, upsert=True)
    dest = f"Station {st.get('station_number')} safe" if body.to_apparatus == STATION_UNIT else body.to_apparatus
    stamp = await _stamp(tid, user)
    slip = {"id": str(uuid.uuid4()), "tenant_id": tid, "kind": "transfer", "station_id": st["id"], "station_number": st.get("station_number"), "apparatus_name": None if body.to_apparatus == STATION_UNIT else body.to_apparatus, "from_apparatus": body.from_apparatus, "to_label": dest, "controlled": True,
            "lines": [{"item_id": it["id"], "item_name": it["name"], "unit": it.get("unit"), "qty": int(body.qty), "controlled": True, "control_number": fixed["control_number"], "asset_number": fixed["asset_number"], "lot_number": fixed["lot"], "unit_assigned": after}],
            "note": (body.note or "").strip() or None, "issued_by": body.issued_by_name.strip(), "signature": body.signature, "witness": body.witness.strip(), "witness_signature": body.witness_signature, **stamp}
    await db.ems_issues.insert_one(dict(slip))
    log = await _log(tid, user, it, "transfer", 0, f"Moved {body.qty} from {body.from_apparatus} to {dest}" + (f" — {slip['note']}" if slip["note"] else ""), slip["witness"], fixed["lot"], slip["issued_by"], body.signature, body.witness_signature, fixed["control_number"])
    await db.ems_supply_log.update_one({"id": log["id"]}, {"$set": {"station_id": st["id"], "station_number": st.get("station_number"), "issue_id": slip["id"], "apparatus_name": body.to_apparatus, "from_apparatus": body.from_apparatus, "unit_label": dest, "qty": int(body.qty)}})
    slip.pop("_id", None)
    return slip


# ---------------------------------------------------------------- full reconciliation
async def _snapshot(tid, scope, cfg) -> List[dict]:
    """Everything that should be on hand right now: board, each station safe, each rig carrying drugs."""
    items = await _controlled_items(scope)
    cat = {i["id"]: i for i in items}
    locs = [{"key": "board", "type": "board", "label": "EMS Supply Board", "station_id": None, "apparatus_name": None,
             "items": [{"item_id": i["id"], "name": i["name"], "unit": i.get("unit"), "expected": int(i.get("on_hand") or 0), "control_number": i.get("control_number"), "lot": i.get("lot_number")} for i in items]}]
    sts = await db.stations.find(scope, {"_id": 0, "id": 1, "station_number": 1, "apparatus": 1}).sort("station_number", 1).to_list(500)
    for s in sts:
        mode = narcotic_mode(cfg, s["id"])
        if mode == "none":
            continue
        if mode == "station":
            rc = await _rig_cfg(scope, s["id"], STATION_UNIT)
            locs.append({"key": f"safe:{s['id']}", "type": "safe", "label": f"Station {s.get('station_number')} safe", "station_id": s["id"], "apparatus_name": STATION_UNIT,
                         "items": [{"item_id": k, "name": cat[k]["name"], "unit": cat[k].get("unit"), "expected": int(v.get("expected") or 0), "control_number": v.get("control_number"), "lot": v.get("lot")} for k, v in rc["items"].items() if k in cat and v.get("carried")]})
        for g in await db.narcotic_rig_items.find({**scope, "station_id": s["id"]}, {"_id": 0}).to_list(200):
            rows = [{"item_id": k, "name": cat[k]["name"], "unit": cat[k].get("unit"), "expected": int(v.get("expected") or 0), "control_number": v.get("control_number"), "lot": v.get("lot")} for k, v in (g.get("items") or {}).items() if k in cat and v.get("carried")]
            if rows or mode == "apparatus":
                locs.append({"key": f"rig:{s['id']}:{g['apparatus_name']}", "type": "rig", "label": f"{g['apparatus_name']} (Station {s.get('station_number')})", "station_id": s["id"], "apparatus_name": g["apparatus_name"], "items": rows})
    return [l for l in locs if l["items"] or l["type"] == "board"]


async def _recon_status(tid, scope, cfg) -> dict:
    cad = cfg.get("cs_recon_cadence", "monthly")
    last = await db.cs_reconciliations.find_one(scope, {"_id": 0, "date": 1, "discrepancies": 1, "id": 1}, sort=[("date", -1), ("at", -1)])
    today = await _local_date(tid)
    due = None
    if last:
        d = date_cls.fromisoformat(last["date"])
        due = (d + timedelta(days=CADENCE_DAYS[cad])).isoformat()
    return {"cadence": cad, "last": last, "next_due": due, "overdue": (due is None) or due < today, "today": today}


class CountLine(BaseModel):
    key: str
    item_id: str
    counted: int
    note: Optional[str] = None


class ReconciliationIn(BaseModel):
    counts: List[CountLine]
    counted_by_name: str
    signature: str
    witness: str
    witness_signature: str
    note: Optional[str] = None


@router.get("/reconciliation/prepare")
async def prepare_reconciliation(user: dict = Depends(get_current_user)):
    await _editor(user)
    tid, scope = get_tenant_id(user), add_tenant_to_query({}, user)
    cfg = await config_of(tid)
    return {"locations": await _snapshot(tid, scope, cfg), **(await _recon_status(tid, scope, cfg))}


@router.get("/reconciliations")
async def list_reconciliations(user: dict = Depends(get_current_user)):
    await _editor(user)
    rows = await db.cs_reconciliations.find(add_tenant_to_query({}, user), {"_id": 0, "signature": 0, "witness_signature": 0, "locations": 0}).sort([("date", -1), ("at", -1)]).to_list(200)
    return {"reconciliations": rows}


@router.get("/reconciliations/{rid}")
async def get_reconciliation(rid: str, user: dict = Depends(get_current_user)):
    await _editor(user)
    r = await db.cs_reconciliations.find_one({**add_tenant_to_query({}, user), "id": rid}, {"_id": 0, "signature": 0, "witness_signature": 0})
    if not r:
        raise HTTPException(status_code=404, detail="Reconciliation not found")
    return r


@router.get("/reconciliations/{rid}/biennial.pdf")
async def biennial_pdf(rid: str, user: dict = Depends(get_current_user)):
    """DEA-style biennial inventory form built from a signed reconciliation (admin setting must be on)."""
    await _editor(user)
    tid, scope = get_tenant_id(user), add_tenant_to_query({}, user)
    cfg = await config_of(tid)
    if not cfg.get("cs_biennial_form"):
        raise HTTPException(status_code=403, detail="The biennial inventory form is turned off in Apparatus Checks settings")
    r = await db.cs_reconciliations.find_one({**scope, "id": rid}, {"_id": 0})
    if not r:
        raise HTTPException(status_code=404, detail="Reconciliation not found")
    t = await db.tenants.find_one({"id": tid}, {"_id": 0, "name": 1}) if tid else None
    buf = io.BytesIO()
    doc = SimpleDocTemplate(buf, pagesize=letter, leftMargin=0.5 * inch, rightMargin=0.5 * inch, topMargin=0.5 * inch, bottomMargin=0.5 * inch)
    story = [_p("CONTROLLED SUBSTANCE INVENTORY RECORD", 14, True, RED), _p("Biennial / periodic inventory under 21 CFR 1304.11 — EMS agency (DEA PPAEMA)", 8, color=GREY), Spacer(1, 6)]
    head = [[_p("Registrant", 8, True), _p((t or {}).get("name") or "", 9), _p("DEA registration #", 8, True), _p(cfg.get("dea_registration_number") or "____________________", 9)],
            [_p("Inventory date", 8, True), _p(f"{r['date']} {r.get('time') or ''}", 9), _p("Taken at", 8, True), _p("☐ opening of business   ☐ close of business", 9)],
            [_p("Type", 8, True), _p("☐ Biennial   ☐ Initial   ☐ Periodic / internal", 9), _p("Reconciliation ID", 8, True), _p(r["id"][:8].upper(), 8)]]
    ht = Table(head, colWidths=[1.2 * inch, 2.5 * inch, 1.4 * inch, 2.4 * inch])
    ht.setStyle(TableStyle([("GRID", (0, 0), (-1, -1), 0.3, colors.HexColor("#cbd5e1")), ("VALIGN", (0, 0), (-1, -1), "MIDDLE")]))
    story += [ht, Spacer(1, 10)]
    for loc in r.get("locations") or []:
        if not loc.get("items"):
            continue
        story.append(_p(loc["label"].upper(), 10, True, GREEN))
        rows = [[_p(h, 7.5, True) for h in ("Controlled substance", "Control #", "Lot #", "Finished form / unit", "Record", "Actual count", "Variance")]]
        for i in loc["items"]:
            var = (i.get("counted") if i.get("counted") is not None else 0) - int(i.get("expected") or 0)
            rows.append([_p(i["name"], 8, True), _p(i.get("control_number") or "", 7.5), _p(i.get("lot") or "", 7.5), _p(i.get("unit") or "", 7.5), _p(str(i.get("expected", "")), 8), _p(str(i.get("counted", "")), 8, True), _p(("+" if var > 0 else "") + str(var) if var else "0", 8, True, RED if var else colors.black)])
        tb = Table(rows, colWidths=[2.1 * inch, 1.0 * inch, 0.9 * inch, 1.1 * inch, 0.7 * inch, 0.9 * inch, 0.8 * inch], repeatRows=1)
        tb.setStyle(TableStyle(GRID))
        story += [tb, Spacer(1, 8)]
    story += [Spacer(1, 6), _p(f"Lines counted: {r.get('lines')} · Discrepancies: {r.get('discrepancies')}" + (f" · Note: {r['note']}" if r.get("note") else ""), 8)]
    sig = [[_p(f"Inventory taken by: {r.get('counted_by')}", 8, True), _sig_img(r.get("signature")), _p(f"Witness: {r.get('witness')}", 8, True), _sig_img(r.get("witness_signature"))],
           [_p("Signature / date", 7, color=GREY), _p(r["date"], 7, color=GREY), _p("Signature / date", 7, color=GREY), _p(r["date"], 7, color=GREY)]]
    stt = Table(sig, colWidths=[1.9 * inch, 1.9 * inch, 1.8 * inch, 1.9 * inch])
    stt.setStyle(TableStyle([("VALIGN", (0, 0), (-1, -1), "MIDDLE"), ("LINEABOVE", (0, 0), (-1, 0), 0.5, colors.black)]))
    story += [Spacer(1, 14), stt, Spacer(1, 6), _p("Retain this record at the registered location for at least two years and make it readily retrievable for DEA inspection.", 7, color=GREY)]
    doc.build(story)
    buf.seek(0)
    return StreamingResponse(buf, media_type="application/pdf", headers={"Content-Disposition": f"inline; filename=biennial-inventory-{r['date']}.pdf"})


@router.post("/reconciliations")
async def add_reconciliation(body: ReconciliationIn, user: dict = Depends(get_current_user)):
    await _editor(user)
    tid, scope = get_tenant_id(user), add_tenant_to_query({}, user)
    cfg = await config_of(tid)
    _two_sigs(body.counted_by_name, body.signature, body.witness, body.witness_signature, "counting")
    locs = await _snapshot(tid, scope, cfg)
    counted = {(c.key, c.item_id): c for c in body.counts}
    missing, n_disc, total = [], 0, 0
    for loc in locs:
        for row in loc["items"]:
            c = counted.get((loc["key"], row["item_id"]))
            if c is None:
                missing.append(f"{row['name']} @ {loc['label']}")
                continue
            total += 1
            row["counted"], row["note"] = int(c.counted), (c.note or "").strip() or None
            row["discrepancy"] = int(c.counted) != row["expected"]
            n_disc += int(row["discrepancy"])
    if missing:
        raise HTTPException(status_code=400, detail="Count every line: " + ", ".join(missing[:6]) + (" …" if len(missing) > 6 else ""))
    rec = {"id": str(uuid.uuid4()), "tenant_id": tid, "cadence": cfg.get("cs_recon_cadence", "monthly"), "locations": locs, "lines": total, "discrepancies": n_disc, "counted_by": body.counted_by_name.strip(), "signature": body.signature,
           "witness": body.witness.strip(), "witness_signature": body.witness_signature, "note": (body.note or "").strip() or None, **(await _stamp(tid, user))}
    await db.cs_reconciliations.insert_one(dict(rec))
    cases = []
    for loc in locs:
        for row in loc["items"]:
            if row.get("discrepancy"):
                cases.append(await open_discrepancy(tid, user, source="reconciliation", source_id=rec["id"], location=loc["label"], station_id=loc["station_id"], apparatus_name=loc["apparatus_name"], item_id=row["item_id"], item_name=row["name"],
                                                    expected=row["expected"], counted=row["counted"], control_number=row.get("control_number"), lot=row.get("lot"), note=row.get("note"), found_by=rec["counted_by"], date=rec["date"]))
    if cases:
        await dispatch_alert(tid, kind="narcotic_discrepancy", title=f"Controlled substance reconciliation: {len(cases)} discrepanc{'y' if len(cases) == 1 else 'ies'}", message="; ".join(f"{c['item_name']} @ {c['location']} counted {c['counted']} vs {c['expected']}" for c in cases[:8]),
                             recipients=await roster_recipients(tid, None, exclude_user_id=None), channels={"inapp": True, "email": True, "sms": False}, link="/personnel/controlled", link_label="Open compliance")
    rec.pop("signature"), rec.pop("witness_signature")
    return {**rec, "cases": cases}


# ---------------------------------------------------------------- dashboard + reports
@router.get("/dashboard")
async def dashboard(user: dict = Depends(get_current_user)):
    await _editor(user)
    await _checks_on(user)
    tid, scope = get_tenant_id(user), add_tenant_to_query({}, user)
    cfg = await config_of(tid)
    locs = await _snapshot(tid, scope, cfg)
    today = await _local_date(tid)
    soon = (date_cls.fromisoformat(today) + timedelta(days=90)).isoformat()
    items = await _controlled_items(scope)
    open_cases = await db.cs_discrepancies.count_documents({**scope, "status": {"$ne": "closed"}})
    recent = await db.ems_supply_log.find({**scope, "controlled": True, "deleted_at": None}, {"_id": 0, "signature": 0, "witness_signature": 0}).sort("at", -1).to_list(15)
    return {"locations": locs, "total_on_hand": sum(r["expected"] for l in locs for r in l["items"]), "open_cases": open_cases, "reconciliation": await _recon_status(tid, scope, cfg),
            "expiring": [{"item_id": i["id"], "name": i["name"], "expiration": i.get("expiration"), "lot": i.get("lot_number")} for i in items if i.get("expiration") and i["expiration"] <= soon],
            "recent": recent, "is_command": is_command(user), "handoff": cfg.get("narcotic_handoff", "both"), "biennial_form": bool(cfg.get("cs_biennial_form"))}


def _reg_rows(scope, start, end):
    return {**scope, "controlled": True, "date": {"$gte": start, "$lte": end}, "deleted_at": None}


KIND_LABEL = {"adjust": "Count edited", "receipt": "Receipt", "restock": "Restock", "issue": "Issued", "signout": "Signed out", "safe_to_rig": "Safe → apparatus", "transfer": "Transfer", "custody_use": "Administered", "custody_waste": "Partial waste", "waste": "Waste", "destruction": "Destruction", "use": "Used", "count": "Count", "expired": "Expired", "station_use": "Used at station", "station_adjust": "Station count"}


def _where(e: dict) -> str:
    return e.get("unit_label") or (f"{e['apparatus_name']} (Sta {e.get('station_number')})" if e.get("apparatus_name") else (f"Station {e['station_number']}" if e.get("station_number") else "Board"))


def _name_match(wanted: Optional[str], *names) -> bool:
    if not wanted:
        return True
    w = wanted.strip().lower()
    return any(w in (n or "").lower() for n in names)


async def _register_entries(scope, start, end, station_id=None, item_id=None, control_number=None, lot=None, shift=None, signed_by=None, witness=None, apparatus_name=None):
    q = _reg_rows(scope, start, end)
    if station_id:
        q["station_id"] = station_id
    if item_id:
        q["item_id"] = item_id
    if control_number:
        q["control_number"] = control_number
    if lot:
        q["lot_number"] = lot
    if shift:
        q["shift"] = shift
    if apparatus_name:
        q["$or"] = [{"apparatus_name": apparatus_name}, {"from_apparatus": apparatus_name}]
    rows = await db.ems_supply_log.find(q, {"_id": 0}).sort([("date", 1), ("at", 1)]).to_list(20000)
    cq = {**scope, "date": {"$gte": start, "$lte": end}, "deleted_at": None}
    if station_id:
        cq["station_id"] = station_id
    if shift:
        cq["shift"] = shift
    if apparatus_name:
        cq["apparatus_name"] = apparatus_name
    checks = await db.narcotic_checks.find(cq, {"_id": 0, "signatures": 0}).to_list(20000)
    for c in checks:
        for r in c.get("items") or []:
            if r.get("deleted_at"):
                continue
            if item_id and r["item_id"] != item_id:
                continue
            if control_number and r.get("control_number") != control_number:
                continue
            if lot and r.get("lot") != lot:
                continue
            rows.append({"id": f"{c['id']}:{r['item_id']}", "kind": "custody_check", "date": c["date"], "time": c.get("time"), "shift": c.get("shift"), "at": c["completed_at"], "item_id": r["item_id"], "item_name": r["name"], "unit_label": (f"Station {c.get('station_number')} safe" if c["apparatus_name"] == STATION_UNIT else c["apparatus_name"]),
                         "station_number": c.get("station_number"), "apparatus_name": c["apparatus_name"], "change": 0, "qty": r["count"], "expected": r.get("expected"), "control_number": r.get("control_number"), "lot_number": r.get("lot"),
                         "issued_by": c.get("offgoing_name"), "witness": c["oncoming_name"], "by": c["by"], "note": ("COUNT DISCREPANCY " if r.get("discrepancy") else "") + ("Change of custody" if c.get("reason") == "custody" else "Shift count") + (f" · {r['note']}" if r.get("note") else ""), "discrepancy": r.get("discrepancy")})
    if signed_by:
        rows = [e for e in rows if _name_match(signed_by, e.get("issued_by"), e.get("custody_holder"), e.get("by"))]
    if witness:
        rows = [e for e in rows if _name_match(witness, e.get("witness"))]
    rows.sort(key=lambda e: (e.get("date") or "", e.get("at") or ""))
    return rows


def _filter_line(shift=None, signed_by=None, witness=None, station_number=None, apparatus_name=None, drug=None, control_number=None) -> str:
    parts = [f"Shift {shift}" if shift else None, ("Station safe" if apparatus_name == STATION_UNIT else apparatus_name) if apparatus_name else None, drug, f"Control # {control_number}" if control_number else None,
             f"Signed / transferred by: {signed_by}" if signed_by else None, f"Accepted / witnessed by: {witness}" if witness else None, f"Station {station_number}" if station_number else None]
    return " · ".join(p for p in parts if p)


async def _checks_on(user):
    if not (await config_of(get_tenant_id(user))).get("narcotic_enabled"):
        raise HTTPException(status_code=403, detail="Controlled substance checks are turned off in Apparatus Check settings")


@router.get("/register")
async def register(start: str, end: str, station_id: Optional[str] = None, item_id: Optional[str] = None, control_number: Optional[str] = None, lot: Optional[str] = None, shift: Optional[str] = None, signed_by: Optional[str] = None, witness: Optional[str] = None, apparatus_name: Optional[str] = None, format: str = "json", user: dict = Depends(get_current_user)):
    """Readily-retrievable controlled substance register: every event in a date range (json | csv | pdf), filterable by shift, apparatus, drug / control # and by who signed / who accepted."""
    await _register_access(user)
    await _checks_on(user)
    scope = add_tenant_to_query({}, user)
    shift = (shift or "").strip().upper() or None
    signed_by = (signed_by or "").strip() or None
    witness = (witness or "").strip() or None
    apparatus_name = (apparatus_name or "").strip() or None
    control_number = (control_number or "").strip() or None
    rows = await _register_entries(scope, start, end, station_id, item_id, control_number, lot, shift, signed_by, witness, apparatus_name)
    station_number = None
    if station_id:
        st = await db.stations.find_one({**scope, "id": station_id}, {"_id": 0, "number": 1, "name": 1})
        station_number = (st or {}).get("number") or (st or {}).get("name")
    drug = None
    if item_id:
        it = await db.ems_supply_items.find_one({**scope, "id": item_id}, {"_id": 0, "name": 1})
        drug = (it or {}).get("name") or "drug"
    subtitle = _filter_line(shift, signed_by, witness, station_number, apparatus_name, drug, control_number)
    if format == "csv":
        buf = io.StringIO()
        w = csv.writer(buf)
        w.writerow(["Date", "Time", "Shift", "Event", "Controlled substance", "Where", "Qty / change", "Expected", "Control #", "Lot #", "EMS incident #", "Wasted", "Signed / transferred by", "Accepted / witnessed by", "Logged by", "Note", "Issuer signed", "Witness signed"])
        for e in rows:
            w.writerow([e.get("date"), e.get("time"), e.get("shift") or "", KIND_LABEL.get(e["kind"], e["kind"].replace("_", " ").title()), e.get("item_name"), _where(e), e.get("qty") if e.get("qty") is not None else e.get("change"), e.get("expected", ""), e.get("control_number") or "", e.get("lot_number") or "",
                        e.get("incident_number") or "", e.get("waste_amount") or "", e.get("issued_by") or e.get("custody_holder") or "", e.get("witness") or "", e.get("by"), e.get("note") or "", "yes" if e.get("signature") else "", "yes" if e.get("witness_signature") else ""])
        return StreamingResponse(iter([buf.getvalue()]), media_type="text/csv", headers={"Content-Disposition": f"attachment; filename=controlled-register-{start}-to-{end}.csv"})
    if format == "pdf":
        return _pdf(rows, f"CONTROLLED SUBSTANCE LOG · {start} to {end}", f"controlled-log-{start}-to-{end}.pdf", subtitle)
    return {"entries": [{k: v for k, v in e.items() if k not in ("signature", "witness_signature")} | {"has_signature": bool(e.get("signature")), "has_witness_signature": bool(e.get("witness_signature"))} for e in rows], "count": len(rows), "filters": subtitle,
            "can_delete": await _can_delete_log(user)}


async def _register_access(user):
    """Board-level access, or someone an admin appointed to delete log entries (they need to see the log to do it)."""
    from routes.ems_supply_routes import board_access
    if not (await board_access(user) or await _can_delete_log(user)):
        await _editor(user)


# ---------- deleting controlled log entries (admins + admin-appointed people; every deletion is recorded) ----------
async def _can_delete_log(user) -> bool:
    if is_admin(user):
        return True
    return user["id"] in ((await config_of(get_tenant_id(user))).get("cs_log_deleters") or [])


class DeleteBody(BaseModel):
    reason: str
    code_id: Optional[str] = None
    code: Optional[str] = None


@router.post("/register/{entry_id}/delete-code")
async def send_delete_code(entry_id: str, user: dict = Depends(get_current_user)):
    """Email a one-time code the deleter must enter for this one deletion (when the department turns it on)."""
    from services.security import security_cfg, send_code
    await _checks_on(user)
    if not await _can_delete_log(user):
        raise HTTPException(status_code=403, detail="Only admins and people an admin has appointed can delete controlled log entries")
    if not (await security_cfg(get_tenant_id(user)))["code_deletion"]:
        return {"code_required": False}
    return {"code_required": True, **await send_code(user, "cs_delete", ref=entry_id)}


@router.delete("/register/{entry_id}")
async def delete_register_entry(entry_id: str, body: DeleteBody, user: dict = Depends(get_current_user)):
    """Soft-delete one controlled log entry (log row, or one drug line of a custody check). Who / when / why is kept in cs_log_deletions and shown under Deletions."""
    await _checks_on(user)
    if not await _can_delete_log(user):
        raise HTTPException(status_code=403, detail="Only admins and people an admin has appointed can delete controlled log entries")
    reason = (body.reason or "").strip()
    if len(reason) < 3:
        raise HTTPException(status_code=400, detail="Give a reason for the deletion")
    from services.security import security_cfg, verify_code, log_event
    if (await security_cfg(get_tenant_id(user)))["code_deletion"]:
        sc = add_tenant_to_query({}, user)
        exists = (await db.narcotic_checks.find_one({**sc, "id": entry_id.split(":", 1)[0]}, {"_id": 1}) if ":" in entry_id
                  else await db.ems_supply_log.find_one({**sc, "id": entry_id, "controlled": True, "deleted_at": None}, {"_id": 1}))
        if not exists:
            raise HTTPException(status_code=404, detail="Entry not found")
        if not body.code_id or not body.code:
            raise HTTPException(status_code=400, detail="Enter the security code emailed to you to delete this entry")
        await verify_code(user["id"], body.code_id, body.code, "cs_delete", ref=entry_id)
        await log_event(get_tenant_id(user), "cs_delete_code", user=user, detail=f"controlled log entry {entry_id}")
    scope, tid, ts = add_tenant_to_query({}, user), get_tenant_id(user), now_iso()
    stamp = {"deleted_at": ts, "deleted_by": user.get("name"), "deleted_by_id": user["id"], "delete_reason": reason[:300]}
    if ":" in entry_id:
        check_id, item_id = entry_id.split(":", 1)
        c = await db.narcotic_checks.find_one({**scope, "id": check_id}, {"_id": 0, "signatures": 0})
        row = next((r for r in (c or {}).get("items") or [] if r["item_id"] == item_id and not r.get("deleted_at")), None)
        if not row:
            raise HTTPException(status_code=404, detail="Entry not found")
        await db.narcotic_checks.update_one({"id": check_id, "items.item_id": item_id}, {"$set": {f"items.$.{k}": v for k, v in stamp.items()}})
        entry = {"kind": "custody_check", "date": c["date"], "time": c.get("time"), "shift": c.get("shift"), "item_name": row["name"], "qty": row["count"], "control_number": row.get("control_number"), "lot_number": row.get("lot"),
                 "apparatus_name": c["apparatus_name"], "station_number": c.get("station_number"), "issued_by": c.get("offgoing_name"), "witness": c["oncoming_name"]}
    else:
        e = await db.ems_supply_log.find_one({**scope, "id": entry_id, "controlled": True, "deleted_at": None}, {"_id": 0, "signature": 0, "witness_signature": 0})
        if not e:
            raise HTTPException(status_code=404, detail="Entry not found")
        await db.ems_supply_log.update_one({"id": entry_id}, {"$set": stamp})
        entry = {k: e.get(k) for k in ("kind", "date", "time", "shift", "item_name", "qty", "change", "control_number", "lot_number", "apparatus_name", "station_number", "unit_label", "issued_by", "witness", "by", "note")}
    rec = {"id": str(uuid.uuid4()), "tenant_id": tid, "entry_id": entry_id, "entry": entry, "at": ts, "date": await _local_date(tid), "by": user.get("name"), "by_id": user["id"], "rank": user.get("rank"), "role": user.get("role"), "reason": reason[:300]}
    await db.cs_log_deletions.insert_one(dict(rec))
    return {"ok": True, "deletion": {k: v for k, v in rec.items() if k != "tenant_id"}}


@router.get("/register/deletions")
async def register_deletions(start: Optional[str] = None, end: Optional[str] = None, user: dict = Depends(get_current_user)):
    """Deletion trail for the controlled log: what was removed, by whom, when and why."""
    await _register_access(user)
    await _checks_on(user)
    q = add_tenant_to_query({}, user)
    if start and end:
        q["at"] = {"$gte": start, "$lte": end + "T23:59:59"}
    rows = await db.cs_log_deletions.find(q, {"_id": 0, "tenant_id": 0}).sort("at", -1).to_list(2000)
    return {"deletions": rows, "count": len(rows), "can_delete": await _can_delete_log(user)}


@router.get("/register/deleters")
async def register_deleters(user: dict = Depends(get_current_user)):
    """Admin: who may delete controlled log entries + everyone who could be appointed."""
    if not is_admin(user):
        raise HTTPException(status_code=403, detail="Admins only")
    scope = add_tenant_to_query({}, user)
    ids = (await config_of(get_tenant_id(user))).get("cs_log_deleters") or []
    users = await db.users.find({**scope, "is_active": {"$ne": False}}, {"_id": 0, "id": 1, "name": 1, "rank": 1, "role": 1}).sort("name", 1).to_list(5000)
    return {"appointed": [u for u in users if u["id"] in ids], "candidates": [u for u in users if u["id"] not in ids and u.get("role") != "admin"]}


@router.get("/monthly-report")
async def monthly_report_settings(user: dict = Depends(get_current_user)):
    """Admin: monthly controlled-log email — options, resolved recipients, everyone who could be picked, last send."""
    from services.cs_monthly import GROUPS, group_of, recipients_for
    if not is_admin(user):
        raise HTTPException(status_code=403, detail="Admins only")
    tid, scope = get_tenant_id(user), add_tenant_to_query({}, user)
    cfg = await config_of(tid)
    opt = cfg.get("cs_monthly_report") or {}
    people = await recipients_for(tid, cfg)
    chosen = set(opt.get("user_ids") or [])
    candidates = [{"id": u["id"], "name": u.get("name") or "", "rank": u.get("rank") or "", "email": u.get("email") or "", "group": group_of(u.get("rank"))}
                  for u in await db.users.find({**scope, "is_active": {"$ne": False}}, {"_id": 0, "id": 1, "name": 1, "rank": 1, "email": 1}).sort("name", 1).to_list(5000) if u["id"] not in chosen]
    last = await db.cs_monthly_sends.find_one({"tenant_id": tid}, {"_id": 0, "tenant_id": 0}, sort=[("at", -1)])
    return {"options": opt, "groups": GROUPS, "recipients": people, "candidates": candidates, "last": last, "narcotic_enabled": bool(cfg.get("narcotic_enabled"))}


@router.post("/monthly-report/send-now")
async def monthly_report_send_now(user: dict = Depends(get_current_user)):
    """Admin: send last month's controlled log to the configured recipients right now."""
    from services.cs_monthly import send_monthly_report
    if not is_admin(user):
        raise HTTPException(status_code=403, detail="Admins only")
    return await send_monthly_report(get_tenant_id(user), force=True)


@router.get("/register/people")
async def register_people(user: dict = Depends(get_current_user)):
    """Filter choices for the controlled log report: names that signed / accepted, apparatus that carried drugs, controlled drugs, control numbers."""
    await _editor(user)
    await _checks_on(user)
    scope = add_tenant_to_query({}, user)
    q = {**scope, "controlled": True}
    signers = set(filter(None, await db.ems_supply_log.distinct("issued_by", q) + await db.ems_supply_log.distinct("custody_holder", q) + await db.narcotic_checks.distinct("offgoing_name", scope)))
    witnesses = set(filter(None, await db.ems_supply_log.distinct("witness", q) + await db.narcotic_checks.distinct("oncoming_name", scope)))
    rigs = set(filter(None, await db.narcotic_rig_items.distinct("apparatus_name", scope) + await db.ems_supply_log.distinct("apparatus_name", q) + await db.ems_supply_log.distinct("from_apparatus", q) + await db.narcotic_checks.distinct("apparatus_name", scope)))
    apparatus = sorted(r for r in rigs if r != STATION_UNIT) + ([STATION_UNIT] if STATION_UNIT in rigs else [])
    drugs = [{"id": i["id"], "name": i["name"]} for i in await _controlled_items(scope)]
    controls = set(filter(None, await db.ems_supply_log.distinct("control_number", q) + [i.get("control_number") for i in await db.ems_supply_items.find({**scope, "controlled": True}, {"_id": 0, "control_number": 1}).to_list(500)]))
    for g in await db.narcotic_rig_items.find(scope, {"_id": 0, "items": 1}).to_list(500):
        for a in (g.get("items") or {}).values():
            if isinstance(a, dict) and a.get("control_number"):
                controls.add(a["control_number"])
    return {"signers": sorted(signers, key=str.lower), "witnesses": sorted(witnesses, key=str.lower), "apparatus": apparatus, "station_unit": STATION_UNIT, "drugs": drugs, "control_numbers": sorted(controls, key=str.lower)}


@router.get("/history")
async def history(control_number: Optional[str] = None, lot: Optional[str] = None, item_id: Optional[str] = None, format: str = "json", user: dict = Depends(get_current_user)):
    """Cradle-to-grave: every event for a control #, lot # or drug since the beginning of records."""
    await _editor(user)
    if not (control_number or lot or item_id):
        raise HTTPException(status_code=400, detail="Give a control #, lot # or drug")
    scope = add_tenant_to_query({}, user)
    rows = await _register_entries(scope, "0000-01-01", "9999-12-31", None, item_id, (control_number or "").strip() or None, (lot or "").strip() or None)
    title = "CONTROLLED SUBSTANCE HISTORY · " + (f"Control # {control_number}" if control_number else f"Lot # {lot}" if lot else (rows[0]["item_name"] if rows else "drug"))
    if format == "pdf":
        return _pdf(rows, title, "controlled-history.pdf")
    return {"entries": [{k: v for k, v in e.items() if k not in ("signature", "witness_signature")} | {"has_signature": bool(e.get("signature")), "has_witness_signature": bool(e.get("witness_signature"))} for e in rows], "count": len(rows), "title": title}


def _pdf(rows: List[dict], title: str, filename: str, subtitle: str = ""):
    return StreamingResponse(io.BytesIO(_pdf_bytes(rows, title, subtitle)), media_type="application/pdf", headers={"Content-Disposition": f"inline; filename={filename}"})


def _pdf_bytes(rows: List[dict], title: str, subtitle: str = "") -> bytes:
    buf = io.BytesIO()
    doc = SimpleDocTemplate(buf, pagesize=letter, leftMargin=0.4 * inch, rightMargin=0.4 * inch, topMargin=0.5 * inch, bottomMargin=0.5 * inch)
    story = [_p(title, 13, True, RED)]
    if subtitle:
        story.append(_p(f"Filters: {subtitle}", 8.5, True))
    story += [_p(f"{len(rows)} event{'s' if len(rows) != 1 else ''} · generated {now_iso()[:16].replace('T', ' ')} UTC · DEA PPAEMA readily-retrievable record", 8, color=GREY), Spacer(1, 8)]
    if not rows:
        story.append(_p("No controlled substance events match these filters.", 9, color=colors.grey))
    else:
        tbl = [[_p(h, 7, True) for h in ("Date / time", "Shift", "Event", "Drug", "Where", "Qty", "Control # / Lot #", "Signed by → accepted by", "Note")]]
        for e in rows:
            qty = e.get("qty") if e.get("qty") is not None else e.get("change")
            qtxt = f"{qty}" + (f" / exp {e['expected']}" if e.get("expected") is not None and e["kind"] == "custody_check" else "")
            people = " · ".join(x for x in [f"by {e['issued_by'] or e.get('custody_holder')}" if (e.get("issued_by") or e.get("custody_holder")) else None, f"accepted/witness {e['witness']}" if e.get("witness") else None, f"EMS #{e['incident_number']}" if e.get("incident_number") else None, f"wasted {e['waste_amount']}" if e.get("waste_amount") else None] if x)
            red = e.get("discrepancy") or e["kind"] in ("destruction", "waste", "custody_waste")
            tbl.append([_p(f"{e.get('date')} {e.get('time') or ''}", 7), _p(e.get("shift") or "", 7, True), _p(KIND_LABEL.get(e["kind"], e["kind"].replace("_", " ").title()), 7, True, RED if red else colors.black), _p(e.get("item_name") or "", 7, True), _p(_where(e), 7), _p(qtxt, 7),
                        _p(" / ".join(x for x in [e.get("control_number"), e.get("lot_number")] if x), 6.5), _p(people, 6.5), _p(e.get("note") or "", 6.5)])
        t = Table(tbl, colWidths=[0.85 * inch, 0.4 * inch, 0.8 * inch, 1.1 * inch, 1.0 * inch, 0.55 * inch, 0.9 * inch, 1.3 * inch, 0.8 * inch], repeatRows=1)
        t.setStyle(TableStyle(GRID))
        story.append(t)
        signed = [e for e in rows if e.get("signature") or e.get("witness_signature")]
        if signed:
            story += [Spacer(1, 12), _p("SIGNATURES", 10, True, GREEN), Spacer(1, 4)]
            for e in signed:
                srow = [[_p(f"{e.get('date')} {e.get('time') or ''} · {KIND_LABEL.get(e['kind'], e['kind'])} · {e.get('item_name')} · {_where(e)}", 7, True), _p(f"{e.get('issued_by') or e.get('custody_holder') or ''}", 7), _sig_img(e.get("signature"), 1.3 * inch, 0.45 * inch), _p(f"Witness {e.get('witness') or ''}", 7), _sig_img(e.get("witness_signature"), 1.3 * inch, 0.45 * inch)]]
                st = Table(srow, colWidths=[2.6 * inch, 1.1 * inch, 1.4 * inch, 1.1 * inch, 1.4 * inch])
                st.setStyle(TableStyle([("VALIGN", (0, 0), (-1, -1), "MIDDLE"), ("LINEBELOW", (0, 0), (-1, 0), 0.3, colors.HexColor("#cbd5e1"))]))
                story.append(st)
    doc.build(story)
    return buf.getvalue()

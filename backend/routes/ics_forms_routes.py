"""FEMA / NIMS ICS forms: cached PDFs, per-incident field values, filled-PDF export."""
import io
import json
from datetime import datetime, timezone
from pathlib import Path
from typing import Dict, Optional

import httpx
from urllib.parse import quote
from fastapi import APIRouter, Depends, HTTPException, UploadFile, File, Form
from fastapi.responses import FileResponse, StreamingResponse
from pydantic import BaseModel
from pypdf import PdfReader, PdfWriter

from auth import require_role
from features import feature_gate
from models import UserRole
from database import db
from tenant_utils import add_tenant_to_query

router = APIRouter(prefix="/tactical", tags=["ics-forms"], dependencies=[Depends(feature_gate("ics_forms", writes_only=True))])
OFFICERS = [UserRole.ADMIN, UserRole.BATTALION_CHIEF, UserRole.CAPTAIN, UserRole.LIEUTENANT]
BASE = "https://training.fema.gov/EMIWeb/IS/ICSResource/assets/ICS%20Forms//"
CACHE = Path(__file__).resolve().parent.parent / "cache" / "ics"

# FEMA / NIMS ICS forms (training.fema.gov ICS Resource Center) — code → (title, file name on the FEMA server)
ICS_FORMS = {
    "201": ("Incident Briefing", "ICS Form 201, Incident Briefing (v3).pdf"),
    "202": ("Incident Objectives", "ICS Form 202, Incident Objectives (v3.1).pdf"),
    "203": ("Organization Assignment List", "ICS Form 203, Organization Assignment List (v3).pdf"),
    "204": ("Assignment List", "ICS Form 204, Assignment List (v3.1).pdf"),
    "205": ("Incident Radio Communications Plan", "ICS Form 205, Incident Radio Communications Plan (v3.1).pdf"),
    "205A": ("Communications List", "ICS Form 205A, Communications List (v3).pdf"),
    "206": ("Medical Plan", "ICS Form 206, Medical Plan (v3).pdf"),
    "207": ("Incident Organization Chart", "ICS Form 207, Incident Organization Chart (v3).pdf"),
    "208": ("Safety Message / Plan", "ICS Form 208, Safety Message-Plan (v3.1).pdf"),
    "208HM": ("Site Safety and Control Plan (Hazmat)", "ICS Form 208HM, Site Safety and Control Plan (v3).pdf"),
    "209": ("Incident Status Summary", "ICS Form 209, Incident Status Summary (v3).pdf"),
    "210": ("Resource Status Change", "ICS Form 210, Resource Status Change (v3).pdf"),
    "211": ("Incident Check-In List", "ICS Form 211, Incident Check-In List (v3.1).pdf"),
    "213": ("General Message", "ICS Form 213, General Message (v3).pdf"),
    "213RR": ("Resource Request Message", "ICS Form 213RR, Resource Request Message (v3).pdf"),
    "214": ("Activity Log", "ICS Form 214, Activity Log (v3.1).pdf"),
    "215": ("Operational Planning Worksheet", "ICS Form 215, Operational Planning Worksheet (v3).pdf"),
    "215A": ("Incident Action Plan Safety Analysis", "ICS Form 215A, Incident Action Plan Safety Analysis (v3).pdf"),
    "217A": ("Communications Resource Availability Worksheet", "ICS Form 217A, Comm Resource Avail Worksheet (v3).pdf"),
    "218": ("Support Vehicle / Equipment Inventory", "ICS Form 218, Support Vehicle-Equipment Inventory (v3).pdf"),
    "219-1": ("T-Card — Header (Gray)", "ICS Form 219-1, T-Card (Gray) (v3).pdf"),
    "219-2": ("T-Card — Crew / Team (Green)", "ICS Form 219-2, T-Card (Green) (v3).pdf"),
    "219-3": ("T-Card — Engine (Rose)", "ICS Form 219-3, T-Card (Rose) (v3).pdf"),
    "219-4": ("T-Card — Helicopter (Blue)", "ICS Form 219-4, T-Card (Blue) (v3).pdf"),
    "219-5": ("T-Card — Personnel (White)", "ICS Form 219-5, T-Card (White) (v3).pdf"),
    "219-6": ("T-Card — Fixed-Wing (Orange)", "ICS Form 219-6, T-Card (Orange) (v3).pdf"),
    "219-7": ("T-Card — Equipment (Yellow)", "ICS Form 219-7, T-Card (Yellow) (v3).pdf"),
    "219-8": ("T-Card — Miscellaneous (Tan)", "ICS Form 219-8, T-Card (Tan) (v3).pdf"),
    "219-10": ("T-Card — Generic (Purple)", "ICS Form 219-10, T-Card (Purple) (v3).pdf"),
    "220": ("Air Operations Summary", "ICS Form 220, Air Operations Summary (v3).pdf"),
    "221": ("Demobilization Check-Out", "ics form 221, demobilization check-out (v3.1).pdf"),
    "225": ("Incident Personnel Performance Rating", "ICS Form 225, Incident Personnel Performance Rating (v3).pdf"),
    "230CG": ("Daily Meeting Schedule", "ICS Form 230CG, Daily Meeting Schedule (v3).pdf"),
    "233CG": ("Incident Open Action Tracker", "ICS Form 233CG, Incident Open Action Tracker (v3).pdf"),
    "260": ("Resource Order", "ICS Form 260, Resource Order.pdf"),
}


async def form_path(code: str) -> Path:
    if code not in ICS_FORMS:
        raise HTTPException(status_code=404, detail="Unknown ICS form")
    p = CACHE / f"ICS-{code}.pdf"
    if not p.exists() or p.stat().st_size < 10_000:
        CACHE.mkdir(parents=True, exist_ok=True)
        try:
            async with httpx.AsyncClient(timeout=60, follow_redirects=True, headers={"User-Agent": "BCStaffing360/1.0"}) as c:
                r = await c.get(BASE + quote(ICS_FORMS[code][1]))
                r.raise_for_status()
            p.write_bytes(r.content)
        except Exception as e:
            raise HTTPException(status_code=502, detail=f"Could not fetch ICS {code} from FEMA: {e}")
    return p


@router.get("/ics-forms")
async def list_forms(user: dict = Depends(require_role(OFFICERS))):
    return [{"code": c, "title": t} for c, (t, _) in ICS_FORMS.items()]


@router.get("/ics-forms/{code}/pdf")
async def form_pdf(code: str, user: dict = Depends(require_role(OFFICERS))):
    return FileResponse(str(await form_path(code)), media_type="application/pdf", headers={"Cache-Control": "private, max-age=86400"})


class FormValues(BaseModel):
    values: Dict[str, Optional[str]]


async def load_incident(incident_id: str, user: dict) -> dict:
    inc = await db.tactical_incidents.find_one(add_tenant_to_query({"id": incident_id}, user), {"_id": 0})
    if not inc:
        raise HTTPException(status_code=404, detail="Incident not found")
    return inc


def prefill(inc: dict, fields: dict, user: dict) -> dict:
    """Common header fields from the board when the form has never been saved."""
    now = datetime.now(timezone.utc)
    name = inc.get("address") or (f"Incident {inc['number']}" if inc.get("number") else "")
    out = {}
    for f in fields:
        low = f.lower()
        if "incident name" in low:
            out[f] = name
        elif low.startswith("date") and "time" not in low or low in ("date prepared", "date 1"):
            out[f] = inc.get("date") or now.date().isoformat()
        elif "prepared by" in low and "name" in low:
            out[f] = user.get("name") or ""
    return {**out, **org_fields(inc, fields)}


# ICS 201 box 9 (Current Organization) ← board command staff. Accountability has no 201 box, so it goes in the box-9 notes field.
ORG_FIELDS = {"Operations Section Chief_2": "operations", "Safety Officer": "safety", "Public Information Officer": "pio", "Liaison Officer": "pio"}


def org_fields(inc: dict, fields: dict) -> dict:
    pos = inc.get("ics_positions") or {}
    out = {}
    ic = (inc.get("command_unit") or {}).get("name") or inc.get("ic_name")
    if ic and "Incident Commanders" in fields:
        out["Incident Commanders"] = ic
    for f, key in ORG_FIELDS.items():
        if f in fields and pos.get(key, {}).get("name"):
            out[f] = pos[key]["name"]
    notes = next((f for f in fields if f.startswith("9 Current Organization")), None)
    if notes and pos.get("accountability", {}).get("name"):
        out[notes] = f"Accountability: {pos['accountability']['name']}"
    return out


def with_board_staff(inc: dict, values: dict, fields: dict) -> dict:
    """Saved form values win; blank org boxes are filled live from the board so a late Operations / Safety assignment still prints."""
    return {**{k: v for k, v in org_fields(inc, fields).items() if not values.get(k)}, **values}


@router.get("/incidents/{incident_id}/ics-forms")
async def incident_forms(incident_id: str, user: dict = Depends(require_role(OFFICERS))):
    await load_incident(incident_id, user)
    docs = db.tactical_ics_forms.find(add_tenant_to_query({"incident_id": incident_id}, user), {"_id": 0, "code": 1, "updated_at": 1, "updated_by": 1, "filled": 1})
    return [d async for d in docs]


@router.get("/incidents/{incident_id}/shared-ics-forms")
async def incident_shared_forms(incident_id: str, user: dict = Depends(require_role(OFFICERS))):
    """Shared ICS forms tagged to this board (for the board's ICS dialog and the AAR)."""
    await load_incident(incident_id, user)
    docs = db.shared_ics_forms.find(add_tenant_to_query({"incident_id": incident_id}, user), {"_id": 0, "values": 0}).sort("updated_at", -1)
    return [d async for d in docs]


@router.get("/incidents/{incident_id}/ics-forms/{code}")
async def get_form_values(incident_id: str, code: str, user: dict = Depends(require_role(OFFICERS))):
    inc = await load_incident(incident_id, user)
    if inc.get("locked"):
        raise HTTPException(status_code=423, detail="Worksheet is locked — ICS forms can't be opened until it is unlocked")
    doc = await db.tactical_ics_forms.find_one(add_tenant_to_query({"incident_id": incident_id, "code": code}, user), {"_id": 0})
    fields = PdfReader(str(await form_path(code))).get_fields() or {}
    if doc:
        return {**doc, "values": with_board_staff(inc, doc.get("values") or {}, fields)}
    return {"incident_id": incident_id, "code": code, "values": prefill(inc, fields, user), "prefilled": True}


@router.put("/incidents/{incident_id}/ics-forms/{code}")
async def save_form_values(incident_id: str, code: str, data: FormValues, user: dict = Depends(require_role(OFFICERS))):
    inc = await load_incident(incident_id, user)
    if inc.get("locked"):
        raise HTTPException(status_code=423, detail="Worksheet is locked")
    if code not in ICS_FORMS:
        raise HTTPException(status_code=404, detail="Unknown ICS form")
    values = {k: v for k, v in data.values.items() if v not in (None, "")}
    doc = {"incident_id": incident_id, "code": code, "title": ICS_FORMS[code][0], "values": values, "filled": len(values),
           "updated_at": datetime.now(timezone.utc).isoformat(), "updated_by": user.get("name"), "tenant_id": inc.get("tenant_id")}
    await db.tactical_ics_forms.update_one(add_tenant_to_query({"incident_id": incident_id, "code": code}, user), {"$set": doc}, upsert=True)
    return doc


@router.delete("/incidents/{incident_id}/ics-forms/{code}")
async def delete_form_values(incident_id: str, code: str, user: dict = Depends(require_role(OFFICERS))):
    inc = await load_incident(incident_id, user)
    if inc.get("locked"):
        raise HTTPException(status_code=423, detail="Worksheet is locked")
    r = await db.tactical_ics_forms.delete_one(add_tenant_to_query({"incident_id": incident_id, "code": code}, user))
    if not r.deleted_count:
        raise HTTPException(status_code=404, detail="Form not found")
    return {"deleted": True}


@router.get("/incidents/{incident_id}/ics-forms/{code}/filled.pdf")
async def filled_pdf(incident_id: str, code: str, user: dict = Depends(require_role(OFFICERS))):
    inc = await load_incident(incident_id, user)
    doc = await db.tactical_ics_forms.find_one(add_tenant_to_query({"incident_id": incident_id, "code": code}, user), {"_id": 0})
    reader = PdfReader(str(await form_path(code)))
    fields = reader.get_fields() or {}
    values = with_board_staff(inc, (doc or {}).get("values") or {}, fields) if doc else prefill(inc, fields, user)
    buf = build_filled(reader, values, (doc or {}).get("attachments"), (doc or {}).get("map_attachment_id"))
    fname = f"ICS-{code}-{inc.get('number', incident_id)}.pdf"
    return StreamingResponse(buf, media_type="application/pdf", headers={"Content-Disposition": f'inline; filename="{fname}"'})


# ---------- personal ICS forms (any signed-in member, not tied to an incident) ----------
import uuid
from auth import get_current_user


def build_filled(reader: PdfReader, values: dict, attachments: Optional[list] = None, map_id: Optional[str] = None) -> io.BytesIO:
    writer = PdfWriter()
    writer.append(reader)
    for page in writer.pages:
        writer.update_page_form_field_values(page, values, auto_regenerate=False)
    writer.set_need_appearances_writer(True)
    rest = stamp_map_sketch(writer, attachments or [], map_id)
    append_attachments(writer, rest)
    buf = io.BytesIO()
    writer.write(buf)
    buf.seek(0)
    return buf


# ICS 201 page 1, box 4 "Map/Sketch" — the fillable rectangle in PDF points (x0, y0, x1, y1)
MAP_BOX = (38.0, 259.0, 573.0, 670.0)


def load_image(data: bytes):
    from PIL import Image, ImageOps
    try:
        from pillow_heif import register_heif_opener  # iPhone / iPad camera-roll HEIC photos
        register_heif_opener()
    except ImportError:
        pass
    return ImageOps.exif_transpose(Image.open(io.BytesIO(data))).convert("RGB")


def stamp_map_sketch(writer: PdfWriter, attachments: list, map_id: Optional[str] = None) -> list:
    """Place the chosen (or first) photo / sketch inside box 4 on page 1 (fit, centred). Returns the attachments still to append as pages."""
    images = [a for a in attachments if (a.get("content_type") or "") != "application/pdf"]
    first = next((a for a in images if a["id"] == map_id), None) or (images[0] if images else None)
    if not first or not writer.pages:
        return attachments
    try:
        from pypdf import Transformation
        data, _ = get_object(first["storage_path"])
        img = load_image(data)
        pg = io.BytesIO()
        img.save(pg, format="PDF", resolution=72)  # 1 px = 1 pt so the overlay page equals the image size
        overlay = PdfReader(pg).pages[0]
        iw, ih = float(overlay.mediabox.width), float(overlay.mediabox.height)
        bx0, by0, bx1, by1 = MAP_BOX
        bw, bh = bx1 - bx0 - 6, by1 - by0 - 6
        s = min(bw / iw, bh / ih)
        tx = bx0 + 3 + (bw - iw * s) / 2
        ty = by0 + 3 + (bh - ih * s) / 2
        writer.pages[0].merge_transformed_page(overlay, Transformation().scale(s, s).translate(tx, ty))
        return [a for a in attachments if a is not first]
    except Exception as e:
        print(f"ICS 201 map stamp skipped ({first.get('name')}): {e}")
        return attachments


# ---------- ICS 201 map / sketch attachments (photo or PDF) — stored in Emergent Object Storage ----------
from routes.platform_routes import put_object, get_object

ATTACH_CODE = "201"
ATTACH_TYPES = {"application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/heic": "heic", "image/heif": "heif"}
ATTACH_MAX = 10 * 1024 * 1024
ATTACH_LIMIT = 6


def append_attachments(writer: PdfWriter, attachments: list) -> None:
    """Sketch photos become full pages, attached PDFs are merged in — so print / AAR output carries the map."""
    for a in attachments:
        try:
            data, ctype = get_object(a["storage_path"])
            if (a.get("content_type") or ctype) == "application/pdf":
                writer.append(PdfReader(io.BytesIO(data)))
            else:
                img = load_image(data)
                pg = io.BytesIO()
                img.save(pg, format="PDF", resolution=150)
                writer.append(PdfReader(pg))
        except Exception as e:  # never let a bad attachment break the form export
            print(f"ICS attachment skipped ({a.get('name')}): {e}")


async def attach_target(scope: str, ref: str, user: dict, write: bool = True):
    """Resolve where an ICS 201's attachments live: incident board form, personal form or shared form. Returns (collection, query, doc)."""
    if scope == "incident":
        inc = await load_incident(ref, user)
        if write and user.get("role") not in OFFICERS:
            raise HTTPException(status_code=403, detail="Officers only")
        if write and inc.get("locked"):
            raise HTTPException(status_code=423, detail="Worksheet is locked")
        q = add_tenant_to_query({"incident_id": ref, "code": ATTACH_CODE}, user)
        doc = await db.tactical_ics_forms.find_one(q, {"_id": 0})
        if not doc:
            now = datetime.now(timezone.utc).isoformat()
            doc = {"incident_id": ref, "code": ATTACH_CODE, "title": ICS_FORMS[ATTACH_CODE][0], "values": {}, "filled": 0, "tenant_id": inc.get("tenant_id"),
                   "updated_at": now, "updated_by": user.get("name"), "attachments": []}
            if write:
                await db.tactical_ics_forms.insert_one(dict(doc))
        return db.tactical_ics_forms, q, doc
    if scope == "personal":
        doc = await my_doc(ref, user)
        return db.personal_ics_forms, {"id": ref, "user_id": user.get("id")}, doc
    if scope == "shared":
        doc = await shared_doc(ref, user)
        if write and (doc.get("locked") or doc.get("board_locked")):
            raise HTTPException(status_code=423, detail="This shared form is locked")
        return db.shared_ics_forms, add_tenant_to_query({"id": ref}, user), doc
    raise HTTPException(status_code=404, detail="Unknown scope")


def attach_public(a: dict) -> dict:
    out = {k: a.get(k) for k in ("id", "name", "content_type", "size", "uploaded_by", "uploaded_at")}
    out["editable"] = bool(a.get("sketch"))  # drawn in the app → can be reopened with its stamps still movable
    return out


@router.get("/ics-attachments/{scope}/{ref}")
async def list_attachments(scope: str, ref: str, user: dict = Depends(get_current_user)):
    _, _, doc = await attach_target(scope, ref, user, write=False)
    items = [attach_public(a) for a in doc.get("attachments") or []]
    images = [a for a in items if a["content_type"] != "application/pdf"]
    chosen = next((a["id"] for a in images if a["id"] == doc.get("map_attachment_id")), images[0]["id"] if images else None)
    return {"items": items, "map_id": chosen}


@router.post("/ics-attachments/{scope}/{ref}/{att_id}/map")
async def choose_map_attachment(scope: str, ref: str, att_id: str, user: dict = Depends(get_current_user)):
    """Pick which photo / sketch fills box 4 on the ICS 201."""
    coll, q, doc = await attach_target(scope, ref, user)
    att = next((a for a in doc.get("attachments") or [] if a["id"] == att_id), None)
    if not att or att.get("content_type") == "application/pdf":
        raise HTTPException(status_code=400, detail="Pick a photo or sketch (PDFs print as extra pages)")
    upd = {"map_attachment_id": att_id, "updated_at": datetime.now(timezone.utc).isoformat(), "updated_by": user.get("name")}
    if scope == "shared":
        upd["activity"] = log_activity(doc, user, "attach", text=f"Set {att['name']} as the box 4 map")
    await coll.update_one(q, {"$set": upd})
    return {"map_id": att_id}


@router.post("/ics-attachments/{scope}/{ref}")
async def upload_attachment(scope: str, ref: str, file: UploadFile = File(...), sketch: Optional[str] = Form(None), user: dict = Depends(get_current_user)):
    coll, q, doc = await attach_target(scope, ref, user)
    if doc.get("code") != ATTACH_CODE:
        raise HTTPException(status_code=400, detail="Map / sketch attachments are only available on ICS 201")
    ctype = (file.content_type or "").lower()
    if ctype not in ATTACH_TYPES:
        raise HTTPException(status_code=400, detail="Upload a PDF or a photo (JPG, PNG, HEIC, WebP)")
    if len(doc.get("attachments") or []) >= ATTACH_LIMIT:
        raise HTTPException(status_code=400, detail=f"Up to {ATTACH_LIMIT} attachments per ICS 201")
    data = await file.read()
    if len(data) > ATTACH_MAX:
        raise HTTPException(status_code=400, detail="File too large — 10 MB max")
    att_id = str(uuid.uuid4())
    path = f"bc-staffing/ics201/{get_tenant_id(user) or 'default'}/{scope}-{ref}/{att_id}.{ATTACH_TYPES[ctype]}"
    try:
        put_object(path, data, ctype)
    except Exception as e:
        raise HTTPException(status_code=502, detail=f"Could not store the file: {e}")
    att = {"id": att_id, "name": (file.filename or f"sketch.{ATTACH_TYPES[ctype]}")[:120], "content_type": ctype, "size": len(data), "storage_path": path,
           "uploaded_by": user.get("name"), "uploaded_at": datetime.now(timezone.utc).isoformat()}
    if sketch:
        if len(sketch) > 400_000:
            raise HTTPException(status_code=400, detail="Sketch has too many strokes to keep editable — it was not saved")
        try:
            att["sketch"] = json.loads(sketch)
        except ValueError:
            raise HTTPException(status_code=400, detail="Bad sketch data")
    await coll.update_one(q, {"$push": {"attachments": att}, "$set": {"updated_at": att["uploaded_at"], "updated_by": user.get("name"),
                                                                     **({"activity": log_activity(doc, user, "attach", text=f"Attached {att['name']}")} if scope == "shared" else {})}})
    return attach_public(att)


@router.get("/ics-attachments/{scope}/{ref}/{att_id}")
async def download_attachment(scope: str, ref: str, att_id: str, user: dict = Depends(get_current_user)):
    coll = {"incident": db.tactical_ics_forms, "personal": db.personal_ics_forms, "shared": db.shared_ics_forms}.get(scope)
    if coll is None:
        raise HTTPException(status_code=404, detail="Unknown scope")
    q = add_tenant_to_query({"incident_id": ref, "code": ATTACH_CODE}, user) if scope == "incident" else ({"id": ref, "user_id": user.get("id")} if scope == "personal" else add_tenant_to_query({"id": ref}, user))
    doc = await coll.find_one(q, {"_id": 0, "attachments": 1})
    att = next((a for a in (doc or {}).get("attachments") or [] if a["id"] == att_id), None)
    if not att:
        raise HTTPException(status_code=404, detail="Attachment not found")
    data, ctype = get_object(att["storage_path"])
    return StreamingResponse(io.BytesIO(data), media_type=att.get("content_type") or ctype, headers={"Content-Disposition": f'inline; filename="{att["name"]}"'})


@router.get("/ics-attachments/{scope}/{ref}/{att_id}/sketch")
async def attachment_sketch(scope: str, ref: str, att_id: str, user: dict = Depends(get_current_user)):
    """Strokes + stamps of a sketch drawn in the app, so the pad can reopen it editable."""
    _coll, _q, doc = await attach_target(scope, ref, user, write=False)
    att = next((a for a in doc.get("attachments") or [] if a["id"] == att_id), None)
    if not att or not att.get("sketch"):
        raise HTTPException(status_code=404, detail="This attachment was not drawn in the app")
    return att["sketch"]


@router.delete("/ics-attachments/{scope}/{ref}/{att_id}")
async def delete_attachment(scope: str, ref: str, att_id: str, user: dict = Depends(get_current_user)):
    coll, q, doc = await attach_target(scope, ref, user)
    if not any(a["id"] == att_id for a in doc.get("attachments") or []):
        raise HTTPException(status_code=404, detail="Attachment not found")
    gone = next(a for a in doc.get("attachments") or [] if a["id"] == att_id)
    await coll.update_one(q, {"$pull": {"attachments": {"id": att_id}}, "$set": {"updated_at": datetime.now(timezone.utc).isoformat(), "updated_by": user.get("name"),
                                                                                **({"activity": log_activity(doc, user, "detach", text=f"Removed {gone['name']}")} if scope == "shared" else {})}})
    return {"deleted": True}


class NewPersonalForm(BaseModel):
    code: str


@router.get("/ics-forms-catalog")
async def catalog(user: dict = Depends(get_current_user)):
    return [{"code": c, "title": t} for c, (t, _) in ICS_FORMS.items()]


@router.get("/ics-forms-catalog/{code}/pdf")
async def catalog_pdf(code: str, user: dict = Depends(get_current_user)):
    return FileResponse(str(await form_path(code)), media_type="application/pdf", headers={"Cache-Control": "private, max-age=86400"})


@router.post("/personal-ics-forms")
async def create_personal(data: NewPersonalForm, user: dict = Depends(get_current_user)):
    if data.code not in ICS_FORMS:
        raise HTTPException(status_code=404, detail="Unknown ICS form")
    fields = PdfReader(str(await form_path(data.code))).get_fields() or {}
    now = datetime.now(timezone.utc).isoformat()
    doc = {"id": str(uuid.uuid4()), "user_id": user.get("id"), "tenant_id": user.get("tenant_id"), "code": data.code, "title": ICS_FORMS[data.code][0],
           "values": prefill({"address": "", "number": "", "date": now[:10]}, fields, user), "filled": 0, "created_at": now, "updated_at": now, "updated_by": user.get("name")}
    doc["values"] = {k: v for k, v in doc["values"].items() if v}
    await db.personal_ics_forms.insert_one(dict(doc))
    doc.pop("_id", None)
    return doc


@router.get("/personal-ics-forms")
async def my_forms(user: dict = Depends(get_current_user)):
    mine = [d async for d in db.personal_ics_forms.find({"user_id": user.get("id")}, {"_id": 0, "values": 0}).sort("updated_at", -1)]
    on_incidents = [d async for d in db.tactical_ics_forms.find({"tenant_id": user.get("tenant_id"), "updated_by": user.get("name")}, {"_id": 0, "values": 0}).sort("updated_at", -1)]
    for d in on_incidents:
        inc = await db.tactical_incidents.find_one({"id": d["incident_id"]}, {"_id": 0, "number": 1, "address": 1, "locked": 1})
        d["incident"] = inc
    return {"personal": mine, "incidents": on_incidents}


async def my_doc(doc_id: str, user: dict) -> dict:
    doc = await db.personal_ics_forms.find_one({"id": doc_id, "user_id": user.get("id")}, {"_id": 0})
    if not doc:
        raise HTTPException(status_code=404, detail="Form not found")
    return doc


@router.get("/personal-ics-forms/{doc_id}")
async def get_personal(doc_id: str, user: dict = Depends(get_current_user)):
    return await my_doc(doc_id, user)


@router.put("/personal-ics-forms/{doc_id}")
async def save_personal(doc_id: str, data: FormValues, user: dict = Depends(get_current_user)):
    await my_doc(doc_id, user)
    values = {k: v for k, v in data.values.items() if v not in (None, "")}
    upd = {"values": values, "filled": len(values), "updated_at": datetime.now(timezone.utc).isoformat(), "updated_by": user.get("name")}
    await db.personal_ics_forms.update_one({"id": doc_id, "user_id": user.get("id")}, {"$set": upd})
    return {"id": doc_id, **upd}


@router.delete("/personal-ics-forms/{doc_id}")
async def delete_personal(doc_id: str, user: dict = Depends(get_current_user)):
    await my_doc(doc_id, user)
    await db.personal_ics_forms.delete_one({"id": doc_id, "user_id": user.get("id")})
    return {"deleted": True}


@router.get("/personal-ics-forms/{doc_id}/filled.pdf")
async def personal_filled(doc_id: str, user: dict = Depends(get_current_user)):
    doc = await my_doc(doc_id, user)
    buf = build_filled(PdfReader(str(await form_path(doc["code"]))), doc.get("values") or {}, doc.get("attachments"), doc.get("map_attachment_id"))
    return StreamingResponse(buf, media_type="application/pdf", headers={"Content-Disposition": f'inline; filename="ICS-{doc["code"]}.pdf"'})


# ---------- shared ICS forms (department-wide, tagged to an incident, anyone can edit) ----------
from tenant_utils import get_tenant_id

LIST_PROJ = {"_id": 0, "values": 0}


class NewSharedForm(BaseModel):
    code: Optional[str] = None
    from_personal_id: Optional[str] = None
    incident_id: Optional[str] = None
    incident_label: Optional[str] = None


class SharedPatch(BaseModel):
    values: Dict[str, Optional[str]]
    patch: bool = True


def is_officer(user: dict) -> bool:
    return user.get("role") in OFFICERS


@router.get("/shared-ics-forms/incidents")
async def shared_incident_choices(user: dict = Depends(get_current_user)):
    """Tactical incidents any member may tag a shared form to (officers-only list_incidents is too strict here)."""
    proj = {"_id": 0, "id": 1, "number": 1, "address": 1, "incident_type": 1, "date": 1, "status": 1}
    docs = await db.tactical_incidents.find(add_tenant_to_query({}, user), proj).sort("created_at", -1).to_list(40)
    return docs


@router.get("/shared-ics-forms")
async def shared_list(incident_id: Optional[str] = None, user: dict = Depends(get_current_user)):
    q = add_tenant_to_query({"incident_id": incident_id} if incident_id else {}, user)
    docs = [d async for d in db.shared_ics_forms.find(q, LIST_PROJ).sort("updated_at", -1)]
    for d in docs:
        d["can_delete"] = is_officer(user) or d.get("created_by_id") == user.get("id")
    return docs


@router.post("/shared-ics-forms")
async def shared_create(data: NewSharedForm, user: dict = Depends(get_current_user)):
    now = datetime.now(timezone.utc).isoformat()
    values, code, atts = {}, data.code, []
    if data.from_personal_id:
        src = await my_doc(data.from_personal_id, user)
        code, values, atts = src["code"], src.get("values") or {}, src.get("attachments") or []
    if code not in ICS_FORMS:
        raise HTTPException(status_code=404, detail="Unknown ICS form")
    inc = await db.tactical_incidents.find_one(add_tenant_to_query({"id": data.incident_id}, user), {"_id": 0, "number": 1, "address": 1}) if data.incident_id else None
    label = (data.incident_label or "").strip() or (f"#{inc['number']} · {inc.get('address') or 'Incident'}" if inc else "")
    if not label:
        raise HTTPException(status_code=400, detail="Pick an incident or type an incident name")
    if not values:
        fields = PdfReader(str(await form_path(code))).get_fields() or {}
        values = {k: v for k, v in prefill({"address": inc.get("address") if inc else label, "number": inc.get("number") if inc else "", "date": now[:10]}, fields, user).items() if v}
    doc = {"id": str(uuid.uuid4()), "tenant_id": get_tenant_id(user), "code": code, "title": ICS_FORMS[code][0], "values": values, "filled": len(values),
           "incident_id": inc and data.incident_id, "incident_label": label, "created_by_id": user.get("id"), "created_by": user.get("name"),
           "created_at": now, "updated_at": now, "updated_by": user.get("name"), "attachments": atts,
           "activity": [{"at": now, "by": user.get("name"), "by_id": user.get("id"), "kind": "shared", "fields": [],
                         "text": f"Shared {'from My ICS Forms' if data.from_personal_id else 'as a new form'} for {label}"}]}
    await db.shared_ics_forms.insert_one(dict(doc))
    if data.from_personal_id:
        await db.personal_ics_forms.delete_one({"id": data.from_personal_id, "user_id": user.get("id")})
    doc["can_delete"] = True
    return doc


async def shared_doc(doc_id: str, user: dict) -> dict:
    doc = await db.shared_ics_forms.find_one(add_tenant_to_query({"id": doc_id}, user), {"_id": 0})
    if not doc:
        raise HTTPException(status_code=404, detail="Shared form not found")
    doc["can_delete"] = is_officer(user) or doc.get("created_by_id") == user.get("id")
    doc["can_lock"] = doc["can_delete"]
    if doc.get("incident_id"):
        inc = await db.tactical_incidents.find_one({"id": doc["incident_id"]}, {"_id": 0, "locked": 1})
        doc["board_locked"] = bool(inc and inc.get("locked"))
    return doc


class LockShared(BaseModel):
    locked: bool


ACTIVITY_MAX = 300


def log_activity(doc: dict, user: dict, kind: str, fields: Optional[list] = None, text: Optional[str] = None) -> list:
    """Who-changed-what trail on a shared form. Edits by the same person within 90 s collapse into one entry."""
    now = datetime.now(timezone.utc)
    trail = list(doc.get("activity") or [])
    if kind == "edit" and trail:
        last = trail[-1]
        try:
            recent = (now - datetime.fromisoformat(last["at"])).total_seconds() < 90
        except Exception:
            recent = False
        if last.get("kind") == "edit" and last.get("by_id") == user.get("id") and recent:
            merged = {f["name"]: f for f in last.get("fields") or []}
            for f in fields or []:
                if f["name"] in merged:
                    merged[f["name"]]["to"] = f["to"]
                else:
                    merged[f["name"]] = f
            last["fields"] = list(merged.values())
            last["at"] = now.isoformat()
            return trail[-ACTIVITY_MAX:]
    trail.append({"at": now.isoformat(), "by": user.get("name"), "by_id": user.get("id"), "kind": kind, "fields": fields or [], "text": text})
    return trail[-ACTIVITY_MAX:]


@router.post("/shared-ics-forms/{doc_id}/lock")
async def shared_lock(doc_id: str, data: LockShared, user: dict = Depends(get_current_user)):
    """Sharer or an officer freezes the form once it's final; same people can unlock."""
    doc = await shared_doc(doc_id, user)
    if not doc["can_lock"]:
        raise HTTPException(status_code=403, detail="Only the person who shared this form or an officer can lock it")
    upd = {"locked": data.locked, "lock": {"by": user.get("name"), "at": datetime.now(timezone.utc).isoformat()} if data.locked else None}
    upd["activity"] = log_activity(doc, user, "lock" if data.locked else "unlock", text="Locked the form" if data.locked else "Unlocked the form")
    await db.shared_ics_forms.update_one(add_tenant_to_query({"id": doc_id}, user), {"$set": upd})
    return {"id": doc_id, **upd}


@router.get("/shared-ics-forms/{doc_id}")
async def shared_get(doc_id: str, user: dict = Depends(get_current_user)):
    return await shared_doc(doc_id, user)


@router.put("/shared-ics-forms/{doc_id}")
async def shared_save(doc_id: str, data: SharedPatch, user: dict = Depends(get_current_user)):
    """Merge only the fields this editor changed so two people typing at once don't wipe each other's entries."""
    doc = await shared_doc(doc_id, user)
    if doc.get("locked"):
        raise HTTPException(status_code=423, detail=f"This shared form was locked by {(doc.get('lock') or {}).get('by', 'an officer')} — unlock it to make changes")
    if doc.get("board_locked"):
        raise HTTPException(status_code=423, detail="The command board this form is tagged to is locked")
    values = dict(doc.get("values") or {}) if data.patch else {}
    changes = []
    for k, v in data.values.items():
        old = values.get(k, "")
        new = "" if v in (None, "") else v
        if str(old) != str(new):
            changes.append({"name": k, "from": str(old)[:200], "to": str(new)[:200]})
        if v in (None, ""):
            values.pop(k, None)
        else:
            values[k] = v
    upd = {"values": values, "filled": len(values), "updated_at": datetime.now(timezone.utc).isoformat(), "updated_by": user.get("name")}
    if changes:
        upd["activity"] = log_activity(doc, user, "edit", fields=changes)
    await db.shared_ics_forms.update_one(add_tenant_to_query({"id": doc_id}, user), {"$set": upd})
    return {"id": doc_id, **upd}


@router.delete("/shared-ics-forms/{doc_id}")
async def shared_delete(doc_id: str, user: dict = Depends(get_current_user)):
    doc = await shared_doc(doc_id, user)
    if not doc["can_delete"]:
        raise HTTPException(status_code=403, detail="Only the person who shared this form or an officer can delete it")
    await db.shared_ics_forms.delete_one(add_tenant_to_query({"id": doc_id}, user))
    return {"deleted": True}


@router.get("/shared-ics-forms/{doc_id}/filled.pdf")
async def shared_filled(doc_id: str, user: dict = Depends(get_current_user)):
    doc = await shared_doc(doc_id, user)
    buf = build_filled(PdfReader(str(await form_path(doc["code"]))), doc.get("values") or {}, doc.get("attachments"), doc.get("map_attachment_id"))
    return StreamingResponse(buf, media_type="application/pdf", headers={"Content-Disposition": f'inline; filename="ICS-{doc["code"]}-shared.pdf"'})

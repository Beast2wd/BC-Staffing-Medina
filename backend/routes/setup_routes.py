"""Department setup: roster import with preview, logo, and the go-live checklist for Super Admin."""
import base64
import uuid
from typing import List, Optional

from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile
from pydantic import BaseModel, Field

from auth import get_current_user, require_super_admin
from database import db
from models import UserRole
from services.roster_import import commit_rows, parse_file, validate_rows

router = APIRouter(tags=["Department Setup"])
MAX_ROSTER = 5 * 1024 * 1024


async def _target(user: dict, tenant_id: Optional[str]) -> str:
    """Super Admin may target any department; a department admin only their own."""
    if user.get("_is_super_admin"):
        tid = tenant_id or user.get("_tenant_id") or user.get("tenant_id")
    elif user.get("role") == UserRole.ADMIN:
        tid = user.get("_tenant_id") or user.get("tenant_id")
        if tenant_id and tenant_id != tid:
            raise HTTPException(status_code=403, detail="Not allowed")
    else:
        raise HTTPException(status_code=403, detail="Only admins can import the roster")
    if not tid or not await db.tenants.find_one({"id": tid}, {"_id": 1}):
        raise HTTPException(status_code=404, detail="Department not found")
    return tid


@router.post("/roster/preview")
async def roster_preview(file: UploadFile = File(...), tenant_id: Optional[str] = Query(None), user: dict = Depends(get_current_user)):
    tid = await _target(user, tenant_id)
    name = (file.filename or "").lower()
    if not name.endswith((".csv", ".xlsx", ".xlsm")):
        raise HTTPException(status_code=400, detail="Upload an Excel (.xlsx) or CSV file")
    data = await file.read(MAX_ROSTER + 1)
    if len(data) > MAX_ROSTER:
        raise HTTPException(status_code=400, detail="File too large — 5 MB max")
    try:
        rows = parse_file(name, data)
    except Exception:
        raise HTTPException(status_code=400, detail="Couldn't read that file. Save it as .xlsx or .csv and try again")
    if not rows:
        raise HTTPException(status_code=400, detail="No rows found. The first row should be the column headings")
    if len(rows) > 2000:
        raise HTTPException(status_code=400, detail="Up to 2,000 members per import")
    return await validate_rows(tid, rows)


class RowsIn(BaseModel):
    rows: List[dict] = Field(max_length=2000)


@router.post("/roster/validate")
async def roster_validate(body: RowsIn, tenant_id: Optional[str] = Query(None), user: dict = Depends(get_current_user)):
    return await validate_rows(await _target(user, tenant_id), body.rows)


@router.post("/roster/commit")
async def roster_commit(body: RowsIn, tenant_id: Optional[str] = Query(None), user: dict = Depends(get_current_user)):
    tid = await _target(user, tenant_id)
    r = await commit_rows(tid, body.rows, user.get("name") or "admin")
    if not r["ok"]:
        raise HTTPException(status_code=400, detail=f"Fix the {r['errors']} row(s) with errors first")
    return r


class LogoIn(BaseModel):
    data_url: str = Field(max_length=1_500_000)


@router.put("/platform/tenants/{tenant_id}/logo")
async def set_logo(tenant_id: str, body: LogoIn, _: dict = Depends(require_super_admin())):
    head, _, b64 = body.data_url.partition(",")
    if head not in ("data:image/png;base64", "data:image/jpeg;base64", "data:image/webp;base64"):
        raise HTTPException(status_code=400, detail="Upload a PNG, JPG or WebP image")
    try:
        if len(base64.b64decode(b64, validate=True)) > 1024 * 1024:
            raise HTTPException(status_code=400, detail="Logo must be under 1 MB")
    except ValueError:
        raise HTTPException(status_code=400, detail="That image couldn't be read")
    r = await db.tenants.update_one({"id": tenant_id}, {"$set": {"settings.logo_url": body.data_url}})
    if not r.matched_count:
        raise HTTPException(status_code=404, detail="Tenant not found")
    return {"ok": True}


async def setup_status(tid: str) -> dict:
    t = await db.tenants.find_one({"id": tid}, {"_id": 0, "name": 1, "settings": 1}) or {}
    st = t.get("settings") or {}
    q = {"tenant_id": tid}
    people = await db.personnel.count_documents({**q, "is_active": {"$ne": False}})
    with_email = await db.personnel.count_documents({**q, "is_active": {"$ne": False}, "contact_email": {"$nin": [None, ""]}})
    stations = await db.stations.count_documents(q)
    apparatus = sum([len(x.get("apparatus") or []) async for x in db.stations.find(q, {"_id": 0, "apparatus": 1})])
    admins = await db.users.count_documents({**q, "role": UserRole.ADMIN, "is_super_admin": {"$ne": True}})
    signed_in = await db.users.count_documents({**q, "last_login": {"$nin": [None, ""]}})
    docs = await db.documents.count_documents({**q, "archived": {"$ne": True}})
    sched = bool((st.get("shift_schedule") or {}).get("patterns"))
    items = [
        ("logo", "Department logo", bool(st.get("logo_url")), "Uploaded" if st.get("logo_url") else "Not uploaded", True, "branding"),
        ("email_name", "Email display name", bool((st.get("email_branding") or {}).get("display_name")), (st.get("email_branding") or {}).get("display_name") or "Not set", True, "branding"),
        ("stations", "Stations", stations > 0, f"{stations} station{'s' if stations != 1 else ''}", True, "structure"),
        ("apparatus", "Apparatus", apparatus > 0, f"{apparatus} apparatus", True, "structure"),
        ("schedule", "Shift schedule", sched, "Set" if sched else "Not set", True, "structure"),
        ("modules", "Modules reviewed", bool(st.get("modules_reviewed")), "Reviewed" if st.get("modules_reviewed") else "Not reviewed", True, "modules"),
        ("roster", "Roster imported", people > 0, f"{people} members", True, "roster"),
        ("emails", "Member emails", people > 0 and with_email >= 0.9 * people, f"{with_email} of {people} have an email", True, "roster"),
        ("admin", "Department admin account", admins > 0, f"{admins} admin{'s' if admins != 1 else ''}", True, "roster"),
        ("documents", "First documents posted", docs > 0, f"{docs} document{'s' if docs != 1 else ''}", False, "golive"),
        ("signins", "Members signed in", signed_in > 0, f"{signed_in} signed in", False, "golive"),
    ]
    rows = [{"key": k, "label": label, "done": done, "detail": d, "required": req, "step": step} for k, label, done, d, req, step in items]
    req = [r for r in rows if r["required"]]
    done = sum(1 for r in req if r["done"])
    return {"tenant_id": tid, "name": t.get("name"), "items": rows, "done": done, "required": len(req), "percent": round(100 * done / len(req)), "ready": done == len(req)}


@router.get("/platform/tenants/{tenant_id}/setup-status")
async def tenant_setup_status(tenant_id: str, _: dict = Depends(require_super_admin())):
    if not await db.tenants.find_one({"id": tenant_id}, {"_id": 1}):
        raise HTTPException(status_code=404, detail="Tenant not found")
    return await setup_status(tenant_id)


@router.get("/platform/setup-overview")
async def setup_overview(_: dict = Depends(require_super_admin())):
    out = {}
    async for t in db.tenants.find({}, {"_id": 0, "id": 1}):
        s = await setup_status(t["id"])
        out[t["id"]] = {"percent": s["percent"], "ready": s["ready"], "done": s["done"], "required": s["required"]}
    return out


# ---------- Super Admin: stations, battalions and apparatus for one department ----------

class BattalionIn(BaseModel):
    battalion_number: str = Field(min_length=1, max_length=20)
    name: str = Field(min_length=1, max_length=80)


class StationIn(BaseModel):
    station_number: str = Field(min_length=1, max_length=20)
    name: str = Field(default="", max_length=80)
    battalion_id: str
    address: str = Field(default="", max_length=200)
    minimum_staffing: int = Field(default=3, ge=0, le=50)
    apparatus: List[str] = Field(default=[], max_length=30)


async def _tenant_or_404(tid: str):
    if not await db.tenants.find_one({"id": tid}, {"_id": 1}):
        raise HTTPException(status_code=404, detail="Tenant not found")


@router.get("/platform/tenants/{tenant_id}/structure")
async def get_structure(tenant_id: str, _: dict = Depends(require_super_admin())):
    await _tenant_or_404(tenant_id)
    bats = await db.battalions.find({"tenant_id": tenant_id}, {"_id": 0}).sort("battalion_number", 1).to_list(100)
    sts = await db.stations.find({"tenant_id": tenant_id}, {"_id": 0}).to_list(500)
    counts = {g["_id"]: g["n"] async for g in db.personnel.aggregate([{"$match": {"tenant_id": tenant_id, "is_active": {"$ne": False}}}, {"$group": {"_id": "$station_id", "n": {"$sum": 1}}}])}
    sts.sort(key=lambda s: (len(s.get("station_number", "")), s.get("station_number", "")))
    return {"battalions": bats, "stations": [{**s, "personnel": counts.get(s["id"], 0)} for s in sts]}


@router.post("/platform/tenants/{tenant_id}/battalions")
async def add_battalion(tenant_id: str, body: BattalionIn, _: dict = Depends(require_super_admin())):
    await _tenant_or_404(tenant_id)
    if await db.battalions.find_one({"tenant_id": tenant_id, "battalion_number": body.battalion_number.strip()}, {"_id": 1}):
        raise HTTPException(status_code=400, detail="That battalion number already exists")
    doc = {"id": str(uuid.uuid4()), "tenant_id": tenant_id, "battalion_number": body.battalion_number.strip(), "name": body.name.strip(), "chief_payroll": None}
    await db.battalions.insert_one(dict(doc))
    return doc


def _clean_station(body: StationIn) -> dict:
    rigs = list(dict.fromkeys(a.strip()[:40] for a in body.apparatus if a.strip()))
    return {"station_number": body.station_number.strip(), "name": body.name.strip() or f"Station {body.station_number.strip()}", "battalion_id": body.battalion_id,
            "address": body.address.strip(), "minimum_staffing": body.minimum_staffing, "apparatus": rigs}


async def _check_station(tenant_id: str, body: StationIn, station_id: Optional[str] = None):
    if not await db.battalions.find_one({"tenant_id": tenant_id, "id": body.battalion_id}, {"_id": 1}):
        raise HTTPException(status_code=400, detail="Pick a battalion")
    dup = await db.stations.find_one({"tenant_id": tenant_id, "station_number": body.station_number.strip(), "id": {"$ne": station_id}}, {"_id": 1})
    if dup:
        raise HTTPException(status_code=400, detail=f"Station {body.station_number.strip()} already exists")


@router.post("/platform/tenants/{tenant_id}/stations")
async def add_station(tenant_id: str, body: StationIn, _: dict = Depends(require_super_admin())):
    await _tenant_or_404(tenant_id)
    await _check_station(tenant_id, body)
    doc = {"id": str(uuid.uuid4()), "tenant_id": tenant_id, **_clean_station(body)}
    await db.stations.insert_one(dict(doc))
    return doc


@router.put("/platform/tenants/{tenant_id}/stations/{station_id}")
async def edit_station(tenant_id: str, station_id: str, body: StationIn, _: dict = Depends(require_super_admin())):
    await _check_station(tenant_id, body, station_id)
    r = await db.stations.update_one({"tenant_id": tenant_id, "id": station_id}, {"$set": _clean_station(body)})
    if not r.matched_count:
        raise HTTPException(status_code=404, detail="Station not found")
    return await db.stations.find_one({"id": station_id}, {"_id": 0})


@router.delete("/platform/tenants/{tenant_id}/stations/{station_id}")
async def remove_station(tenant_id: str, station_id: str, _: dict = Depends(require_super_admin())):
    """Same rule as the department's own Stations screen: only when nobody is assigned."""
    n = await db.personnel.count_documents({"tenant_id": tenant_id, "station_id": station_id, "is_active": True})
    if n:
        raise HTTPException(status_code=400, detail=f"{n} member{'s are' if n != 1 else ' is'} still assigned to this station. Reassign them first.")
    r = await db.stations.delete_one({"tenant_id": tenant_id, "id": station_id})
    if not r.deleted_count:
        raise HTTPException(status_code=404, detail="Station not found")
    return {"ok": True}

"""Training: fire (ISO) and EMS training hours, classes and certifications with expiration reminders."""
import uuid
from datetime import date, datetime, timezone
from typing import List, Literal, Optional

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException
from pydantic import BaseModel, Field

from auth import get_current_user
from database import db
from models import UserRole
from tenant_utils import add_tenant_to_query, get_tenant_id

router = APIRouter(prefix="/training", tags=["Training"])

OFFICER_ROLES = (UserRole.ADMIN, UserRole.BATTALION_CHIEF, UserRole.CAPTAIN, UserRole.LIEUTENANT)
OFFICER_RANKS = ("lieutenant", "captain", "battalion chief", "deputy chief", "assistant chief", "fire chief", "chief")
DRIVER_RANKS = ("engineer", "driver", "apparatus operator", "driver/operator")

# ISO Fire Suppression Rating Schedule (Item 580) annual training hours per member
CATEGORIES = {
    "company": {"label": "Company training", "discipline": "fire", "iso_hours": 192},
    "facility": {"label": "Facility training (drill ground)", "discipline": "fire", "iso_hours": 18},
    "officer": {"label": "Officer training", "discipline": "fire", "iso_hours": 12, "who": "officers"},
    "driver_operator": {"label": "Driver / operator training", "discipline": "fire", "iso_hours": 12, "who": "drivers"},
    "hazmat": {"label": "Hazardous materials", "discipline": "fire", "iso_hours": 6},
    "recruit": {"label": "Recruit training", "discipline": "fire", "iso_hours": 0},
    "ems_ce": {"label": "EMS continuing education", "discipline": "ems", "iso_hours": 0},
    "other": {"label": "Other", "discipline": "fire", "iso_hours": 0},
}

CERT_CATALOG = {
    "Fire": ["Basic Firefighter", "Intermediate Firefighter", "Advanced Firefighter", "Master Firefighter", "Fire Officer I", "Fire Officer II",
             "Fire Officer III", "Fire Officer IV", "Fire Instructor I", "Fire Instructor II", "Driver/Operator - Pumper", "Driver/Operator - Aerial",
             "Hazardous Materials Awareness", "Hazardous Materials Operations", "Hazardous Materials Technician", "Fire Inspector", "Fire Investigator"],
    "EMS": ["EMT", "AEMT", "Paramedic", "CPR / BLS", "ACLS", "PALS", "PHTLS", "AMLS", "EMS Instructor"],
    "Incident Command": ["NIMS ICS-100", "NIMS ICS-200", "NIMS ICS-300", "NIMS ICS-400", "NIMS IS-700", "NIMS IS-800"],
}
REMINDER_DAYS = (90, 60, 30, 0)
# TCFP structure fire protection personnel CE (37 TAC 441.5 / 441.7) per certification period
TCFP = {"total": 20, "general": 18, "structural": 2, "injury_review": 2}


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


async def get_settings(tid: Optional[str]) -> dict:
    t = await db.tenants.find_one({"id": tid}, {"_id": 0, "settings.training": 1}) if tid else None
    s = ((t or {}).get("settings") or {}).get("training") or {}
    return {"entry_mode": s.get("entry_mode", "members"), "staff_ids": s.get("staff_ids", []), "cert_reminders": s.get("cert_reminders", True),
            "custom_certs": s.get("custom_certs", []), "pace_enabled": s.get("pace_enabled", True),
            "officers_department_view": s.get("officers_department_view", True), "tcfp_enabled": s.get("tcfp_enabled", True)}


async def me_person(user: dict) -> Optional[dict]:
    return await db.personnel.find_one(add_tenant_to_query({"payroll_number": user.get("payroll_number")}, user), {"_id": 0, "id": 1, "name": 1, "rank": 1})


async def access(user: dict) -> dict:
    from routes.modules_routes import require_module
    await require_module(user, "training")
    s = await get_settings(get_tenant_id(user))
    me = await me_person(user)
    staff = bool(me and me["id"] in s["staff_ids"])
    officer = bool(user.get("_is_super_admin") or user.get("role") in OFFICER_ROLES)
    return {"settings": s, "me": me, "officer": officer, "staff": staff, "manage": officer or staff,
            "admin": bool(user.get("_is_super_admin") or user.get("role") == UserRole.ADMIN),
            "self_log": s["entry_mode"] == "members" or officer or staff}


def _is(rank: str, names) -> bool:
    r = (rank or "").lower()
    return any(n in r for n in names)


def targets_for(p: dict) -> dict:
    out = {}
    for k, c in CATEGORIES.items():
        if not c["iso_hours"]:
            continue
        if c.get("who") == "officers" and not (_is(p.get("rank"), OFFICER_RANKS) or p.get("can_ride_officer")):
            continue
        if c.get("who") == "drivers" and not (_is(p.get("rank"), DRIVER_RANKS) or p.get("can_ride_engineer")):
            continue
        out[k] = c["iso_hours"]
    return out


# ---------- settings ----------

class SettingsIn(BaseModel):
    entry_mode: Literal["members", "officers"] = "members"
    staff_ids: List[str] = []
    cert_reminders: bool = True
    custom_certs: List[str] = []
    pace_enabled: bool = True
    officers_department_view: bool = True
    tcfp_enabled: bool = True


@router.get("/config")
async def config(user: dict = Depends(get_current_user)):
    a = await access(user)
    return {"categories": CATEGORIES, "cert_catalog": {**CERT_CATALOG, **({"Department": a["settings"]["custom_certs"]} if a["settings"]["custom_certs"] else {})},
            "settings": a["settings"] if a["admin"] else {k: a["settings"][k] for k in ("entry_mode", "cert_reminders", "pace_enabled", "tcfp_enabled", "officers_department_view")},
            "tcfp": TCFP,
            "me": a["me"], "can_manage": a["manage"], "can_self_log": a["self_log"], "is_officer": a["officer"], "is_admin": a["admin"]}


@router.put("/settings")
async def save_settings(body: SettingsIn, user: dict = Depends(get_current_user)):
    if not (user.get("_is_super_admin") or user.get("role") == UserRole.ADMIN):
        raise HTTPException(status_code=403, detail="Only admins can change training settings")
    tid = get_tenant_id(user)
    clean = body.model_dump()
    clean["custom_certs"] = sorted({c.strip()[:80] for c in body.custom_certs if c.strip()})
    clean["staff_ids"] = [p["id"] async for p in db.personnel.find({"tenant_id": tid, "id": {"$in": body.staff_ids}}, {"_id": 0, "id": 1})]
    await db.tenants.update_one({"id": tid}, {"$set": {"settings.training": clean}})
    return await get_settings(tid)


# ---------- training records ----------

class RecordIn(BaseModel):
    personnel_ids: List[str] = []
    date: str = Field(pattern=r"^\d{4}-\d{2}-\d{2}$")
    hours: float = Field(gt=0, le=24)
    category: str
    topic: str = Field(min_length=1, max_length=160)
    instructor: str = Field(default="", max_length=400)
    location: str = Field(default="", max_length=120)
    notes: str = Field(default="", max_length=1000)
    include_me: bool = False
    tcfp_ce: bool = True
    tcfp_structural: bool = False
    tcfp_injury_review: bool = False


def _year_range(year: int) -> dict:
    return {"$gte": f"{year}-01-01", "$lte": f"{year}-12-31"}


@router.get("/records")
async def list_records(personnel_id: Optional[str] = None, year: Optional[int] = None, user: dict = Depends(get_current_user)):
    a = await access(user)
    q = add_tenant_to_query({"deleted": {"$ne": True}}, user)
    if not a["manage"]:
        if not a["me"]:
            return []
        q["personnel_id"] = a["me"]["id"]
    elif personnel_id:
        q["personnel_id"] = personnel_id
    if year:
        q["date"] = _year_range(year)
    return await db.training_records.find(q, {"_id": 0}).sort("date", -1).to_list(2000)


@router.post("/records")
async def add_records(body: RecordIn, user: dict = Depends(get_current_user)):
    if body.category not in CATEGORIES:
        raise HTTPException(status_code=400, detail="Pick a training category")
    a = await access(user)
    tid = get_tenant_id(user)
    ids = list(dict.fromkeys(body.personnel_ids))
    me = a["me"]
    if body.include_me and me:
        ids.append(me["id"])
    ids = list(dict.fromkeys(ids)) or ([me["id"]] if me else [])
    if not ids:
        raise HTTPException(status_code=400, detail="Choose who attended")
    others = [i for i in ids if not me or i != me["id"]]
    if others and not a["manage"]:
        raise HTTPException(status_code=403, detail="Only officers and training staff can log training for other members")
    if not a["self_log"]:
        raise HTTPException(status_code=403, detail="Your department has officers and training staff log training")
    people = {p["id"]: p async for p in db.personnel.find({"tenant_id": tid, "id": {"$in": ids}}, {"_id": 0, "id": 1, "name": 1, "rank": 1})}
    if len(people) != len(ids):
        raise HTTPException(status_code=400, detail="One of the members wasn't found")
    group = str(uuid.uuid4()) if len(ids) > 1 else None
    docs = [{"id": str(uuid.uuid4()), "tenant_id": tid, "personnel_id": pid, "personnel_name": people[pid]["name"], "rank": people[pid].get("rank", ""),
             "date": body.date, "hours": round(body.hours, 2), "category": body.category, "discipline": CATEGORIES[body.category]["discipline"],
             "topic": body.topic.strip(), "instructor": body.instructor.strip(), "location": body.location.strip(), "notes": body.notes.strip(),
             "tcfp_ce": body.tcfp_ce, "tcfp_structural": body.tcfp_ce and body.tcfp_structural, "tcfp_injury_review": body.tcfp_ce and body.tcfp_injury_review,
             "group_id": group, "logged_by": user.get("name"), "logged_by_id": user.get("id"), "created_at": now_iso()} for pid in ids]
    await db.training_records.insert_many([dict(d) for d in docs])
    return {"created": len(docs), "records": docs}


@router.delete("/records/{record_id}")
async def delete_record(record_id: str, user: dict = Depends(get_current_user)):
    a = await access(user)
    r = await db.training_records.find_one(add_tenant_to_query({"id": record_id, "deleted": {"$ne": True}}, user), {"_id": 0})
    if not r:
        raise HTTPException(status_code=404, detail="Training entry not found")
    if not (a["manage"] or r.get("logged_by_id") == user.get("id")):
        raise HTTPException(status_code=403, detail="Only the person who logged it or an officer can remove this entry")
    await db.training_records.update_one({"id": record_id}, {"$set": {"deleted": True, "deleted_by": user.get("name"), "deleted_at": now_iso()}})
    return {"ok": True}


@router.get("/iso-summary")
async def iso_summary(year: Optional[int] = None, user: dict = Depends(get_current_user)):
    """Hours per member and category for the year against ISO annual targets."""
    a = await access(user)
    tid = get_tenant_id(user)
    year = year or date.today().year
    pq = {"tenant_id": tid, "is_active": {"$ne": False}}
    if not a["manage"]:
        if not a["me"]:
            return {"year": year, "members": []}
        pq["id"] = a["me"]["id"]
    people = await db.personnel.find(pq, {"_id": 0, "id": 1, "name": 1, "rank": 1, "station_id": 1, "shift": 1, "can_ride_officer": 1, "can_ride_engineer": 1}).to_list(3000)
    agg = db.training_records.aggregate([
        {"$match": {"tenant_id": tid, "deleted": {"$ne": True}, "date": _year_range(year), "personnel_id": {"$in": [p["id"] for p in people]}}},
        {"$group": {"_id": {"p": "$personnel_id", "c": "$category"}, "h": {"$sum": "$hours"}}}])
    hours = {}
    async for g in agg:
        hours.setdefault(g["_id"]["p"], {})[g["_id"]["c"]] = round(g["h"], 2)
    out = []
    for p in people:
        h, t = hours.get(p["id"], {}), targets_for(p)
        met = sum(1 for k, v in t.items() if h.get(k, 0) >= v)
        out.append({"personnel_id": p["id"], "name": p["name"], "rank": p.get("rank", ""), "station_id": p.get("station_id"), "shift": p.get("shift"),
                    "hours": h, "targets": t, "total": round(sum(h.values()), 2), "fire_total": round(sum(v for k, v in h.items() if CATEGORIES.get(k, {}).get("discipline") == "fire"), 2),
                    "ems_total": round(sum(v for k, v in h.items() if CATEGORIES.get(k, {}).get("discipline") == "ems"), 2),
                    "targets_met": met, "targets_count": len(t)})
    out.sort(key=lambda m: m["name"])
    return {"year": year, "members": out}


@router.get("/dashboard")
async def dashboard(year: Optional[int] = None, scope: Optional[str] = None, user: dict = Depends(get_current_user)):
    from services.training_dashboard import build_dashboard
    a = await access(user)
    dept_ok = a["admin"] or (a["manage"] and a["settings"]["officers_department_view"])
    use_dept = dept_ok and scope != "me"
    if not use_dept and not a["me"]:
        return {"scope": "me", "can_department": dept_ok, "empty": True}
    data = await build_dashboard(get_tenant_id(user), year or date.today().year, None if use_dept else a["me"]["id"], a["settings"])
    return {**data, "scope": "department" if use_dept else "me", "can_department": dept_ok}


# ---------- certifications ----------

class CertIn(BaseModel):
    personnel_id: Optional[str] = None
    name: str = Field(min_length=1, max_length=80)
    number: str = Field(default="", max_length=60)
    agency: str = Field(default="", max_length=120)
    issued_on: str = Field(default="", pattern=r"^(\d{4}-\d{2}-\d{2})?$")
    expires_on: str = Field(default="", pattern=r"^(\d{4}-\d{2}-\d{2})?$")


def cert_status(c: dict) -> dict:
    if not c.get("expires_on"):
        return {**c, "status": "active", "days_left": None}
    left = (date.fromisoformat(c["expires_on"]) - date.today()).days
    return {**c, "status": "expired" if left < 0 else "expiring" if left <= 90 else "active", "days_left": left}


@router.get("/certifications")
async def list_certs(personnel_id: Optional[str] = None, user: dict = Depends(get_current_user)):
    a = await access(user)
    q = add_tenant_to_query({"deleted": {"$ne": True}}, user)
    if not a["manage"]:
        if not a["me"]:
            return []
        q["personnel_id"] = a["me"]["id"]
    elif personnel_id:
        q["personnel_id"] = personnel_id
    certs = await db.member_certifications.find(q, {"_id": 0, "reminders_sent": 0}).sort("expires_on", 1).to_list(3000)
    return [cert_status(c) for c in certs]


async def _cert_target(body: CertIn, a: dict, user: dict) -> dict:
    pid = body.personnel_id or (a["me"] or {}).get("id")
    if not pid:
        raise HTTPException(status_code=400, detail="Choose the member")
    if pid != (a["me"] or {}).get("id") and not a["manage"]:
        raise HTTPException(status_code=403, detail="Only officers and training staff can add certifications for other members")
    if not a["self_log"]:
        raise HTTPException(status_code=403, detail="Your department has officers and training staff enter certifications")
    p = await db.personnel.find_one({"tenant_id": get_tenant_id(user), "id": pid}, {"_id": 0, "id": 1, "name": 1})
    if not p:
        raise HTTPException(status_code=404, detail="Member not found")
    return p


@router.post("/certifications")
async def add_cert(body: CertIn, user: dict = Depends(get_current_user)):
    a = await access(user)
    p = await _cert_target(body, a, user)
    doc = {**body.model_dump(), "id": str(uuid.uuid4()), "tenant_id": get_tenant_id(user), "personnel_id": p["id"], "personnel_name": p["name"],
           "reminders_sent": [], "added_by": user.get("name"), "created_at": now_iso()}
    await db.member_certifications.insert_one(dict(doc))
    doc.pop("reminders_sent")
    return cert_status(doc)


@router.put("/certifications/{cert_id}")
async def update_cert(cert_id: str, body: CertIn, user: dict = Depends(get_current_user)):
    a = await access(user)
    c = await db.member_certifications.find_one(add_tenant_to_query({"id": cert_id, "deleted": {"$ne": True}}, user), {"_id": 0})
    if not c:
        raise HTTPException(status_code=404, detail="Certification not found")
    body.personnel_id = c["personnel_id"]
    await _cert_target(body, a, user)
    upd = body.model_dump(exclude={"personnel_id"})
    if upd["expires_on"] != c.get("expires_on"):
        upd["reminders_sent"] = []
    await db.member_certifications.update_one({"id": cert_id}, {"$set": {**upd, "updated_at": now_iso()}})
    return cert_status(await db.member_certifications.find_one({"id": cert_id}, {"_id": 0, "reminders_sent": 0}))


@router.delete("/certifications/{cert_id}")
async def delete_cert(cert_id: str, user: dict = Depends(get_current_user)):
    a = await access(user)
    c = await db.member_certifications.find_one(add_tenant_to_query({"id": cert_id, "deleted": {"$ne": True}}, user), {"_id": 0})
    if not c:
        raise HTTPException(status_code=404, detail="Certification not found")
    if c["personnel_id"] != (a["me"] or {}).get("id") and not a["manage"]:
        raise HTTPException(status_code=403, detail="Not allowed")
    await db.member_certifications.update_one({"id": cert_id}, {"$set": {"deleted": True, "deleted_at": now_iso(), "deleted_by": user.get("name")}})
    return {"ok": True}


# ---------- expiration reminders (daily cron) ----------

def _due_threshold(left: int) -> Optional[int]:
    if left > 90:
        return None
    return 0 if left <= 0 else min(t for t in REMINDER_DAYS if t >= left)


async def send_cert_reminders() -> dict:
    from routes.user_notifications_routes import create_notification_for_personnel
    sent = 0
    async for t in db.tenants.find({"is_active": {"$ne": False}, "settings.disabled_modules": {"$ne": "training"}}, {"_id": 0, "id": 1}):
        if not (await get_settings(t["id"]))["cert_reminders"]:
            continue
        async for c in db.member_certifications.find({"tenant_id": t["id"], "deleted": {"$ne": True}, "expires_on": {"$nin": ["", None]}}, {"_id": 0}):
            left = (date.fromisoformat(c["expires_on"]) - date.today()).days
            th = _due_threshold(left)
            if th is None or th in (c.get("reminders_sent") or []):
                continue
            title = f"{c['name']} expired" if left < 0 else f"{c['name']} expires today" if left == 0 else f"{c['name']} expires in {left} days"
            msg = (f"Your {c['name']} certification" + (f" (#{c['number']})" if c.get("number") else "") +
                   (f" expired on {c['expires_on']}." if left < 0 else f" expires on {c['expires_on']}.") + " Please renew it and update your record in Training.")
            await create_notification_for_personnel(c["personnel_id"], title, msg, "training", "/training?tab=certs", "Open Training", {"cert_id": c["id"]}, t["id"])
            await db.member_certifications.update_one({"id": c["id"]}, {"$addToSet": {"reminders_sent": th}})
            sent += 1
    return {"sent": sent}


def schedule_reminders(background: BackgroundTasks):
    background.add_task(_safe_reminders)


async def _safe_reminders():
    import logging
    try:
        await send_cert_reminders()
    except Exception as e:
        logging.getLogger("cron").exception("cert-expirations failed: %s", e)

"""Member requests: time-off (vacation / holiday / sick) and shift trades, with coworker acceptance and officer approval."""
import uuid
import os
import secrets
import hashlib
from datetime import datetime, timedelta, timezone, date
from typing import Optional, List
from html import escape as esc
import io
import re
from fastapi import APIRouter, Depends, HTTPException, UploadFile, File, Request
from fastapi.responses import StreamingResponse, HTMLResponse
from pydantic import BaseModel

from auth import get_current_user, require_role
from shift_schedule import shift_for_date
from features import feature_gate, feature_on, require_feature, bank_types
from database import db
from models import UserRole, LeaveRecordCreate
from routes.overtime_routes import create_leave_record, delete_leave_record
from routes.user_notifications_routes import create_notification, create_notification_for_personnel
from tenant_utils import add_tenant_to_query, add_tenant_to_doc, get_tenant_id

router = APIRouter(prefix="/requests", tags=["Member Requests"])

OFFICERS = [UserRole.ADMIN, UserRole.BATTALION_CHIEF, UserRole.CAPTAIN, UserRole.LIEUTENANT]
LEAVE_TYPES = ("vacation", "holiday", "sick", "bereavement", "military", "maternity", "training")
BANK_TYPES = ("vacation", "holiday", "sick")           # deducted from a balance
SPECIAL_TYPES = ("bereavement", "military", "maternity", "training")  # District-paid; shown in projections, never count toward max-off
TRAINING_APPROVERS = (UserRole.ADMIN, UserRole.BATTALION_CHIEF)  # Fire Chief / Assistant Chief (admin accounts) and the BC
FMLA_USED_TYPES = ("sick", "vacation", "holiday", "maternity")  # leave that can be designated FMLA → counts under FMLA (-), not max-off
IMMEDIATE_FAMILY = ("spouse", "parent", "grandparent", "child", "grandchild", "sibling", "spouse's parent", "spouse's grandparent", "spouse's child", "spouse's grandchild", "spouse's sibling")
MILITARY_FY_DAYS = 15  # paid workdays per fiscal year (Oct 1 – Sep 30)
LEAVE_LINK = "/battalion-chief/leave"


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def can_approve_trades(user: dict) -> bool:
    return user.get("_is_super_admin") or user.get("role") in OFFICERS


def can_approve_leave(user: dict) -> bool:
    """Battalion Chiefs / admins — plus lieutenants & captains flagged as approved to ride up as BC."""
    return bool(user.get("_is_super_admin") or user.get("role") in (UserRole.ADMIN, UserRole.BATTALION_CHIEF) or (user.get("role") in (UserRole.CAPTAIN, UserRole.LIEUTENANT) and user.get("can_approve_leave")))


async def my_person(user: dict) -> dict:
    p = await db.personnel.find_one(add_tenant_to_query({"payroll_number": user.get("payroll_number")}, user), {"_id": 0})
    if not p:
        raise HTTPException(status_code=400, detail="No personnel record is linked to your login — ask an admin to link it before requesting")
    return p


def public(r: dict) -> dict:
    out = {k: v for k, v in r.items() if k not in ("_id", "tenant_id")}
    if out.get("documents"):
        out["documents"] = [{k: v for k, v in d.items() if k != "storage_path"} for d in out["documents"]]
    return out


async def notify_approvers(user: dict, roles: List[str], title: str, message: str, link_label: str, extra_flag: Optional[str] = None):
    tid = get_tenant_id(user)
    q = {"role": {"$in": roles}, "is_active": True}
    if tid:
        q["tenant_id"] = tid
    users = await db.users.find(q, {"_id": 0, "id": 1, "role": 1, "can_approve_leave": 1}).to_list(200)
    for u in users:
        if extra_flag and u["role"] in (UserRole.CAPTAIN, UserRole.LIEUTENANT) and not u.get(extra_flag):
            continue
        await create_notification(u["id"], title, message, "request", LEAVE_LINK, link_label, None, tid)


def _is_officer_rank(rank: str) -> bool:
    r = (rank or "").lower().replace(".", " ")
    return any(k in r for k in ("lieutenant", "captain", "chief", "supervisor")) or "lt" in r.split()


async def trade_approver_ids(user: dict, person: dict) -> set:
    """Who approves this member's trade: a firefighter / engineer / paramedic → their station officer (Lt or Capt, same shift first);
    a Lieutenant / Captain (or above) → their Battalion Chief. Falls back to the BC when the station has no officer. Admins are not notified."""
    if _is_officer_rank(person.get("rank")):
        return await member_bc_ids(user, [person])
    tid = get_tenant_id(user)
    scope = {"tenant_id": tid} if tid else {}
    q = {**scope, "station_id": person.get("station_id"), "is_active": True, "rank": {"$regex": "lieutenant|captain|\\blt\\b", "$options": "i"}, "id": {"$ne": person.get("id")}}
    officers = await db.personnel.find(q, {"_id": 0, "payroll_number": 1, "shift": 1}).to_list(50) if person.get("station_id") else []
    same_shift = [o for o in officers if o.get("shift") == person.get("shift")]
    chosen = same_shift or officers
    users = await db.users.find({**scope, "payroll_number": {"$in": [o["payroll_number"] for o in chosen]}, "is_active": True}, {"_id": 0, "id": 1}).to_list(50) if chosen else []
    return set(u["id"] for u in users) or await member_bc_ids(user, [person])


async def notify_trade_approvers(user: dict, person: dict, title: str, message: str, link_label: str, request_id: Optional[str] = None, base: str = ""):
    """Bell + email to the member's trade approvers. With request_id + https base, the email carries one-tap Approve / Deny buttons."""
    tid = get_tenant_id(user)
    for uid in await trade_approver_ids(user, person):
        actions = await email_actions_for(request_id, uid, tid, base) if request_id and base else None
        await create_notification(uid, title, message, "request", LEAVE_LINK, link_label, None, tid, email_actions=actions)


async def member_bc_ids(user: dict, people: List[dict]) -> set:
    """Battalion Chief(s) of these members (by battalion). Falls back to every BC when a member has no battalion match."""
    tid = get_tenant_id(user)
    scope = {"tenant_id": tid} if tid else {}
    bcs = await db.users.find({**scope, "role": UserRole.BATTALION_CHIEF, "is_active": True}, {"_id": 0, "id": 1, "payroll_number": 1, "battalion_id": 1}).to_list(200)
    bc_batt = {}
    for b in bcs:
        batt = b.get("battalion_id")
        if not batt:
            pr = await db.personnel.find_one({**scope, "payroll_number": b.get("payroll_number")}, {"_id": 0, "battalion_id": 1})
            batt = (pr or {}).get("battalion_id")
        bc_batt[b["id"]] = batt
    targets = set()
    for p in people:
        mine = [uid for uid, batt in bc_batt.items() if batt and batt == p.get("battalion_id")]
        targets.update(mine or bc_batt.keys())
    return targets


# ---------- one-tap approve / deny from email ----------
EMAIL_ACTION_DAYS = 14


def public_base(request: Request) -> str:
    """https origin the email buttons point at: APP_PUBLIC_URL once published, else the caller's origin."""
    base = (os.environ.get("APP_PUBLIC_URL") or request.headers.get("origin") or "").strip().rstrip("/")
    return base if base.startswith("https://") else ""


async def email_actions_for(request_id: str, user_id: str, tid: Optional[str], base: str) -> list:
    raw = secrets.token_urlsafe(32)
    doc = {"id": str(uuid.uuid4()), "token_hash": hashlib.sha256(raw.encode()).hexdigest(), "request_id": request_id, "user_id": user_id,
           "created_at": now_iso(), "expires_at": (datetime.now(timezone.utc) + timedelta(days=EMAIL_ACTION_DAYS)).isoformat(), "used_at": None}
    if tid:
        doc["tenant_id"] = tid
    await db.email_actions.insert_one(doc)
    url = f"{base}/api/requests/email-action/{raw}"
    return [{"label": "Approve", "url": f"{url}?do=approve", "color": "#15803d"}, {"label": "Deny", "url": f"{url}?do=deny", "color": "#b91c1c"}]


# ---------- models ----------
class LeaveRequestIn(BaseModel):
    leave_type: str
    days: Optional[List[str]] = None   # specific shift days (non-contiguous ok); preferred
    start_date: Optional[str] = None   # legacy contiguous range
    end_date: Optional[str] = None
    hours: float = 24                  # hours per day
    notes: str = ""
    relationship: Optional[str] = None  # bereavement: who passed (must be immediate family per P-021)
    service_date: Optional[str] = None  # bereavement: date of the service; leave = day before / of / after
    orders_note: Optional[str] = None   # military: duty type + order dates (documentation presented on return)
    pay_source: Optional[str] = None    # maternity: sick / vacation / holiday bank, or "unpaid"
    fmla_offered: bool = False          # sick / maternity: member confirms FMLA options were offered
    overflow_source: Optional[str] = None  # military over the 15-day cap: vacation / holiday / unpaid for the extra days
    training_desc: Optional[str] = None    # training: course / class
    training_start: Optional[str] = None   # training: HH:MM left the station
    training_end: Optional[str] = None     # training: HH:MM back on duty


PAY_SOURCES = ("sick", "vacation", "holiday", "unpaid")
FMLA_TYPES = ("sick", "maternity")


class TradeRequestIn(BaseModel):
    partner_personnel_id: str
    my_date: str                        # requester's duty day the partner will work
    partner_date: Optional[str] = None  # partner's duty day the requester will work in return; None = TBD
    notes: str = ""


class PaybackDateIn(BaseModel):
    date: str


class Decision(BaseModel):
    note: str = ""
    days: Optional[List[str]] = None  # leave: approve only these days (the rest are denied)


class ApproverFlag(BaseModel):
    can_approve_leave: bool


# ---------- members ----------
@router.get("/coworkers")
async def coworkers(current_user: dict = Depends(get_current_user)):
    me = await my_person(current_user)
    rows = await db.personnel.find(add_tenant_to_query({"is_active": True, "id": {"$ne": me["id"]}}, current_user), {"_id": 0, "id": 1, "name": 1, "rank": 1, "shift": 1, "station_id": 1}).sort("name", 1).to_list(1000)
    sts = {s["id"]: s.get("station_number") for s in await db.stations.find(add_tenant_to_query({}, current_user), {"_id": 0, "id": 1, "station_number": 1}).to_list(500)}
    return [{**r, "station_number": sts.get(r.get("station_id"))} for r in rows]


async def attach_ranks(rows: list, user: dict):
    """Add requester_rank / partner_rank (current personnel rank) so the UI can show 'Rank Name'."""
    ids = {r.get("requester_personnel_id") for r in rows} | {r.get("partner_personnel_id") for r in rows}
    ids.discard(None)
    if not ids:
        return rows
    people = await db.personnel.find(add_tenant_to_query({"id": {"$in": list(ids)}}, user), {"_id": 0, "id": 1, "rank": 1, "shift": 1}).to_list(5000)
    ranks = {p["id"]: p.get("rank") or "" for p in people}
    shifts = {p["id"]: p.get("shift") for p in people}
    for r in rows:
        r["requester_rank"] = ranks.get(r.get("requester_personnel_id"), r.get("requester_rank") or "")
        r["requester_shift"] = shifts.get(r.get("requester_personnel_id"))
        if r.get("partner_personnel_id"):
            r["partner_rank"] = ranks.get(r["partner_personnel_id"], r.get("partner_rank") or "")
            r["partner_shift"] = shifts.get(r["partner_personnel_id"])
    # military requests carry the requester's fiscal-year counter (used / pending / remaining of 15)
    cache = {}
    for r in rows:
        if r.get("type") == "leave" and r.get("leave_type") == "military":
            key = (r["requester_personnel_id"], (r.get("start_date") or "")[:10])
            if key not in cache:
                cache[key] = await military_counter(r["requester_personnel_id"], user, r.get("start_date"))
            r["military_counter"] = cache[key]
    return rows


def label(r: dict, who: str) -> str:
    return f"{r.get(f'{who}_rank') or ''} {r.get(f'{who}_name') or ''}".strip()


def check_dates(*ds: Optional[str]):
    """ISO dates, none in the past (requests are for upcoming shifts). None (TBD) is skipped."""
    for d in ds:
        if d is None:
            continue
        try:
            parsed = date.fromisoformat(d)
        except (TypeError, ValueError):
            raise HTTPException(status_code=400, detail=f"Invalid date: {d!r} (use YYYY-MM-DD)")
        if parsed < date.today():
            raise HTTPException(status_code=400, detail=f"{d} is in the past — requests must be for upcoming shifts")


async def scheduled_work_days(pid: str, user: dict, start: str, end: str) -> set:
    """Non-shift days a member is scheduled to work: assigned overtime, fill-ins and trade coverage."""
    days: set = set()
    for o in await db.overtime_records.find(add_tenant_to_query({"personnel_id": pid, "status": "assigned", "date": {"$gte": start, "$lte": end}}, user), {"_id": 0, "date": 1}).to_list(500):
        days.add(o["date"])
    for f in await db.fill_ins.find(add_tenant_to_query({"personnel_id": pid, "start_date": {"$lte": end}, "end_date": {"$gte": start}}, user), {"_id": 0, "start_date": 1, "end_date": 1}).to_list(200):
        d = datetime.strptime(f["start_date"], "%Y-%m-%d").date()
        last = datetime.strptime(f["end_date"], "%Y-%m-%d").date()
        while d <= last:
            days.add(d.isoformat())
            d += timedelta(days=1)
    for t in await db.shift_trades.find(add_tenant_to_query({"status": "approved", "$or": [{"partner_personnel_id": pid, "my_date": {"$gte": start, "$lte": end}}, {"requester_personnel_id": pid, "partner_date": {"$gte": start, "$lte": end}}]}, user), {"_id": 0}).to_list(200):
        days.add(t["my_date"] if t["partner_personnel_id"] == pid else t["partner_date"])
    days.discard(None)
    return days


async def taken_leave_days(pid: str, user: dict, start: str, end: str, exclude_request_id: Optional[str] = None) -> dict:
    """Days already covered by this member's benefit time: approved leave records plus days on requests still awaiting approval."""
    taken: dict = {}
    for rec in await db.leave_records.find(add_tenant_to_query({"personnel_id": pid, "status": {"$ne": "denied"}, "start_date": {"$lte": end}, "end_date": {"$gte": start}}, user), {"_id": 0, "start_date": 1, "end_date": 1, "leave_type": 1}).to_list(500):
        for d in request_days(rec):
            if start <= d <= end:
                taken[d] = f"approved {rec.get('leave_type', 'leave')}"
    for r in await db.member_requests.find(add_tenant_to_query({"type": "leave", "requester_personnel_id": pid, "status": "pending"}, user), {"_id": 0}).to_list(500):
        if r["id"] == exclude_request_id:
            continue
        for d in request_days(r):
            if start <= d <= end and d not in taken:
                taken[d] = f"pending {r['leave_type']}"
    return taken


async def check_no_stacked_leave(me: dict, days: List[str], leave_type: str, user: dict, exclude_request_id: Optional[str] = None, who: str = "your"):
    """A member can't put in vacation, holiday or sick on a day they already have benefit time (approved or awaiting approval)."""
    if not days:
        return
    taken = await taken_leave_days(me["id"], user, min(days), max(days), exclude_request_id)
    clash = [d for d in days if d in taken]
    if clash:
        d = clash[0]
        owner = "your" if who == "your" else f"{who}'s"
        raise HTTPException(status_code=400, detail=f"{d} is already covered by {owner} {taken[d]} — {'you' if who == 'your' else who} can't have {leave_type} on top of it" + (f" ({len(clash)} days overlap)" if len(clash) > 1 else ""))


@router.get("/work-days")
async def my_work_days(start: str, end: str, current_user: dict = Depends(get_current_user)):
    """Days the member works outside their regular shift rotation (selectable for leave), plus days already taken by benefit time."""
    me = await my_person(current_user)
    return {"shift": me.get("shift"), "days": sorted(await scheduled_work_days(me["id"], current_user, start, end)), "taken": await taken_leave_days(me["id"], current_user, start, end)}


async def check_leave_days(me: dict, days: List[str], user: dict):
    """Every requested day must be a scheduled work day: own shift day or an extra day (OT, fill-in, trade)."""
    if not me.get("shift") or not days:
        return
    extra = await scheduled_work_days(me["id"], user, min(days), max(days))
    for ds in days:
        if ds not in extra and await shift_on(ds, user) != me["shift"]:
            raise HTTPException(status_code=400, detail=f"{ds} is not one of your scheduled work days ({me['shift']} Shift) — pick a day you're on duty")


def request_days(r: dict) -> List[str]:
    """Days covered by a leave request (older requests only have a start/end range)."""
    if r.get("days"):
        return r["days"]
    d, last, out = datetime.strptime(r["start_date"], "%Y-%m-%d").date(), datetime.strptime(r["end_date"], "%Y-%m-%d").date(), []
    while d <= last:
        out.append(d.isoformat())
        d += timedelta(days=1)
    return out


def fiscal_year_bounds(day: str):
    y = int(day[:4])
    start = f"{y}-10-01" if day >= f"{y}-10-01" else f"{y - 1}-10-01"
    return start, f"{int(start[:4]) + 1}-09-30"


async def military_counter(pid: str, user: dict, on_day: Optional[str] = None) -> dict:
    """Paid military days this fiscal year (Oct 1 – Sep 30): approved + pending vs the 15-day allowance. Resets each FY automatically."""
    fy_start, fy_end = fiscal_year_bounds(on_day or date.today().isoformat())
    used = await db.leave_records.count_documents(add_tenant_to_query({"personnel_id": pid, "leave_type": "military", "status": "approved", "pay_source": {"$in": [None, "military"]}, "start_date": {"$gte": fy_start, "$lte": fy_end}}, user))
    pend = 0
    for r in await db.member_requests.find(add_tenant_to_query({"type": "leave", "leave_type": "military", "status": "pending", "requester_personnel_id": pid}, user), {"_id": 0, "days": 1, "start_date": 1, "end_date": 1, "day_pay_sources": 1}).to_list(200):
        dps = r.get("day_pay_sources") or {}
        pend += sum(1 for d in request_days(r) if fy_start <= d <= fy_end and not dps.get(d))
    return {"fy_start": fy_start, "fy_end": fy_end, "fy_label": f"FY {fy_end[:4]}", "allowance": MILITARY_FY_DAYS, "used": used, "pending": pend, "remaining": max(0, MILITARY_FY_DAYS - used - pend)}


async def check_special_leave(me: dict, data: LeaveRequestIn, days: List[str], user: dict) -> dict:
    """P-021 rules for District-paid leave. Returns the extra fields to store on the request."""
    lt = data.leave_type
    if lt == "bereavement":
        rel = (data.relationship or "").strip().lower()
        if rel not in IMMEDIATE_FAMILY:
            raise HTTPException(status_code=400, detail="Bereavement leave covers immediate family only (spouse, parents, grandparents, children, grandchildren, brothers/sisters of you or your spouse). For anyone else, use holiday or vacation time.")
        if not data.service_date:
            raise HTTPException(status_code=400, detail="Enter the date of the service — leave covers the day before, the day of and the day after.")
        try:
            svc = date.fromisoformat(data.service_date)
        except (TypeError, ValueError):
            raise HTTPException(status_code=400, detail=f"Invalid date: {data.service_date!r} (use YYYY-MM-DD)")
        if svc < date.fromisoformat(min(days)) - timedelta(days=1):
            raise HTTPException(status_code=400, detail="The service date can't be more than a day before the first leave day")
        window = {(svc + timedelta(days=i)).isoformat() for i in (-1, 0, 1)}
        bad = [d for d in days if d not in window]
        if bad:
            raise HTTPException(status_code=400, detail=f"Bereavement days must fall on the day before, the day of or the day after the service ({data.service_date}): {', '.join(bad)} is outside that window.")
        return {"relationship": rel, "service_date": data.service_date}
    if lt == "military":
        if not me.get("is_military"):
            raise HTTPException(status_code=400, detail="Military leave is only available to members flagged as Military. Ask your Admin to turn on Military under Tools › Personnel Management.")
        note = (data.orders_note or "").strip()
        if len(note) < 5:
            raise HTTPException(status_code=400, detail="Describe the duty and the dates on your orders (you present the orders on return).")
        c = await military_counter(me["id"], user, days[0])
        out = {"orders_note": note[:500], "military_fy_used": c["used"] + c["pending"], "day_pay_sources": {}, "overflow_source": None}
        if c["remaining"] < len(days):
            src = (data.overflow_source or "").strip().lower()
            if src not in ("vacation", "holiday", "unpaid"):
                raise HTTPException(status_code=400, detail=f"Paid military leave is limited to {MILITARY_FY_DAYS} workdays per fiscal year (Oct 1 – Sep 30). {c['used']} approved + {c['pending']} pending already this year; {c['remaining']} day(s) remain. Choose how to cover the extra {len(days) - c['remaining']} day(s): vacation, holiday or unpaid leave.")
            extra_days = days[c["remaining"]:]
            await check_pay_source_balance(me["id"], src, data.hours * len(extra_days), user)
            out["day_pay_sources"] = {d: src for d in extra_days}
            out["overflow_source"] = src
            out["military_paid_days"] = c["remaining"]
        return out
    if lt == "training":
        desc = (data.training_desc or "").strip()
        if len(desc) < 3:
            raise HTTPException(status_code=400, detail="Name the training / class")
        for t in (data.training_start, data.training_end):
            if not t or not re.fullmatch(r"\d{2}:\d{2}", t):
                raise HTTPException(status_code=400, detail="Enter the time you leave for training and the time you're back on duty (HH:MM)")
        if data.training_end <= data.training_start:
            raise HTTPException(status_code=400, detail="Return time must be after departure time")
        return {"training_desc": desc[:200], "training_start": data.training_start, "training_end": data.training_end}
    if lt == "maternity":
        src = (data.pay_source or "").strip().lower()
        if src not in PAY_SOURCES:
            raise HTTPException(status_code=400, detail="Choose how maternity leave is paid: sick, vacation or holiday time, or unpaid leave")
        await check_pay_source_balance(me["id"], src, data.hours * len(days), user)
        return {"pay_source": src}
    return {}


async def check_pay_source_balance(pid: str, src: str, hours: float, user: dict):
    """Sick can't go negative (P-021); vacation / holiday follow the tenant's allow-negative settings."""
    if src not in ("sick", "vacation", "holiday"):
        return
    person = await db.personnel.find_one(add_tenant_to_query({"id": pid}, user), {"_id": 0, f"{src}_current_balance": 1})
    balance = float((person or {}).get(f"{src}_current_balance", 0) or 0)
    tenant = await db.tenants.find_one({"id": get_tenant_id(user)}, {"_id": 0, "settings": 1}) if get_tenant_id(user) else None
    pto = ((tenant or {}).get("settings") or {}).get("pto_settings") or {}
    allow_negative = False if src == "sick" else bool(pto.get(f"{src}_allow_negative", True))
    if not allow_negative and balance - hours < 0:
        raise HTTPException(status_code=400, detail=f"Not enough {src} time: {balance:g} hrs available, {hours:g} hrs needed. Pick vacation or holiday time, or unpaid leave.")


LEAVE_FEATURE = {"bereavement": "bereavement", "military": "military", "maternity": "maternity", "training": "training_leave",
                 "vacation": "leave_vacation", "holiday": "leave_holiday", "sick": "leave_sick"}


async def check_leave_type(leave_type: str, user: dict):
    """Built-in types must be switched on for the department; custom banks must exist for it."""
    if leave_type in LEAVE_TYPES:
        await require_feature(user, LEAVE_FEATURE.get(leave_type))
        return
    banks = await bank_types(user)
    if leave_type not in banks:
        raise HTTPException(status_code=400, detail="leave_type must be vacation, holiday, sick, bereavement, military, maternity, training or one of your department's leave types")


@router.post("/leave")
async def request_leave(data: LeaveRequestIn, current_user: dict = Depends(get_current_user)):
    await check_leave_type(data.leave_type, current_user)
    if getattr(data, "fmla_offered", None) and not await feature_on(current_user, "fmla"):
        data.fmla_offered = False
    if data.hours <= 0:
        raise HTTPException(status_code=400, detail="Hours must be greater than zero")
    if data.days:
        days = sorted(set(data.days))
    elif data.start_date and data.end_date:
        if data.end_date < data.start_date:
            raise HTTPException(status_code=400, detail="End date is before start date")
        days = request_days({"start_date": data.start_date, "end_date": data.end_date})
    else:
        raise HTTPException(status_code=400, detail="Pick at least one day")
    check_dates(*days)
    me = await my_person(current_user)
    await check_leave_days(me, days, current_user)
    await check_no_stacked_leave(me, days, data.leave_type, current_user)
    extra = await check_special_leave(me, data, days, current_user)
    total = data.hours * len(days)
    doc = add_tenant_to_doc({"id": str(uuid.uuid4()), "type": "leave", "status": "pending", "requester_personnel_id": me["id"], "requester_name": me["name"], "requester_user_id": current_user["id"],
                             "leave_type": data.leave_type, "days": days, "hours_per_day": data.hours, "start_date": days[0], "end_date": days[-1], "hours": total, "notes": data.notes.strip()[:500], **extra,
                             "fmla_offered": bool(data.fmla_offered) if data.leave_type in FMLA_TYPES else None,
                             "created_at": now_iso(), "decided_by": None, "decided_at": None, "decision_note": "", "leave_record_id": None, "leave_record_ids": [], "day_status": {}}, current_user)
    await db.member_requests.insert_one(doc)
    when = ", ".join(days) if len(days) <= 4 else f"{len(days)} days ({days[0]} → {days[-1]})"
    await notify_approvers(current_user, [UserRole.BATTALION_CHIEF, UserRole.ADMIN, UserRole.CAPTAIN, UserRole.LIEUTENANT], f"{data.leave_type.title()} request — {me['name']}",
                           f"{me['name']} requests {data.leave_type} · {when} · {data.hours:g} hrs/day", "Review in Leave Management", "can_approve_leave")
    return public(doc)


async def shift_on(date_str: str, user: dict) -> str:
    """Which shift works a date under the tenant's configured rotation."""
    return shift_for_date(await tenant_settings(user), date_str)


async def check_works_that_day(person: dict, date_str: str, user: dict):
    if person.get("shift") and (on := await shift_on(date_str, user)) != person["shift"]:
        raise HTTPException(status_code=400, detail=f"{person.get('rank') or ''} {person['name']} is {person['shift']} Shift but {date_str} is a {on} Shift day — pick a day they're scheduled to work")


async def validated_trade(data: TradeRequestIn, me: dict, current_user: dict) -> dict:
    check_dates(data.my_date, data.partner_date)
    if data.partner_personnel_id == me["id"]:
        raise HTTPException(status_code=400, detail="Pick a coworker other than yourself")
    partner = await db.personnel.find_one(add_tenant_to_query({"id": data.partner_personnel_id, "is_active": True}, current_user), {"_id": 0})
    if not partner:
        raise HTTPException(status_code=404, detail="Coworker not found")
    if me.get("shift") and partner.get("shift") and me["shift"] == partner["shift"]:
        raise HTTPException(status_code=400, detail=f"You are both on {me['shift']} Shift — trades have to be with a member on a different shift")
    await check_works_that_day(me, data.my_date, current_user)
    if data.partner_date:
        if data.partner_date == data.my_date:
            raise HTTPException(status_code=400, detail="The payback day must be a different day than the shift being covered")
        await check_works_that_day(partner, data.partner_date, current_user)
    return partner


def fmt_payback(d: Optional[str]) -> str:
    return d or "a day to be determined (TBD)"


@router.post("/trade")
async def request_trade(data: TradeRequestIn, current_user: dict = Depends(feature_gate("shift_trades"))):
    me = await my_person(current_user)
    partner = await validated_trade(data, me, current_user)
    doc = add_tenant_to_doc({"id": str(uuid.uuid4()), "type": "trade", "status": "pending_coworker", "requester_personnel_id": me["id"], "requester_name": me["name"], "requester_rank": me.get("rank") or "", "requester_user_id": current_user["id"],
                             "partner_personnel_id": partner["id"], "partner_name": partner["name"], "partner_rank": partner.get("rank") or "", "my_date": data.my_date, "partner_date": data.partner_date, "notes": data.notes.strip()[:500],
                             "partner_accepted_at": None, "created_at": now_iso(), "decided_by": None, "decided_at": None, "decision_note": "", "trade_id": None, "payback_proposal": None}, current_user)
    await db.member_requests.insert_one(doc)
    me_l = label(doc, "requester")
    await create_notification_for_personnel(partner["id"], f"Shift trade request from {me_l}", f"{me_l} asks you to work {data.my_date} and will work your {fmt_payback(data.partner_date)}. Accept or decline under Personnel › Shift Trade.", "request", "/personnel/shift-trade", "Open Shift Trade", None, get_tenant_id(current_user))
    return public(doc)


class LeaveEditIn(BaseModel):
    days: List[str]
    hours: Optional[float] = None   # per day
    notes: Optional[str] = None


@router.put("/{request_id}/leave")
async def edit_leave(request_id: str, data: LeaveEditIn, current_user: dict = Depends(get_current_user)):
    """Member adds/removes days (or changes hours/note) on their own pending leave request."""
    r = await load_request(request_id, current_user)
    me = await my_person(current_user)
    if r["type"] != "leave" or r["requester_personnel_id"] != me["id"]:
        raise HTTPException(status_code=403, detail="Only the member who made this request can edit it")
    if r["status"] != "pending":
        raise HTTPException(status_code=400, detail="Only a request that is still awaiting approval can be edited")
    days = sorted(set(data.days))
    if not days:
        raise HTTPException(status_code=400, detail="Keep at least one day, or cancel the request")
    per_day = data.hours if data.hours is not None else (r.get("hours_per_day") or r["hours"])
    if per_day <= 0:
        raise HTTPException(status_code=400, detail="Hours must be greater than zero")
    check_dates(*days)
    await check_leave_days(me, days, current_user)
    await check_no_stacked_leave(me, days, r["leave_type"], current_user, exclude_request_id=request_id)
    old = request_days(r)
    upd = {"days": days, "start_date": days[0], "end_date": days[-1], "hours_per_day": per_day, "hours": per_day * len(days), "edited_at": now_iso()}
    if data.notes is not None:
        upd["notes"] = data.notes.strip()[:500]
    await db.member_requests.update_one({"id": request_id}, {"$set": upd})
    added, removed = [d for d in days if d not in old], [d for d in old if d not in days]
    change = "; ".join(x for x in (f"added {', '.join(added)}" if added else "", f"removed {', '.join(removed)}" if removed else "") if x) or "updated hours/note"
    await notify_approvers(current_user, [UserRole.BATTALION_CHIEF, UserRole.ADMIN, UserRole.CAPTAIN, UserRole.LIEUTENANT], f"{r['leave_type'].title()} request changed — {me['name']}", f"{me['name']} {change}. Now {len(days)} day{'s' if len(days) != 1 else ''}: {', '.join(days) if len(days) <= 5 else f'{days[0]} → {days[-1]}'}.", "Review in Leave Management", "can_approve_leave")
    return public(await db.member_requests.find_one({"id": request_id}))


@router.put("/{request_id}")
async def edit_trade(request_id: str, data: TradeRequestIn, current_user: dict = Depends(get_current_user)):
    """Requester reopens a trade to change it. It goes back to the coworker; an approved trade is pulled off the roster until re-approved."""
    r = await load_request(request_id, current_user)
    me = await my_person(current_user)
    if r["type"] != "trade" or r["requester_personnel_id"] != me["id"]:
        raise HTTPException(status_code=403, detail="Only the member who made this trade request can reopen it")
    if r["status"] not in ("pending_coworker", "pending", "denied", "approved"):
        raise HTTPException(status_code=400, detail="This request can no longer be reopened")
    partner = await validated_trade(data, me, current_user)
    tid = get_tenant_id(current_user)
    was_approved = r["status"] == "approved"
    if was_approved and r.get("trade_id"):
        await db.shift_trades.update_one({"id": r["trade_id"]}, {"$set": {"status": "reopened", "reversed_by": me["name"], "reversed_at": now_iso()}})
    upd = {"status": "pending_coworker", "partner_personnel_id": partner["id"], "partner_name": partner["name"], "partner_rank": partner.get("rank") or "", "my_date": data.my_date, "partner_date": data.partner_date,
           "notes": data.notes.strip()[:500], "partner_accepted_at": None, "decided_by": None, "decided_at": None, "decision_note": "", "trade_id": None, "payback_proposal": None,
           "reopened_at": now_iso(), "reopened_from": r["status"]}
    await db.member_requests.update_one({"id": request_id}, {"$set": upd})
    me_l = f"{me.get('rank') or ''} {me['name']}".strip()
    await create_notification_for_personnel(partner["id"], f"Shift trade {'changed' if was_approved else 'updated'} by {me_l}", f"{me_l} {'reopened the approved trade' if was_approved else 'changed their trade request'}: you work {data.my_date}, they work your {fmt_payback(data.partner_date)}. Please accept or decline again.", "request", "/personnel/shift-trade", "Open Shift Trade", None, tid)
    if r["partner_personnel_id"] != partner["id"]:
        await create_notification_for_personnel(r["partner_personnel_id"], "Shift trade withdrawn", f"{me_l} changed their trade request to another coworker; the one with you ({r['my_date']}) no longer applies.", "request", "/personnel/shift-trade", "Open Shift Trade", None, tid)
    if was_approved:
        await notify_approvers(current_user, OFFICERS, f"Approved trade reopened — {me_l} ⇄ {partner['name']}", f"{me_l} reopened the approved trade for {r['my_date']}. It is off the roster until accepted and approved again.", "Review in Leave Management › Shift Trade")
    return public(await db.member_requests.find_one({"id": request_id}))


def _party(r: dict, me: dict) -> Optional[str]:
    return "requester" if r["requester_personnel_id"] == me["id"] else "partner" if r["partner_personnel_id"] == me["id"] else None


@router.post("/{request_id}/payback-date")
async def propose_payback_date(request_id: str, body: PaybackDateIn, current_user: dict = Depends(get_current_user)):
    """Either member proposes the TBD payback day; the other confirms."""
    r = await load_request(request_id, current_user)
    me = await my_person(current_user)
    side = _party(r, me)
    if r["type"] != "trade" or not side or r["status"] != "approved" or r.get("partner_date"):
        raise HTTPException(status_code=400, detail="Only an approved trade with a TBD payback day can be scheduled")
    check_dates(body.date)
    if body.date == r["my_date"]:
        raise HTTPException(status_code=400, detail="The payback day must be a different day than the shift being covered")
    partner = await db.personnel.find_one(add_tenant_to_query({"id": r["partner_personnel_id"]}, current_user), {"_id": 0})
    await check_works_that_day(partner, body.date, current_user)
    prop = {"date": body.date, "by_personnel_id": me["id"], "by_name": f"{me.get('rank') or ''} {me['name']}".strip(), "at": now_iso()}
    await db.member_requests.update_one({"id": request_id}, {"$set": {"payback_proposal": prop}})
    other = r["partner_personnel_id"] if side == "requester" else r["requester_personnel_id"]
    await create_notification_for_personnel(other, f"Payback day proposed: {body.date}", f"{prop['by_name']} proposes {body.date} as the payback day for your trade ({label(r, 'requester')} ⇄ {label(r, 'partner')}). Confirm or decline under Personnel › Shift Trade.", "request", "/personnel/shift-trade", "Open Shift Trade", None, get_tenant_id(current_user))
    return public(await db.member_requests.find_one({"id": request_id}))


@router.post("/{request_id}/payback-date/{decision}")
async def confirm_payback_date(request_id: str, decision: str, current_user: dict = Depends(get_current_user)):
    r = await load_request(request_id, current_user)
    me = await my_person(current_user)
    prop = r.get("payback_proposal")
    if r["type"] != "trade" or not _party(r, me) or not prop:
        raise HTTPException(status_code=400, detail="No payback day is waiting on you")
    if prop["by_personnel_id"] == me["id"]:
        raise HTTPException(status_code=400, detail="The other member has to confirm the day you proposed")
    if decision not in ("confirm", "decline"):
        raise HTTPException(status_code=400, detail="decision must be confirm or decline")
    tid = get_tenant_id(current_user)
    me_l = f"{me.get('rank') or ''} {me['name']}".strip()
    if decision == "decline":
        await db.member_requests.update_one({"id": request_id}, {"$set": {"payback_proposal": None}})
        await create_notification_for_personnel(prop["by_personnel_id"], "Payback day declined", f"{me_l} declined {prop['date']} as the payback day. Propose another day under Personnel › Shift Trade.", "request", "/personnel/shift-trade", "Open Shift Trade", None, tid)
    else:
        check_dates(prop["date"])
        await db.member_requests.update_one({"id": request_id}, {"$set": {"partner_date": prop["date"], "payback_proposal": None}})
        if r.get("trade_id"):
            await db.shift_trades.update_one({"id": r["trade_id"]}, {"$set": {"partner_date": prop["date"]}})
        await create_notification_for_personnel(prop["by_personnel_id"], f"Payback day confirmed: {prop['date']}", f"{me_l} confirmed {prop['date']}. {label(r, 'requester')} works for {label(r, 'partner')} that day.", "request", "/personnel/shift-trade", "Open Shift Trade", None, tid)
        partner_p = await db.personnel.find_one({"id": r["partner_personnel_id"]}, {"_id": 0}) or {}
        await notify_trade_approvers(current_user, partner_p, f"Trade payback day set — {label(r, 'requester')} ⇄ {label(r, 'partner')}", f"{label(r, 'requester')} will work {prop['date']} for {label(r, 'partner')} (payback for {r['my_date']}).", "Open Leave Management › Shift Trade")
    return public(await db.member_requests.find_one({"id": request_id}))


@router.get("/mine")
async def my_requests(current_user: dict = Depends(get_current_user)):
    p = await db.personnel.find_one(add_tenant_to_query({"payroll_number": current_user.get("payroll_number")}, current_user), {"_id": 0, "id": 1})
    if not p:
        return {"requests": [], "incoming_trades": [], "trades": []}
    pid = p["id"]
    reqs = await db.member_requests.find(add_tenant_to_query({"requester_personnel_id": pid}, current_user), {"_id": 0, "tenant_id": 0, "documents.storage_path": 0}).sort("created_at", -1).to_list(100)
    incoming = await db.member_requests.find(add_tenant_to_query({"type": "trade", "partner_personnel_id": pid, "status": "pending_coworker"}, current_user), {"_id": 0, "tenant_id": 0}).sort("created_at", -1).to_list(50)
    trades = await db.shift_trades.find(add_tenant_to_query({"$or": [{"requester_personnel_id": pid}, {"partner_personnel_id": pid}], "status": "approved"}, current_user), {"_id": 0, "tenant_id": 0}).to_list(100)
    await attach_ranks(reqs + incoming + trades, current_user)
    return {"requests": reqs, "incoming_trades": incoming, "trades": trades}


async def load_request(request_id: str, user: dict) -> dict:
    r = await db.member_requests.find_one(add_tenant_to_query({"id": request_id}, user))
    if not r:
        raise HTTPException(status_code=404, detail="Request not found")
    return r


# ---------- optional supporting document (orders / service confirmation) on bereavement, military & maternity requests ----------
DOC_TYPES = {"application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/heic": "heic", "image/heif": "heif"}
DOC_MAX = 10 * 1024 * 1024
DOC_LIMIT = 3


def doc_public(d: dict) -> dict:
    return {k: d.get(k) for k in ("id", "name", "content_type", "size", "uploaded_by", "uploaded_at")}


@router.post("/{request_id}/documents")
async def upload_request_document(request_id: str, file: UploadFile = File(...), current_user: dict = Depends(get_current_user)):
    from routes.platform_routes import put_object
    r = await load_request(request_id, current_user)
    me = await db.personnel.find_one(add_tenant_to_query({"payroll_number": current_user.get("payroll_number")}, current_user), {"_id": 0, "id": 1})
    if not (can_approve_leave(current_user) or (me and me["id"] == r["requester_personnel_id"])):
        raise HTTPException(status_code=403, detail="Only the member or a Battalion Chief can attach documents to this request")
    if r["type"] != "leave" or r.get("leave_type") not in SPECIAL_TYPES:
        raise HTTPException(status_code=400, detail="Documents can only be attached to bereavement, military, maternity or training requests")
    if r["status"] in ("denied", "cancelled"):
        raise HTTPException(status_code=400, detail="This request is closed")
    ctype = (file.content_type or "").lower()
    if ctype not in DOC_TYPES:
        raise HTTPException(status_code=400, detail="Upload a PDF or a photo (JPG, PNG, HEIC, WebP)")
    if len(r.get("documents") or []) >= DOC_LIMIT:
        raise HTTPException(status_code=400, detail=f"Up to {DOC_LIMIT} documents per request")
    data = await file.read()
    if len(data) > DOC_MAX:
        raise HTTPException(status_code=400, detail="File too large — 10 MB max")
    doc_id = str(uuid.uuid4())
    path = f"bc-staffing/leave-docs/{get_tenant_id(current_user) or 'default'}/{request_id}/{doc_id}.{DOC_TYPES[ctype]}"
    try:
        put_object(path, data, ctype)
    except Exception as e:
        raise HTTPException(status_code=502, detail=f"Could not store the file: {e}")
    d = {"id": doc_id, "name": (file.filename or f"document.{DOC_TYPES[ctype]}")[:120], "content_type": ctype, "size": len(data), "storage_path": path,
         "uploaded_by": current_user.get("name"), "uploaded_at": now_iso()}
    await db.member_requests.update_one({"id": request_id}, {"$push": {"documents": d}})
    return doc_public(d)


@router.get("/{request_id}/documents/{doc_id}")
async def download_request_document(request_id: str, doc_id: str, current_user: dict = Depends(get_current_user)):
    from routes.platform_routes import get_object
    r = await load_request(request_id, current_user)
    me = await db.personnel.find_one(add_tenant_to_query({"payroll_number": current_user.get("payroll_number")}, current_user), {"_id": 0, "id": 1})
    if not (current_user.get("role") in OFFICERS or (me and me["id"] == r["requester_personnel_id"])):
        raise HTTPException(status_code=403, detail="Not allowed")
    d = next((x for x in r.get("documents") or [] if x["id"] == doc_id), None)
    if not d:
        raise HTTPException(status_code=404, detail="Document not found")
    data, ctype = get_object(d["storage_path"])
    return StreamingResponse(io.BytesIO(data), media_type=d.get("content_type") or ctype, headers={"Content-Disposition": f'inline; filename="{d["name"]}"'})


@router.delete("/{request_id}/documents/{doc_id}")
async def delete_request_document(request_id: str, doc_id: str, current_user: dict = Depends(get_current_user)):
    r = await load_request(request_id, current_user)
    me = await db.personnel.find_one(add_tenant_to_query({"payroll_number": current_user.get("payroll_number")}, current_user), {"_id": 0, "id": 1})
    if not (can_approve_leave(current_user) or (me and me["id"] == r["requester_personnel_id"])):
        raise HTTPException(status_code=403, detail="Not allowed")
    if not any(x["id"] == doc_id for x in r.get("documents") or []):
        raise HTTPException(status_code=404, detail="Document not found")
    await db.member_requests.update_one({"id": request_id}, {"$pull": {"documents": {"id": doc_id}}})
    return {"ok": True}


class AcceptBody(BaseModel):
    note: str = ""
    approve: bool = False  # Battalion Chief partner: accept and approve in one step


@router.post("/{request_id}/accept")
async def accept_trade(request_id: str, request: Request, body: AcceptBody = AcceptBody(), current_user: dict = Depends(get_current_user)):
    r = await load_request(request_id, current_user)
    me = await my_person(current_user)
    if r["type"] != "trade" or r["partner_personnel_id"] != me["id"] or r["status"] != "pending_coworker":
        raise HTTPException(status_code=400, detail="This trade is not waiting on you")
    if body.approve and not can_self_approve(current_user):
        raise HTTPException(status_code=403, detail="Only a Battalion Chief can accept and approve in one step")
    await db.member_requests.update_one({"id": request_id}, {"$set": {"status": "pending", "partner_accepted_at": now_iso()}})
    if body.approve:
        r["status"] = "pending"
        return await _approve(r, body.note, current_user)
    await attach_ranks([r], current_user)
    rq, pt = label(r, "requester"), label(r, "partner")
    await create_notification_for_personnel(r["requester_personnel_id"], "Trade accepted", f"{pt} accepted your shift trade. It now goes to an officer for approval.", "request", "/personnel/shift-trade", "Open Shift Trade", None, get_tenant_id(current_user))
    requester = await db.personnel.find_one({"id": r["requester_personnel_id"]}, {"_id": 0}) or {}
    title, msg = f"Shift trade needs your approval — {rq} ⇄ {pt}", f"{pt} agreed to work for {rq} on {r['my_date']} · payback: {pt} off {fmt_payback(r['partner_date'])} ({rq} works). Approve or deny below, or in Leave Management › Shift Trade."
    base = public_base(request)
    await notify_trade_approvers(current_user, requester, title, msg, "Review in Leave Management › Shift Trade", request_id, base)
    if r.get("partner_date") and (me.get("station_id"), _is_officer_rank(me.get("rank"))) != (requester.get("station_id"), _is_officer_rank(requester.get("rank"))):
        await notify_trade_approvers(current_user, me, title, msg, "Review in Leave Management › Shift Trade", request_id, base)
    return public(await db.member_requests.find_one({"id": request_id}))


@router.post("/{request_id}/decline")
async def decline_trade(request_id: str, body: Decision, current_user: dict = Depends(get_current_user)):
    r = await load_request(request_id, current_user)
    me = await my_person(current_user)
    if r["type"] != "trade" or r["partner_personnel_id"] != me["id"] or r["status"] != "pending_coworker":
        raise HTTPException(status_code=400, detail="This trade is not waiting on you")
    await db.member_requests.update_one({"id": request_id}, {"$set": {"status": "declined", "decided_by": me["name"], "decided_at": now_iso(), "decision_note": body.note.strip()[:300]}})
    await create_notification_for_personnel(r["requester_personnel_id"], "Trade declined", f"{me['name']} declined your shift trade request." + (f" Note: {body.note}" if body.note else ""), "request", "/profile", "Open my profile", None, get_tenant_id(current_user))
    return public(await db.member_requests.find_one({"id": request_id}))


@router.post("/{request_id}/cancel")
async def cancel_request(request_id: str, current_user: dict = Depends(get_current_user)):
    r = await load_request(request_id, current_user)
    me = await db.personnel.find_one(add_tenant_to_query({"payroll_number": current_user.get("payroll_number")}, current_user), {"_id": 0, "id": 1})
    mine = r.get("requester_user_id") == current_user["id"] or (bool(me) and me["id"] == r["requester_personnel_id"])  # BC-entered requests have no requester_user_id
    if not mine:
        raise HTTPException(status_code=400, detail="Only your own request can be cancelled")
    if r["status"] not in ("pending", "pending_coworker"):
        raise HTTPException(status_code=400, detail="This request has already been approved — ask your Battalion Chief to reverse it" if r["status"] == "approved" else "Only a request that is still awaiting a decision can be cancelled")
    await db.member_requests.update_one({"id": request_id}, {"$set": {"status": "cancelled", "decided_at": now_iso()}})
    return public(await db.member_requests.find_one({"id": request_id}))


# ---------- officers ----------
async def tenant_settings(user: dict) -> dict:
    tid = get_tenant_id(user)
    t = await db.tenants.find_one({"id": tid}, {"_id": 0, "settings": 1}) if tid else None
    return (t or {}).get("settings") or {}


async def annotate_leave_staffing(rows: List[dict], user: dict):
    """For each leave request: how many of the requester's shift are already approved off / pending on that date, vs the department max."""
    leave_rows = [r for r in rows if r["type"] == "leave"]
    if not leave_rows:
        return
    max_off = int((await tenant_settings(user)).get("max_off_per_shift") or 0)
    people = {p["id"]: p for p in await db.personnel.find(add_tenant_to_query({}, user), {"_id": 0, "id": 1, "shift": 1}).to_list(5000)}
    dates = sorted({d for r in leave_rows for d in request_days(r)})
    approved = await db.leave_records.find(add_tenant_to_query({"status": "approved", "leave_type": {"$nin": list(SPECIAL_TYPES)}, "fmla": {"$ne": True}, "start_date": {"$in": dates}}, user), {"_id": 0, "personnel_id": 1, "start_date": 1}).to_list(5000)
    pending = await db.member_requests.find(add_tenant_to_query({"type": "leave", "status": "pending", "leave_type": {"$nin": list(SPECIAL_TYPES)}, "fmla_used": {"$ne": True}, "start_date": {"$lte": dates[-1]}, "end_date": {"$gte": dates[0]}}, user), {"_id": 0, "id": 1, "requester_personnel_id": 1, "start_date": 1, "end_date": 1, "days": 1}).to_list(5000)
    for r in leave_rows:
        shift = (people.get(r["requester_personnel_id"]) or {}).get("shift")
        same = lambda pid: (people.get(pid) or {}).get("shift") == shift  # noqa: E731
        r["shift"] = shift
        r["days"] = request_days(r)
        r["max_off"] = max_off
        per = {}
        for d in r["days"]:
            off = sum(1 for a in approved if a["start_date"] == d and same(a["personnel_id"]))
            pend = sum(1 for p in pending if p["id"] != r["id"] and d in request_days(p) and same(p["requester_personnel_id"]))
            per[d] = {"off": off, "pending": pend, "over": bool(max_off) and off >= max_off}
        r["day_staffing"] = per
        r["off_count"] = max((v["off"] for v in per.values()), default=0)
        r["pending_count"] = max((v["pending"] for v in per.values()), default=0)
        r["over_max"] = any(v["over"] for v in per.values())


@router.get("")
async def list_requests(type: Optional[str] = None, status: Optional[str] = None, current_user: dict = Depends(require_role(OFFICERS))):
    q = {}
    if type:
        q["type"] = type
    if status:
        q["status"] = {"$in": status.split(",")}
    rows = await db.member_requests.find(add_tenant_to_query(q, current_user), {"_id": 0, "tenant_id": 0, "documents.storage_path": 0}).sort("created_at", -1).to_list(500)
    await annotate_leave_staffing(rows, current_user)
    await attach_ranks(rows, current_user)
    return {"requests": rows, "can_approve_leave": can_approve_leave(current_user), "can_approve_trades": can_approve_trades(current_user)}


@router.get("/trades/day")
async def trades_for_day(date: str, current_user: dict = Depends(get_current_user)):
    """Approved trades touching one date: who is working for whom (used by worksheet remarks, apparatus assignments, on-duty views)."""
    trades = await db.shift_trades.find(add_tenant_to_query({"status": "approved", "$or": [{"my_date": date}, {"partner_date": date}]}, current_user), {"_id": 0, "tenant_id": 0}).to_list(200)
    ids = {t["requester_personnel_id"] for t in trades} | {t["partner_personnel_id"] for t in trades}
    people = {p["id"]: p for p in await db.personnel.find(add_tenant_to_query({"id": {"$in": list(ids)}, "is_active": {"$ne": False}}, current_user), {"_id": 0, "id": 1, "name": 1, "rank": 1, "shift": 1, "station_id": 1}).to_list(500)}
    out = []
    for t in trades:
        # my_date: requester is off, partner works in their place · partner_date: the reverse
        off_id, work_id = (t["requester_personnel_id"], t["partner_personnel_id"]) if t["my_date"] == date else (t["partner_personnel_id"], t["requester_personnel_id"])
        if off_id not in people or work_id not in people:
            continue  # a member was removed — trade no longer staffs anyone
        off, work = people[off_id], people[work_id]
        out.append({"trade_id": t["id"], "date": date, "off_personnel_id": off_id, "off_name": off.get("name") or (t["requester_name"] if off_id == t["requester_personnel_id"] else t["partner_name"]), "off_rank": off.get("rank", ""),
                    "working_personnel_id": work_id, "working_name": work.get("name") or (t["partner_name"] if work_id == t["partner_personnel_id"] else t["requester_name"]), "working_rank": work.get("rank", ""), "working_home_shift": work.get("shift"),
                    "station_id": off.get("station_id"), "shift": off.get("shift"), "approved_by": t.get("approved_by")})
    return out


@router.get("/payback")
async def payback_tally(current_user: dict = Depends(get_current_user)):
    """Shift-trade ledger: per member, shifts others covered for them vs shifts they covered (approved trades, incl. future). Officers see everyone; members see themselves."""
    settings = await tenant_settings(current_user)
    if not settings.get("trade_payback_tracking"):
        return {"enabled": False, "members": []}
    trades = await db.shift_trades.find(add_tenant_to_query({"status": "approved"}, current_user), {"_id": 0, "tenant_id": 0}).to_list(5000)
    await attach_ranks(trades, current_user)
    tally: dict = {}
    def bump(pid, name, key, other, d):
        m = tally.setdefault(pid, {"personnel_id": pid, "name": name, "covered_for_me": 0, "i_covered": 0, "history": []})
        m[key] += 1
        m["history"].append({"date": d, "kind": key, "other": other})
    for t in trades:
        rq, pt = label(t, "requester"), label(t, "partner")
        bump(t["requester_personnel_id"], rq, "covered_for_me", pt, t["my_date"])
        bump(t["partner_personnel_id"], pt, "i_covered", rq, t["my_date"])
        if t.get("partner_date"):  # TBD payback day → still owed, no repaid leg yet
            bump(t["requester_personnel_id"], rq, "i_covered", pt, t["partner_date"])
            bump(t["partner_personnel_id"], pt, "covered_for_me", rq, t["partner_date"])
    members = []
    for m in tally.values():
        m["balance"] = m["i_covered"] - m["covered_for_me"]  # negative = owes shifts, positive = is owed
        m["history"].sort(key=lambda h: h["date"], reverse=True)
        members.append(m)
    if not can_approve_trades(current_user):
        p = await db.personnel.find_one(add_tenant_to_query({"payroll_number": current_user.get("payroll_number")}, current_user), {"_id": 0, "id": 1})
        members = [m for m in members if p and m["personnel_id"] == p["id"]]
    members.sort(key=lambda m: m["balance"])
    return {"enabled": True, "members": members}


@router.get("/trades")
async def list_trades(current_user: dict = Depends(require_role(OFFICERS))):
    return await db.shift_trades.find(add_tenant_to_query({}, current_user), {"_id": 0, "tenant_id": 0}).sort("created_at", -1).to_list(500)


def can_approve_training(user: dict) -> bool:
    return bool(user.get("_is_super_admin")) or user.get("role") in TRAINING_APPROVERS


def require_decider(r: dict, user: dict):
    if r["type"] == "leave" and r.get("leave_type") == "training" and not can_approve_training(user):
        raise HTTPException(status_code=403, detail="Training leave is approved by the Battalion Chief, Assistant Chief or Fire Chief")
    if r["type"] == "leave" and not can_approve_leave(user):
        raise HTTPException(status_code=403, detail="Only a Battalion Chief (or an officer approved to ride up as BC) can approve benefit time")
    if r["type"] == "trade" and not can_approve_trades(user):
        raise HTTPException(status_code=403, detail="Lieutenant or above required")


class FmlaIn(BaseModel):
    fmla_offered: bool


@router.post("/{request_id}/fmla")
async def set_fmla_offered(request_id: str, body: FmlaIn, current_user: dict = Depends(feature_gate("fmla"))):
    """Sick / maternity: record that FMLA options were offered. Member while pending; officer any time before denial."""
    r = await load_request(request_id, current_user)
    if r["type"] != "leave" or r.get("leave_type") not in FMLA_TYPES:
        raise HTTPException(status_code=400, detail="FMLA applies to sick and maternity requests only")
    me = await db.personnel.find_one(add_tenant_to_query({"payroll_number": current_user.get("payroll_number")}, current_user), {"_id": 0, "id": 1})
    officer = can_approve_leave(current_user)
    mine = bool(me) and me["id"] == r["requester_personnel_id"]
    if not officer and not (mine and r["status"] == "pending"):
        raise HTTPException(status_code=403, detail="Only the member (while pending) or a Battalion Chief can change this")
    if r["status"] in ("denied", "cancelled"):
        raise HTTPException(status_code=400, detail="This request is closed")
    await db.member_requests.update_one({"id": request_id}, {"$set": {"fmla_offered": body.fmla_offered, "fmla_marked_by": current_user["name"], "fmla_marked_at": now_iso()}})
    return public(await db.member_requests.find_one({"id": request_id}))


class FmlaUsedIn(BaseModel):
    fmla: bool


@router.post("/{request_id}/fmla-used")
async def set_fmla_used(request_id: str, body: FmlaUsedIn, current_user: dict = Depends(feature_gate("fmla"))):
    """Officer designates approved sick / vacation / holiday / maternity leave as FMLA → worksheet counts it under FMLA (-), not max-off. Live and retroactive."""
    if not can_approve_leave(current_user):
        raise HTTPException(status_code=403, detail="Only a Battalion Chief or Admin can designate FMLA")
    r = await load_request(request_id, current_user)
    if r["type"] != "leave" or r.get("leave_type") not in FMLA_USED_TYPES:
        raise HTTPException(status_code=400, detail="FMLA can be designated on sick, vacation, holiday or maternity leave")
    if r["status"] not in ("pending", "approved"):
        raise HTTPException(status_code=400, detail="This request is closed")
    await db.member_requests.update_one({"id": request_id}, {"$set": {"fmla_used": body.fmla, "fmla_used_by": current_user["name"], "fmla_used_at": now_iso()}})
    ids = r.get("leave_record_ids") or ([r["leave_record_id"]] if r.get("leave_record_id") else [])
    if ids:
        await db.leave_records.update_many(add_tenant_to_query({"id": {"$in": ids}}, current_user), {"$set": {"fmla": body.fmla, "fmla_by": current_user["name"]}})
    return public(await db.member_requests.find_one({"id": request_id}))


class OnBehalfIn(LeaveRequestIn):
    personnel_id: str
    fmla: bool = False
    end_date: Optional[str] = None   # optional: expand days from days[0]..end_date to the member's work days
    approve: bool = True             # False leaves it pending in the requests panel for a Chief to decide


@router.post("/leave/on-behalf")
async def enter_leave_on_behalf(data: OnBehalfIn, current_user: dict = Depends(get_current_user)):
    """BC / Admin enters leave for a member — benefit time (+ Add Sick / Vacation / Holiday) or special leave (Special Leave Management).
    Flows through the same request pipeline: no stacking on days already covered, balances, worksheet, calendar, projections, notifications. Past dates allowed."""
    if not can_approve_leave(current_user):
        raise HTTPException(status_code=403, detail="Only a Battalion Chief or Admin can enter leave for a member")
    await check_leave_type(data.leave_type, current_user)
    if getattr(data, "fmla_offered", None) and not await feature_on(current_user, "fmla"):
        data.fmla_offered = False
    if data.leave_type == "training" and not can_approve_training(current_user):
        raise HTTPException(status_code=403, detail="Training leave is approved by the Battalion Chief, Assistant Chief or Fire Chief")
    if data.hours <= 0:
        raise HTTPException(status_code=400, detail="Hours must be greater than zero")
    if not data.days:
        raise HTTPException(status_code=400, detail="Pick at least one day")
    for d in list(data.days) + ([data.end_date] if data.end_date else []):
        try:
            date.fromisoformat(d)
        except (TypeError, ValueError):
            raise HTTPException(status_code=400, detail=f"Invalid date: {d!r} (use YYYY-MM-DD)")
    me = await db.personnel.find_one(add_tenant_to_query({"id": data.personnel_id}, current_user), {"_id": 0})
    if not me:
        raise HTTPException(status_code=404, detail="Member not found")
    days = sorted(set(data.days))
    if data.end_date and data.end_date > days[0]:
        days = await work_days_between(me, days[0], data.end_date, current_user)
        if not days:
            raise HTTPException(status_code=400, detail=f"{me['name']} has no scheduled work days between {data.days[0]} and {data.end_date}")
    await check_leave_days(me, days, current_user)
    await check_no_stacked_leave(me, days, data.leave_type, current_user, who=me["name"])
    extra = await check_special_leave(me, data, days, current_user) if data.leave_type in SPECIAL_TYPES else {}
    total = data.hours * len(days)
    doc = add_tenant_to_doc({"id": str(uuid.uuid4()), "type": "leave", "status": "pending", "requester_personnel_id": me["id"], "requester_name": me["name"], "requester_user_id": None,
                             "leave_type": data.leave_type, "days": days, "hours_per_day": data.hours, "start_date": days[0], "end_date": days[-1], "hours": total, "notes": (data.notes or "").strip()[:500], **extra,
                             "fmla_offered": bool(data.fmla_offered) if data.leave_type in FMLA_TYPES else None,
                             "fmla_used": bool(data.fmla) if data.leave_type in FMLA_USED_TYPES else None, "fmla_used_by": current_user["name"] if data.fmla else None,
                             "on_behalf": True, "entered_by": current_user["name"], "entered_at": now_iso(),
                             "created_at": now_iso(), "decided_by": None, "decided_at": None, "decision_note": "", "leave_record_id": None, "leave_record_ids": [], "day_status": {}}, current_user)
    await db.member_requests.insert_one(doc)
    if not data.approve:
        await create_notification_for_personnel(me["id"], f"{data.leave_type.capitalize()} leave entered for you", f"{current_user['name']} entered {len(days)} day(s) of {data.leave_type} leave starting {days[0]} — awaiting approval.", "request", "/personnel/leave-request", "Open Leave Request", None, get_tenant_id(current_user))
        return public(doc)
    return await _approve(doc, f"Entered by {current_user['name']} on the member's behalf", current_user)


async def work_days_between(me: dict, start: str, end: str, user: dict) -> List[str]:
    """Member's scheduled work days in a range: own shift days plus extra days (OT, fill-in, trade)."""
    from auth import get_shift_for_date
    extra = await scheduled_work_days(me["id"], user, start, end)
    out, d, last = [], date.fromisoformat(start), date.fromisoformat(end)
    while d <= last:
        s = d.isoformat()
        if (me.get("shift") and get_shift_for_date(s, get_tenant_id(user)) == me["shift"]) or s in extra or not me.get("shift"):
            out.append(s)
        d += timedelta(days=1)
    return out


@router.get("/fmla-report", dependencies=[Depends(feature_gate("fmla"))])
async def fmla_report(start_date: Optional[str] = None, end_date: Optional[str] = None, current_user: dict = Depends(require_role(OFFICERS))):
    """HR view: every sick / vacation / holiday / maternity request with FMLA offered / FMLA designated, plus BC-entered records flagged FMLA."""
    q = {"type": "leave", "leave_type": {"$in": list(FMLA_USED_TYPES)}, "status": {"$ne": "cancelled"}}
    if start_date:
        q["end_date"] = {"$gte": start_date}
    if end_date:
        q["start_date"] = {"$lte": end_date}
    rows = await db.member_requests.find(add_tenant_to_query(q, current_user), {"_id": 0, "tenant_id": 0, "documents": 0}).sort("start_date", -1).to_list(2000)
    await attach_ranks(rows, current_user)
    people = {p["id"]: p for p in await db.personnel.find(add_tenant_to_query({}, current_user), {"_id": 0, "id": 1, "name": 1, "rank": 1, "shift": 1, "station_id": 1}).to_list(5000)}
    stations = {s["id"]: s for s in await db.stations.find(add_tenant_to_query({}, current_user), {"_id": 0, "id": 1, "station_number": 1, "name": 1}).to_list(200)}
    linked = {rid for r in rows for rid in (r.get("leave_record_ids") or [])}
    out = []
    for r in rows:
        p = people.get(r["requester_personnel_id"]) or {}
        out.append({"id": r["id"], "source": "request", "personnel_id": r["requester_personnel_id"], "name": r["requester_name"], "rank": p.get("rank"), "shift": p.get("shift"), "station": (stations.get(p.get("station_id")) or {}).get("station_number"),
                    "leave_type": r["leave_type"], "days": request_days(r), "approved_days": r.get("approved_days"), "hours": r.get("hours"), "status": r["status"], "pay_source": r.get("pay_source"),
                    "fmla_offered": r.get("fmla_offered"), "fmla_used": bool(r.get("fmla_used")), "fmla_used_by": r.get("fmla_used_by"), "decided_by": r.get("decided_by"), "decided_at": r.get("decided_at"), "created_at": r.get("created_at"), "entered_by": r.get("entered_by")})
    rq = {"fmla": True, "leave_type": {"$in": list(FMLA_USED_TYPES)}}
    if start_date:
        rq["end_date"] = {"$gte": start_date}
    if end_date:
        rq["start_date"] = {"$lte": end_date}
    for rec in await db.leave_records.find(add_tenant_to_query(rq, current_user), {"_id": 0}).to_list(2000):
        if rec["id"] in linked:
            continue
        p = people.get(rec["personnel_id"]) or {}
        out.append({"id": rec["id"], "source": "record", "personnel_id": rec["personnel_id"], "name": p.get("name") or "—", "rank": p.get("rank"), "shift": p.get("shift"), "station": (stations.get(p.get("station_id")) or {}).get("station_number"),
                    "leave_type": rec["leave_type"], "days": [rec["start_date"]], "approved_days": [rec["start_date"]], "hours": rec.get("hours"), "status": rec.get("status", "approved"), "pay_source": rec.get("pay_source"),
                    "fmla_offered": None, "fmla_used": True, "fmla_used_by": rec.get("fmla_by"), "decided_by": None, "decided_at": None, "created_at": rec.get("created_at"), "entered_by": "BC leave record"})
    out.sort(key=lambda x: (x["days"][0] if x["days"] else ""), reverse=True)
    return {"rows": out, "total": len(out), "fmla_used": sum(1 for x in out if x["fmla_used"]), "fmla_offered": sum(1 for x in out if x["fmla_offered"])}


class PaySourceIn(BaseModel):
    pay_source: str


@router.post("/{request_id}/pay-source")
async def switch_pay_source(request_id: str, body: PaySourceIn, current_user: dict = Depends(get_current_user)):
    """Maternity: change which bank pays (sick / vacation / holiday) or put the member on unpaid leave.
    Member while pending; officer while pending or approved (records re-booked so balances move between banks)."""
    r = await load_request(request_id, current_user)
    if r["type"] != "leave" or r.get("leave_type") != "maternity":
        raise HTTPException(status_code=400, detail="Only maternity leave has a pay source")
    new = body.pay_source.strip().lower()
    if new not in PAY_SOURCES:
        raise HTTPException(status_code=400, detail="Pay source must be sick, vacation, holiday or unpaid")
    officer = can_approve_leave(current_user)
    me = await db.personnel.find_one(add_tenant_to_query({"payroll_number": current_user.get("payroll_number")}, current_user), {"_id": 0, "id": 1})
    mine = bool(me) and me["id"] == r["requester_personnel_id"]
    if not officer and not (mine and r["status"] == "pending"):
        raise HTTPException(status_code=403, detail="Only the member (while pending) or a Battalion Chief can change how maternity leave is paid")
    if r["status"] not in ("pending", "approved"):
        raise HTTPException(status_code=400, detail="Only a pending or approved request can be changed")
    old = r.get("pay_source") or "unpaid"
    if new == old:
        return public(r)
    hours = r.get("hours") or 0
    await check_pay_source_balance(r["requester_personnel_id"], new, hours, current_user)
    upd = {"pay_source": new, "pay_source_changed_by": current_user["name"], "pay_source_changed_at": now_iso(), "pay_source_changed_from": old}
    if r["status"] == "approved":
        for rid in r.get("leave_record_ids") or ([r["leave_record_id"]] if r.get("leave_record_id") else []):
            if await db.leave_records.find_one(add_tenant_to_query({"id": rid}, current_user)):
                await delete_leave_record(rid, current_user)
        per_day = r.get("hours_per_day") or (hours / max(1, len(r.get("approved_days") or request_days(r))))
        new_ids = []
        for d in (r.get("approved_days") or request_days(r)):
            rec = await create_leave_record(LeaveRecordCreate(personnel_id=r["requester_personnel_id"], leave_type="maternity", start_date=d, end_date=d, hours=per_day, status="approved", pay_source=new, notes=(r.get("notes") or "") + f" (requested by member, approved by {r.get('decided_by') or current_user['name']}; pay source changed {old} → {new} by {current_user['name']})"), current_user)
            new_ids.append(rec.id)
        upd.update({"leave_record_ids": new_ids, "leave_record_id": new_ids[0] if new_ids else None})
    await db.member_requests.update_one({"id": request_id}, {"$set": upd})
    tid = get_tenant_id(current_user)
    when = ", ".join(request_days(r)[:4])
    label_new = "unpaid leave" if new == "unpaid" else f"{new} time"
    if mine and not officer:
        await notify_approvers(current_user, [UserRole.BATTALION_CHIEF, UserRole.ADMIN, UserRole.CAPTAIN, UserRole.LIEUTENANT], f"Maternity pay source changed — {r['requester_name']}", f"{r['requester_name']} will use {label_new} for maternity leave {when}.", "Review in Leave Management", "can_approve_leave")
    else:
        await create_notification_for_personnel(r["requester_personnel_id"], f"Maternity leave now paid from {label_new}", f"{current_user['name']} changed your maternity leave for {when} from {old} to {label_new}{' (your balances were adjusted)' if r['status'] == 'approved' else ''}.", "request", "/personnel/leave-request", "Open Leave Request", None, tid)
    return public(await db.member_requests.find_one({"id": request_id}))



class LeaveTypeIn(BaseModel):
    leave_type: str


@router.post("/{request_id}/type")
async def switch_leave_type(request_id: str, body: LeaveTypeIn, current_user: dict = Depends(get_current_user)):
    """Switch a leave request between vacation / holiday / sick without a new request.
    Member: while pending. Officer (can approve leave): while pending or approved (records are re-booked, balances adjust).
    P-021: vacation & holiday may go negative; sick cannot — a switch to sick is blocked when the sick balance is short."""
    r = await load_request(request_id, current_user)
    if r["type"] != "leave":
        raise HTTPException(status_code=400, detail="Only benefit-time requests have a leave type")
    new = body.leave_type
    if new not in BANK_TYPES:
        raise HTTPException(status_code=400, detail="Only vacation, holiday and sick can be switched between each other")
    if r["leave_type"] not in BANK_TYPES:
        raise HTTPException(status_code=400, detail="Bereavement, military and maternity leave can't be switched to benefit time — cancel and submit a new request instead")
    if new == r["leave_type"]:
        return public(r)
    officer = can_approve_leave(current_user)
    me = await db.personnel.find_one(add_tenant_to_query({"payroll_number": current_user.get("payroll_number")}, current_user), {"_id": 0, "id": 1})
    mine = bool(me) and me["id"] == r["requester_personnel_id"]
    if not officer and not mine:
        raise HTTPException(status_code=403, detail="Only the member or a Battalion Chief can change the leave type")
    if r["status"] == "approved" and not officer:
        raise HTTPException(status_code=403, detail="Once approved, only a Battalion Chief can switch the type")
    if r["status"] not in ("pending", "approved"):
        raise HTTPException(status_code=400, detail="Only a pending or approved request can be switched")
    person = await db.personnel.find_one(add_tenant_to_query({"id": r["requester_personnel_id"]}, current_user), {"_id": 0})
    hours = r.get("hours") or 0
    balance = float((person or {}).get(f"{new}_current_balance", 0) or 0)
    tenant = await db.tenants.find_one({"id": get_tenant_id(current_user)}, {"_id": 0, "settings": 1}) if get_tenant_id(current_user) else None
    pto = ((tenant or {}).get("settings") or {}).get("pto_settings") or {}
    allow_negative = False if new == "sick" else bool(pto.get(f"{new}_allow_negative", True))
    if not allow_negative and balance - hours < 0:
        raise HTTPException(status_code=400, detail=f"Not enough {new} time: {balance:g} hrs available, {hours:g} hrs needed. Per policy P-021 {new} time cannot go negative.")
    warn = balance - hours < 0
    old = r["leave_type"]
    upd = {"leave_type": new, "type_changed_by": current_user["name"], "type_changed_at": now_iso(), "type_changed_from": old}
    if r["status"] == "approved":
        ids = r.get("leave_record_ids") or ([r["leave_record_id"]] if r.get("leave_record_id") else [])
        for rid in ids:
            if await db.leave_records.find_one(add_tenant_to_query({"id": rid}, current_user)):
                await delete_leave_record(rid, current_user)
        per_day = r.get("hours_per_day") or (hours / max(1, len(r.get("approved_days") or request_days(r))))
        new_ids = []
        for d in (r.get("approved_days") or request_days(r)):
            rec = await create_leave_record(LeaveRecordCreate(personnel_id=r["requester_personnel_id"], leave_type=new, start_date=d, end_date=d, hours=per_day, status="approved", notes=(r.get("notes") or "") + f" (requested by member, approved by {r.get('decided_by') or current_user['name']}; switched from {old} by {current_user['name']})"), current_user)
            new_ids.append(rec.id)
        upd.update({"leave_record_ids": new_ids, "leave_record_id": new_ids[0] if new_ids else None})
    await db.member_requests.update_one({"id": request_id}, {"$set": upd})
    tid = get_tenant_id(current_user)
    when = ", ".join(request_days(r)[:4])
    if mine and not officer:
        await notify_approvers(current_user, [UserRole.BATTALION_CHIEF, UserRole.ADMIN, UserRole.CAPTAIN, UserRole.LIEUTENANT], f"Request changed to {new} — {r['requester_name']}", f"{r['requester_name']} switched the {old} request for {when} to {new}.", "Review in Leave Management", "can_approve_leave")
    else:
        await create_notification_for_personnel(r["requester_personnel_id"], f"Benefit time switched to {new}", f"{current_user['name']} changed your {old} request for {when} to {new}{' (your balance is still adjusted)' if r['status'] == 'approved' else ''}.", "request", "/personnel/leave-request", "Open Leave Request", None, tid)
    out = public(await db.member_requests.find_one({"id": request_id}))
    out["balance_warning"] = f"{new.title()} balance will go negative ({balance - hours:g} hrs) — allowed by P-021, must be reimbursed." if warn else None
    return out


@router.post("/{request_id}/approve")
async def approve_request(request_id: str, body: Decision, current_user: dict = Depends(require_role(OFFICERS))):
    r = await load_request(request_id, current_user)
    require_decider(r, current_user)
    if r["status"] != "pending":
        raise HTTPException(status_code=400, detail="Only a pending request can be approved" + (" — the coworker has not accepted yet" if r["status"] == "pending_coworker" else ""))
    return await _approve(r, body.note, current_user, body.days)


def can_self_approve(user: dict) -> bool:
    """Battalion Chiefs (and admins) may accept/approve trades they are part of."""
    return bool(user.get("_is_super_admin")) or user.get("role") in (UserRole.BATTALION_CHIEF, UserRole.ADMIN)


async def _approve(r: dict, note: str, current_user: dict, only_days: Optional[List[str]] = None):
    request_id = r["id"]
    upd = {"status": "approved", "decided_by": current_user["name"], "decided_at": now_iso(), "decision_note": note.strip()[:300]}
    tid = get_tenant_id(current_user)
    if r["type"] == "leave":
        days = request_days(r)
        chosen = [d for d in days if d in set(only_days)] if only_days is not None else days
        if not chosen:
            raise HTTPException(status_code=400, detail="Pick at least one day to approve, or deny the request")
        per_day = r.get("hours_per_day") or (r["hours"] / len(days))
        ids = []
        for d in chosen:
            src = (r.get("day_pay_sources") or {}).get(d, r.get("pay_source"))
            tail = f" (entered by {current_user['name']} on the member's behalf)" if r.get("on_behalf") else f" (requested by member, approved by {current_user['name']})"
            if r["leave_type"] == "training":
                tail = f" · training {r.get('training_desc')} {r.get('training_start')}–{r.get('training_end')}" + tail
            rec = await create_leave_record(LeaveRecordCreate(personnel_id=r["requester_personnel_id"], leave_type=r["leave_type"], start_date=d, end_date=d, hours=per_day, status="approved", pay_source=src, fmla=bool(r.get("fmla_used")), notes=(r.get("notes") or "") + tail), current_user)
            ids.append(rec.id)
        denied = [d for d in days if d not in chosen]
        upd.update({"leave_record_id": ids[0], "leave_record_ids": ids, "day_status": {d: ("approved" if d in chosen else "denied") for d in days}, "approved_days": chosen, "denied_days": denied, "hours": per_day * len(chosen)})
        msg = f"Your {r['leave_type']} request was approved by {current_user['name']} for " + (", ".join(chosen) if len(chosen) <= 5 else f"{len(chosen)} days")
        if denied:
            msg += f". Not approved: {', '.join(denied)}"
        from services.calendar_invite import all_day_event, calendar, attach
        lt = r["leave_type"].replace("_", " ").title()
        ics = calendar([all_day_event(uid=f"leave-{r['id']}-{d}", date=d, summary=f"{lt} leave (approved)", description=f"Approved by {current_user['name']} in BC Staffing 360.") for d in chosen]) if chosen else None
        await create_notification_for_personnel(r["requester_personnel_id"], f"{r['leave_type'].title()} {'partly ' if denied else ''}approved", msg + "." + (f" Note: {note}" if note else ""), "request", "/personnel/leave-request", "Open Leave Request", None, tid,
                                                attachments=attach("approved-leave.ics", ics) if ics else None)
    else:
        trade = add_tenant_to_doc({"id": str(uuid.uuid4()), "request_id": r["id"], "status": "approved", "requester_personnel_id": r["requester_personnel_id"], "requester_name": r["requester_name"], "partner_personnel_id": r["partner_personnel_id"], "partner_name": r["partner_name"],
                                   "my_date": r["my_date"], "partner_date": r["partner_date"], "notes": r.get("notes", ""), "approved_by": current_user["name"], "approved_at": now_iso(), "created_at": now_iso()}, current_user)
        await db.shift_trades.insert_one(trade)
        upd["trade_id"] = trade["id"]
        await attach_ranks([r], current_user)
        rq, pt = label(r, "requester"), label(r, "partner")
        from services.calendar_invite import shift_event, calendar, attach, station_label
        people = {p["id"]: p for p in await db.personnel.find({"id": {"$in": [r["requester_personnel_id"], r["partner_personnel_id"]]}}, {"_id": 0, "id": 1, "station_id": 1}).to_list(2)}
        # Each member's file holds the shift they now work: partner covers my_date at the requester's station; requester pays back on partner_date
        work = {r["partner_personnel_id"]: (r["my_date"], r["requester_personnel_id"], rq), r["requester_personnel_id"]: (r.get("partner_date"), r["partner_personnel_id"], pt)}
        for pid in (r["requester_personnel_id"], r["partner_personnel_id"]):
            day, covered, covered_name = work[pid]
            ics = None
            if day and len(day) >= 10 and day[:4].isdigit():
                where = await station_label(tid, (people.get(covered) or {}).get("station_id"), day)
                ics = calendar([await shift_event(tid, uid=f"trade-{trade['id']}-{pid}", date=day, hours=24, summary=f"Shift trade: working for {covered_name}", location=where,
                                                  description=f"Approved shift trade ({rq} / {pt}). Approved by {current_user['name']} in BC Staffing 360.")])
            await create_notification_for_personnel(pid, "Shift trade approved", f"{rq} ⇄ {pt}: {pt} works {r['my_date']}, {rq} works {fmt_payback(r['partner_date'])}. Approved by {current_user['name']}.", "request", "/personnel/shift-trade", "Open Shift Trade", None, tid,
                                                    attachments=attach("shift-trade.ics", ics) if ics else None)
    await db.member_requests.update_one({"id": request_id}, {"$set": upd})
    return public(await db.member_requests.find_one({"id": request_id}))


@router.post("/{request_id}/deny")
async def deny_request(request_id: str, body: Decision, current_user: dict = Depends(require_role(OFFICERS))):
    r = await load_request(request_id, current_user)
    require_decider(r, current_user)
    if r["status"] not in ("pending", "pending_coworker"):
        raise HTTPException(status_code=400, detail="Request already decided")
    return await _deny(r, body.note, current_user)


async def _deny(r: dict, note: str, current_user: dict):
    request_id = r["id"]
    await db.member_requests.update_one({"id": request_id}, {"$set": {"status": "denied", "decided_by": current_user["name"], "decided_at": now_iso(), "decision_note": note.strip()[:300]}})
    what = f"{r['leave_type']} request for {', '.join(request_days(r)) if r.get('days') else r['start_date']}" if r["type"] == "leave" else f"shift trade with {r['partner_name']}"
    await create_notification_for_personnel(r["requester_personnel_id"], "Request denied", f"Your {what} was denied by {current_user['name']}." + (f" Note: {note}" if note else ""), "request", "/profile", "Open my profile", None, get_tenant_id(current_user))
    return public(await db.member_requests.find_one({"id": request_id}))


def _action_page(heading: str, detail: str, base: str, ok: bool = True) -> HTMLResponse:
    color = "#15803d" if ok else "#b91c1c"
    link = f"<p><a href='{esc(base + LEAVE_LINK)}' style='display:inline-block;background:#374151;color:#fff;padding:10px 16px;border-radius:6px;text-decoration:none'>Open Leave Management</a></p>" if base else ""
    html = (f"<!doctype html><html><head><meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'><title>BC Staffing 360</title></head>"
            f"<body style='margin:0;background:#f3f4f6;font-family:Arial,sans-serif;color:#111'><div style='max-width:520px;margin:40px auto;background:#fff;border-radius:10px;overflow:hidden;box-shadow:0 2px 10px rgba(0,0,0,.08)'>"
            f"<div style='background:#b91c1c;color:#fff;padding:16px 22px;font-weight:bold;font-size:17px'>BC Staffing 360</div>"
            f"<div style='padding:24px 22px'><h2 data-testid='email-action-heading' style='margin:0 0 10px;color:{color};font-size:20px'>{esc(heading)}</h2>"
            f"<p data-testid='email-action-detail' style='margin:0 0 18px;line-height:1.5'>{esc(detail)}</p>{link}</div></div></body></html>")
    return HTMLResponse(html, status_code=200 if ok else 400)


@router.get("/email-action/{token}", response_class=HTMLResponse, include_in_schema=False)
async def email_action(token: str, request: Request, do: str = "approve"):
    """One-tap Approve / Deny from the approver's email. The token is single-use, tied to one approver + one request, and expires."""
    base = public_base(request)
    doc = await db.email_actions.find_one({"token_hash": hashlib.sha256(token.encode()).hexdigest()}, {"_id": 0})
    if not doc:
        return _action_page("This link is not valid", "It may have been replaced by a newer email. Sign in to decide the request in Leave Management.", base, ok=False)
    if doc.get("used_at"):
        return _action_page("Already recorded", "You already used this link. Nothing more to do.", base)
    if doc["expires_at"] < now_iso():
        return _action_page("This link has expired", "Approval links are good for 14 days. Sign in to decide the request in Leave Management.", base, ok=False)
    user = await db.users.find_one({"id": doc["user_id"]}, {"_id": 0})
    if not user or user.get("is_active") is False or not can_approve_trades(user):
        return _action_page("Not authorized", "Your account can no longer approve shift trades.", base, ok=False)
    r = await db.member_requests.find_one({"id": doc["request_id"], **({"tenant_id": doc["tenant_id"]} if doc.get("tenant_id") else {})})
    if not r or r["type"] != "trade":
        return _action_page("Request not found", "This shift trade no longer exists.", base, ok=False)
    who = f"{r['requester_name']} ⇄ {r['partner_name']} on {r['my_date']}"
    if r["status"] != "pending":
        state = {"approved": "approved", "denied": "denied", "cancelled": "cancelled by the member", "reversed": "reversed", "pending_coworker": "reopened and is waiting on the coworker again"}.get(r["status"], r["status"])
        by = f" by {r['decided_by']}" if r.get("decided_by") and r["status"] in ("approved", "denied") else ""
        return _action_page("Already decided", f"The shift trade {who} was already {state}{by}.", base)
    if do not in ("approve", "deny"):
        return _action_page("Unknown action", "Use the Approve or Deny button from your email.", base, ok=False)
    await db.email_actions.update_one({"id": doc["id"]}, {"$set": {"used_at": now_iso(), "action": do}})
    if do == "approve":
        await _approve(r, "Approved from email", user)
        return _action_page("Shift trade approved", f"{who} is approved and on the roster. Both members have been notified.", base)
    await _deny(r, "Denied from email", user)
    return _action_page("Shift trade denied", f"{who} was denied. The requesting member has been notified.", base)


@router.post("/{request_id}/reverse")
async def reverse_request(request_id: str, body: Decision, current_user: dict = Depends(require_role(OFFICERS))):
    """Undo an approval: the leave record is removed and the balance restored; a trade is voided."""
    r = await load_request(request_id, current_user)
    require_decider(r, current_user)
    if r["status"] != "approved":
        raise HTTPException(status_code=400, detail="Only an approved request can be reversed")
    tid = get_tenant_id(current_user)
    if r["type"] == "leave" and (r.get("leave_record_ids") or r.get("leave_record_id")):
        for rid in (r.get("leave_record_ids") or [r["leave_record_id"]]):
            if await db.leave_records.find_one(add_tenant_to_query({"id": rid}, current_user)):
                await delete_leave_record(rid, current_user)
        msg = f"Your approved {r['leave_type']} for {', '.join(r.get('approved_days') or [r['start_date']])} was reversed by {current_user['name']}; your balance has been restored."
    elif r["type"] == "trade" and r.get("trade_id"):
        await db.shift_trades.update_one({"id": r["trade_id"]}, {"$set": {"status": "reversed", "reversed_by": current_user["name"], "reversed_at": now_iso()}})
        msg = f"The approved shift trade {r['requester_name']} ⇄ {r['partner_name']} was reversed by {current_user['name']}."
        await create_notification_for_personnel(r["partner_personnel_id"], "Shift trade reversed", msg, "request", "/profile", "Open my profile", None, tid)
    else:
        msg = "Your approved request was reversed."
    await db.member_requests.update_one({"id": request_id}, {"$set": {"status": "reversed", "reversed_by": current_user["name"], "reversed_at": now_iso(), "decision_note": body.note.strip()[:300]}})
    await create_notification_for_personnel(r["requester_personnel_id"], "Request reversed", msg + (f" Note: {body.note}" if body.note else ""), "request", "/profile", "Open my profile", None, tid)
    return public(await db.member_requests.find_one({"id": request_id}))


# ---------- approvers (who may approve benefit time) ----------
@router.get("/approvers")
async def list_approvers(current_user: dict = Depends(require_role([UserRole.ADMIN, UserRole.BATTALION_CHIEF]))):
    q = add_tenant_to_query({"role": {"$in": [UserRole.CAPTAIN, UserRole.LIEUTENANT]}, "is_active": True}, current_user)
    rows = await db.users.find(q, {"_id": 0, "id": 1, "name": 1, "rank": 1, "role": 1, "can_approve_leave": 1}).sort("name", 1).to_list(500)
    return [{**u, "can_approve_leave": bool(u.get("can_approve_leave"))} for u in rows]


@router.put("/approvers/{user_id}")
async def set_approver(user_id: str, body: ApproverFlag, current_user: dict = Depends(require_role([UserRole.ADMIN, UserRole.BATTALION_CHIEF]))):
    q = add_tenant_to_query({"id": user_id, "role": {"$in": [UserRole.CAPTAIN, UserRole.LIEUTENANT]}}, current_user)
    res = await db.users.update_one(q, {"$set": {"can_approve_leave": body.can_approve_leave, "updated_at": now_iso()}})
    if not res.matched_count:
        raise HTTPException(status_code=404, detail="Officer not found")
    return {"id": user_id, "can_approve_leave": body.can_approve_leave}

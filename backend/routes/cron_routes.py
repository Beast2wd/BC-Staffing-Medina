"""Platform cron webhooks (.emergent/crons.yml). Day-before shift-trade reminders."""
import asyncio
import logging
import os
import secrets
from datetime import datetime, timedelta, timezone
from shift_schedule import shift_for_date
from typing import Optional
from zoneinfo import ZoneInfo

from fastapi import APIRouter, BackgroundTasks, Header, HTTPException, Request

from database import db
from routes.user_notifications_routes import create_notification, create_notification_for_personnel

router = APIRouter(prefix="/cron", tags=["cron"])

SLOT_HOUR = {"morning": 8, "evening": 18}


def _check_auth(authorization: Optional[str]):
    secret = os.environ.get("WEBHOOK_CRON_SECRET")
    if not secret or not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Unauthorized")
    if not secrets.compare_digest(authorization[7:], secret):
        raise HTTPException(status_code=401, detail="Unauthorized")


def _tenant_tz(t: dict) -> str:
    return (t or {}).get("timezone") or ((t or {}).get("settings") or {}).get("timezone") or "America/Chicago"


async def send_trade_reminders(force_slot: Optional[str] = None, force_date: Optional[str] = None) -> dict:
    """For every tenant whose local hour matches an enabled slot, remind both members of tomorrow's trades. Idempotent."""
    sent = 0
    tenants = await db.tenants.find({}, {"_id": 0, "id": 1, "timezone": 1, "settings": 1}).to_list(1000)
    tenants.append({"id": None})  # legacy single-tenant docs
    for t in tenants:
        settings = t.get("settings") or {}
        now_local = datetime.now(ZoneInfo(_tenant_tz(t)))
        slot = force_slot or next((s for s, h in SLOT_HOUR.items() if h == now_local.hour), None)
        if not slot or not settings.get(f"trade_reminder_{slot}", True):
            continue
        tomorrow = force_date or (now_local + timedelta(days=1)).date().isoformat()
        q = {"status": "approved", "$or": [{"my_date": tomorrow}, {"partner_date": tomorrow}]}
        q["tenant_id"] = t["id"] if t["id"] else {"$in": [None, ""]}
        trades = await db.shift_trades.find(q, {"_id": 0}).to_list(500)
        if not trades:
            continue
        ids = {x for tr in trades for x in (tr["requester_personnel_id"], tr["partner_personnel_id"])}
        people = {p["id"]: p for p in await db.personnel.find({"id": {"$in": list(ids)}}, {"_id": 0, "id": 1, "name": 1, "rank": 1, "station_id": 1}).to_list(1000)}
        stations = {s["id"]: s for s in await db.stations.find({"id": {"$in": list({p.get("station_id") for p in people.values()} - {None})}}, {"_id": 0, "id": 1, "station_number": 1}).to_list(500)}
        for tr in trades:
            key = f"{tr['id']}:{tomorrow}:{slot}"
            if await db.trade_reminders_sent.find_one({"key": key}):
                continue
            off_id, work_id = (tr["requester_personnel_id"], tr["partner_personnel_id"]) if tr["my_date"] == tomorrow else (tr["partner_personnel_id"], tr["requester_personnel_id"])
            off, work = people.get(off_id), people.get(work_id)
            if not off or not work:
                continue
            lbl = lambda p: f"{p.get('rank') or ''} {p['name']}".strip()  # noqa: E731
            sta = stations.get(off.get("station_id"), {}).get("station_number")
            where = f" at Station {sta}" if sta else ""
            await create_notification_for_personnel(work_id, f"Trade reminder — you work tomorrow ({tomorrow})", f"You are covering {lbl(off)}'s shift tomorrow{where}.", "request", "/personnel/shift-trade", "Open Shift Trade", {"trade_id": tr["id"]}, t["id"])
            await create_notification_for_personnel(off_id, f"Trade reminder — {lbl(work)} works for you tomorrow ({tomorrow})", f"{lbl(work)} is covering your shift tomorrow{where}. Remember you owe them {(tr.get('partner_date') or 'a day still to be determined') if tr['my_date'] == tomorrow else tr['my_date']}.", "request", "/personnel/shift-trade", "Open Shift Trade", {"trade_id": tr["id"]}, t["id"])
            await db.trade_reminders_sent.insert_one({"key": key, "trade_id": tr["id"], "date": tomorrow, "slot": slot, "sent_at": datetime.now(timezone.utc).isoformat()})
            sent += 1
    return {"sent": sent}


@router.post("/trade-reminders")
async def trade_reminders(request: Request, background: BackgroundTasks, authorization: Optional[str] = Header(None),
                          x_webhook_id: Optional[str] = Header(None), slot: Optional[str] = None, date: Optional[str] = None):
    # Cron endpoints must ack 2xx immediately; enqueue/background the actual work.
    _check_auth(authorization)
    try:
        body = await request.json() if await request.body() else {}
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid JSON body")
    run_id = x_webhook_id or (body or {}).get("run_id")
    if slot and slot not in SLOT_HOUR:
        raise HTTPException(status_code=400, detail="slot must be morning or evening")
    if run_id:
        if await db.cron_runs.find_one({"run_id": run_id}):
            return {"status": "duplicate", "run_id": run_id}
        await db.cron_runs.insert_one({"run_id": run_id, "job": "trade-reminders", "at": datetime.now(timezone.utc).isoformat()})
    background.add_task(_safe_send, slot, date)
    return {"status": "accepted", "run_id": run_id}


async def _safe_send(slot, date):
    try:
        await send_trade_reminders(slot, date)
    except Exception as e:  # background task — never let it die silently
        logging.getLogger("cron").exception("trade-reminders failed: %s", e)


@router.post("/trade-reminders/run-now")
async def trade_reminders_now(authorization: Optional[str] = Header(None), slot: str = "evening", date: Optional[str] = None):
    """Synchronous variant for verification/tests (same secret)."""
    _check_auth(authorization)
    if slot not in SLOT_HOUR:
        raise HTTPException(status_code=400, detail="slot must be morning or evening")
    return await asyncio.wait_for(send_trade_reminders(slot, date), timeout=60)


# ---------- leave projections: BCs of the working shift + deputy chiefs get next two tours' approved vacation/holiday ----------
PROJECTION_HOUR = 7


def _tours(shift: str, start, shift_on, n: int = 2):
    """Next `n` tours (blocks of consecutive working days) for `shift`, after the tour that contains `start`."""
    d = start + timedelta(days=1)
    while shift_on(d.isoformat()) == shift:  # finish the current tour first
        d += timedelta(days=1)
    tours, cur = [], []
    for _ in range(60):
        if shift_on(d.isoformat()) == shift:
            cur.append(d.isoformat())
        elif cur:
            tours.append(cur)
            cur = []
            if len(tours) == n:
                break
        d += timedelta(days=1)
    return tours[:n]


async def send_leave_projections(force_date: Optional[str] = None, force: bool = False) -> dict:
    sent = 0
    tenants = await db.tenants.find({}, {"_id": 0, "id": 1, "timezone": 1, "settings": 1}).to_list(1000)
    tenants.append({"id": None})
    for t in tenants:
        now_local = datetime.now(ZoneInfo(_tenant_tz(t)))
        s = t.get("settings") or {}
        if not force and now_local.hour != int(s.get("leave_projection_hour", PROJECTION_HOUR) if s.get("leave_projection_hour") is not None else PROJECTION_HOUR):
            continue
        today = datetime.strptime(force_date, "%Y-%m-%d").date() if force_date else now_local.date()
        shift_on = lambda ds: shift_for_date(s, ds)  # noqa: E731
        shift = shift_on(today.isoformat())
        if shift_on((today - timedelta(days=1)).isoformat()) == shift and not force:
            continue  # only on the first day of a tour
        key = f"{t['id']}:{today.isoformat()}"
        if await db.leave_projection_sent.find_one({"key": key}) and not force:
            continue
        tours = _tours(shift, today, shift_on, 2)
        if not tours:
            continue
        tq = {"tenant_id": t["id"]} if t["id"] else {"tenant_id": {"$in": [None, ""]}}
        people = {p["id"]: p for p in await db.personnel.find({**tq, "shift": shift, "is_active": {"$ne": False}}, {"_id": 0, "id": 1, "name": 1, "rank": 1, "station_id": 1, "payroll_number": 1}).to_list(5000)}
        stations = {s["id"]: s.get("station_number") for s in await db.stations.find(tq, {"_id": 0, "id": 1, "station_number": 1}).to_list(500)}
        all_days = [d for tour in tours for d in tour]
        recs = await db.leave_records.find({**tq, "status": "approved", "leave_type": {"$in": ["vacation", "holiday", "bereavement", "military", "maternity", "training"]}, "start_date": {"$in": all_days}, "personnel_id": {"$in": list(people)}}, {"_id": 0, "personnel_id": 1, "start_date": 1, "leave_type": 1}).to_list(5000)
        max_off = int(((t.get("settings") or {}).get("max_off_per_shift") or 0))
        lines = []
        for i, tour in enumerate(tours):
            label = "Next tour" if i == 0 else "Tour after"
            span = f"{tour[0][5:].replace('-', '/')}" + (f"–{tour[-1][5:].replace('-', '/')}" if len(tour) > 1 else "")
            parts = []
            for day in tour:
                offs = [r for r in recs if r["start_date"] == day]
                names = ", ".join(f"{(people[r['personnel_id']].get('rank') or '')} {people[r['personnel_id']]['name']}".strip() + (f" (Sta {stations.get(people[r['personnel_id']].get('station_id'))})" if stations.get(people[r['personnel_id']].get('station_id')) else "") + f" · {r['leave_type']}" for r in offs)
                counted = [o for o in offs if o["leave_type"] in ("vacation", "holiday")]  # District-paid leave never counts toward max-off
                flag = " ⚠ AT/OVER MAX" if max_off and len(counted) >= max_off else ""
                parts.append(f"{day[5:].replace('-', '/')}: {len(offs)} off{flag}" + (f" — {names}" if names else ""))
            lines.append(f"{label} ({span}): " + " | ".join(parts))
        total = len(recs)
        title = f"{shift} Shift leave projection — {total} approved vacation/holiday day{'s' if total != 1 else ''} over the next two tours"
        message = "\n".join(lines) if recs else f"No approved vacation or holiday for {shift} Shift in the next two tours ({tours[0][0]} → {tours[-1][-1]})."
        # recipients: Battalion Chiefs on this shift + Deputy Chiefs (by linked personnel), plus BC-role users with no link
        uq = {"is_active": True, **({"tenant_id": t["id"]} if t["id"] else {})}
        users = await db.users.find(uq, {"_id": 0, "id": 1, "role": 1, "payroll_number": 1}).to_list(2000)
        all_people = {p["payroll_number"]: p for p in await db.personnel.find(tq, {"_id": 0, "payroll_number": 1, "rank": 1, "shift": 1}).to_list(5000)}
        extra_ranks = {r for r, on in (("Captain", s.get("leave_projection_captains")), ("Lieutenant", s.get("leave_projection_lieutenants"))) if on}
        targets = []
        for u in users:
            p = all_people.get(u.get("payroll_number"))
            rank = (p or {}).get("rank") or ""
            on_shift = (p or {}).get("shift") == shift
            if rank == "Deputy Chief" or (rank == "Battalion Chief" and on_shift) or (u.get("role") == "battalion_chief" and (not p or on_shift)) or (rank in extra_ranks and on_shift):
                targets.append(u["id"])
        from routes.user_notifications_routes import email_toggles
        send_email = (await email_toggles(t["id"]))["leave_outlook"] if t["id"] else True
        for uid in set(targets):
            await create_notification(uid, title, message, "request", f"/battalion-chief/leave-calendar?month={tours[0][0][:7]}&shift={shift}", "Open Request Calendar", {"shift": shift, "tours": tours}, t["id"], email=send_email)
            sent += 1
        await db.leave_projection_sent.update_one({"key": key}, {"$set": {"key": key, "shift": shift, "sent_at": datetime.now(timezone.utc).isoformat(), "recipients": len(set(targets))}}, upsert=True)
    return {"sent": sent}


@router.post("/leave-projections")
async def leave_projections(request: Request, background: BackgroundTasks, authorization: Optional[str] = Header(None), x_webhook_id: Optional[str] = Header(None)):
    # Cron endpoints must ack 2xx immediately; enqueue/background the actual work.
    _check_auth(authorization)
    try:
        body = await request.json() if await request.body() else {}
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid JSON body")
    run_id = x_webhook_id or (body or {}).get("run_id")
    if run_id:
        if await db.cron_runs.find_one({"run_id": run_id}):
            return {"status": "duplicate", "run_id": run_id}
        await db.cron_runs.insert_one({"run_id": run_id, "job": "leave-projections", "at": datetime.now(timezone.utc).isoformat()})
    background.add_task(_safe_projection)
    return {"status": "accepted", "run_id": run_id}


async def _safe_projection():
    try:
        await send_leave_projections()
    except Exception as e:
        logging.getLogger("cron").exception("leave-projections failed: %s", e)


@router.post("/leave-projections/run-now")
async def leave_projections_now(authorization: Optional[str] = Header(None), date: Optional[str] = None):
    """Synchronous, forced variant for verification/tests (same secret). `date` = pretend today."""
    _check_auth(authorization)
    return await asyncio.wait_for(send_leave_projections(date, force=True), timeout=60)


# ---------- truck check retention: purge checks older than each tenant's retention window ----------

@router.post("/truck-check-retention")
async def truck_check_retention(request: Request, background: BackgroundTasks, authorization: Optional[str] = Header(None), x_webhook_id: Optional[str] = Header(None)):
    # Cron endpoints must ack 2xx immediately; enqueue/background the actual work.
    _check_auth(authorization)
    try:
        body = await request.json() if await request.body() else {}
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid JSON body")
    run_id = x_webhook_id or (body or {}).get("run_id")
    if run_id:
        if await db.cron_runs.find_one({"run_id": run_id}):
            return {"status": "duplicate", "run_id": run_id}
        await db.cron_runs.insert_one({"run_id": run_id, "job": "truck-check-retention", "at": datetime.now(timezone.utc).isoformat()})
    background.add_task(_safe_purge)
    return {"status": "accepted", "run_id": run_id}


async def _safe_purge():
    from routes.truck_check_routes import purge_expired_checks
    try:
        await purge_expired_checks()
    except Exception as e:
        logging.getLogger("cron").exception("truck-check-retention failed: %s", e)


@router.post("/truck-check-retention/run-now")
async def truck_check_retention_now(authorization: Optional[str] = Header(None)):
    """Synchronous variant for verification/tests (same secret)."""
    from routes.truck_check_routes import purge_expired_checks
    _check_auth(authorization)
    return await asyncio.wait_for(purge_expired_checks(), timeout=60)


# ---------- EMS supply alerts: daily digest of expired / ≤30-day / below-par items to the equipment roster ----------

@router.post("/ems-supply-alerts")
async def ems_supply_alerts(request: Request, background: BackgroundTasks, authorization: Optional[str] = Header(None), x_webhook_id: Optional[str] = Header(None)):
    # Cron endpoints must ack 2xx immediately; enqueue/background the actual work.
    _check_auth(authorization)
    try:
        body = await request.json() if await request.body() else {}
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid JSON body")
    run_id = x_webhook_id or (body or {}).get("run_id")
    if run_id:
        if await db.cron_runs.find_one({"run_id": run_id}):
            return {"status": "duplicate", "run_id": run_id}
        await db.cron_runs.insert_one({"run_id": run_id, "job": "ems-supply-alerts", "at": datetime.now(timezone.utc).isoformat()})
    background.add_task(_safe_supply_alerts)
    return {"status": "accepted", "run_id": run_id}


async def _safe_supply_alerts():
    from routes.ems_supply_routes import run_supply_alerts
    from services.ot_summary import send_quarter_summaries
    try:
        await run_supply_alerts()
    except Exception as e:
        logging.getLogger("cron").exception("ems-supply-alerts failed: %s", e)
    # Same daily run also sends the quarterly overtime recap on Jan/Apr/Jul/Oct 1 (5-cron platform limit)
    try:
        await send_quarter_summaries()
    except Exception as e:
        logging.getLogger("cron").exception("ot-quarter-summary failed: %s", e)
    # Nightly payroll (UKG TeleStaff) catch-up for departments that use it
    try:
        from services.payroll_sync import nightly_catch_up
        await nightly_catch_up()
    except Exception as e:
        logging.getLogger("cron").exception("payroll catch-up failed: %s", e)


@router.post("/ot-quarter-summary/run-now")
async def ot_quarter_summary_now(authorization: Optional[str] = Header(None), tenant_id: Optional[str] = None, today: Optional[str] = None, personnel_id: Optional[str] = None):
    """Verification/tests: send the recap now (today=YYYY-MM-DD picks the quarter before it)."""
    from services.ot_summary import send_quarter_summaries
    _check_auth(authorization)
    return await asyncio.wait_for(send_quarter_summaries(tenant_id, today, personnel_id), timeout=120)


@router.post("/ems-supply-alerts/run-now")
async def ems_supply_alerts_now(authorization: Optional[str] = Header(None)):
    """Synchronous variant for verification/tests (same secret)."""
    from routes.ems_supply_routes import run_supply_alerts
    _check_auth(authorization)
    return await asyncio.wait_for(run_supply_alerts(), timeout=120)


@router.post("/cs-monthly-log")
async def cs_monthly_log(request: Request, background: BackgroundTasks, authorization: Optional[str] = Header(None), x_webhook_id: Optional[str] = Header(None)):
    # Cron endpoints must ack 2xx immediately; enqueue/background the actual work.
    _check_auth(authorization)
    try:
        body = await request.json() if await request.body() else {}
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid JSON body")
    run_id = x_webhook_id or (body or {}).get("run_id")
    if run_id:
        if await db.cron_runs.find_one({"run_id": run_id}):
            return {"status": "duplicate", "run_id": run_id}
        await db.cron_runs.insert_one({"run_id": run_id, "job": "cs-monthly-log", "at": datetime.now(timezone.utc).isoformat()})
    background.add_task(_safe_monthly_cs)
    return {"status": "accepted", "run_id": run_id}


async def _safe_monthly_cs():
    from services.cs_monthly import run_monthly_cs_reports
    try:
        await run_monthly_cs_reports()
    except Exception as e:
        logging.getLogger("cron").exception("cs-monthly-log failed: %s", e)


@router.post("/cs-monthly-log/run-now")
async def cs_monthly_log_now(authorization: Optional[str] = Header(None)):
    """Synchronous variant for verification/tests (same secret)."""
    from services.cs_monthly import run_monthly_cs_reports
    _check_auth(authorization)
    return await asyncio.wait_for(run_monthly_cs_reports(), timeout=120)


# ---------- Training: certification expiration reminders (90/60/30 days and on the day) ----------

@router.post("/cert-expirations")
async def cert_expirations(request: Request, background: BackgroundTasks, authorization: Optional[str] = Header(None), x_webhook_id: Optional[str] = Header(None)):
    # Cron endpoints must ack 2xx immediately; enqueue/background the actual work.
    from routes.training_routes import schedule_reminders
    _check_auth(authorization)
    try:
        body = await request.json() if await request.body() else {}
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid JSON body")
    run_id = x_webhook_id or (body or {}).get("run_id")
    if run_id:
        if await db.cron_runs.find_one({"run_id": run_id}):
            return {"status": "duplicate", "run_id": run_id}
        await db.cron_runs.insert_one({"run_id": run_id, "job": "cert-expirations", "at": datetime.now(timezone.utc).isoformat()})
    schedule_reminders(background)
    return {"status": "accepted", "run_id": run_id}


@router.post("/cert-expirations/run-now")
async def cert_expirations_now(authorization: Optional[str] = Header(None)):
    """Synchronous variant for verification/tests (same secret)."""
    from routes.training_routes import send_cert_reminders
    _check_auth(authorization)
    return await asyncio.wait_for(send_cert_reminders(), timeout=120)


# ---------- Document Center: weekly sign-off reminders ----------

@router.post("/doc-signoff-reminders")
async def doc_signoff_reminders(request: Request, background: BackgroundTasks, authorization: Optional[str] = Header(None), x_webhook_id: Optional[str] = Header(None)):
    # Cron endpoints must ack 2xx immediately; enqueue/background the actual work.
    from routes.documents_routes import send_weekly_reminders
    _check_auth(authorization)
    try:
        body = await request.json() if await request.body() else {}
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid JSON body")
    run_id = x_webhook_id or (body or {}).get("run_id")
    if run_id:
        if await db.cron_runs.find_one({"run_id": run_id}):
            return {"status": "duplicate", "run_id": run_id}
        await db.cron_runs.insert_one({"run_id": run_id, "job": "doc-signoff-reminders", "at": datetime.now(timezone.utc).isoformat()})
    background.add_task(send_weekly_reminders)
    return {"status": "accepted", "run_id": run_id}


@router.post("/doc-signoff-reminders/run-now")
async def doc_signoff_reminders_now(authorization: Optional[str] = Header(None)):
    """Synchronous variant for verification/tests (same secret)."""
    from routes.documents_routes import send_weekly_reminders
    _check_auth(authorization)
    return await asyncio.wait_for(send_weekly_reminders(), timeout=120)

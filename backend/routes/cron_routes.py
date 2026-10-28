"""Platform cron webhooks (.emergent/crons.yml). Day-before shift-trade reminders."""
import asyncio
import logging
import os
import secrets
from datetime import datetime, timedelta, timezone
from typing import Optional
from zoneinfo import ZoneInfo

from fastapi import APIRouter, BackgroundTasks, Header, HTTPException, Request

from database import db
from routes.user_notifications_routes import create_notification_for_personnel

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

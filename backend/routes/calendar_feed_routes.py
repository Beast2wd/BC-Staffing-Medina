"""Private calendar subscribe link per member: approved overtime, shift trades and leave, always in sync."""
import os
import secrets
from datetime import date, datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import RedirectResponse, Response

from auth import get_current_user
from database import db
from models import UserRole
from services import mailer
from services.calendar_invite import all_day_event, shift_event, station_label

router = APIRouter(prefix="/calendar", tags=["Calendar feed"])
PAST_DAYS = 60


def _base(request: Request) -> str:
    base = (os.environ.get("APP_PUBLIC_URL") or request.headers.get("origin") or "").strip().rstrip("/")
    if not base.startswith("https://"):
        host = request.headers.get("x-forwarded-host") or request.headers.get("host") or ""
        base = f"https://{host}" if host else ""
    return base


async def _token(user: dict, reset: bool = False) -> str:
    tok = user.get("calendar_token")
    if reset or not tok:
        tok = secrets.token_urlsafe(24)
        await db.users.update_one({"id": user["id"]}, {"$set": {"calendar_token": tok}})
    return tok


def _links(base: str, tok: str) -> dict:
    https = f"{base}/api/calendar/feed/{tok}.ics"
    return {"https_url": https, "webcal_url": "webcal://" + https.split("://", 1)[1], "subscribe_url": f"{base}/api/calendar/subscribe/{tok}"}


async def _personnel_for(user: dict):
    return await db.personnel.find_one({"tenant_id": user.get("tenant_id"), "payroll_number": user.get("payroll_number")}, {"_id": 0, "id": 1, "name": 1, "station_id": 1})


async def build_feed(user: dict) -> bytes:
    tid, me = user.get("tenant_id"), await _personnel_for(user)
    events = []
    if me:
        since = (date.today() - timedelta(days=PAST_DAYS)).isoformat()
        for r in await db.overtime_records.find({"tenant_id": tid, "personnel_id": me["id"], "status": "assigned", "date": {"$gte": since}}, {"_id": 0}).to_list(1000):
            where = await station_label(tid, r.get("station_id"), r["date"])
            events.append(await shift_event(tid, uid=f"ot-{r['id']}", date=r["date"], hours=float(r.get("hours") or 24), summary=f"Overtime: {where}",
                                            location=where, description=f"Approved overtime ({float(r.get('hours') or 24):g} hours).", reminder_hours=12))
        trades = await db.shift_trades.find({"tenant_id": tid, "status": "approved", "$or": [
            {"partner_personnel_id": me["id"], "my_date": {"$gte": since}}, {"requester_personnel_id": me["id"], "partner_date": {"$gte": since}}]}, {"_id": 0}).to_list(500)
        for t in trades:
            mine_cover = t["partner_personnel_id"] == me["id"]
            day = t["my_date"] if mine_cover else t.get("partner_date")
            if not day or not day[:4].isdigit():
                continue
            covered = t["requester_personnel_id"] if mine_cover else t["partner_personnel_id"]
            cp = await db.personnel.find_one({"id": covered}, {"_id": 0, "station_id": 1})
            where = await station_label(tid, (cp or {}).get("station_id"), day)
            who = t.get("requester_name") if mine_cover else t.get("partner_name")
            events.append(await shift_event(tid, uid=f"trade-{t['id']}-{me['id']}", date=day, hours=24, summary=f"Shift trade: working for {who}",
                                            location=where, description=f"Approved shift trade ({t.get('requester_name')} / {t.get('partner_name')})."))
        for lr in await db.leave_records.find({"tenant_id": tid, "personnel_id": me["id"], "status": "approved", "end_date": {"$gte": since}}, {"_id": 0}).to_list(1000):
            d, end = date.fromisoformat(lr["start_date"][:10]), date.fromisoformat((lr.get("end_date") or lr["start_date"])[:10])
            label = (lr.get("leave_type") or "leave").replace("_", " ").title()
            while d <= end and len(events) < 3000:
                events.append(all_day_event(uid=f"leave-{lr['id']}-{d.isoformat()}", date=d.isoformat(), summary=f"{label} leave (approved)"))
                d += timedelta(days=1)
    name = (user.get("name") or "Member").replace(",", " ")
    lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//BC Staffing 360//Member Feed//EN", "METHOD:PUBLISH", "CALSCALE:GREGORIAN",
             f"X-WR-CALNAME:BC Staffing 360 - {name}", "X-WR-CALDESC:Approved overtime\\, shift trades and leave",
             "REFRESH-INTERVAL;VALUE=DURATION:PT1H", "X-PUBLISHED-TTL:PT1H"]
    for e in events:
        lines += e
    return ("\r\n".join(lines + ["END:VCALENDAR"]) + "\r\n").encode()


@router.get("/feed/{token}.ics")
async def feed(token: str):
    """Public (token is the secret). Deactivated users or reset tokens stop working."""
    user = await db.users.find_one({"calendar_token": token}, {"_id": 0}) if len(token) >= 20 else None
    if not user or not user.get("is_active", True):
        raise HTTPException(status_code=404, detail="Calendar link not found")
    await db.users.update_one({"id": user["id"]}, {"$set": {"calendar_last_fetch": datetime.now(timezone.utc).isoformat()}})
    return Response(await build_feed(user), media_type="text/calendar; charset=utf-8", headers={"Cache-Control": "no-cache"})


@router.get("/subscribe/{token}")
async def subscribe(token: str, request: Request):
    """https button target for emails: hands the phone the webcal:// link so it offers Subscribe."""
    if len(token) < 20 or not await db.users.find_one({"calendar_token": token}, {"_id": 1}):
        raise HTTPException(status_code=404, detail="Calendar link not found")
    return RedirectResponse(_links(_base(request), token)["webcal_url"], status_code=302)


@router.get("/my-link")
async def my_link(request: Request, user: dict = Depends(get_current_user)):
    return {**_links(_base(request), await _token(user)), "last_fetch": user.get("calendar_last_fetch")}


@router.post("/my-link/reset")
async def reset_link(request: Request, user: dict = Depends(get_current_user)):
    return _links(_base(request), await _token(user, reset=True))


async def email_link(request: Request, user: dict) -> dict:
    from services.security import user_email
    email = await user_email(user)
    if not email:
        raise HTTPException(status_code=400, detail=f"{user.get('name')} has no email address on file")
    links = _links(_base(request), await _token(user))
    body = (f"<p>Here is your personal BC Staffing 360 calendar link. Add it once and your <b>approved overtime, shift trades and leave</b> "
            f"stay in sync on your phone or laptop calendar automatically.</p>"
            f"<p style='margin:18px 0'><a href='{links['subscribe_url']}' style='background:#dc2626;color:#fff;padding:10px 18px;border-radius:6px;text-decoration:none;font-weight:600'>Add to my calendar</a></p>"
            f"<p style='font-size:13px'><b>iPhone / Mac:</b> tap the button, then Subscribe.<br><b>Outlook:</b> Add calendar › Subscribe from web, paste the link below.<br>"
            f"<b>Google Calendar / Android:</b> on a computer open Google Calendar › Other calendars › + › From URL, paste the link below.</p>"
            f"<p style='font-size:12px;word-break:break-all'>{links['https_url']}</p>"
            f"<p style='font-size:12px'>This link is private to you. Calendars refresh every few hours. You will still get an email for every approval.</p>")
    r = await mailer.send_email(to=email, recipient_name=user.get("name", ""), subject="Your BC Staffing 360 calendar link", html=mailer.wrap_html(user.get("name", ""), body, "Calendar Link"))
    if not r.get("success"):
        raise HTTPException(status_code=502, detail=r.get("error") or "Email failed")
    return {"sent_to": email, **links}


@router.post("/my-link/email")
async def email_my_link(request: Request, user: dict = Depends(get_current_user)):
    return await email_link(request, user)


@router.post("/send-link/{user_id}")
async def admin_send_link(user_id: str, request: Request, user: dict = Depends(get_current_user)):
    if user.get("role") != UserRole.ADMIN and not user.get("_is_super_admin"):
        raise HTTPException(status_code=403, detail="Only admins can send calendar links")
    target = await db.users.find_one({"id": user_id, "tenant_id": user.get("tenant_id")}, {"_id": 0})
    if not target:
        raise HTTPException(status_code=404, detail="User not found")
    return await email_link(request, target)

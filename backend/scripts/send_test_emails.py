"""Send the full set of sample (TEST ONLY) platform emails to one user: python scripts/send_test_emails.py <email> [tenant_id]"""
import asyncio
import sys
sys.path.insert(0, "/app/backend")
from dotenv import load_dotenv
load_dotenv("/app/backend/.env")
from database import db
from services import mailer
from services.calendar_invite import shift_event, all_day_event, calendar, attach, station_label
from routes.user_notifications_routes import _email_copy
from routes.calendar_feed_routes import email_link

TID = sys.argv[2] if len(sys.argv) > 2 else "tenant-medina-county"
T = "TEST ONLY - no action needed. "


class Req:
    headers = {"origin": "https://medina-fire-staffing.preview.emergentagent.com"}


async def main():
    u = await db.users.find_one({"tenant_id": TID, "email": {"$regex": f"^{sys.argv[1]}$", "$options": "i"}}, {"_id": 0})
    uid, out = u["id"], []
    where = await station_label(TID, "sta-10", "2026-12-30")

    ev = await shift_event(TID, uid="test-ot", date="2026-12-30", hours=24, summary=f"Overtime: {where}", location=where, description="TEST approved overtime (24 hours).")
    await _email_copy(uid, "Overtime Approved", f"{T}You have been approved to work 24 hours of overtime on 12/30/2026 at {where}. Approved by Admin User.", "overtime", "/overtime", "View Overtime", attachments=attach("overtime.ics", calendar([ev])))
    out.append("Overtime approved (+ calendar file)")

    cev = await shift_event(TID, uid="test-ot", date="2026-12-30", hours=24, summary=f"Overtime: {where}", location=where, cancel=True)
    await _email_copy(uid, "Overtime Cancelled", f"{T}Your overtime on 12/30/2026 at {where} has been cancelled by Admin User.", "overtime", "/overtime", "View Overtime", attachments=attach("overtime-cancelled.ics", calendar([cev], cancel=True)))
    out.append("Overtime cancelled (+ calendar removal)")

    await _email_copy(uid, "Shift Trade Approval Needed", f"{T}Jake Johnson (Firefighter) requests a shift trade with QA Firefighter: Jake works 01/04/2027, QA Firefighter works 01/07/2027. Please approve or deny.", "shift_trade", "/shift-trades", "Review Trade")
    out.append("Shift trade approval request")

    tw = await station_label(TID, "sta-10", "2027-01-04")
    tev = await shift_event(TID, uid="test-trade", date="2027-01-04", hours=24, summary="Shift trade: working for Jake Johnson", location=tw, description="TEST approved shift trade.")
    await _email_copy(uid, "Shift Trade Approved", f"{T}Your shift trade has been approved. You will work 01/04/2027 at {tw} for Jake Johnson.", "shift_trade", "/shift-trades", "View Trades", attachments=attach("shift-trade.ics", calendar([tev])))
    out.append("Shift trade approved (+ calendar file)")

    lev = [all_day_event(uid=f"test-leave-{d}", date=d, summary="Vacation leave (approved)") for d in ("2027-01-10", "2027-01-11")]
    await _email_copy(uid, "Leave Approved", f"{T}Your Vacation leave for 01/10/2027 to 01/11/2027 (48 hours) has been approved by Admin User.", "leave", "/leave", "View Leave", attachments=attach("leave.ics", calendar(lev)))
    out.append("Leave approved (+ calendar file)")

    await _email_copy(uid, "Overtime recap Q4 2026", T + "Your overtime recap for Q4 2026 (10/01/2026 to 12/31/2026):\nTotal: 72 hours across 3 shifts.\n\nBy fire station:\n  Fire Station 10: 72 hours\n\nBy shift:\n  A Shift: 24 hours\n  B Shift: 48 hours\n\nDates worked: 10/14/2026, 11/20/2026, 12/30/2026", "overtime", "/overtime", "View Overtime")
    out.append("Quarterly overtime recap")

    await email_link(Req(), u)
    out.append(f"Calendar subscribe link (private to {u['name']})")

    code_html = mailer.wrap_html(u["name"], "<p><b>TEST ONLY.</b> Your BC Staffing 360 security code is:</p><p style='font-size:28px;font-weight:bold;letter-spacing:6px'>123456</p><p>It expires in 10 minutes. If you did not try to sign in or delete a controlled-substance entry, tell your administrator.</p>", "Security Code")
    r = await mailer.send_email(to=u["email"], recipient_name=u["name"], subject="TEST · Your security code", html=code_html, tenant_id=TID)
    out.append(f"Security code sample ({r.get('success')})")

    alert_html = mailer.wrap_html(u["name"], "<p><b>TEST ONLY.</b> Unusual sign-in activity: 6 failed sign-ins for employee # 1003 in 10 minutes. The account was locked for 15 minutes.</p><p>Review it under Tools › Security Activity.</p>", "Security Alert")
    r = await mailer.send_email(to=u["email"], recipient_name=u["name"], subject="TEST · Security alert", html=alert_html, tenant_id=TID)
    out.append(f"Security alert sample ({r.get('success')})")
    print("\n".join(out))

asyncio.run(main())

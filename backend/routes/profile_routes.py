"""My Profile — the signed-in member's own benefit time, assignment, service and upcoming items."""
from datetime import date, datetime, timedelta, timezone
from typing import Optional

from fastapi import APIRouter, Depends
from pydantic import BaseModel

from auth import get_current_user
from database import db
from routes.overtime_routes import get_leave_balances
from features import custom_leave_types
from routes.requests_routes import military_counter
from tenant_utils import add_tenant_to_query, get_tenant_id

router = APIRouter(prefix="/profile", tags=["My Profile"])


class ContactUpdate(BaseModel):
    phone: Optional[str] = None
    email: Optional[str] = None


def years_of_service(hire: Optional[str]) -> Optional[float]:
    if not hire:
        return None
    try:
        d = date.fromisoformat(hire[:10])
    except ValueError:
        return None
    return round((date.today() - d).days / 365.25, 1)


async def my_person(user: dict) -> Optional[dict]:
    q = add_tenant_to_query({"payroll_number": user.get("payroll_number")}, user)
    return await db.personnel.find_one(q, {"_id": 0})


@router.get("/me")
async def get_my_profile(today: Optional[str] = None, current_user: dict = Depends(get_current_user)):
    today = today or date.today().isoformat()
    person = await my_person(current_user)
    station = battalion = None
    station_id = (person or {}).get("station_id") or current_user.get("station_id")
    if station_id:
        station = await db.stations.find_one(add_tenant_to_query({"id": station_id}, current_user), {"_id": 0, "id": 1, "station_number": 1, "name": 1, "address": 1, "battalion_id": 1})
    bat_id = (person or {}).get("battalion_id") or (station or {}).get("battalion_id")
    if bat_id:
        battalion = await db.battalions.find_one(add_tenant_to_query({"id": bat_id}, current_user), {"_id": 0, "id": 1, "name": 1, "battalion_number": 1})

    out = {
        "user": {"id": current_user["id"], "payroll_number": current_user.get("payroll_number"), "name": current_user["name"], "rank": current_user.get("rank"), "role": current_user.get("role"),
                 "email": current_user.get("email") or (person or {}).get("contact_email"), "phone": current_user.get("phone_number") or (person or {}).get("contact_phone")},
        "has_personnel_record": bool(person),
        "assignment": {"station": station, "battalion": battalion, "shift": (person or {}).get("shift") or current_user.get("shift"), "today": None},
        "service": {"hire_date": (person or {}).get("hire_date"), "years_of_service": years_of_service((person or {}).get("hire_date")), "certifications": (person or {}).get("certifications") or [], "personnel_type": (person or {}).get("personnel_type"), "is_active": (person or {}).get("is_active", True)},
        "balances": None, "upcoming": {"leave": [], "overtime": [], "fill_ins": [], "trades": []}, "overtime": {"hours_this_year": 0.0, "shifts_this_year": 0, "lifetime_hours": 0.0, "recent": []},
        "requests": [], "incoming_trades": [],
    }
    if not person:
        return out
    pid = person["id"]
    rows = await get_leave_balances(personnel_id=pid, current_user=current_user)
    bal = rows[0] if rows else None
    if bal:
        for k in ("vacation", "sick", "holiday"):
            bal[k]["hours_balance"] = person.get(f"{k}_current_balance", 0.0)
            bal[k]["annual_hours"] = person.get(f"annual_{k}_hours")
        if person.get("is_military"):
            bal["military"] = await military_counter(pid, current_user)
        for c in await custom_leave_types(get_tenant_id(current_user)):
            bal[c["key"]] = {"label": c["label"], "annual_hours": c["annual_hours"], "hours_balance": person.get(f"{c['key']}_current_balance", c["annual_hours"]), "custom": True}
    out["balances"] = bal
    out["service"]["is_military"] = bool(person.get("is_military"))

    today_q = add_tenant_to_query({"date": today, "personnel_ids": pid}, current_user)
    a = await db.apparatus_assignments.find_one(today_q, {"_id": 0, "apparatus_name": 1, "station_id": 1, "shift": 1, "position_assignments": 1})
    if a:
        st = await db.stations.find_one(add_tenant_to_query({"id": a["station_id"]}, current_user), {"_id": 0, "station_number": 1, "name": 1})
        out["assignment"]["today"] = {"apparatus": a["apparatus_name"], "position": (a.get("position_assignments") or {}).get(pid), "shift": a.get("shift"), "station_number": (st or {}).get("station_number"), "station_name": (st or {}).get("name")}

    leave = await db.leave_records.find(add_tenant_to_query({"personnel_id": pid, "end_date": {"$gte": today}, "status": {"$in": ["approved", "pending"]}}, current_user), {"_id": 0}).sort("start_date", 1).to_list(20)
    out["upcoming"]["leave"] = [{"id": l["id"], "leave_type": l.get("leave_type"), "start_date": l["start_date"], "end_date": l["end_date"], "hours": l.get("hours"), "status": l.get("status"), "notes": l.get("notes", "")} for l in leave]
    ot_up = await db.overtime_records.find(add_tenant_to_query({"personnel_id": pid, "date": {"$gte": today}, "status": "assigned"}, current_user), {"_id": 0}).sort("date", 1).to_list(20)
    sts = {s["id"]: s for s in await db.stations.find(add_tenant_to_query({}, current_user), {"_id": 0, "id": 1, "station_number": 1, "name": 1}).to_list(500)}
    fmt_ot = lambda o: {"id": o["id"], "date": o["date"], "hours": o.get("hours"), "shift_type": o.get("shift_type"), "status": o.get("status"), "station_number": (sts.get(o.get("station_id")) or {}).get("station_number"), "notes": o.get("notes", "")}  # noqa: E731
    out["upcoming"]["overtime"] = [fmt_ot(o) for o in ot_up]
    fills = await db.fill_ins.find(add_tenant_to_query({"personnel_id": pid, "end_date": {"$gte": today}}, current_user), {"_id": 0}).sort("start_date", 1).to_list(20)
    out["upcoming"]["fill_ins"] = [{"id": f["id"], "start_date": f["start_date"], "end_date": f["end_date"], "to_station_number": (sts.get(f.get("to_station_id")) or {}).get("station_number"), "from_station_number": (sts.get(f.get("from_station_id")) or {}).get("station_number"), "reason": f.get("reason", "")} for f in fills]

    ys, ye = (bal or {}).get("year_start", f"{today[:4]}-01-01"), (bal or {}).get("year_end", f"{today[:4]}-12-31")
    worked = await db.overtime_records.find(add_tenant_to_query({"personnel_id": pid, "status": "assigned", "date": {"$lte": today}}, current_user), {"_id": 0}).sort("date", -1).to_list(500)
    this_year = [o for o in worked if ys <= o["date"] <= ye]
    out["overtime"] = {"hours_this_year": round(sum(float(o.get("hours") or 0) for o in this_year), 1), "shifts_this_year": len(this_year),
                       "lifetime_hours": round(float(person.get("overtime_hours_worked") or 0) or sum(float(o.get("hours") or 0) for o in worked), 1), "recent": [fmt_ot(o) for o in worked[:10]], "year_start": ys, "year_end": ye}
    trades = await db.shift_trades.find(add_tenant_to_query({"$or": [{"requester_personnel_id": pid}, {"partner_personnel_id": pid}], "status": "approved"}, current_user), {"_id": 0, "tenant_id": 0}).to_list(100)
    from routes.requests_routes import payback_tally, attach_ranks, label
    await attach_ranks(trades, current_user)
    up = []
    for t in trades:
        mine = t["requester_personnel_id"] == pid
        other = label(t, "partner" if mine else "requester")
        # my_date: requester is off, partner works · partner_date: requester works, partner is off
        for d, i_work in ((t["my_date"], not mine), (t["partner_date"], mine)):
            if d is None or d >= today:  # None = payback day still TBD
                up.append({"id": f"{t['id']}:{d or 'tbd'}", "date": d, "i_work": i_work, "other": other, "approved_by": t.get("approved_by"), "request_id": t.get("request_id"), "i_requested": mine,
                           "edit": {"id": t.get("request_id"), "partner_personnel_id": t["partner_personnel_id"], "my_date": t["my_date"], "partner_date": t["partner_date"], "notes": t.get("notes", ""), "status": "approved"} if mine and not i_work else None})
    out["upcoming"]["trades"] = sorted(up, key=lambda x: x["date"] or "9999")
    # approved trades whose payback day is still TBD (either side can propose, the other confirms)
    tbd = await db.member_requests.find(add_tenant_to_query({"type": "trade", "status": "approved", "partner_date": None, "$or": [{"requester_personnel_id": pid}, {"partner_personnel_id": pid}]}, current_user), {"_id": 0, "tenant_id": 0}).sort("my_date", 1).to_list(50)
    pshifts = {p["id"]: p.get("shift") for p in await db.personnel.find(add_tenant_to_query({"id": {"$in": [t["partner_personnel_id"] for t in tbd]}}, current_user), {"_id": 0, "id": 1, "shift": 1}).to_list(100)} if tbd else {}
    for t in tbd:
        t["partner_shift"] = pshifts.get(t["partner_personnel_id"])
        t["i_requested"] = t["requester_personnel_id"] == pid
    out["tbd_trades"] = tbd
    recent = (date.fromisoformat(today) - timedelta(days=60)).isoformat()
    out["requests"] = await db.member_requests.find(add_tenant_to_query({"requester_personnel_id": pid, "$or": [{"status": {"$in": ["pending", "pending_coworker"]}}, {"status": "denied", "decided_at": {"$gte": recent}}]}, current_user), {"_id": 0, "tenant_id": 0}).sort("created_at", -1).to_list(50)
    out["incoming_trades"] = await db.member_requests.find(add_tenant_to_query({"type": "trade", "partner_personnel_id": pid, "status": "pending_coworker"}, current_user), {"_id": 0, "tenant_id": 0}).sort("created_at", -1).to_list(50)
    await attach_ranks(out["requests"] + out["incoming_trades"] + out["tbd_trades"], current_user)
    from routes.requests_routes import can_self_approve
    out["can_self_approve_trades"] = can_self_approve(current_user)
    pb = await payback_tally(current_user)
    out["payback"] = next((m for m in pb["members"] if m["personnel_id"] == pid), {"personnel_id": pid, "covered_for_me": 0, "i_covered": 0, "balance": 0, "history": []}) if pb["enabled"] else None
    return out


@router.get("/me/summary.pdf")
async def my_profile_pdf(today: Optional[str] = None, current_user: dict = Depends(get_current_user)):
    from fastapi.responses import Response
    from services.profile_pdf import build_profile_pdf
    data = await get_my_profile(today, current_user)
    pdf = build_profile_pdf(data)
    name = (data["user"]["name"] or "member").replace(" ", "_")
    return Response(content=pdf, media_type="application/pdf", headers={"Content-Disposition": f'inline; filename="profile_{name}.pdf"'})


@router.patch("/me/contact")
async def update_my_contact(data: ContactUpdate, current_user: dict = Depends(get_current_user)):
    phone = (data.phone or "").strip()[:40]
    email = (data.email or "").strip()[:120]
    now = datetime.now(timezone.utc).isoformat()
    await db.users.update_one({"id": current_user["id"]}, {"$set": {"phone_number": phone, "email": email, "updated_at": now}})
    await db.personnel.update_one(add_tenant_to_query({"payroll_number": current_user.get("payroll_number")}, current_user), {"$set": {"contact_phone": phone, "contact_email": email, "updated_at": now}})
    return {"phone": phone, "email": email}

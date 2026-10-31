"""Seed (or remove, with --cleanup) a populated demo day for marketing screen recordings. Every doc carries demo_marketing=True."""
import asyncio
import os
import random
import sys
import uuid
from datetime import date, datetime, timedelta, timezone

from dotenv import load_dotenv
from motor.motor_asyncio import AsyncIOMotorClient

load_dotenv("/app/backend/.env")
sys.path.insert(0, "/app/backend")
from auth import get_shift_for_date  # noqa: E402

TENANT = "tenant-medina-county"
TAG = {"demo_marketing": True}
FIRST = ["Marcus", "Elena", "Tyler", "Priya", "Jordan", "Sofia", "Caleb", "Renee", "Devin", "Alicia", "Hector", "Nadia", "Brandon", "Monica", "Isaiah", "Lauren", "Victor", "Hannah", "Omar", "Kelsey", "Trevor", "Jasmine", "Russell", "Bianca", "Carlos", "Megan", "Dwayne", "Rachel", "Felix", "Tara", "Garrett", "Simone", "Nolan", "Paige", "Andre", "Leah", "Wesley", "Carmen", "Troy", "Vanessa"]
LAST = ["Reyes", "Whitaker", "Nguyen", "Castellano", "Brooks", "Delgado", "Harmon", "Okafor", "Lindqvist", "Patel", "Moreno", "Fitzgerald", "Salazar", "Kowalski", "Bennett", "Ramos", "Tanaka", "Gallagher", "Mendoza", "Carver", "Hawkins", "Villarreal", "Dunbar", "Aguilar", "Prescott", "Navarro", "Sheffield", "Ortega", "Blackwood", "Espinoza", "Thornton", "Vasquez", "Mercer", "Ibarra", "Holloway", "Cordova", "Pruitt", "Zamora", "Lockhart", "Benitez"]


def ranks_for(minimum):
    base = ["Captain", "Lieutenant", "Engineer"] if minimum >= 5 else ["Lieutenant", "Engineer"] if minimum >= 3 else ["Engineer"]
    return base + ["Firefighter"] * (minimum - len(base))


async def seed(db):
    today = date.today()
    shift = get_shift_for_date(today.isoformat())
    stations = [s async for s in db.stations.find({"tenant_id": TENANT, "battalion_id": "bat-8110"}, {"_id": 0})]
    names = [f"{f} {l}" for f, l in zip(random.sample(FIRST, 40), random.sample(LAST, 40))]
    people, by_station = [], {}
    for st in stations:
        roster = []
        for rank in ranks_for(st["minimum_staffing"]) + (["Firefighter"] if st["id"] in ("sta-10", "sta-20") else []):
            n = names.pop()
            p = {"id": str(uuid.uuid4()), "tenant_id": TENANT, "payroll_number": f"DM{random.randint(10000, 99999)}", "name": n, "rank": rank, "station_id": st["id"], "shift": shift, "battalion_id": "bat-8110",
                 "certifications": [], "annual_vacation_days": 15, "annual_vacation_hours": 360, "annual_sick_days": 12, "annual_sick_hours": 288, "annual_holiday_days": 11, "annual_holiday_hours": 264,
                 "personnel_type": "operations", "vacation_current_balance": 240.0, "sick_current_balance": 264.0, "holiday_current_balance": 192.0, "is_active": True, "overtime_hours_worked": 0.0, **TAG}
            people.append(p)
            roster.append(p)
        by_station[st["id"]] = roster
    await db.personnel.insert_many(people)
    now = datetime.now(timezone.utc).isoformat()
    # today's worksheet: a sick, a vacation, an overtime fill and a hold over
    cats = {"sta-11": {"sick": 1, "overtime": 1}, "sta-15": {"vacation": 1}, "sta-14": {"holiday": 1, "hold_over": 1}, "sta-60": {"vacation": 1, "in_battalion_fill_in_plus": 1}}
    await db.staffing_records.insert_many([{"id": str(uuid.uuid4()), "tenant_id": TENANT, "date": today.isoformat(), "station_id": st["id"], "battalion_id": "bat-8110", "shift": shift, "personnel_assigned": [p["id"] for p in by_station[st["id"]]],
                                            "categories": cats.get(st["id"], {}), "remarks": "", "created_at": now, "updated_at": now, "change_history": [], **TAG} for st in stations])
    leave = []
    for sid, lt in (("sta-11", "sick"), ("sta-15", "vacation"), ("sta-14", "holiday"), ("sta-60", "vacation")):
        p = by_station[sid][-1]
        leave.append({"id": str(uuid.uuid4()), "tenant_id": TENANT, "personnel_id": p["id"], "leave_type": lt, "start_date": today.isoformat(), "end_date": today.isoformat(), "hours": 24.0, "status": "approved", "notes": "", "created_at": now, **TAG})
    # upcoming approved leave on the next few shift days (feeds the leave calendar / projections)
    upcoming = [d.isoformat() for d in (today + timedelta(days=i) for i in range(1, 40)) if get_shift_for_date((today + timedelta(days=0)).isoformat()) and get_shift_for_date(d.isoformat()) == shift][:8]
    for i, d in enumerate(upcoming):
        roster = by_station[stations[i % len(stations)]["id"]]
        p = roster[i % len(roster)]
        leave.append({"id": str(uuid.uuid4()), "tenant_id": TENANT, "personnel_id": p["id"], "leave_type": ["vacation", "holiday", "vacation", "sick"][i % 4], "start_date": d, "end_date": d, "hours": 24.0, "status": "approved", "notes": "", "created_at": now, **TAG})
    await db.leave_records.insert_many(leave)
    # pending member requests for Leave Management + a trade awaiting approval
    reqs = []
    for i, (sid, lt) in enumerate((("sta-10", "vacation"), ("sta-20", "holiday"), ("sta-12", "sick"), ("sta-40", "vacation"))):
        p = by_station[sid][-1]
        days = upcoming[2 + i:4 + i] if lt == "vacation" else upcoming[3 + i:4 + i]
        reqs.append({"id": str(uuid.uuid4()), "tenant_id": TENANT, "type": "leave", "status": "pending", "requester_personnel_id": p["id"], "requester_name": p["name"], "requester_user_id": "demo", "leave_type": lt, "days": days, "hours_per_day": 24, "start_date": days[0], "end_date": days[-1], "hours": 24 * len(days),
                     "notes": ["Family trip", "Kids' tournament", "", "Anniversary weekend"][i], "created_at": now, "decided_by": None, "decided_at": None, "decision_note": "", "leave_record_id": None, "leave_record_ids": [], "day_status": {}, **TAG})
    a, b = by_station["sta-10"][1], by_station["sta-11"][2]
    reqs.append({"id": str(uuid.uuid4()), "tenant_id": TENANT, "type": "trade", "status": "pending", "requester_personnel_id": a["id"], "requester_name": a["name"], "requester_rank": a["rank"], "requester_user_id": "demo", "partner_personnel_id": b["id"], "partner_name": b["name"], "partner_rank": b["rank"],
                 "my_date": upcoming[1], "partner_date": upcoming[4], "notes": "Covering a class", "partner_accepted_at": now, "created_at": now, "decided_by": None, "decided_at": None, "decision_note": "", "trade_id": None, "payback_proposal": None, **TAG})
    await db.member_requests.insert_many(reqs)
    # riding assignments so the command board loads real crews
    apps = []
    for st in stations:
        roster = [p for p in by_station[st["id"]]]
        per = max(2, len(roster) // max(1, len(st.get("apparatus") or [])))
        for i, name in enumerate(st.get("apparatus") or []):
            crew = roster[i * per:(i + 1) * per] or roster[:2]
            apps.append({"id": str(uuid.uuid4()), "tenant_id": TENANT, "date": today.isoformat(), "station_id": st["id"], "apparatus_name": name, "battalion_id": "bat-8110", "shift": shift, "personnel_ids": [p["id"] for p in crew], "position_assignments": {p["id"]: "ABCD"[j % 4] for j, p in enumerate(crew)}, **TAG})
    await db.apparatus_assignments.insert_many(apps)
    print(f"seeded {len(people)} personnel, {len(leave)} leave, {len(reqs)} requests, {len(apps)} rigs for {today} ({shift} shift)")


async def cleanup(db):
    for c in ("personnel", "staffing_records", "leave_records", "member_requests", "apparatus_assignments", "tactical_incidents", "tactical_ics_forms", "user_notifications"):
        r = await db[c].delete_many(TAG)
        print(c, r.deleted_count)


async def main():
    db = AsyncIOMotorClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]
    if "--cleanup" in sys.argv:
        await cleanup(db)
    else:
        await cleanup(db)
        await seed(db)


asyncio.run(main())

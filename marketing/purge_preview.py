"""One-time pre-publish purge of preview test data. Backs up every deleted document to /app/memory/backups first."""
import asyncio
import gzip
import json
import os
from datetime import datetime, timezone

from dotenv import load_dotenv
from motor.motor_asyncio import AsyncIOMotorClient

load_dotenv("/app/backend/.env")
KEEP_PAYROLL = {"100001", "123456"}
WIPE_ALL = [
    "member_requests", "leave_records", "shift_trades", "user_notifications", "staffing_records", "apparatus_assignments",
    "fill_in_movements", "fill_ins", "overtime_records", "min_staffing_alerts", "remarks", "trade_reminders_sent", "leave_projection_sent",
    "cron_runs", "webhook_deliveries", "chief_voice_log", "chief_voice_audit", "voice_feedback", "part_time_availability", "part_time_employees",
    "personal_ics_forms", "shared_ics_forms", "tactical_ics_forms", "tactical_incidents", "import_history",
]


async def main():
    db = AsyncIOMotorClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]
    os.makedirs("/app/memory/backups", exist_ok=True)
    stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    backup = {}
    report = {}
    for c in WIPE_ALL:
        docs = [d async for d in db[c].find({}, {"_id": 0})]
        if docs:
            backup[c] = docs
            report[c] = (await db[c].delete_many({})).deleted_count
    q = {"payroll_number": {"$nin": list(KEEP_PAYROLL)}}
    for c in ("personnel", "users"):
        docs = [d async for d in db[c].find(q, {"_id": 0})]
        backup[c] = docs
        report[c] = (await db[c].delete_many(q)).deleted_count
    with gzip.open(f"/app/memory/backups/preview_purge_{stamp}.json.gz", "wt") as f:
        json.dump(backup, f, default=str)
    print(json.dumps(report, indent=1))
    print("kept personnel:", [(p["payroll_number"], p["name"]) async for p in db.personnel.find({}, {"_id": 0, "payroll_number": 1, "name": 1})])
    print("kept users:", [(u["payroll_number"], u["name"], u["role"]) async for u in db.users.find({}, {"_id": 0, "payroll_number": 1, "name": 1, "role": 1})])


asyncio.run(main())

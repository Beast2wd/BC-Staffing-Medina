"""Monthly controlled substance log: builds last month's register PDF per department and emails it to
selected individuals, command staff (Battalion Chiefs, EMS / Medical Supervisors) and chief officers."""
import logging
from datetime import date as date_cls, datetime, timedelta, timezone
from typing import List, Optional

from database import db
from routes.truck_check_routes import DEFAULT_CONFIG, _local_date, config_of

log = logging.getLogger("cs-monthly")

GROUPS = {"command_staff": "Command staff (Battalion Chiefs, EMS / Medical Supervisors)", "chief_officers": "Chief officers (Fire, Assistant, Deputy, Division Chiefs, Chief of EMS)"}


def group_of(rank: str) -> Optional[str]:
    r = (rank or "").lower()
    if "battalion" in r or "supervisor" in r:
        return "command_staff"
    if "chief" in r:
        return "chief_officers"
    return None


def previous_month(today: str) -> tuple:
    d = date_cls.fromisoformat(today).replace(day=1)
    last = d - timedelta(days=1)
    return last.strftime("%Y-%m-01"), last.strftime("%Y-%m-%d"), last.strftime("%B %Y")


async def recipients_for(tid: str, cfg: dict) -> List[dict]:
    """Resolved recipient list (deduped by user) with how each one got on it."""
    opt = cfg.get("cs_monthly_report") or DEFAULT_CONFIG["cs_monthly_report"]
    out, seen = [], set()
    async for u in db.users.find({"tenant_id": tid, "is_active": {"$ne": False}}, {"_id": 0, "id": 1, "name": 1, "rank": 1, "email": 1, "shift": 1}).sort("name", 1):
        g = group_of(u.get("rank"))
        via = "Selected" if u["id"] in (opt.get("user_ids") or []) else (GROUPS[g].split(" (")[0] if g and opt.get(g) else None)
        if via and u["id"] not in seen:
            seen.add(u["id"])
            out.append({"id": u["id"], "name": u.get("name") or "", "rank": u.get("rank") or "", "email": u.get("email") or "", "via": via})
    return out


async def send_monthly_report(tid: str, force: bool = False, month_end: Optional[str] = None) -> dict:
    from routes.cs_compliance_routes import _pdf_bytes, _register_entries
    from routes.notifications_routes import send_email_with_pdf
    cfg = await config_of(tid)
    opt = cfg.get("cs_monthly_report") or DEFAULT_CONFIG["cs_monthly_report"]
    if not force and not (opt.get("enabled") and cfg.get("narcotic_enabled")):
        return {"skipped": "not enabled"}
    today = await _local_date(tid)
    start, end, label = previous_month(month_end or today)
    month = start[:7]
    if not force and await db.cs_monthly_sends.find_one({"tenant_id": tid, "month": month}):
        return {"skipped": "already sent", "month": month}
    rows = await _register_entries({"tenant_id": tid}, start, end)
    pdf = _pdf_bytes(rows, f"CONTROLLED SUBSTANCE LOG · {label}", f"Monthly log · {start} to {end} · sent automatically on the first of the month")
    tenant = await db.tenants.find_one({"id": tid}, {"_id": 0, "name": 1})
    dept = (tenant or {}).get("name") or "Fire / EMS"
    people = await recipients_for(tid, cfg)
    results = []
    for p in people:
        if not p["email"]:
            results.append({**p, "success": False, "error": "No email on file"})
            continue
        html = (f"<p>Hello {p['name']},</p><p>Attached is the <b>{dept}</b> controlled substance log for <b>{label}</b> — {len(rows)} event{'s' if len(rows) != 1 else ''} "
                f"(receipts, issues, transfers, administrations, waste, destruction and custody checks). It is the DEA PPAEMA readily-retrievable record for the month.</p>"
                f"<p style='color:#666;font-size:12px'>You receive this as: {p['via']}. An admin can change recipients under Admin → Apparatus Checks → Monthly controlled log email.</p>")
        r = await send_email_with_pdf(p["email"], p["name"], f"Controlled substance log · {label} · {dept}", html, pdf, f"controlled-log-{month}.pdf")
        results.append({**p, "success": r.get("success", False), "error": r.get("error")})
    rec = {"tenant_id": tid, "month": month, "start": start, "end": end, "at": datetime.now(timezone.utc).isoformat(), "events": len(rows), "forced": force,
           "sent": sum(1 for r in results if r["success"]), "failed": sum(1 for r in results if not r["success"]), "recipients": [{k: r.get(k) for k in ("name", "rank", "email", "via", "success", "error")} for r in results]}
    await db.cs_monthly_sends.update_one({"tenant_id": tid, "month": month}, {"$set": rec}, upsert=True)
    log.info("cs monthly log %s: %s sent, %s failed (%s events)", tid, rec["sent"], rec["failed"], len(rows))
    return {k: v for k, v in rec.items() if k != "tenant_id"}


async def run_monthly_cs_reports() -> dict:
    out = {}
    async for t in db.tenants.find({}, {"_id": 0, "id": 1}):
        try:
            out[t["id"]] = await send_monthly_report(t["id"])
        except Exception as e:  # keep going for the other departments
            log.exception("monthly controlled log failed for %s: %s", t["id"], e)
            out[t["id"]] = {"error": str(e)}
    return out

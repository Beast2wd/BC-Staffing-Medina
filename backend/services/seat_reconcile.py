"""Open riding seats: a seated member on approved leave or traded off that day drops off the rig and the seat is flagged to fill."""
from datetime import datetime, timezone, timedelta
from typing import List

from database import db

LEAVE_LABELS = {"sick": "Sick", "vacation": "Vacation", "holiday": "Holiday", "fmla": "FMLA", "military": "Military",
                "bereavement": "Bereavement", "maternity": "Maternity", "training": "Training leave", "special": "Special leave"}


def _recent(date: str) -> bool:
    return date >= (datetime.now(timezone.utc) - timedelta(days=1)).strftime("%Y-%m-%d")


async def off_duty_map(date: str, scope: dict, pids: List[str]) -> dict:
    """personnel_id -> {reason, covering_personnel_id} for members off on `date` (approved leave or approved trade)."""
    out = {}
    q = {**scope, "status": "approved", "personnel_id": {"$in": pids}, "start_date": {"$lte": date}, "end_date": {"$gte": date}}
    async for rec in db.leave_records.find(q, {"_id": 0, "personnel_id": 1, "leave_type": 1}):
        label = LEAVE_LABELS.get(rec.get("leave_type"), (rec.get("leave_type") or "Leave").replace("_", " ").title())
        out.setdefault(rec["personnel_id"], {"reason": label, "covering_personnel_id": None})
    tq = {**scope, "status": "approved", "$or": [{"my_date": date, "requester_personnel_id": {"$in": pids}}, {"partner_date": date, "partner_personnel_id": {"$in": pids}}]}
    async for t in db.shift_trades.find(tq, {"_id": 0, "my_date": 1, "requester_personnel_id": 1, "partner_personnel_id": 1}):
        off, work = (t["requester_personnel_id"], t["partner_personnel_id"]) if t.get("my_date") == date else (t["partner_personnel_id"], t["requester_personnel_id"])
        out.setdefault(off, {"reason": "Shift trade", "covering_personnel_id": work})
    return out


async def reconcile_open_seats(date: str, scope: dict, assigns: List[dict]) -> List[dict]:
    """Mutates + persists: off-duty members leave personnel_ids and land in open_seats; cancelled leave puts them back; a filled seat clears its flag."""
    if not _recent(date):
        return assigns
    pids = {p for a in assigns for p in a.get("personnel_ids", []) if not p.startswith("pt-")}
    pids |= {s["personnel_id"] for a in assigns for s in (a.get("open_seats") or [])}
    if not pids:
        return assigns
    off = await off_duty_map(date, scope, list(pids))
    need = set(off) | {o["covering_personnel_id"] for o in off.values() if o["covering_personnel_id"]}
    people = {p["id"]: p for p in await db.personnel.find({**scope, "id": {"$in": list(need)}}, {"_id": 0, "id": 1, "name": 1, "rank": 1}).to_list(5000)}
    now = datetime.now(timezone.utc).isoformat()
    for a in assigns:
        ids = list(a.get("personnel_ids", []))
        positions = dict(a.get("position_assignments") or {})
        seats = list(a.get("open_seats") or [])
        changed = False
        for s in list(seats):
            back_on_duty = s["personnel_id"] not in off
            filled = (s.get("covering_personnel_id") and s["covering_personnel_id"] in ids) or (s.get("position") and s["position"] in positions.values())
            if back_on_duty or filled:
                seats.remove(s)
                changed = True
                if back_on_duty and s["personnel_id"] not in ids:
                    ids.append(s["personnel_id"])
                    if s.get("position") and s["position"] not in positions.values():
                        positions[s["personnel_id"]] = s["position"]
        for pid in list(ids):
            if pid in off:
                ids.remove(pid)
                pos = positions.pop(pid, None)
                changed = True
                if not any(s["personnel_id"] == pid for s in seats):
                    o, p = off[pid], people.get(pid, {})
                    c = people.get(o["covering_personnel_id"]) if o["covering_personnel_id"] else None
                    seats.append({"personnel_id": pid, "name": p.get("name", "?"), "rank": p.get("rank", ""), "position": pos, "reason": o["reason"],
                                  "covering_personnel_id": o["covering_personnel_id"], "covering_name": f"{c.get('rank', '')} {c.get('name', '')}".strip() if c else None, "since": now})
        if changed:
            a.update(personnel_ids=ids, position_assignments=positions, open_seats=seats)
            await db.apparatus_assignments.update_one({**scope, "id": a["id"]}, {"$set": {"personnel_ids": ids, "position_assignments": positions, "open_seats": seats}})
    return assigns

"""Training dashboard numbers: ISO pace, trends, station/shift comparison, activity, certifications and TCFP CE."""
from calendar import month_abbr
from datetime import date
from typing import Optional

from database import db


def _pace_fraction(year: int) -> float:
    today = date.today()
    if year < today.year:
        return 1.0
    if year > today.year:
        return 0.0
    days = (date(year, 12, 31) - date(year, 1, 1)).days + 1
    return today.timetuple().tm_yday / days


def _range(year: int) -> dict:
    return {"$gte": f"{year}-01-01", "$lte": f"{year}-12-31"}


async def build_dashboard(tid: str, year: int, personnel_id: Optional[str], settings: dict) -> dict:
    from routes.training_routes import CATEGORIES, TCFP, targets_for
    pq = {"tenant_id": tid, "is_active": {"$ne": False}}
    if personnel_id:
        pq["id"] = personnel_id
    people = await db.personnel.find(pq, {"_id": 0, "id": 1, "name": 1, "rank": 1, "station_id": 1, "shift": 1, "can_ride_officer": 1, "can_ride_engineer": 1}).to_list(3000)
    ids = [p["id"] for p in people]
    base = {"tenant_id": tid, "deleted": {"$ne": True}, "personnel_id": {"$in": ids}}
    recs = await db.training_records.find({**base, "date": {"$gte": f"{year - 1}-01-01", "$lte": f"{year}-12-31"}}, {"_id": 0}).to_list(50000)
    cur = [r for r in recs if r["date"].startswith(str(year))]
    frac = _pace_fraction(year) if settings.get("pace_enabled", True) else 1.0

    hours = {}
    for r in cur:
        hours.setdefault(r["personnel_id"], {}).setdefault(r["category"], 0)
        hours[r["personnel_id"]][r["category"]] += r["hours"]

    # ISO compliance per category + who is furthest behind
    iso, behind = {}, []
    for p in people:
        t, h = targets_for(p), hours.get(p["id"], {})
        gap, worst = 0.0, None
        for k, target in t.items():
            exp = target * frac
            row = iso.setdefault(k, {"key": k, "label": CATEGORIES[k]["label"], "target": target, "expected": round(exp, 1), "members": 0, "on_pace": 0, "hours": 0.0})
            row["members"] += 1
            row["hours"] += h.get(k, 0)
            if h.get(k, 0) >= exp:
                row["on_pace"] += 1
            elif exp - h.get(k, 0) > gap:
                gap, worst = exp - h.get(k, 0), k
        if worst:
            behind.append({"personnel_id": p["id"], "name": p["name"], "rank": p.get("rank", ""), "shift": p.get("shift"), "behind_hours": round(gap, 1),
                           "category": CATEGORIES[worst]["label"]})
    iso_rows = [{**r, "pct": round(100 * r["on_pace"] / r["members"]) if r["members"] else 0, "avg_hours": round(r["hours"] / r["members"], 1) if r["members"] else 0,
                 "hours": round(r["hours"], 1)} for r in iso.values()]
    all_on_pace = sum(1 for p in people if p["id"] not in {b["personnel_id"] for b in behind})

    # Monthly trend, this year vs last
    monthly = [{"month": month_abbr[m], "fire": 0.0, "ems": 0.0, "last_fire": 0.0, "last_ems": 0.0} for m in range(1, 13)]
    for r in recs:
        m = int(r["date"][5:7]) - 1
        key = r.get("discipline", "fire") if r["date"].startswith(str(year)) else f"last_{r.get('discipline', 'fire')}"
        monthly[m][key] += r["hours"]
    for m in monthly:
        for k in ("fire", "ems", "last_fire", "last_ems"):
            m[k] = round(m[k], 1)

    # Station and shift comparison
    totals = {p["id"]: sum(hours.get(p["id"], {}).values()) for p in people}
    stations = {s["id"]: s async for s in db.stations.find({"tenant_id": tid}, {"_id": 0, "id": 1, "name": 1, "station_number": 1})}

    def group(key, label):
        g = {}
        for p in people:
            v = p.get(key)
            if not v:
                continue
            row = g.setdefault(v, {"id": v, "name": label(v), "members": 0, "hours": 0.0})
            row["members"] += 1
            row["hours"] += totals[p["id"]]
        return sorted([{**r, "hours": round(r["hours"], 1), "avg_hours": round(r["hours"] / r["members"], 1)} for r in g.values()], key=lambda r: r["name"])
    st_rows = group("station_id", lambda v: (f"Station {stations[v]['station_number']}" if v in stations and stations[v].get("station_number") else stations.get(v, {}).get("name", "Unassigned")))
    sh_rows = group("shift", lambda v: f"{v} Shift")

    # Recent classes (grouped) and top topics
    sessions = {}
    for r in cur:
        k = r.get("group_id") or r["id"]
        s = sessions.setdefault(k, {"id": k, "date": r["date"], "topic": r["topic"], "category": CATEGORIES.get(r["category"], {}).get("label", r["category"]),
                                    "hours": r["hours"], "instructor": r.get("instructor", ""), "attendees": 0, "created_at": r.get("created_at", "")})
        s["attendees"] += 1
    recent = sorted(sessions.values(), key=lambda s: (s["date"], s["created_at"]), reverse=True)[:8]
    topics = {}
    for s in sessions.values():
        t = topics.setdefault(s["topic"].strip().lower(), {"topic": s["topic"], "sessions": 0, "member_hours": 0.0})
        t["sessions"] += 1
        t["member_hours"] += s["hours"] * s["attendees"]
    top = sorted(topics.values(), key=lambda t: t["member_hours"], reverse=True)[:6]
    for t in top:
        t["member_hours"] = round(t["member_hours"], 1)

    # Certifications expiring in 90 days or overdue
    today = date.today()
    certs = []
    async for c in db.member_certifications.find({"tenant_id": tid, "deleted": {"$ne": True}, "personnel_id": {"$in": ids}, "expires_on": {"$nin": ["", None]}},
                                                 {"_id": 0, "id": 1, "personnel_name": 1, "name": 1, "expires_on": 1}):
        left = (date.fromisoformat(c["expires_on"]) - today).days
        if left <= 90:
            certs.append({**c, "days_left": left, "status": "expired" if left < 0 else "expiring"})
    certs.sort(key=lambda c: c["days_left"])

    # TCFP structure fire protection CE (20 h: incl. 2 h structural subjects and 2 h injury report review)
    tc = {}
    for r in cur:
        if not r.get("tcfp_ce", r.get("discipline") == "fire"):
            continue
        row = tc.setdefault(r["personnel_id"], {"total": 0.0, "structural": 0.0, "injury_review": 0.0})
        row["total"] += r["hours"]
        if r.get("tcfp_structural"):
            row["structural"] += r["hours"]
        if r.get("tcfp_injury_review"):
            row["injury_review"] += r["hours"]
    tc_rows = []
    for p in people:
        v = tc.get(p["id"], {"total": 0.0, "structural": 0.0, "injury_review": 0.0})
        need = max(0, TCFP["total"] - v["total"])
        missing = [k for k in ("structural", "injury_review") if v[k] < TCFP[k]]
        tc_rows.append({"personnel_id": p["id"], "name": p["name"], "rank": p.get("rank", ""), "total": round(v["total"], 1), "structural": round(v["structural"], 1),
                        "injury_review": round(v["injury_review"], 1), "needed": round(need, 1), "missing": missing,
                        "complete": need == 0 and not missing})
    tc_rows.sort(key=lambda r: (r["complete"], -r["needed"], r["name"]))

    fire = sum(r["hours"] for r in cur if r.get("discipline") == "fire")
    ems = sum(r["hours"] for r in cur if r.get("discipline") == "ems")
    return {
        "year": year, "pace_enabled": settings.get("pace_enabled", True), "pace_fraction": round(frac, 3),
        "kpis": {"total_hours": round(fire + ems, 1), "fire_hours": round(fire, 1), "ems_hours": round(ems, 1), "members": len(people),
                 "avg_per_member": round((fire + ems) / len(people), 1) if people else 0, "classes": len(sessions),
                 "iso_on_pace_pct": round(100 * all_on_pace / len(people)) if people else 0,
                 "certs_expiring": sum(1 for c in certs if c["status"] == "expiring"), "certs_expired": sum(1 for c in certs if c["status"] == "expired"),
                 "tcfp_complete_pct": round(100 * sum(1 for r in tc_rows if r["complete"]) / len(tc_rows)) if tc_rows else 0},
        "iso": sorted(iso_rows, key=lambda r: -r["target"]), "behind": sorted(behind, key=lambda b: -b["behind_hours"])[:10],
        "monthly": monthly, "stations": st_rows, "shifts": sh_rows, "recent": recent, "top_topics": top, "certs": certs[:15],
        "tcfp": {"enabled": settings.get("tcfp_enabled", True), "required": TCFP, "rows": tc_rows[:12] if not personnel_id else tc_rows,
                 "complete": sum(1 for r in tc_rows if r["complete"]), "members": len(tc_rows)},
    }

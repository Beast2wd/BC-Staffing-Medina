"""Roster import: parse CSV/Excel, validate every row against the department's stations, shifts and ranks, then add or update."""
import csv
import io
import re
import uuid
from datetime import datetime, timezone

from database import db

FIELDS = ["name", "payroll_number", "rank", "station", "shift", "email", "phone", "hire_date"]
ALIASES = {
    "name": ["name", "full name", "member", "employee", "employee name"],
    "first": ["first", "first name", "firstname"], "last": ["last", "last name", "lastname", "surname"],
    "payroll_number": ["payroll", "payroll #", "payroll number", "payroll_number", "employee id", "employee #", "emp id", "badge", "id"],
    "rank": ["rank", "title", "position"], "station": ["station", "station #", "station number", "station_id", "house"],
    "shift": ["shift", "platoon"], "email": ["email", "e-mail", "email address", "contact_email"],
    "phone": ["phone", "cell", "mobile", "phone number", "contact_phone"], "hire_date": ["hire date", "hire_date", "date hired", "start date"],
}
EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
DATE_FORMATS = ("%Y-%m-%d", "%m/%d/%Y", "%m/%d/%y", "%m-%d-%Y", "%d-%b-%Y", "%b %d, %Y")


def _cell(v) -> str:
    if v is None:
        return ""
    if isinstance(v, datetime):
        return v.strftime("%Y-%m-%d")
    if isinstance(v, float) and v.is_integer():
        return str(int(v))
    return str(v).strip()


def parse_file(filename: str, data: bytes) -> list:
    """Raw rows (list of dicts keyed by our field names) from a CSV or XLSX file."""
    if filename.lower().endswith((".xlsx", ".xlsm")):
        import openpyxl
        ws = openpyxl.load_workbook(io.BytesIO(data), read_only=True, data_only=True).active
        table = [[_cell(c) for c in r] for r in ws.iter_rows(values_only=True)]
    else:
        text = data.decode("utf-8-sig", errors="replace")
        table = [[c.strip() for c in r] for r in csv.reader(io.StringIO(text))]
    table = [r for r in table if any(r)]
    if not table:
        return []
    header = [h.strip().lower() for h in table[0]]
    col = {}
    for key, names in ALIASES.items():
        for i, h in enumerate(header):
            if h in names and key not in col:
                col[key] = i
    rows = []
    for r in table[1:]:
        g = lambda k: r[col[k]] if k in col and col[k] < len(r) else ""  # noqa: E731
        name = g("name") or " ".join(x for x in (g("first"), g("last")) if x)
        rows.append({"name": name, **{k: g(k) for k in FIELDS if k != "name"}})
    return rows


async def _context(tid: str) -> dict:
    t = await db.tenants.find_one({"id": tid}, {"_id": 0, "settings.shifts": 1, "settings.ranks": 1}) or {}
    st = t.get("settings") or {}
    stations = await db.stations.find({"tenant_id": tid}, {"_id": 0, "id": 1, "name": 1, "station_number": 1}).to_list(500)
    existing = {p["payroll_number"]: p async for p in db.personnel.find({"tenant_id": tid}, {"_id": 0, "id": 1, "payroll_number": 1, "name": 1})}
    return {"shifts": st.get("shifts") or ["A", "B", "C"], "ranks": st.get("ranks") or [], "stations": stations, "existing": existing}


def _station(v: str, stations: list):
    s = v.strip().lower().replace("station", "").replace("#", "").strip()
    if s in ("admin", "administration", "headquarters admin"):
        return "admin"
    for x in stations:
        if s and (s == str(x.get("station_number", "")).lower() or v.strip().lower() == (x.get("name") or "").lower() or v.strip() == x["id"]):
            return x["id"]
    return None


def _date(v: str):
    for f in DATE_FORMATS:
        try:
            return datetime.strptime(v.strip(), f).strftime("%Y-%m-%d")
        except ValueError:
            continue
    return None


async def validate_rows(tid: str, rows: list) -> dict:
    ctx = await _context(tid)
    ranks_lower = {r.lower(): r for r in ctx["ranks"]}
    shifts_upper = {s.upper(): s for s in ctx["shifts"]}
    seen, out = {}, []
    for i, raw in enumerate(rows):
        r = {k: _cell(raw.get(k)) for k in FIELDS}
        err, clean = {}, {}
        if not r["name"]:
            err["name"] = "Name is required"
        if not r["payroll_number"]:
            err["payroll_number"] = "Payroll # is required"
        elif r["payroll_number"] in seen:
            err["payroll_number"] = f"Same payroll # as row {seen[r['payroll_number']] + 1}"
        else:
            seen[r["payroll_number"]] = i
        if r["rank"]:
            if ranks_lower and r["rank"].lower() not in ranks_lower:
                err["rank"] = f"Not a department rank ({', '.join(ctx['ranks'][:6])}{'…' if len(ctx['ranks']) > 6 else ''})"
            clean["rank"] = ranks_lower.get(r["rank"].lower(), r["rank"])
        else:
            err["rank"] = "Rank is required"
        sid = _station(r["station"], ctx["stations"]) if r["station"] else None
        if not r["station"]:
            err["station"] = "Station is required"
        elif not sid:
            err["station"] = "No station with that number or name"
        clean["station_id"] = sid
        if sid == "admin":
            clean["shift"] = ""
        elif not r["shift"]:
            err["shift"] = "Shift is required"
        elif r["shift"].upper().replace("SHIFT", "").strip() not in shifts_upper:
            err["shift"] = f"Use {', '.join(ctx['shifts'])}"
        else:
            clean["shift"] = shifts_upper[r["shift"].upper().replace("SHIFT", "").strip()]
        if r["email"] and not EMAIL_RE.match(r["email"]):
            err["email"] = "Not a valid email"
        if r["hire_date"]:
            clean["hire_date"] = _date(r["hire_date"])
            if not clean["hire_date"]:
                err["hire_date"] = "Use a date like 2024-03-15 or 03/15/2024"
        ex = ctx["existing"].get(r["payroll_number"])
        out.append({"row": i, "data": r, "clean": clean, "errors": err, "action": "update" if ex else "new", "existing_name": ex["name"] if ex else None})
    return {"rows": out, "total": len(out), "errors": sum(1 for x in out if x["errors"]), "new": sum(1 for x in out if x["action"] == "new"),
            "update": sum(1 for x in out if x["action"] == "update"), "stations": [{"id": s["id"], "label": f"Station {s.get('station_number') or s.get('name')}"} for s in ctx["stations"]],
            "shifts": ctx["shifts"], "ranks": ctx["ranks"]}


async def commit_rows(tid: str, rows: list, actor: str) -> dict:
    from routes.personnel_routes import DEFAULT_PASSWORD, hash_password
    from routes.personnel_routes import UserRole
    v = await validate_rows(tid, rows)
    if v["errors"]:
        return {"ok": False, **v}
    rank_to_role = {"Fire Chief": UserRole.ADMIN, "Asst. Chief": UserRole.ADMIN, "Deputy Chief": UserRole.BATTALION_CHIEF, "Battalion Chief": UserRole.BATTALION_CHIEF,
                    "Captain": UserRole.CAPTAIN, "Lieutenant": UserRole.LIEUTENANT, "Volunteer Firefighter": UserRole.VOLUNTEER}
    now = datetime.now(timezone.utc).isoformat()
    added = updated = 0
    for x in v["rows"]:
        d, c = x["data"], x["clean"]
        fields = {"name": d["name"], "rank": c["rank"], "station_id": c["station_id"], "shift": c.get("shift", "")}
        if d["email"]:
            fields["contact_email"] = d["email"]
        if d["phone"]:
            fields["contact_phone"] = d["phone"]
        if c.get("hire_date"):
            fields["hire_date"] = c["hire_date"]
        q = {"tenant_id": tid, "payroll_number": d["payroll_number"]}
        if x["action"] == "update":
            await db.personnel.update_one(q, {"$set": {**fields, "updated_at": now, "updated_by": actor}})
            await db.users.update_one(q, {"$set": {k: v2 for k, v2 in {"name": fields["name"], "rank": fields["rank"], "station_id": fields["station_id"], "shift": fields["shift"],
                                                                       "email": fields.get("contact_email")}.items() if v2 is not None}})
            updated += 1
            continue
        await db.personnel.insert_one({"id": str(uuid.uuid4()), "tenant_id": tid, "payroll_number": d["payroll_number"], **fields, "is_active": True,
                                       "overtime_hours_worked": 0.0, "certifications": [], "created_at": now, "created_by": actor})
        if not await db.users.find_one(q, {"_id": 1}):
            await db.users.insert_one({"id": str(uuid.uuid4()), "tenant_id": tid, "payroll_number": d["payroll_number"], "password_hash": hash_password(DEFAULT_PASSWORD),
                                       "name": fields["name"], "rank": fields["rank"], "role": rank_to_role.get(fields["rank"], UserRole.FIREFIGHTER), "station_id": fields["station_id"],
                                       "shift": fields["shift"], "is_active": True, "must_change_password": True, "email": fields.get("contact_email"),
                                       "phone_number": fields.get("contact_phone"), "created_at": now})
        added += 1
    return {"ok": True, "added": added, "updated": updated}

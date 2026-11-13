"""Station display boards: a TV at each station opens /display/<station#> once with an access code and then polls a token-only feed
(today's riders, open seats, who's off, weather, announcements, live incident banner)."""
import secrets
import uuid
from datetime import datetime, timezone, timedelta
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from auth import get_current_user, require_role
from database import db
from features import feature_gate
from models import UserRole
from routes.weather_routes import get_weather_forecast
from services.seat_reconcile import off_duty_map, reconcile_open_seats
from tenant_utils import add_tenant_to_query, add_tenant_to_doc, get_tenant_id

router = APIRouter(prefix="/display", tags=["Station Display"], dependencies=[Depends(feature_gate("station_display", writes_only=True))])
tv_router = APIRouter(prefix="/display", tags=["Station Display (TV)"])  # no login: token / access code only
OFFICERS = [UserRole.ADMIN, UserRole.BATTALION_CHIEF, UserRole.CAPTAIN, UserRole.LIEUTENANT]
ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"


def now_iso():
    return datetime.now(timezone.utc).isoformat()


def new_code(station_number: str) -> str:
    return f"{station_number}-" + "".join(secrets.choice(ALPHABET) for _ in range(4))


class LinkIn(BaseModel):
    station_id: str


class AnnouncementIn(BaseModel):
    text: str
    station_id: Optional[str] = None   # None = every station
    hours: float = 24                  # how long it stays up


class ClaimIn(BaseModel):
    code: str
    station: Optional[str] = None  # station number from the TV's URL; must match the code's station


_claim_attempts: dict = {}  # code prefix -> [count, window_start]


# ---------- officer side ----------

@router.get("/links")
async def list_links(current_user: dict = Depends(require_role([UserRole.ADMIN, UserRole.BATTALION_CHIEF]))):
    rows = await db.display_links.find(add_tenant_to_query({}, current_user), {"_id": 0, "token": 0}).to_list(200)
    return rows


@router.post("/links")
async def create_link(data: LinkIn, current_user: dict = Depends(require_role([UserRole.ADMIN, UserRole.BATTALION_CHIEF]))):
    """One display link per station; calling again rotates the access code (old TVs stay signed in until revoked)."""
    st = await db.stations.find_one(add_tenant_to_query({"id": data.station_id}, current_user), {"_id": 0})
    if not st:
        raise HTTPException(status_code=404, detail="Station not found")
    q = add_tenant_to_query({"station_id": data.station_id}, current_user)
    link = await db.display_links.find_one(q, {"_id": 0})
    code = new_code(str(st["station_number"]))
    if link:
        await db.display_links.update_one(q, {"$set": {"code": code, "code_rotated_at": now_iso(), "rotated_by": current_user.get("name")}})
        link.update(code=code)
        link.pop("token", None)
        return link
    link = add_tenant_to_doc({"id": str(uuid.uuid4()), "station_id": st["id"], "station_number": str(st["station_number"]), "code": code,
                              "token": secrets.token_urlsafe(32), "created_at": now_iso(), "created_by": current_user.get("name"), "claimed": 0}, current_user)
    await db.display_links.insert_one(link)
    return {k: v for k, v in link.items() if k not in ("_id", "token")}


@router.delete("/links/{link_id}")
async def revoke_link(link_id: str, current_user: dict = Depends(require_role([UserRole.ADMIN, UserRole.BATTALION_CHIEF]))):
    """Revoke: every TV using this station's link is signed out on its next refresh."""
    r = await db.display_links.delete_one(add_tenant_to_query({"id": link_id}, current_user))
    if not r.deleted_count:
        raise HTTPException(status_code=404, detail="Display link not found")
    return {"ok": True}


@router.get("/announcements")
async def list_announcements(current_user: dict = Depends(get_current_user)):
    return await db.display_announcements.find(add_tenant_to_query({"expires_at": {"$gt": now_iso()}}, current_user), {"_id": 0}).sort("created_at", -1).to_list(100)


@router.post("/announcements")
async def post_announcement(data: AnnouncementIn, current_user: dict = Depends(require_role(OFFICERS))):
    text = data.text.strip()
    if not text:
        raise HTTPException(status_code=400, detail="Announcement text is required")
    doc = add_tenant_to_doc({"id": str(uuid.uuid4()), "text": text[:400], "station_id": data.station_id or None, "by": current_user.get("name"),
                             "created_at": now_iso(), "expires_at": (datetime.now(timezone.utc) + timedelta(hours=max(0.5, min(data.hours, 24 * 14)))).isoformat()}, current_user)
    await db.display_announcements.insert_one(doc)
    doc.pop("_id", None)
    return doc


@router.delete("/announcements/{ann_id}")
async def delete_announcement(ann_id: str, current_user: dict = Depends(require_role(OFFICERS))):
    r = await db.display_announcements.delete_one(add_tenant_to_query({"id": ann_id}, current_user))
    if not r.deleted_count:
        raise HTTPException(status_code=404, detail="Announcement not found")
    return {"ok": True}


# ---------- TV side (no user login) ----------

@tv_router.post("/claim")
async def claim(data: ClaimIn):
    """TV enters the station access code once and receives the long-lived display token."""
    code = data.code.strip().upper().replace(" ", "")
    prefix = code.split("-")[0]
    cnt, start = _claim_attempts.get(prefix, [0, datetime.now(timezone.utc)])
    if datetime.now(timezone.utc) - start > timedelta(minutes=15):
        cnt, start = 0, datetime.now(timezone.utc)
    if cnt >= 10:
        raise HTTPException(status_code=429, detail="Too many attempts for this station. Wait 15 minutes or rotate the code.")
    link = await db.display_links.find_one({"code": code}, {"_id": 0})
    if not link or (data.station and str(data.station) != str(link["station_number"])):
        _claim_attempts[prefix] = [cnt + 1, start]
        raise HTTPException(status_code=404, detail="That access code isn't valid for this station. Ask your Battalion Chief for the current code.")
    _claim_attempts.pop(prefix, None)
    await db.display_links.update_one({"id": link["id"]}, {"$inc": {"claimed": 1}, "$set": {"last_claimed_at": now_iso()}})
    return {"token": link["token"], "station_number": link["station_number"], "station_id": link["station_id"]}


async def link_for_token(token: str) -> dict:
    link = await db.display_links.find_one({"token": token}, {"_id": 0})
    if not link:
        raise HTTPException(status_code=401, detail="This display link was revoked. Enter the station's access code again.")
    return link


def shift_for(settings: dict, date_str: str) -> dict:
    ref = datetime.strptime(settings.get("shift_reference_date") or "2026-03-24", "%Y-%m-%d")
    order = {"C": "CCAABB", "A": "AABBCC", "B": "BBCCAA"}[(settings.get("shift_reference_shift") or "C").upper()[:1]]
    i = (datetime.strptime(date_str, "%Y-%m-%d") - ref).days % 6
    return {"shift": order[i], "day": 1 if order[(i - 1) % 6] != order[i] else 2}


@tv_router.get("/board")
async def board(token: str, date: Optional[str] = None):
    """Everything the station TV shows. Polled every ~20 s."""
    link = await link_for_token(token)
    tid = link["tenant_id"]
    scope = {"tenant_id": tid}
    tenant = await db.tenants.find_one({"id": tid}, {"_id": 0, "name": 1, "settings": 1}) or {}
    settings = tenant.get("settings") or {}
    today = date or datetime.now(timezone.utc).astimezone().strftime("%Y-%m-%d")
    sh = shift_for(settings, today)
    station = await db.stations.find_one({**scope, "id": link["station_id"]}, {"_id": 0}) or {}

    assigns = await db.apparatus_assignments.find({**scope, "date": today, "station_id": link["station_id"]}, {"_id": 0}).to_list(50)
    assigns = await reconcile_open_seats(today, scope, assigns)
    crew = await db.personnel.find({**scope, "station_id": link["station_id"], "shift": sh["shift"], "is_active": {"$ne": False}}, {"_id": 0, "id": 1, "name": 1, "rank": 1}).to_list(200)
    people = {p["id"]: p for p in crew}
    extra_ids = {pid for a in assigns for pid in a.get("personnel_ids", []) if pid not in people and not pid.startswith("pt-")}
    if extra_ids:
        for p in await db.personnel.find({**scope, "id": {"$in": list(extra_ids)}}, {"_id": 0, "id": 1, "name": 1, "rank": 1}).to_list(200):
            people[p["id"]] = p

    def rider(pid, positions):
        p = people.get(pid, {"name": pid, "rank": ""})
        return {"id": pid, "name": p.get("name"), "rank": p.get("rank", ""), "position": (positions or {}).get(pid)}

    apparatus = []
    for name in station.get("apparatus") or []:
        a = next((x for x in assigns if x["apparatus_name"] == name), None)
        riders = sorted([rider(pid, a.get("position_assignments")) for pid in a.get("personnel_ids", [])], key=lambda r: r["position"] or "Z") if a else []
        apparatus.append({"name": name, "riders": riders, "open_seats": (a or {}).get("open_seats") or [], "carried": bool((a or {}).get("carried_from"))})

    off = await off_duty_map(today, scope, [p["id"] for p in crew]) if crew else {}
    off_today = [{"name": people[pid]["name"], "rank": people[pid].get("rank", ""), "reason": o["reason"], "covering": (people.get(o["covering_personnel_id"]) or {}).get("name")} for pid, o in off.items() if pid in people]

    seated = {pid for a in assigns for pid in a.get("personnel_ids", [])}
    unseated = [{"name": p["name"], "rank": p.get("rank", "")} for p in crew if p["id"] not in seated and p["id"] not in off]

    anns = await db.display_announcements.find({**scope, "expires_at": {"$gt": now_iso()}, "$or": [{"station_id": None}, {"station_id": link["station_id"]}]}, {"_id": 0}).sort("created_at", -1).to_list(20)

    incidents = []
    for inc in await db.tactical_incidents.find({**scope, "status": "active"}, {"_id": 0, "id": 1, "number": 1, "address": 1, "incident_type": 1, "alarm_level": 1, "started_at": 1, "created_at": 1, "units": 1, "ic_name": 1}).sort("created_at", -1).to_list(10):
        units = [u for u in inc.get("units", []) if u.get("status") in ("assigned", "staging", "command")]
        names = list(dict.fromkeys(u.get("name", "").strip() for u in units if u.get("name")))
        incidents.append({"id": inc["id"], "number": inc.get("number"), "address": inc.get("address"), "type": inc.get("incident_type"), "alarm": inc.get("alarm_level", 1),
                          "since": inc.get("started_at") or inc.get("created_at"), "ic": inc.get("ic_name"),
                          "units": names[:12], "our_units": [n for n in names if n in (station.get("apparatus") or [])]})

    try:
        wx = await get_weather_forecast(latitude=None, longitude=None, current_user={}, tenant_id=tid)
        cur = wx.get("current") or {}
        weather = {"temp": cur.get("temperature"), "condition": cur.get("description"), "icon": cur.get("condition_icon"), "wind_mph": cur.get("wind_speed"), "wind_dir": cur.get("wind_direction"), "humidity": cur.get("humidity"), "feels_like": cur.get("feels_like"), "location": (wx.get("location") or {}).get("name"), "alerts": [a.get("headline") or a.get("event") for a in (wx.get("alerts") or [])][:3]}
    except Exception:
        weather = None

    return {"department": tenant.get("name"), "station": {"id": station.get("id"), "number": station.get("station_number"), "name": station.get("name")}, "date": today, "shift": sh["shift"], "tour_day": sh["day"],
            "apparatus": apparatus, "unseated": unseated, "off_today": off_today, "announcements": anns, "incidents": incidents, "weather": weather, "generated_at": now_iso()}

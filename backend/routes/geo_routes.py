"""Wildland live map: crew GPS sharing, LCES markers, NIFC perimeters and NASA FIRMS heat detections (served through the backend so no keys reach the browser)."""
import csv
import io
import math
import os
import time
import uuid
from datetime import datetime, timezone
from typing import Optional

import httpx
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from auth import get_current_user, require_role
from database import db
from models import UserRole
from routes.tactical_routes import public, require_runner
from tenant_utils import add_tenant_to_query, get_tenant_id
from websocket_manager import manager

router = APIRouter(prefix="/tactical", tags=["tactical-geo"])
OFFICERS = [UserRole.ADMIN, UserRole.BATTALION_CHIEF, UserRole.CAPTAIN, UserRole.LIEUTENANT]
GEO_HEADERS = {"User-Agent": "BCStaffing360-TacticalWorksheet/1.0 (fire department command board)", "Accept": "application/json"}
MARKER_TYPES = {"lookout": "Lookout", "escape_route": "Escape route", "safety_zone": "Safety zone", "anchor": "Anchor point", "drop_point": "Drop point",
                "origin": "Origin", "spot_fire": "Spot fire", "hazard": "Hazard", "water": "Water source", "helispot": "Helispot"}
TRAIL_MAX = 240          # ~1 h at 15 s pings
STALE_SEC = 120
PERIMETERS_URL = "https://services3.arcgis.com/T4QMspbfLg3qTGWY/arcgis/rest/services/WFIGS_Interagency_Perimeters_Current/FeatureServer/0/query"
FIRMS_URL = "https://firms.modaps.eosdis.nasa.gov/api/area/csv/{key}/{src}/{bbox}/1"
FIRMS_SOURCES = ["VIIRS_NOAA21_NRT", "VIIRS_NOAA20_NRT", "VIIRS_SNPP_NRT"]  # three VIIRS satellites → several passes a day; S-NPP feed lags at times
_cache: dict = {}  # key -> (expires, payload)


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def who(u: dict) -> str:
    return u.get("name") or u.get("payroll_number") or "member"


async def active_incident(incident_id: str, user: dict) -> dict:
    inc = await db.tactical_incidents.find_one(add_tenant_to_query({"id": incident_id}, user), {"_id": 0})
    if not inc:
        raise HTTPException(status_code=404, detail="Incident not found")
    return inc


async def push(inc: dict, user: dict, event: dict):
    try:
        await manager.broadcast({**event, "incident_id": inc["id"]}, tenant_id=get_tenant_id(user))
    except Exception as e:  # live feed is best-effort; the 30 s poll still catches up
        print(f"geo broadcast failed: {e}")


def bbox(lat: float, lng: float, km: float):
    dlat = km / 111.0
    dlng = km / (111.0 * max(0.2, math.cos(math.radians(lat))))
    return lng - dlng, lat - dlat, lng + dlng, lat + dlat


# ---------- crew GPS sharing ----------
class Ping(BaseModel):
    lat: float
    lng: float
    accuracy: Optional[float] = None
    heading: Optional[float] = None
    speed: Optional[float] = None
    at: Optional[str] = None  # client timestamp (offline queue replays keep their original time)
    unit_id: Optional[str] = None  # "riding as" override: a unit on the board, or "" for just my name


def crew_unit(inc: dict, user: dict, personnel_id: Optional[str]):
    if not personnel_id:
        return None
    for u in inc.get("units", []):
        if u.get("status") != "released" and any(c.get("id") == personnel_id for c in u.get("crew", [])):
            return {"id": u["id"], "name": f"{u.get('agency') + ' ' if u.get('agency') else ''}{u['name']}", "group_id": u.get("group_id")}
    return None


def loc_public(d: dict) -> dict:
    last = d.get("last") or {}
    at = last.get("at")
    stale = True
    if at:
        try:
            stale = (datetime.now(timezone.utc) - datetime.fromisoformat(at)).total_seconds() > STALE_SEC
        except ValueError:
            pass
    return {"user_id": d["user_id"], "name": d["name"], "unit": d.get("unit"), "last": last, "stale": stale, "trail": d.get("trail", [])[-60:], "sharing": d.get("sharing", True)}


@router.post("/incidents/{incident_id}/locations")
async def post_location(incident_id: str, p: Ping, user: dict = Depends(get_current_user)):
    """Any signed-in member sharing their position on this board (15–30 s cadence from the phone)."""
    inc = await active_incident(incident_id, user)
    if inc.get("status") != "active":
        raise HTTPException(status_code=400, detail="Incident is closed")
    if not (-90 <= p.lat <= 90 and -180 <= p.lng <= 180):
        raise HTTPException(status_code=400, detail="Bad coordinates")
    me = await db.personnel.find_one(add_tenant_to_query({"payroll_number": user.get("payroll_number")}, user), {"_id": 0, "id": 1}) if user.get("payroll_number") else None
    point = {"lat": p.lat, "lng": p.lng, "accuracy": p.accuracy, "heading": p.heading, "speed": p.speed, "at": p.at or now_iso()}
    q = add_tenant_to_query({"incident_id": incident_id, "user_id": user["id"]}, user)
    doc = await db.tactical_locations.find_one(q, {"_id": 0}) or {**q, "trail": []}
    if p.unit_id is not None:  # explicit choice wins over roster lookup ("" = show my name only)
        picked = next((u for u in inc.get("units", []) if u["id"] == p.unit_id and u.get("status") != "released"), None)
        unit = {"id": picked["id"], "name": f"{picked.get('agency') + ' ' if picked.get('agency') else ''}{picked['name']}", "group_id": picked.get("group_id")} if picked else None
    else:
        unit = crew_unit(inc, user, (me or {}).get("id")) if not doc.get("unit_pinned") else doc.get("unit")
    trail = (doc.get("trail") or []) + [{"lat": p.lat, "lng": p.lng, "at": point["at"]}]
    doc.update({"name": who(user), "unit": unit, "unit_pinned": doc.get("unit_pinned", False) or p.unit_id is not None, "last": point, "trail": trail[-TRAIL_MAX:], "sharing": True, "updated_at": now_iso()})
    await db.tactical_locations.update_one(q, {"$set": doc}, upsert=True)
    out = loc_public(doc)
    await push(inc, user, {"type": "tactical_location", "location": out})
    return out


@router.delete("/incidents/{incident_id}/locations/me")
async def stop_sharing(incident_id: str, user: dict = Depends(get_current_user)):
    inc = await active_incident(incident_id, user)
    q = add_tenant_to_query({"incident_id": incident_id, "user_id": user["id"]}, user)
    await db.tactical_locations.update_one(q, {"$set": {"sharing": False, "updated_at": now_iso()}})
    await push(inc, user, {"type": "tactical_location_stop", "user_id": user["id"]})
    return {"ok": True}


@router.get("/incidents/{incident_id}/locations")
async def list_locations(incident_id: str, user: dict = Depends(get_current_user)):
    await active_incident(incident_id, user)
    docs = await db.tactical_locations.find(add_tenant_to_query({"incident_id": incident_id}, user), {"_id": 0}).to_list(500)
    return [loc_public(d) for d in docs if d.get("last")]


# ---------- LCES / IRPG markers on the incident ----------
class MarkerBody(BaseModel):
    type: str
    lat: float
    lng: float
    label: Optional[str] = None


@router.get("/geo/marker-types")
async def marker_types(user: dict = Depends(get_current_user)):
    return MARKER_TYPES


@router.post("/incidents/{incident_id}/markers")
async def add_marker(incident_id: str, m: MarkerBody, user: dict = Depends(require_runner)):
    inc = await active_incident(incident_id, user)
    if inc.get("status") != "active":
        raise HTTPException(status_code=400, detail="Incident is closed")
    if m.type not in MARKER_TYPES:
        raise HTTPException(status_code=400, detail="Unknown marker type")
    marker = {"id": str(uuid.uuid4()), "type": m.type, "lat": m.lat, "lng": m.lng, "label": (m.label or "").strip()[:60], "by": who(user), "at": now_iso()}
    markers = (inc.get("map_markers") or []) + [marker]
    log = {"id": str(uuid.uuid4()), "at": marker["at"], "type": "note", "text": f"Map: {MARKER_TYPES[m.type]}{' — ' + marker['label'] if marker['label'] else ''} placed", "by": who(user)}
    await db.tactical_incidents.update_one(add_tenant_to_query({"id": incident_id}, user), {"$set": {"map_markers": markers, "updated_at": now_iso()}, "$push": {"timeline": log}})
    await push(inc, user, {"type": "tactical_update", "status": inc.get("status"), "by": who(user), "event": "marker"})
    return public({**inc, "map_markers": markers, "timeline": inc.get("timeline", []) + [log]})


@router.delete("/incidents/{incident_id}/markers/{marker_id}")
async def remove_marker(incident_id: str, marker_id: str, user: dict = Depends(require_runner)):
    inc = await active_incident(incident_id, user)
    markers = [x for x in inc.get("map_markers") or [] if x["id"] != marker_id]
    if len(markers) == len(inc.get("map_markers") or []):
        raise HTTPException(status_code=404, detail="Marker not found")
    await db.tactical_incidents.update_one(add_tenant_to_query({"id": incident_id}, user), {"$set": {"map_markers": markers, "updated_at": now_iso()}})
    await push(inc, user, {"type": "tactical_update", "status": inc.get("status"), "by": who(user), "event": "marker"})
    return public({**inc, "map_markers": markers})


# ---------- public feeds (cached 10 min, keyed by a coarse grid cell) ----------
def cache_key(name: str, lat: float, lng: float, km: float) -> str:
    return f"{name}:{round(lat, 1)}:{round(lng, 1)}:{int(km)}"


@router.get("/geo/perimeters")
async def perimeters(lat: float, lng: float, km: float = 60, user: dict = Depends(get_current_user)):
    """Current wildfire perimeters near the incident — NIFC / WFIGS interagency feed (public, no key)."""
    k = cache_key("perim", lat, lng, km)
    hit = _cache.get(k)
    if hit and hit[0] > time.time():
        return hit[1]
    w, s, e, n = bbox(lat, lng, km)
    params = {"where": "1=1", "geometry": f"{w},{s},{e},{n}", "geometryType": "esriGeometryEnvelope", "inSR": "4326", "spatialRel": "esriSpatialRelIntersects",
              "outFields": "poly_IncidentName,poly_GISAcres,poly_DateCurrent,attr_FireDiscoveryDateTime,attr_PercentContained", "outSR": "4326", "f": "geojson", "resultRecordCount": 50}
    try:
        async with httpx.AsyncClient(timeout=12, headers=GEO_HEADERS) as c:
            r = await c.get(PERIMETERS_URL, params=params)
            r.raise_for_status()
            data = r.json()
    except Exception as e:
        raise HTTPException(status_code=502, detail=f"Perimeter feed unavailable: {e}") from e
    out = {"type": "FeatureCollection", "features": data.get("features", []), "source": "NIFC / WFIGS Interagency Perimeters (current)", "fetched_at": now_iso()}
    _cache[k] = (time.time() + 600, out)
    return out


@router.get("/geo/hotspots")
async def hotspots(lat: float, lng: float, km: float = 60, user: dict = Depends(get_current_user)):
    """VIIRS satellite heat detections (last 24 h) near the incident — NASA FIRMS, needs the department's free FIRMS_MAP_KEY."""
    key = os.environ.get("FIRMS_MAP_KEY", "").strip()
    if not key:
        return {"available": False, "reason": "FIRMS_MAP_KEY not set", "features": []}
    k = cache_key("firms", lat, lng, km)
    hit = _cache.get(k)
    if hit and hit[0] > time.time():
        return hit[1]
    w, s, e, n = bbox(lat, lng, km)
    feats = []
    try:
        async with httpx.AsyncClient(timeout=20, headers={**GEO_HEADERS, "Accept": "text/csv"}) as c:
            for src in FIRMS_SOURCES:
                r = await c.get(FIRMS_URL.format(key=key, src=src, bbox=f"{w:.4f},{s:.4f},{e:.4f},{n:.4f}"))
                r.raise_for_status()
                text = r.text
                if "Invalid MAP_KEY" in text or text.lstrip().startswith("<"):
                    return {"available": False, "reason": "FIRMS key rejected", "features": []}
                for row in csv.DictReader(io.StringIO(text)):
                    try:
                        feats.append({"type": "Feature", "geometry": {"type": "Point", "coordinates": [float(row["longitude"]), float(row["latitude"])]},
                                      "properties": {"frp": float(row.get("frp") or 0), "confidence": row.get("confidence"), "date": row.get("acq_date"), "time": row.get("acq_time"), "daynight": row.get("daynight"), "satellite": row.get("satellite")}})
                    except (KeyError, ValueError):
                        continue
    except Exception as e:
        raise HTTPException(status_code=502, detail=f"FIRMS unavailable: {e}") from e
    out = {"available": True, "type": "FeatureCollection", "features": feats, "source": "NASA FIRMS · VIIRS NOAA-21 / NOAA-20 / S-NPP (24 h)", "fetched_at": now_iso()}
    _cache[k] = (time.time() + 600, out)
    return out

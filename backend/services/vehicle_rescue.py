"""AI rescue summary for a vehicle (HV battery / cables / disconnect, 12V, SRS, no-cut zones). Cached per year-make-model; always
flagged as 'verify with the manufacturer's emergency response guide' — it is a size-up aid, not the ERG."""
import json
import os
import re
import uuid
from datetime import datetime, timezone
from typing import Optional
from urllib.parse import quote_plus

from dotenv import load_dotenv
from fastapi import HTTPException

from database import db

load_dotenv(os.path.join(os.path.dirname(os.path.dirname(__file__)), ".env"))

FIELDS = ("powertrain", "hv_battery_location", "hv_cable_routing", "service_disconnect", "shutdown_steps", "battery_12v", "airbags", "pretensioners",
          "gas_struts", "no_cut_zones", "stabilization_notes", "fuel_system", "notes", "confidence")

SYSTEM = """You are a vehicle rescue / extrication technical specialist helping a fire department Incident Commander size up a crashed vehicle.
Given a year, make and model, return the best-available emergency response guide summary as STRICT JSON (no prose outside the JSON):
{
  "vehicle": "normalized Year Make Model (trim if known)",
  "powertrain": "ICE" | "Hybrid" | "Plug-in hybrid" | "Battery electric" | "Hydrogen fuel cell" | "Unknown",
  "hv_battery_location": string,          // where the high-voltage pack sits (e.g. under the floor between axles; under rear seat; trunk). "Not applicable" for ICE.
  "hv_cable_routing": string,             // orange HV cable path and where NOT to cut (e.g. under the driver's side rocker / center tunnel)
  "service_disconnect": string,           // location of the HV service plug / cut loop / first-responder loop; mention if there is a cut loop
  "shutdown_steps": [string],             // ordered: chock, power off, key away >15 ft, 12V disconnect, wait time, etc.
  "battery_12v": string,                  // location(s) of 12V battery / jump terminals
  "airbags": [string],                    // each: location + inflator / cylinder location where known (A/B/C-post curtain cylinders, knee, seat, roof rail)
  "pretensioners": string,
  "gas_struts": string,                   // hood/liftgate struts, bumper shocks
  "no_cut_zones": [string],              // short imperative items ("Do not cut B-post below the roof rail — HV cable", "Peel & peek C-post curtain inflator")
  "stabilization_notes": string,          // high-strength steel, frame, where to crib, EV weight (lbs/kg)
  "fuel_system": string,                  // gasoline / diesel / CNG / hydrogen tank locations, LPG, etc.
  "notes": string,                        // thermal-runaway / stranded energy / fire-water guidance for EV; anything unusual
  "confidence": "high" | "medium" | "low" // how confident you are that this applies to this exact model year
}
Rules: be concrete and manufacturer-specific when you know it (Tesla, Toyota Prius, Ford F-150 Lightning, Chevy Bolt, Hyundai Ioniq, Kia EV6, Rivian, Honda, Nissan Leaf, BMW i-series, Mercedes EQ, Volvo/Polestar, Lucid, VW ID.4…).
If the model is ICE-only say so plainly and still give airbag, 12V, strut and fuel-system guidance. If you are unsure, say what is typical for the platform and set confidence "low". Never invent a cut loop that you do not believe exists. Use feet/pounds."""


def norm(s: str) -> str:
    return re.sub(r"\s+", " ", (s or "").strip().lower())


def links(year: str, make: str, model: str) -> dict:
    q = quote_plus(f"{year} {make} {model} emergency response guide first responder rescue sheet".strip())
    return {
        "search": f"https://www.google.com/search?q={q}",
        "nfpa_efg": "https://www.nfpa.org/education-and-research/emergency-response/emergency-response-guides",
        "manufacturer": f"https://www.google.com/search?q={quote_plus(make + ' emergency response guide site:' + make.lower().replace(' ', '') + '.com')}" if make else None,
    }


async def lookup_vehicle_rescue(year: str, make: str, model: str, refresh: bool = False) -> dict:
    key = norm(f"{year} {make} {model}")
    if len(key) < 3 or not make or not model:
        raise HTTPException(status_code=400, detail="Enter at least a make and model (year helps)")
    cached = None if refresh else await db.vehicle_rescue_sheets.find_one({"key": key}, {"_id": 0})
    if cached:
        return {**cached, "cached": True, "links": links(year, make, model)}
    api_key = os.getenv("EMERGENT_LLM_KEY")
    if not api_key:
        raise HTTPException(status_code=503, detail="Vehicle lookup is not configured")
    from emergentintegrations.llm.chat import LlmChat, UserMessage
    chat = LlmChat(api_key=api_key, session_id=f"vehicle-rescue-{uuid.uuid4()}", system_message=SYSTEM).with_model("openai", "gpt-5.4")
    try:
        raw = await chat.send_message(UserMessage(text=f"Vehicle: {year} {make} {model}".strip()))
        m = re.search(r"\{.*\}", raw, re.S)
        data = json.loads(m.group(0)) if m else {}
    except Exception as e:
        print(f"vehicle rescue lookup error: {e}")
        raise HTTPException(status_code=502, detail="Could not build the rescue summary right now — try again")
    sheet = {"id": str(uuid.uuid4()), "key": key, "query": {"year": year, "make": make, "model": model}, "vehicle": data.get("vehicle") or f"{year} {make} {model}".strip(),
             **{f: data.get(f) for f in FIELDS}, "generated_at": datetime.now(timezone.utc).isoformat(), "source": "AI summary (gpt-5.4) — verify with the manufacturer ERG"}
    for f in ("shutdown_steps", "airbags", "no_cut_zones"):
        if not isinstance(sheet.get(f), list):
            sheet[f] = [sheet[f]] if sheet.get(f) else []
    await db.vehicle_rescue_sheets.update_one({"key": key}, {"$set": sheet}, upsert=True)
    return {**sheet, "cached": False, "links": links(year, make, model)}


def is_hv(sheet: Optional[dict]) -> bool:
    return bool(sheet) and (sheet.get("powertrain") or "").lower() not in ("ice", "unknown", "")


def split_make_model(text: str) -> tuple:
    """'2022 Tesla Model Y' -> ('2022', 'Tesla', 'Model Y'); year optional."""
    m = re.match(r"^\s*((?:19|20)\d{2})?\s*([A-Za-z-]+)\s*(.*)$", text or "")
    return (m.group(1) or "", m.group(2) or "", (m.group(3) or "").strip()) if m else ("", "", "")


async def cached_sheet(make_model: str) -> Optional[dict]:
    """Cached rescue sheet for a vehicle's free-text make/model — exact key first, then any sheet mentioning make + model (year ignored)."""
    year, make, model = split_make_model(make_model)
    if not make:
        return None
    hit = await db.vehicle_rescue_sheets.find_one({"key": norm(f"{year} {make} {model}")}, {"_id": 0})
    if hit or not model:
        return hit
    words = [re.escape(w) for w in norm(f"{make} {model}").split()]
    return await db.vehicle_rescue_sheets.find_one({"$and": [{"key": {"$regex": w, "$options": "i"}} for w in words]}, {"_id": 0}, sort=[("generated_at", -1)])

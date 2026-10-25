"""PubChem fallback for products that are not in the NIOSH Pocket Guide: flash point, LEL/UEL, IDLH, vapor data. Cached 90 days."""
import asyncio
import re
from datetime import datetime, timezone, timedelta
from urllib.parse import quote

import httpx

from services.niosh_service import _core

BASE = "https://pubchem.ncbi.nlm.nih.gov/rest"
HEADINGS = {"flp": "Flash Point", "lel": "Lower Explosive Limit (LEL)", "uel": "Upper Explosive Limit (UEL)", "idlh": "Immediately Dangerous to Life or Health (IDLH)"}
PROPS = {"Vapor Pressure": "vp", "Vapor Density": "rgasd", "Density": "sp_gr", "Boiling Point": "bp", "Autoignition Temperature": "autoignition", "Flash Point": "flp"}
CACHE_DAYS = 90
# Common fireground mixtures that are neither NIOSH entries nor PubChem compounds — typical SDS values
MIXTURES = [
    (r"\b(diesel|fuel oil|heating oil|no 2 oil)\b", {"name": "Diesel fuel / Fuel oil No. 2", "flp": "≥125°F (52°C), Class II combustible", "lel": "0.6%", "uel": "7.5%", "idlh": "N.D. (treat as asphyxiant/irritant vapor)", "vp": "<1 mmHg", "rgasd": ">4 (heavier than air)", "sp_gr": "0.82–0.88 (floats)", "bp": "320–690°F", "autoignition": "~494°F (257°C)"}),
    (r"\b(jet fuel|jet a|jp ?8|kerosene type)\b", {"name": "Jet fuel (Jet A / JP-8)", "flp": "100°F (38°C)", "lel": "0.7%", "uel": "5%", "idlh": "N.D.", "vp": "<1 mmHg", "rgasd": ">4 (heavier than air)", "sp_gr": "0.78–0.84 (floats)", "bp": "300–570°F", "autoignition": "410°F (210°C)"}),
    (r"\b(natural gas|methane|cng|lng)\b", {"name": "Natural gas (methane)", "flp": "Gas", "lel": "5%", "uel": "15%", "idlh": "Simple asphyxiant", "vp": "Gas", "rgasd": "0.55 (lighter than air)", "sp_gr": "0.42 (LNG)", "bp": "-259°F", "autoignition": "1,004°F (540°C)"}),
    (r"\b(e85|ethanol blend|flex fuel)\b", {"name": "E85 (ethanol/gasoline)", "flp": "-20°F", "lel": "1.4%", "uel": "19%", "idlh": "N.D.", "vp": "~5 psi", "rgasd": "1.6–3 (heavier than air)", "sp_gr": "0.78", "bp": "95–400°F", "autoignition": "~700°F"}),
]


def _first(record: dict, wanted: set) -> dict:
    out = {}

    def walk(sec):
        for s in sec.get("Section", []):
            h = s.get("TOCHeading")
            if h in wanted and h not in out:
                for inf in s.get("Information", []):
                    v = inf.get("Value", {})
                    txt = next((m.get("String") for m in v.get("StringWithMarkup", []) if m.get("String")), None)
                    if txt is None and v.get("Number"):
                        txt = f"{v['Number'][0]} {v.get('Unit', '')}".strip()
                    if txt:
                        out[h] = re.sub(r"\s*\((?:NTP|USCG|NIOSH|EPA|HSDB)[^)]*\)", "", txt).strip(" ;")[:90]
                        break
            walk(s)
    walk(record)
    return out


async def props(db, product: str) -> dict | None:
    key = _core(product)
    if len(key) < 3:
        return None
    for pat, vals in MIXTURES:
        if re.search(pat, key):
            return {"source": "Typical SDS values", "page": None, **vals}
    now = datetime.now(timezone.utc)
    cached = await db.chem_cache.find_one({"key": key}, {"_id": 0})
    if cached and datetime.fromisoformat(cached["fetched_at"]) > now - timedelta(days=CACHE_DAYS):
        return cached["data"]
    data = None
    try:
        async with httpx.AsyncClient(timeout=20, headers={"User-Agent": "BCStaffing360/1.0"}) as c:
            r = await c.get(f"{BASE}/pug/compound/name/{quote(key)}/cids/JSON")
            cid = (r.json().get("IdentifierList", {}).get("CID") or [None])[0] if r.status_code == 200 else None
            if cid:
                views = await asyncio.gather(*[c.get(f"{BASE}/pug_view/data/compound/{cid}/JSON", params={"heading": h}) for h in ["Experimental Properties", *HEADINGS.values()]], return_exceptions=True)
                found = {}
                for v in views:
                    if isinstance(v, httpx.Response) and v.status_code == 200:
                        found.update(_first(v.json().get("Record", {}), set(PROPS) | set(HEADINGS.values())))
                data = {"source": "PubChem", "cid": cid, "name": key.title(), "page": None,
                        **{k: found.get(h) for k, h in HEADINGS.items()}, **{k: found.get(h) for h, k in PROPS.items()}}
                if not any(data.get(k) for k in ("flp", "lel", "uel", "idlh", "vp", "bp")):
                    data = None
    except (httpx.HTTPError, ValueError):
        return cached["data"] if cached else None
    await db.chem_cache.update_one({"key": key}, {"$set": {"key": key, "data": data, "fetched_at": now.isoformat()}}, upsert=True)
    return data

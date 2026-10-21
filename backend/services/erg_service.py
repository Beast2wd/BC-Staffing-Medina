"""ERG 2024 lookup: bundled UN → guide/name table (PHMSA via PubChem) + live Table 1 / Table 3 distances from NOAA CAMEO, cached."""
import html
import json
import re
from datetime import datetime, timedelta, timezone
from pathlib import Path

import httpx

_DATA = json.loads((Path(__file__).resolve().parent.parent / "data" / "erg_2024.json").read_text())
MATERIALS = _DATA["materials"]
GUIDES = _DATA["guides"]
UA = "BCStaffing360/1.0 (fire department hazmat command board)"
CAMEO = "https://cameochemicals.noaa.gov/unna/{un}"
CACHE_DAYS = 90


def guide_title(g: str) -> str:
    return GUIDES.get(g, "")


def search(q: str, limit: int = 15) -> list:
    q = (q or "").strip().lower()
    if not q:
        return []
    if re.fullmatch(r"(un|na)?\s*\d{1,4}", q):
        num = re.sub(r"\D", "", q)
        hits = [m for m in MATERIALS if m["un"].startswith(num)] if len(num) < 4 else [m for m in MATERIALS if m["un"] == num]
    else:
        words = q.split()
        hits = [m for m in MATERIALS if all(w in m["name"].lower() for w in words)]
        hits.sort(key=lambda m: (not m["name"].lower().startswith(q), len(m["name"])))
    return [{**m, "guide_title": guide_title(m["guide"])} for m in hits[:limit]]


def _clean(s: str) -> str:
    return html.unescape(re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", s))).strip()


def _parse_cameo(page: str) -> dict:
    """Pull ERG Table 1 (small/large spill) and Table 3 (bulk TIH gases) rows out of a CAMEO UN/NA datasheet."""
    out = {"small": None, "large": None, "table3": [], "water_reactive": "spilled in water" in page and "will be produced" in page and "doesn't predict" not in page}
    t1 = re.search(r"ERG Table 1(.*?)(ERG Table 3|The ERG doesn|</table>\s*</div>)", page, re.S)
    if t1:
        rows = re.findall(r"<tr[^>]*>(.*?)</tr>", t1.group(1), re.S)
        for r in rows:
            cells = [_clean(c) for c in re.findall(r"<td[^>]*>(.*?)</td>", r, re.S)]
            if len(cells) >= 5 and re.search(r"\d", cells[1]):
                out["small"] = {"isolate": cells[1], "day": cells[2], "night": cells[3]}
                out["large"] = {"isolate": cells[4], "day": cells[5], "night": cells[6]} if len(cells) >= 7 else {"isolate": cells[4], "day": cells[4], "night": cells[4]}  # colspan "Refer to Table 3"
                break
    t3 = re.search(r"ERG Table 3(.*)", page, re.S)
    if t3:
        for r in re.findall(r"<tr[^>]*>(.*?)</tr>", t3.group(1), re.S):
            cells = [_clean(c) for c in re.findall(r"<td[^>]*>(.*?)</td>", r, re.S)]
            if len(cells) >= 8 and cells[0] and re.search(r"\d", cells[1]):
                out["table3"].append({"container": cells[0], "isolate": cells[1], "day": {"low": cells[2], "moderate": cells[3], "high": cells[4]}, "night": {"low": cells[5], "moderate": cells[6], "high": cells[7]}})
    return out


async def distances(db, un: str) -> dict:
    """Table 1 / Table 3 distances for a UN number; CAMEO fetched once per UN and cached for 90 days."""
    now = datetime.now(timezone.utc)
    cached = await db.erg_cache.find_one({"un": un}, {"_id": 0})
    if cached and datetime.fromisoformat(cached["fetched_at"]) > now - timedelta(days=CACHE_DAYS):
        return cached["data"]
    data = {"small": None, "large": None, "table3": [], "fetched": False}
    try:
        async with httpx.AsyncClient(timeout=12, headers={"User-Agent": UA}, follow_redirects=True) as client:
            r = await client.get(CAMEO.format(un=un))
        if r.status_code == 200 and "Initial Isolation" in r.text:
            data = {**_parse_cameo(r.text), "fetched": True}
        elif r.status_code == 200:
            data["fetched"] = True  # datasheet exists but no green-page distances for this material
    except httpx.HTTPError:
        return cached["data"] if cached else data
    await db.erg_cache.update_one({"un": un}, {"$set": {"un": un, "data": data, "fetched_at": now.isoformat()}}, upsert=True)
    return data


def lookup(un: str) -> dict | None:
    hits = [m for m in MATERIALS if m["un"] == un]
    if not hits:
        return None
    g = hits[0]["guide"]
    return {"un": un, "guide": g, "guide_title": guide_title(g), "names": [m["name"] for m in hits], "tih": any(m["tih"] for m in hits), "note": next((m["note"] for m in hits if m["note"]), ""),
            "guide_url": f"https://pubchem.ncbi.nlm.nih.gov/erg/guide_2024.html#{g}", "edition": _DATA["edition"]}


GUIDE_PAGE = "https://pubchem.ncbi.nlm.nih.gov/erg/guide_2024.html"
GUIDE_CACHE = Path(__file__).resolve().parent.parent / "cache" / "erg" / "guide_2024.html"


async def _guide_html() -> str:
    """The whole orange-pages HTML (PubChem mirror of ERG 2024), fetched once and kept on disk for 90 days."""
    if GUIDE_CACHE.exists() and datetime.fromtimestamp(GUIDE_CACHE.stat().st_mtime, timezone.utc) > datetime.now(timezone.utc) - timedelta(days=CACHE_DAYS):
        return GUIDE_CACHE.read_text(encoding="utf-8", errors="ignore")
    try:
        async with httpx.AsyncClient(timeout=20, headers={"User-Agent": UA}, follow_redirects=True) as client:
            r = await client.get(GUIDE_PAGE)
        if r.status_code == 200 and 'id="111"' in r.text:
            GUIDE_CACHE.parent.mkdir(parents=True, exist_ok=True)
            GUIDE_CACHE.write_text(r.text, encoding="utf-8")
            return r.text
    except httpx.HTTPError:
        pass
    return GUIDE_CACHE.read_text(encoding="utf-8", errors="ignore") if GUIDE_CACHE.exists() else ""


async def guide_text(guide: str) -> list:
    """Orange-page guide as [(section, subsection, [bullets])] — Potential Hazards / Public Safety / Emergency Response."""
    html = await _guide_html()
    m = re.search(rf'<h2 id="{re.escape(guide)}">(.*?)(?=<h2 id="|\Z)', html, re.S)
    if not m:
        return []
    out, sec, sub = [], "", ""
    for kind, text in _walk(m.group(1)):
        if kind == "h3":
            sec, sub = _clean(text), ""
        elif kind == "h4":
            sub = _clean(text)
        else:
            t = _clean(text)
            if not sec or not t or t.startswith("GUIDE ") or t == guide_title(guide):
                continue
            if not out or out[-1][0] != sec or out[-1][1] != sub:
                out.append((sec, sub, []))
            out[-1][2].append(t.lstrip("· ").strip())
    return out


def _walk(block: str) -> list:
    """Linear token stream of ('h3'|'h4'|'', text) from a guide block."""
    toks = []
    for mm in re.finditer(r"<(h3|h4)>([^<]*)</(?:h3|h4)>|<[^>]+>|([^<]+)", block):
        if mm.group(1):
            toks.append((mm.group(1), mm.group(2)))
        elif mm.group(3) and mm.group(3).strip():
            toks.append(("", mm.group(3)))
    return toks

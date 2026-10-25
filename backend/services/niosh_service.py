"""NIOSH Pocket Guide to Chemical Hazards (2005-149) — per-chemical entries parsed from the PDF into data/niosh_npg.json."""
import json
import re
from pathlib import Path

DATA = json.load(open(Path(__file__).resolve().parent.parent / "data" / "niosh_npg.json"))
ENTRIES = DATA["entries"]
JUMPS = DATA["jumps"]
PDF_PATH = Path(__file__).resolve().parent.parent / "cache" / "niosh_npg_2005-149.pdf"
PDF_URL = "https://web.archive.org/web/2024id_/https://www.cdc.gov/niosh/docs/2005-149/pdfs/2005-149.pdf"
FIELDS = ("name", "page", "cas", "un", "erg_guide", "idlh", "flp", "vp", "sp_gr", "rgasd", "ip", "uel", "lel", "bp", "fire_class", "description")


def _norm(s: str) -> str:
    return re.sub(r"[^a-z0-9]+", " ", (s or "").lower()).strip()


def public(e: dict) -> dict:
    return {k: e.get(k) for k in FIELDS}


def find(un: str = None, name: str = None) -> dict | None:
    """Best NIOSH entry for a UN number and/or product name (exact name beats UN; UN beats fuzzy name)."""
    n = _norm(re.sub(r"\bUN\s*\d{4}\b", "", name or "", flags=re.I).split("·")[0])
    by_un = [e for e in ENTRIES if un and e.get("un") == un]
    exact = [e for e in ENTRIES if n and _norm(e["name"]) == n]
    if exact:
        return public(exact[0])
    if len(by_un) == 1:
        return public(by_un[0])
    if by_un and n:
        hit = next((e for e in by_un if n in _norm(e["name"]) or _norm(e["name"]) in n), None)
        if hit:
            return public(hit)
    if n and len(n) >= 4:
        starts = [e for e in ENTRIES if _norm(e["name"]).startswith(n)]
        if len(starts) == 1:
            return public(starts[0])
    return None


def search(q: str, limit: int = 12) -> list:
    n = _norm(q)
    if len(n) < 2:
        return []
    hits = [e for e in ENTRIES if n in _norm(e["name"]) or (e.get("un") and n == e["un"]) or (e.get("cas") and n == _norm(e["cas"]))]
    hits.sort(key=lambda e: (not _norm(e["name"]).startswith(n), e["name"]))
    return [public(e) for e in hits[:limit]]


def num(v) -> float | None:
    """First number in a NIOSH value ('300 ppm', 'Ca [2000 ppm]', '1.4%'); None for NA / N.D. / ?"""
    m = re.search(r"(\d+(?:\.\d+)?)", v or "")
    return float(m.group(1)) if m else None

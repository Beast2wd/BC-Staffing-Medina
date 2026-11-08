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
# ERG / shipping-name qualifiers that never appear in NIOSH names
QUALIFIERS = r"\b(anhydrous|aqueous|solutions?|compressed|dissolved|liquefied|refrigerated|liquid|solid|stabilized|inhibited|mixtures?|molten|flakes?|dry|wet|technical|crude|fuming|concentrated|dilute|gas|gases|gaseous|vapou?rs?|fumes?|with|more|less|than|or|n\.o\.s\.?|in|by|mass|volume|not|over|%|[0-9.]+%?)\b"


def _norm(s: str) -> str:
    s = re.sub(r"[\u00ae\u2122]", "", (s or "").lower())
    return re.sub(r"[^a-z0-9]+", " ", s).strip()


def _core(product: str) -> str:
    """'Ammonia, anhydrous · UN 1005' → 'ammonia'; 'Xylenes' → 'xylene'."""
    p = re.sub(r"\bUN\s*\d{4}\b", "", product or "", flags=re.I).split("·")[0]
    p = re.sub(QUALIFIERS, " ", p.lower())
    words = [w[:-1] if w.endswith("s") and len(w) > 4 and not w.endswith("ss") else w for w in _norm(p).split()]
    return " ".join(words)


def public(e: dict) -> dict:
    return {k: e.get(k) for k in FIELDS}


def _names(e: dict) -> list:
    return [_norm(e["name"])] + [_norm(s) for s in e.get("synonyms", [])]


def find(un: str = None, name: str = None) -> dict | None:
    """Best NIOSH entry for a UN and/or product name: exact name/synonym → UN (+ name to split shared UNs) → core-name match."""
    raw = _norm(re.sub(r"\bUN\s*\d{4}\b", "", name or "", flags=re.I).split("·")[0])
    core = _core(name or "")
    for e in ENTRIES:  # exact name or synonym, as typed or with qualifiers stripped
        ns = _names(e)
        if (raw and raw in ns) or (core and core in ns):
            return public(e)
    by_un = [e for e in ENTRIES if un and un in (e.get("uns") or [e.get("un")])]
    if len(by_un) == 1:
        return public(by_un[0])
    if by_un and core:
        words = set(core.split())
        scored = sorted(by_un, key=lambda e: -max(len(words & set(n.split())) for n in _names(e)))
        if max(len(words & set(n.split())) for n in _names(scored[0])):
            return public(scored[0])
        return None  # several chemicals share this UN and the name doesn't pick one — don't guess
    if core and len(core) >= 4:
        def names_sans_parens(e):  # "Graphite (natural)" must not match "natural gas"
            return [_norm(re.sub(r"\([^)]*\)", "", e["name"]))] + [_norm(s) for s in e.get("synonyms", [])]
        hits = [e for e in ENTRIES if any(n == core or n.startswith(core + " ") or re.search(r"\b" + re.escape(core) + r"\b", n) for n in names_sans_parens(e))]
        if len(hits) == 1:
            return public(hits[0])
        if hits:  # prefer the plain isomer-free name ("Xylene" family → first alphabetical of o-/m-/p- is arbitrary; take exact-word match on the main name)
            exact = [e for e in hits if _norm(e["name"]) == core or _norm(e["name"]).endswith(" " + core) or re.fullmatch(r"[a-z]-" + re.escape(core), _norm(e["name"]))]
            if exact:
                return public(exact[0])
    return None


def search(q: str, limit: int = 12) -> list:
    n = _norm(q)
    if len(n) < 2:
        return []
    hits = [e for e in ENTRIES if any(n in x for x in _names(e)) or (e.get("un") and n == e["un"]) or (e.get("cas") and n == _norm(e["cas"]))]
    hits.sort(key=lambda e: (not _norm(e["name"]).startswith(n), e["name"]))
    return [public(e) for e in hits[:limit]]


def num(v) -> float | None:
    """First number in a NIOSH value ('300 ppm', 'Ca [2000 ppm]', '1.4%'); None for NA / N.D. / ?"""
    m = re.search(r"(\d+(?:\.\d+)?)", v or "")
    return float(m.group(1)) if m else None

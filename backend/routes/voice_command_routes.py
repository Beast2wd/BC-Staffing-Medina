"""
"Chief" voice assistant — transcribe a spoken order, parse it into proposed staffing actions
(fill-in / re-route / return / leave / overtime) or answer a staffing question. Parsing only: the
client confirms and executes via the regular endpoints, then reports the outcome to the Chief log.
"""
from fastapi import APIRouter, HTTPException, Depends, UploadFile, File, Form
from fastapi.responses import Response
from pydantic import BaseModel
from typing import Optional, List
from datetime import datetime, timezone, timedelta
import json
import os
import re
import tempfile
import uuid
from dotenv import load_dotenv

load_dotenv()

from database import db
from auth import require_role, get_current_user, get_shift_for_date
from features import feature_gate
from models import UserRole
from tenant_utils import add_tenant_to_query, get_tenant_id
from routes.fillin_routes import dept_now
from routes.ics_forms_routes import ICS_FORMS
from routes.tactical_routes import HAZMAT_TACTIC_LABEL, HAZMAT_NOTIFY, HAZMAT_ZONES, HAZMAT_TERMINATION, MVC_HAZARD_LABEL, BRUSH_CHECK_LABEL

router = APIRouter(prefix="/voice-command", tags=["Voice Command"], dependencies=[Depends(feature_gate("chief_voice"))])

OFFICER_ROLES = [UserRole.ADMIN, UserRole.BATTALION_CHIEF, UserRole.CAPTAIN, UserRole.LIEUTENANT]
REASONS = ["Minimum staffing", "Cover vacancy", "Deployment backfill", "Training", "Apparatus out of service", "Other"]
SEATS = ["A", "B", "C", "D"]
LEAVE_TYPES = ["sick", "vacation", "holiday"]


def api_key() -> str:
    key = os.getenv("EMERGENT_LLM_KEY")
    if not key:
        raise HTTPException(status_code=503, detail="Voice service not configured")
    return key


async def transcribe(audio: bytes, filename: str, hint: str) -> str:
    from emergentintegrations.llm.openai import OpenAISpeechToText
    suffix = os.path.splitext(filename or "")[1] or ".webm"
    with tempfile.NamedTemporaryFile(delete=False, suffix=suffix) as tmp:
        tmp.write(audio)
        path = tmp.name
    try:
        with open(path, "rb") as f:
            r = await OpenAISpeechToText(api_key=api_key()).transcribe(file=f, model="whisper-1", response_format="json", language="en", prompt=hint)
        return (r.text or "").strip()
    finally:
        if os.path.exists(path):
            os.remove(path)


async def read_audio(audio: UploadFile) -> bytes:
    data = await audio.read()
    if len(data) > 25 * 1024 * 1024:
        raise HTTPException(status_code=400, detail="Audio too large")
    if len(data) < 500:
        raise HTTPException(status_code=400, detail="No speech captured — hold the button and speak")
    return data


# ---------- context snapshot ----------

async def load_context(scope: dict, date: str) -> dict:
    shift = get_shift_for_date(date, scope.get("tenant_id"))
    stations = await db.stations.find(scope, {"_id": 0, "id": 1, "station_number": 1, "name": 1, "battalion_id": 1, "apparatus": 1, "minimum_staffing": 1}).to_list(1000)
    stations.sort(key=lambda s: str(s.get("station_number", "")).zfill(4))
    battalions = {b["id"]: b for b in await db.battalions.find(scope, {"_id": 0, "id": 1, "name": 1}).to_list(200)}
    everyone = await db.personnel.find({**scope, "is_active": {"$ne": False}}, {"_id": 0, "id": 1, "name": 1, "rank": 1, "station_id": 1, "shift": 1}).to_list(10000)
    roster = [p for p in everyone if p.get("shift") == shift]
    active = {**scope, "start_date": {"$lte": date}, "end_date": {"$gte": date}}
    fill_ins = await db.fill_ins.find(active, {"_id": 0, "id": 1, "personnel_id": 1, "personnel_name": 1, "from_station_id": 1, "to_station_id": 1, "start_date": 1, "end_date": 1, "apparatus_name": 1, "position": 1}).to_list(2000)
    leave = await db.leave_records.find({**active, "status": {"$ne": "denied"}}, {"_id": 0, "personnel_id": 1, "leave_type": 1}).to_list(5000)
    overtime = await db.overtime_records.find({**scope, "date": date}, {"_id": 0, "id": 1, "personnel_id": 1, "station_id": 1, "status": 1, "hours": 1}).to_list(5000)
    return {"date": date, "shift": shift, "stations": stations, "battalions": battalions, "everyone": everyone, "roster": roster, "fill_ins": fill_ins, "leave": leave, "overtime": overtime}


def staffing_snapshot(ctx: dict) -> str:
    """Per-station headcount vs minimum for Q&A, same math as projected_staffing()."""
    by_person = {p["id"]: p for p in ctx["everyone"]}
    on_leave = {l["personnel_id"]: l["leave_type"] for l in ctx["leave"]}
    out_lines = []
    for s in ctx["stations"]:
        regular = [p for p in ctx["roster"] if p["station_id"] == s["id"]]
        here = [f"{p.get('rank', '')} {p['name']}".strip() + (f" (ON {on_leave[p['id']].upper()})" if p["id"] in on_leave else "") for p in regular]
        moved_out = [f for f in ctx["fill_ins"] if f["from_station_id"] == s["id"]]
        moved_in = [f for f in ctx["fill_ins"] if f["to_station_id"] == s["id"]]
        ot = [o for o in ctx["overtime"] if o["station_id"] == s["id"] and o.get("status") == "assigned"]
        count = len(regular) - sum(1 for p in regular if p["id"] in on_leave) - len(moved_out) + len(moved_in) + len(ot)
        minimum = s.get("minimum_staffing") or 0
        flag = "BELOW MIN" if minimum and count < minimum else "ok"
        extra = []
        if moved_in:
            extra.append("in: " + ", ".join(f"{f.get('personnel_name')} from {f['from_station_id']}" + (f" on {f['apparatus_name']}" if f.get("apparatus_name") else "") for f in moved_in))
        if moved_out:
            extra.append("out: " + ", ".join(f"{f.get('personnel_name')} to {f['to_station_id']}" for f in moved_out))
        if ot:
            extra.append("OT assigned: " + ", ".join(by_person.get(o["personnel_id"], {}).get("name", "?") for o in ot))
        out_lines.append(f"Station {s['station_number']} [{ctx['battalions'].get(s.get('battalion_id'), {}).get('name', s.get('battalion_id'))}] {count}/{minimum} {flag} | crew: {', '.join(here) or 'none'}" + (" | " + "; ".join(extra) if extra else ""))
    avail = [by_person.get(o["personnel_id"], {}).get("name", "?") + f" (Sta {next((s['station_number'] for s in ctx['stations'] if s['id'] == o['station_id']), '?')}, {o.get('hours')}h)" for o in ctx["overtime"] if o.get("status") == "available"]
    if avail:
        out_lines.append("OVERTIME AVAILABLE TODAY: " + ", ".join(avail))
    return "\n".join(out_lines)


PLATFORM_KNOWLEDGE = """
PLATFORM KNOWLEDGE (you are the in-app expert for BC Staffing 360; answer how-to questions from this):
- Daily Worksheet (dashboard): per-battalion staffing grid for the selected date — minimum staffing, personnel assigned, overtime (+), part-time (+), volunteer (+), hold-over (+), in/out-of-battalion fill-in (+/−), leave (−), totals/variance. Remarks & Notes panel below has tabs incl. "Battalion Fill-In" where every fill-in/re-route/return is auto-logged with a timestamp; that tab is the only place the fill-in log text can be edited.
- On Duty: who is working today per station, fill-ins tagged "Fill-In from Sta X".
- Shift calendar: 48-hour tours, 3 shifts (A/B/C). "Whole tour" = both days of the current 48-hour tour.
- Deputy Chief → Day of Staffing: every person is a tile; drag onto a station (unassigned) or an apparatus row (seat A–D); right-click or tap a person for a menu (Fill in / detail to…, Return home, Re-route, Another battalion…); the popup asks reason (Minimum staffing, Cover vacancy, Deployment backfill, Training, Apparatus out of service, Other), notes, This shift / Whole tour, seat. Returning home can also set the home apparatus/seat. Minimum staffing WARNS only; it never blocks a chief.
- Deputy Chief → Fill-Ins / Details: history of moves per person/day. Deputy Chief → All Battalions: department-wide below-minimum board. Deputy Chief → Tour Projections: projected manpower vs minimum for upcoming tours.
- Battalion Chief menu: Overtime (one submission per person per calendar day; cannot submit on either day of their own scheduled tour), Leave (sick, vacation, holiday — 24 h default, deducts balances), Deployments (strike teams; backfill overtime), Deployment History, Part-time / Volunteer calendar.
- Minimum Staffing Alerts: immediate in-app alerts to BC and above when a station drops below minimum; each user can opt out or limit to their battalion in Settings.
- Reports: Daily Staffing Summary, Overtime, Deployment, Fill-In / Detail Summary, Chief Voice Command (locked transcript log; admins archive/delete with audit), Volunteer/Part-time hours, Time Off, Personnel, Leave Accrual Audit, Shift Coverage Heatmap. Print/CSV/PDF exports.
- Settings: Chief Voice Assistant (Talks Back, Show Chief on all pages, Wake word "Chief", mic sensitivity), minimum staffing alert preferences, notifications.
- Chief (you): tap once or say "Chief"; auto-stops when the speaker pauses; orders show a confirm card — say "confirm" / "cancel" / "edit"; nothing is recorded until confirmed. Questions are answered aloud immediately.
"""


def long_date(s: str) -> str:
    try:
        d = datetime.strptime(s, "%Y-%m-%d")
        return f"{d.strftime('%B')} {d.day}, {d.year}"
    except Exception:
        return s


def speakable(text: str) -> str:
    """Dates as 'October 10, 2026', no symbols that read badly aloud."""
    text = re.sub(r"\b(\d{4}-\d{2}-\d{2})\b", lambda m: long_date(m.group(1)), text or "")
    text = re.sub(r"\b(\d{1,2})/(\d{1,2})/(\d{4})\b", lambda m: long_date(f"{m.group(3)}-{int(m.group(1)):02d}-{int(m.group(2)):02d}"), text)
    return re.sub(r"\s*[·—]\s*", ", ", text).strip()


SPOKEN_WORDS = {"RIT": "ritt", "PAR": "par"}  # fireground acronyms said as words, never spelled out
PRON_EDITORS = [UserRole.ADMIN, UserRole.BATTALION_CHIEF]


def pronounce(text: str, custom: list = ()) -> str:
    """Department say-it-like-this list first (longest match wins), then the built-in fireground words."""
    text = text or ""
    for it in sorted(custom, key=lambda i: -len(i.get("word", ""))):
        w = (it.get("word") or "").strip()
        if w:
            text = re.sub(r"(?<!\w)" + re.escape(w) + r"(?!\w)", lambda m, s=it.get("say", ""): s, text, flags=re.I)
    custom_words = {(it.get("word") or "").strip().lower() for it in custom}
    if "rit" not in custom_words:
        text = re.sub(r"\bR[.\- ]I[.\- ]T\b\.?", "ritt", text)
    return re.sub(r"\b(RIT|PAR)\b", lambda m: m.group(1) if m.group(1).lower() in custom_words else SPOKEN_WORDS[m.group(1)], text)


async def tenant_pronunciations(tenant_id: Optional[str]) -> list:
    doc = await db.chief_pronunciations.find_one({"tenant_id": tenant_id}, {"_id": 0, "items": 1})
    return (doc or {}).get("items", [])


class PronunciationItem(BaseModel):
    word: str
    say: str


class PronunciationList(BaseModel):
    items: List[PronunciationItem]


@router.get("/pronunciations")
async def read_pronunciations(current_user: dict = Depends(get_current_user)):
    return {"items": await tenant_pronunciations(get_tenant_id(current_user)), "can_edit": current_user.get("role") in PRON_EDITORS}


@router.put("/pronunciations")
async def write_pronunciations(data: PronunciationList, current_user: dict = Depends(require_role(PRON_EDITORS))):
    """Department-wide list of words Chief must say a certain way (unit names, streets, chemicals)."""
    if len(data.items) > 200:
        raise HTTPException(status_code=400, detail="Keep the list under 200 words")
    seen, items = set(), []
    for it in data.items:
        word, say = it.word.strip()[:40], it.say.strip()[:80]
        if not word or not say:
            raise HTTPException(status_code=400, detail="Each entry needs the word and how to say it")
        if word.lower() in seen:
            continue
        seen.add(word.lower())
        items.append({"id": str(uuid.uuid4()), "word": word, "say": say})
    tenant_id = get_tenant_id(current_user)
    await db.chief_pronunciations.update_one({"tenant_id": tenant_id}, {"$set": {"tenant_id": tenant_id, "items": items, "updated_at": datetime.now(timezone.utc).isoformat(), "updated_by": current_user.get("name")}}, upsert=True)
    return {"items": items, "can_edit": True}



HEAT_BANDS = [  # NWS heat index bands (same as the weather widget)
    (125, "Extreme Danger", "extreme", "Heat stroke is likely. Limit exterior work, rotate crews every 15 to 20 minutes, mandatory rehab and active cooling, and push hydration."),
    (103, "Danger", "danger", "Heat stroke risk. Stage rehab early, rotate crews often, push hydration, and watch for cramps, exhaustion and confusion."),
    (90, "Extreme Caution", "extreme-caution", "Rotate crews, push hydration, and watch for cramps and exhaustion."),
    (80, "Caution", "caution", "Fatigue possible with prolonged exposure. Keep water on every rig."),
]
HEAT_SPEAK_MIN = 90      # spoken callout from Extreme Caution and up
HEAT_LOOKAHEAD_MIN = 103 # mention the forecast high when it reaches Danger or worse
WEATHER_Q = re.compile(r"\b(weather|temp(erature)?s?|hot|heat|humid|forecast|feels like|briefing|brief me|rundown|morning report)\b", re.I)


def heat_band(temp):
    if temp is None:
        return None
    for lo, label, level, advice in HEAT_BANDS:
        if temp >= lo:
            return {"threshold": lo, "label": label, "level": level, "advice": advice}
    return None


# Heat safety callout from the current feels-like and today's forecast high. None when nothing to warn about.
def heat_safety(w: dict) -> Optional[dict]:
    c = w.get("current") or {}
    feels = c.get("feels_like")
    place = (w.get("location") or {}).get("name") or "the department"
    today = (w.get("forecast") or [{}])[0]
    high = today.get("temp_high")
    now_band, high_band = heat_band(feels), heat_band(high)
    speak_now = now_band and feels >= HEAT_SPEAK_MIN
    lookahead = high_band and high >= HEAT_LOOKAHEAD_MIN and (not now_band or high_band["threshold"] > now_band["threshold"])
    if not speak_now and not lookahead:
        return None
    band = now_band if speak_now else high_band
    parts = []
    if speak_now:
        parts.append(f"Heat safety: feels like {feels} degrees in {place} — {now_band['label']}. {now_band['advice']}")
    if lookahead:
        parts.append((f"Forecast high is {high} degrees — expect {high_band['label']} later today." if speak_now
                      else f"Heat safety: forecast high in {place} is {high} degrees today — expect {high_band['label']} conditions later in the shift. {high_band['advice']}"))
    return {"level": band["level"], "label": band["label"], "feels_like": feels, "forecast_high": high, "forecast_label": high_band["label"] if high_band else None, "place": place, "spoken": " ".join(parts)}


async def load_weather(current_user: dict, latitude: Optional[float] = None, longitude: Optional[float] = None):
    try:
        from routes.weather_routes import get_weather_forecast
        w = await get_weather_forecast(latitude=latitude, longitude=longitude, current_user=current_user, tenant_id=get_tenant_id(current_user))
    except Exception as e:
        print(f"Chief weather unavailable: {e}")
        return "Weather: unavailable right now.", None
    c = w.get("current") or {}
    ctx_now = await dept_now(get_tenant_id(current_user))
    place = w.get('location', {}).get('name') or 'the department'
    where = f"{place} (the officer's current device location)" if latitude is not None else f"{place} (the location set on the weather widget)"
    lines = [f"Real current date/time at the department: {ctx_now}. Weather now at {where} — always say the place name when answering weather; do NOT add your own heat-safety warning, the system prepends one when needed: {c.get('description')}, {c.get('temperature')}°F, feels like {c.get('feels_like')}°F, humidity {c.get('humidity')}%, wind {c.get('wind_direction')} {c.get('wind_speed')} mph, UV {c.get('uv')}. Forecast (real calendar days — if the officer asks about a day not listed, say the forecast only covers these days):"]
    for d in (w.get("forecast") or [])[:3]:
        lines.append(f"- {d.get('date')}: {d.get('description')}, high {d.get('temp_high')}°F / low {d.get('temp_low')}°F, rain chance {d.get('precipitation_chance')}%, wind up to {d.get('wind_speed')} mph")
    for a in (w.get("alerts") or [])[:3]:
        lines.append(f"- ALERT: {a.get('event') or a.get('headline')} ({a.get('severity')}) until {a.get('expires')}")
    return "\n".join(lines), heat_safety(w)


def build_system_prompt(ctx: dict) -> str:
    date = ctx["date"]
    d0 = datetime.strptime(date, "%Y-%m-%d")
    tomorrow = (d0 + timedelta(days=1)).strftime("%Y-%m-%d")
    day_after = (d0 + timedelta(days=2)).strftime("%Y-%m-%d")

    def st_line(s):
        name = f" ({s['name']})" if s.get("name") and s["name"] != f"Station {s['station_number']}" else ""
        return f"- id={s['id']} | Station {s['station_number']}{name} | battalion_id={s.get('battalion_id')} | apparatus: {', '.join(s.get('apparatus') or []) or 'none'}"
    st_lines = "\n".join(st_line(s) for s in ctx["stations"])
    on_duty_ids = {p["id"] for p in ctx["roster"]}
    ro_lines = "\n".join(f"- id={p['id']} | {p.get('rank', '')} {p['name']} | home station_id={p['station_id']} | shift={p.get('shift')} | {'ON DUTY today' if p['id'] in on_duty_ids else 'off today'}" for p in ctx["everyone"])
    fi_lines = "\n".join(f"- fill_in_id={f['id']} | {f.get('personnel_name')} (personnel_id={f['personnel_id']}) | home={f['from_station_id']} | currently at={f['to_station_id']}" for f in ctx["fill_ins"]) or "- none"

    return f"""You are "Chief", a fire-department staffing assistant inside the BC Staffing 360 app, and a subject-matter expert on how this platform works. The officer speaks ONE utterance. Output JSON only — no prose.

Working date: {date} ({ctx['shift']} shift on duty). "tomorrow" = {tomorrow}, "day after tomorrow" = {day_after}. Dates in JSON fields are YYYY-MM-DD, but inside "answer" ALWAYS write dates as "Month D, YYYY" (e.g. "October 10, 2026") because the answer is read aloud.
{PLATFORM_KNOWLEDGE}
STATIONS:
{st_lines}

PERSONNEL (all shifts):
{ro_lines}

ACTIVE FILL-INS on {date} (people detailed away from home):
{fi_lines}

STAFFING SNAPSHOT for {date} (count/minimum):
{staffing_snapshot(ctx)}

{tactical_block(ctx)}

{ctx.get('weather', '')}

Return exactly this shape:
{{
  "intent": "orders" | "question" | "report" | "unknown",
  "orders": [ ...zero or more order objects... ],
  "answer": string|null,          // for intent "question": a spoken-style answer using ONLY the data above (staffing, weather, platform how-to, and everything on the tactical worksheet block when one is active)
  "report": null | {{"type": one of {json.dumps(list(REPORT_TYPES.keys()))}|null, "start_date": "YYYY-MM-DD"|null, "end_date": "YYYY-MM-DD"|null, "action": "show"|"print"|"export_csv"|"export_pdf"}},
  "clarification": string|null    // if something is ambiguous / unmatched: one short sentence asking for what you need
}}

Report requests ("run / show / open / pull up the overtime report for September", "fill-in report for last month", "print it", "export that to CSV", "show me August instead") => intent "report".
- type aliases: overtime/OT => "overtime"; fill-in/detail => "fill-in"; deployment/strike team => "deployment"; daily/staffing summary/worksheet summary => "daily"; chief log/voice log => "chief-voice"; incident history/after action/tactical worksheet report/AAR => "tactical"; volunteer => "volunteer-hours"; part-time => "part-time-hours"; time off/leave summary => "time-off"; accrual/leave audit => "leave-accrual-audit"; heatmap/coverage => "shift-coverage-heatmap".
- Resolve date words against the REAL current date given in the weather block (not the working date) unless a specific month/year is spoken: "last month" = full previous calendar month, "this month" = 1st..today, "September" = Sep 1..Sep 30 of the current year (previous year if that month is in the future), "year to date" = Jan 1..today, "this tour" = working date and the next day, "today" = working date. Daily report: start_date = end_date = the day asked (default working date). Other reports default to the last 30 days if no range spoken.
- "print it" / "export it" / "show me <other range>" with no report type named => type null (the app keeps the report that is already on screen), action accordingly. Default action "show".

Order objects (one per action; a single utterance may contain several, e.g. "move A to Engine 10 and B to Medic 10"):
- {{"type":"fill_in", "personnel_id", "to_station_id", "apparatus_name"|null, "position":"A"|"B"|"C"|"D"|null, "reason": one of {json.dumps(REASONS)}|null, "notes"|null, "duration":"shift"|"tour", "date"}}
- {{"type":"reroute", "personnel_id", "fill_in_id", "to_station_id", "reason"|null, "notes"|null, "date"}}
- {{"type":"return", "personnel_id", "fill_in_id", "apparatus_name"|null, "position"|null, "notes"|null, "date"}}
- {{"type":"leave", "personnel_id", "leave_type":"sick"|"vacation"|"holiday", "date", "end_date"|null, "notes"|null}}
- {{"type":"overtime", "personnel_id", "station_id", "hours": 12|24, "status":"assigned"|"available", "date", "notes"|null}}
{share_block(ctx)}
TACTICAL WORKSHEET (ICS command board) orders — only when the officer is talking about the incident/fireground:
- {{"type":"tactical_start", "address": string|null}}  — "start a tactical worksheet / command board / incident at <address>"
- {{"type":"tactical_assign", "unit_id", "group_id"}}  — "assign/move/send Engine 10 to fire attack", "put Ladder 10 in staging", "Engine 11 to RIT"
- {{"type":"tactical_release", "unit_id"}}  — "release Engine 10", "Engine 10 is available / cleared"
- {{"type":"tactical_par"}}  — "run a PAR", "start PAR", "personnel accountability report"
- {{"type":"tactical_benchmark", "key": one of {json.dumps([k for k, _ in TACTICAL_BENCHMARKS])}}}  — "360 complete", "RIT established / RIT in place / RIT set up" => "rit" (also "backup team established" on hazmat), "water supply established / hydrant secured / supply line charged" => "supply", "water on the fire" => "water", "primary all clear", "secondary all clear", "fire under control", "utilities secured", "loss stopped". On a BRUSH / GRASS fire board the keys are instead {json.dumps([k for k, _ in BRUSH_BENCHMARKS_VOICE])}: "recon done/complete" => "recon", "life safety addressed" => "life", "anchor point established" => "anchor", "all flanks contained / fire contained" => "flanks", "mop-up done/complete" => "mopup", "customer okay / homeowner contacted" => "customer". On an MVC / EXTRICATION board the keys are {json.dumps([k for k, _ in MVC_BENCHMARKS_VOICE])}: "size-up complete" => "sizeup", "vehicle stabilized / cribbed" => "stabilized", "patient access" => "access", "disentanglement done / patient free" => "disentangle", "all patients extricated / out of the car" => "extricated", "under control" => "control". On a HAZMAT board the keys are {json.dumps([k for k, _ in HAZMAT_BENCHMARKS_VOICE])}: "site isolated / zones set / isolation complete" => "isolate", "product identified / we have the product" => "identify", "hazard assessed / risk assessment done" => "assess", "PPE selected / going level B" => "ppe", "notifications made / agencies notified" => "notify", "release controlled / leak stopped" => "control", "decon operational / decon set up / decon is up" => "decon", "scene turned over / turnover complete" => "turnover". A spoken "complete / done / established" always MARKS the benchmark (never clears it).
- {{"type":"tactical_check", "kind", "key"}}  — a WORKSHEET CHECKLIST item (not a benchmark) the officer reports done; kind/key must come from the CHECKLIST block below. {CHECK_WORDS} If the words match both a benchmark and a checklist item, prefer the benchmark only when they say "benchmark"; otherwise emit the checklist item.
- {{"type":"tactical_strategy", "strategy":"offensive"|"defensive"|"transitional"}}  — "go defensive", "switch to offensive"
- {{"type":"tactical_mayday", "unit_id"|null, "member": string|null}}  — "mayday", "mayday Engine 10", "mayday, firefighter Lopez down"
- {{"type":"tactical_rit_deploy", "team": int|null}}  — "RIT deployed", "RIT 2 deployed", "backup RIT going in / making entry", "deploy RIT", "second RIT in" (logs that team's entry time and starts its air clock; needs an active Mayday). team = the spoken number; null when no number ("backup"/"second" RIT = null too). NOT a tactical_assign.
- {{"type":"tactical_rit_out", "team": int|null}}  — "RIT out", "RIT 1 is out", "RIT clear", "backup RIT exited", "RIT out with the firefighter" (logs that team's exit and stops its air clock). NOT a tactical_release.
- {{"type":"tactical_command", "unit_id"}}  — "Engine 11 assume command", "Engine 11 has command", "put Ladder 10 in command"
- {{"type":"tactical_tapout"}}  — "tap out", "fire is out", "fire's knocked down / extinguished" (fire stopped; crews stay on scene, clock keeps running)
- {{"type":"tactical_terminate"}}  — "terminate command", "incident is over", "close the incident", "all units released" (stops the clock and closes the board)
- {{"type":"tactical_note", "text"}}  — "note: second line stretched", "log that the roof is sagging"
- {{"type":"tactical_niosh", "target"}}  — "open the NIOSH guide", "pull up the pocket guide", "NIOSH chlorine", "look up ammonia in NIOSH", "what's the LEL" (opens the NIOSH Pocket Guide on hazmat boards). target = a chemical name, a page number, or search words; empty if just "open the NIOSH guide" (it opens on the identified product).
- {{"type":"tactical_irpg", "target"}}  — "open the IRPG", "open the IRPG to LCES", "pull up the 10 and 18", "IRPG fire behavior", "show me the medical incident report", "IRPG page 45", "look up escape routes in the IRPG". target = section name ("LCES", "10 & 18", "Fire Behavior", "Medical", "Briefing", "Risk Management"), a page number, or the search words; empty if just "open the IRPG". This is a read-only lookup on brush/grass fire boards.
- {{"type":"tactical_ics", "code"}}  — "open ICS 214", "pull up the activity log", "open the general message form", "ICS two thirteen", "I need a 204". code is one of {json.dumps(ICS_CODES)} (match by number or by title: {ICS_TITLES}). Works WITH or WITHOUT an active board (never answer 'no active command board' for this one). Read-only lookup, no confirmation.
- {{"type":"tactical_reminders", "kind", "enabled"}}  — kind "weather" | "par" | "all"; enabled false to cancel, true to turn back on. "cancel weather checks", "stop the weather reminders", "no more weather checks" => weather/false; "weather checks back on", "resume weather checks" => weather/true; "cancel PAR", "cancel the PARs", "stop PAR checks", "turn off the PAR timer", "cancel timer checks", "no more PAR prompts" => par/false; "PAR checks back on", "turn the PAR timer back on" => par/true; "cancel all checks / reminders / prompts" => all/false; "all checks back on" => all/true.
- MVC / EXTRICATION boards only (a PATIENTS list is shown below when the board is an MVC board):
  {{"type":"tactical_patient_add", "vehicle": "V1"|"V2"|"Pedestrian"|null, "triage": "R"|"Y"|"G"|"B"|null, "entrapped": true|false, "condition": string|null}}  — "add a patient in vehicle two, red, entrapped", "new patient, green, walking wounded", "we have a pedestrian, yellow". entrapped defaults false unless trapped/pinned/entrapped is said. red/immediate => "R", yellow/delayed => "Y", green/minor/walking => "G", black/deceased => "B".
  {{"type":"tactical_patient", "patient_id", "action": "entrapped"|"extricated"|"transported"|"triage", "triage": "R"|"Y"|"G"|"B"|null, "unit": string|null, "destination": string|null}}  — "patient one is entrapped / pinned" => entrapped; "P2 is out / extricated / free" => extricated; "patient 1 transported by Medic 12 to University" => transported with unit "Medic 12", destination "University"; "patient two is red / upgrade P2 to red" => triage R. "patient one" / "P1" / "first patient" => the patient labelled P1 (use its patient_id).
- "close out" / "close" / "that's all" / "never mind" on its own is NOT an order — it dismisses Chief: intent "unknown", clarification "Closing out." Never map it to tactical_terminate.

Rules:
- Match people by last name, first name, or rank+name; tolerate transcription errors ("Castio" ≈ "Castillo"). If several people match, intent "unknown" + clarification.
- "Station 10"/"Sta 10"/"10s"/"ten" => station_number 10. "Engine 10" is an apparatus at Station 10 (fill in the to_station_id from it).
- Person WITH an active fill-in: move to another station => reroute; "return"/"send home"/"back to <home>" => return (apparatus/seat may be at the HOME station).
- Person WITHOUT an active fill-in: "fill in / detail / move / send / cover at" => fill_in.
- "is sick / out sick / called in sick" => leave sick; "on vacation" => vacation; "holiday" => holiday. Default date = working date.
- "put/assign X on overtime at Station N" => overtime status "assigned" (hours 24 unless "12"/"half" said). "X is available for overtime" / "mark X available" => status "available"; station = their home station unless one is spoken.
- Reasons: "short"/"minimum"/"min staffing" => "Minimum staffing"; "vacancy"/"sick"/"vacation"/"out" => "Cover vacancy"; "deployment"/"strike team" => "Deployment backfill"; "training"/"class" => "Training"; "out of service"/"OOS" => "Apparatus out of service"; else "Other" if a reason was given, else null.
- "whole tour"/"both days"/"48" => duration "tour"; otherwise "shift".
- notes: ONLY extra detail not already captured; never repeat person/stations/apparatus/seat/reason; null if nothing extra.
- Questions ("who's short", "what's Station 10 at", "where is Castillo", "who's on Engine 10", "who's available for overtime", "how many people are off", "what's the weather / forecast / heat index", "how do I …" platform questions) => intent "question" with a concise answer (1-4 sentences) from the data above. Never invent data; if it isn't above, say so.
- "daily briefing" / "brief me" / "morning report" / "give me the rundown" => intent "question"; answer is a spoken briefing (6-10 sentences) in this order: date + shift, weather and any alerts, stations below minimum with counts, active fill-ins, who is on leave, overtime assigned and available, then one closing line. Say numbers plainly.
- Tactical orders need an ACTIVE board (listed below) except tactical_start. Match units by name ("Engine 10", "E10", "Ladder 10", "Truck 10", mutual-aid "Castroville Engine 1") and groups by name ("fire attack", "attack", "search", "vent", "water", "RIT", "rehab", "medical", "division A/alpha", "staging"). If the unit or group can't be matched, intent "unknown" + clarification. A "mayday" utterance ALWAYS => tactical_mayday (never a question).
- Never invent ids. Use only ids listed above."""


TACTICAL_BENCHMARKS = [("360", "360° Complete"), ("rit", "RIT Established"), ("supply", "Water Supply Established"), ("utilities", "Utilities Secured"), ("water", "Water on Fire"),
                       ("primary", "Primary All Clear"), ("secondary", "Secondary All Clear"), ("control", "Under Control"), ("loss", "Loss Stopped")]
BRUSH_BENCHMARKS_VOICE = [("recon", "Recon Done"), ("life", "Life Safety Addressed"), ("anchor", "Anchor Point Established"), ("flanks", "All Flanks Contained"),
                          ("mopup", "Mop-Up Done"), ("customer", "Customer OK")]
MVC_BENCHMARKS_VOICE = [("sizeup", "Size-Up Complete"), ("stabilized", "Vehicle Stabilized"), ("access", "Patient Access"), ("disentangle", "Disentanglement Done"),
                        ("extricated", "All Patients Extricated"), ("control", "Under Control / Terminated")]
HAZMAT_BENCHMARKS_VOICE = [("isolate", "Site Management & Control"), ("identify", "Identify the Problem"), ("assess", "Hazard & Risk Assessment"), ("rit", "RIT Established"), ("ppe", "Select PPE"),
                           ("notify", "Information & Resource Coordination"), ("control", "Implement Response Objectives"), ("decon", "Decontamination"), ("terminate", "Termination"), ("turnover", "Scene Turned Over")]
# Worksheet checklist items Chief can tick off by voice, per board: kind -> {key: label}
HAZMAT_CHECKS = {"hazmat_tactic": HAZMAT_TACTIC_LABEL, "hazmat_notify": HAZMAT_NOTIFY, "hazmat_zone": HAZMAT_ZONES, "hazmat_term": HAZMAT_TERMINATION}
MVC_CHECKS = {"mvc_hazard": MVC_HAZARD_LABEL}
BRUSH_CHECKS = {"brush_check": BRUSH_CHECK_LABEL}
CHECK_STATE = {"hazmat_tactic": lambda t: (t.get("hazmat") or {}).get("tactics", {}).get("checks", {}), "hazmat_notify": lambda t: (t.get("hazmat") or {}).get("comms", {}).get("notifications", {}),
               "hazmat_zone": lambda t: {k: v for k, v in ((t.get("hazmat") or {}).get("zones") or {}).items() if v}, "hazmat_term": lambda t: {k: v for k, v in ((t.get("hazmat") or {}).get("termination") or {}).items() if v}, "mvc_hazard": lambda t: {k: v for k, v in ((t.get("mvc") or {}).get("hazards") or {}).items() if v},
               "brush_check": lambda t: (t.get("brush") or {}).get("checklist", {})}
CHECK_WORDS = ('Hazmat tactics: "dike / dam / divert it" => dike, "foam / vapor suppression" => vapor, "remote shutoff" => remote, "absorbent down / contained" => absorb, "plugged / patched / overpacked" => plug, "product transfer" => transfer, "valve closed / flange" => valve, "neutralized" => neutral. '
               'Hazmat notifications: "CHEMTREC notified / called" => chemtrec, "national response center" => nrc, "TCEQ / state environmental" => state, "EPA" => epa, "shipper / carrier / facility rep" => facility, "PD / law enforcement has the perimeter" => le, "hospital notified" => hospital, "poison control" => poison. '
               'Hazmat zones: "hot zone established" => hot, "warm zone / decon corridor set" => warm, "cold zone set" => cold. '
               'Hazmat termination: "turnover briefing given / scene briefed to the agency" => turnover, "debrief held / crews debriefed" => debrief, "documentation complete / paperwork done" => docs. '
               'MVC hazard checklist: "blocking in place / traffic control" => blocking, "protection line charged" => line, "battery disconnected" => battery, "high voltage isolated / EV shut down" => hv, "vehicle cribbed / stabilized" => stab (checklist, NOT the benchmark unless they say benchmark), "airbags / SRS checked" => srs, "glass managed" => glass, "fuel leak controlled" => fuel, "tool staging set" => tools. '
               'Brush checklist: "IAP communicated" => iap, "staging established" => staging, "pre-plans / IRPG used" => preplans, "weather update given" => weather, "division boundaries" => boundaries, "lookouts posted" => lookouts, "complexity analysis done" => complexity, "area of origin protected" => origin, "red flag pause" => redflag, "briefings" => briefings, "logistics set" => logistics, "30-minute projection" => projection.')


def check_tables_for(t: dict) -> dict:
    kind = (t.get("incident_type") or "").lower()
    if any(w in kind for w in ("brush", "grass", "wildland", "vegetation")):
        return BRUSH_CHECKS
    if any(w in kind for w in ("hazmat", "hazardous", "chemical", "spill", "leak", "release")):
        return HAZMAT_CHECKS
    if any(w in kind for w in ("mvc", "mva", "extrication", "rollover", "pin-in", "pin in", "collision", "crash", "accident")):
        return MVC_CHECKS
    return {}


def bench_table_for(t: dict) -> list:
    kind = (t.get("incident_type") or "").lower()
    if any(w in kind for w in ("brush", "grass", "wildland", "vegetation")):
        return BRUSH_BENCHMARKS_VOICE
    if any(w in kind for w in ("hazmat", "hazardous", "chemical", "spill", "leak", "release")):
        return HAZMAT_BENCHMARKS_VOICE
    if any(w in kind for w in ("mvc", "mva", "extrication", "rollover", "pin-in", "pin in", "collision", "crash", "accident")):
        return MVC_BENCHMARKS_VOICE
    return TACTICAL_BENCHMARKS


ICS_CODES = list(ICS_FORMS.keys())
ICS_TITLES = "; ".join(f"{c} = {t}" for c, (t, _) in ICS_FORMS.items())


def share_block(ctx: dict) -> str:
    pf = ctx.get("personal_form")
    if not pf:
        return "- (\"share this form\" is only possible while an ICS form is open under My ICS Forms — if asked, intent unknown + clarification 'Open the form under My ICS Forms first, then tell me which incident.')"
    choices = "; ".join(f"id {i['id']} = #{i['number']} {i.get('address') or ''} ({i.get('incident_type') or 'incident'}, {i.get('status')})" for i in ctx.get("incident_choices", [])) or "none"
    return (f"- {{\"type\":\"ics_share\", \"incident_id\": string|null, \"incident_label\": string|null}}  — the officer has ICS {pf['code']} ({pf['title']}) open under My ICS Forms. "
            f"\"share this form to the Main Street MVC\", \"share this to incident 2026-0142\", \"share it with the crew for the Foxfire fire\". Match the spoken incident to one of these command boards by address words or number: {choices}. "
            f"Use incident_id when one clearly matches; otherwise incident_id null and incident_label = the incident exactly as spoken (e.g. \"Main Street MVC\"). "
            f"If no incident was spoken at all => intent unknown + clarification 'Which incident should I share it to?'")


def validate_share(o: dict, ctx: dict) -> dict:
    pf = ctx.get("personal_form")
    if not pf:
        return {"type": "invalid", "problem": "Open the form under My ICS Forms first, then tell me which incident to share it to."}
    inc = next((i for i in ctx.get("incident_choices", []) if i["id"] == o.get("incident_id")), None)
    label = (o.get("incident_label") or "").strip()
    if not inc and not label:
        return {"type": "invalid", "problem": "Which incident should I share it to?"}
    where = f"#{inc['number']} · {inc.get('address') or 'Incident'}" if inc else label
    return {"type": "ics_share", "form_id": pf["id"], "code": pf["code"], "incident_id": inc["id"] if inc else None, "incident_label": None if inc else label,
            "summary": f"Share ICS {pf['code']} · {pf['title']} to {where}"}


_TZ = {"zone": None}  # department zone for the current parse (set in parse_command); Chief speaks local clock time


async def set_dept_zone(tenant_id: Optional[str]) -> None:
    from zoneinfo import ZoneInfo
    tz = "America/Chicago"
    if tenant_id:
        t = await db.tenants.find_one({"id": tenant_id}, {"_id": 0, "timezone": 1, "settings": 1})
        tz = (t or {}).get("timezone") or ((t or {}).get("settings") or {}).get("timezone") or tz
    try:
        _TZ["zone"] = ZoneInfo(tz)
    except Exception:
        _TZ["zone"] = timezone.utc


def _hm(iso: Optional[str]) -> str:
    if not iso:
        return "-"
    try:
        return datetime.fromisoformat(iso).astimezone(_TZ["zone"] or timezone.utc).strftime("%H:%M")
    except ValueError:
        return iso[11:16]


def _mins_since(iso: Optional[str]) -> Optional[int]:
    if not iso:
        return None
    try:
        return int((datetime.now(timezone.utc) - datetime.fromisoformat(iso)).total_seconds() // 60)
    except Exception:
        return None


def hazmat_detail(h: dict) -> str:
    """Everything on the hazmat worksheet, for Chief to answer product / zone / entry / decon questions."""
    m, z, c = h.get("material") or {}, h.get("zones") or {}, h.get("comms") or {}
    mat = ", ".join(f"{k}: {v}" for k, v in (("product", m.get("product")), ("UN", m.get("un")), ("ERG guide", m.get("guide")), ("placards", m.get("placards")), ("container", m.get("container")), ("physical state", m.get("state")), ("source / leak", m.get("source")), ("quantity", m.get("quantity")), ("incident level", m.get("level"))) if v) or "nothing identified yet"
    n = h.get("niosh")
    if n and n.get("missing"):
        n = None
    if n:
        mat += (f". {n.get('source') or 'NIOSH Pocket Guide'} ({n.get('name')}{', p.' + str(n['page']) if n.get('page') else ''}): LEL {n.get('lel') or '?'}, UEL {n.get('uel') or '?'}, IDLH {n.get('idlh') or '?'}, flash point {n.get('flp') or '?'}, "
                f"vapor pressure {n.get('vp') or '?'}, vapor density {n.get('rgasd') or '?'}, specific gravity {n.get('sp_gr') or '?'}, IP {n.get('ip') or '?'}, boiling point {n.get('bp') or '?'}" + (f", {n['fire_class']}" if n.get("fire_class") else ""))
    elif m.get("product"):
        mat += ". No NIOSH Pocket Guide match for this product (LEL/IDLH unknown — check the SDS)"
    meters = h.get("meters") or []
    if meters:
        last = meters[-1]
        vals = ", ".join(f"{k.upper() if k != 'ppm' else 'ppm'} {last[k]:g}{'%' if k in ('lel', 'o2') else ''}" for k in ("lel", "ppm", "o2", "co", "h2s") if last.get(k) is not None)
        mat += f". Last meter reading {_hm(last['at'])}: {vals}" + (f" at {last['note']}" if last.get("note") else "") + (" — ALERT: " + "; ".join(last["flags"]) if last.get("flags") else " — all below action levels")
    zones = ", ".join(f"{HAZMAT_ZONES[k].split(' (')[0]} set {_hm(v.get('at'))}" for k, v in (z.items()) if k in HAZMAT_ZONES and v) or "no zones set"
    dist = ", ".join(f"{k}: {v}" for k, v in (("wind", z.get("wind")), ("isolation", z.get("isolation")), ("protective action", z.get("protective")), ("command post", z.get("cp")), ("staging", z.get("staging"))) if v)
    ppe = h.get("ppe") or {}
    ppe_s = "; ".join(f"Level {lvl}: {v['team']} (set {_hm(v.get('at'))})" for lvl, v in ppe.items() if v and v.get("team")) or "not selected"
    lim_w, lim_a = int(float((h.get("tactics") or {}).get("decon_warn") or 0) or 10), int(float((h.get("tactics") or {}).get("decon_alert") or 0) or 15)
    ents = []
    for e in h.get("entries") or []:
        if e.get("decon_at"):
            st = f"DECON COMPLETE {_hm(e['decon_at'])} ({round((datetime.fromisoformat(e['decon_at']) - datetime.fromisoformat(e['entered_at'])).total_seconds() / 60)} min total in suit)"
        elif e.get("exited_at"):
            out = _mins_since(e["exited_at"])
            st = f"OUT of hot zone {_hm(e['exited_at'])}, WAITING ON DECON {out} min" + (" — DECON OVERDUE" if out is not None and out >= lim_a else " — decon warning" if out is not None and out >= lim_w else "")
        else:
            inside = _mins_since(e["entered_at"]) or 0
            st = f"IN THE HOT ZONE since {_hm(e['entered_at'])} ({inside} min in, {max(int(e.get('air_min') or 0) - inside, 0)} min of {e.get('air_min')} min air left)"
        ents.append(f"  - {e['team']} | Level {e.get('ppe') or '-'} | {st}")
    wx = (h.get("weather_log") or [])[-1:]
    wx_s = (", ".join(f"{k}: {v}" for k, v in wx[0].items() if v and k not in ("id", "at", "by")) + f" (logged {_hm(wx[0].get('at'))})") if wx else "no readings logged"
    notes = ", ".join(f"{k}: {v}" for k, v in (("command ch", c.get("command")), ("tactical ch", c.get("tactical")), ("entry ch", c.get("entry")), ("evac signal", c.get("evac_signal")), ("hospital", c.get("hospital"))) if v)
    holds = [r for r in h.get("rehab_holds") or [] if not r.get("released_at")]
    holds_s = "; ".join(f"{r['name']} ({r.get('reason') or 'IC hold'}, since {_hm(r.get('at'))})" for r in holds) or "none"
    return (f"\nHAZMAT WORKSHEET — MATERIAL: {mat}.\nZONES: {zones}{'; ' + dist if dist else ''}.\nRESPONSE OBJECTIVES: {(h.get('tactics') or {}).get('objectives') or 'not written'}.\nPPE: {ppe_s}. Decon plan: {(h.get('tactics') or {}).get('decon_plan') or 'not written'}; decon timer warn {lim_w} / overdue {lim_a} min.\n"
            f"ENTRY TEAMS:\n" + ("\n".join(ents) or "  (no entries yet)") + f"\nREHAB HOLDS (held from entry): {holds_s}.\nWEATHER: {wx_s}.{(' COMMS: ' + notes + '.') if notes else ''}\n")


def brush_detail(b: dict) -> str:
    wx = (b.get("weather_log") or [])[-1:]
    wx_s = (", ".join(f"{k}: {v}" for k, v in wx[0].items() if v and k not in ("id", "at", "by")) + f" (logged {_hm(wx[0].get('at'))})") if wx else "no readings logged"
    brief = ", ".join(f"{k}: {v}" for k, v in (b.get("briefing") or {}).items() if v and k not in ("at", "by"))
    return f"\nBRUSH WORKSHEET — WEATHER: {wx_s}.{(' BRIEFING: ' + brief + '.') if brief else ''}\n"


def mvc_detail(m: dict) -> str:
    vehs = "\n".join(f"  - {v['label']} | {v.get('type') or 'type ?'}" + (f" {v['make_model']}" if v.get("make_model") else "") + (f" | {v['position']}" if v.get("position") else "") + (f" | stabilization: {v['stabilization']}" if v.get("stabilization") else "") + (f" | {v['notes']}" if v.get("notes") else "") for v in m.get("vehicles") or []) or "  (none logged)"
    hz = m.get("hazards") or {}
    hz_s = ", ".join(f"{MVC_HAZARD_LABEL[k].split(' (')[0]} {'DONE ' + _hm(v.get('at')) if v else 'OPEN'}" for k, v in ((k, hz.get(k)) for k in MVC_HAZARD_LABEL))
    bl = m.get("blocking") or {}
    bl_s = ", ".join(f"{k}: {v}" for k, v in bl.items() if v) or "not set"
    lz = m.get("lz") or {}
    lz_s = ("requested — " + ", ".join(f"{k}: {v}" for k, v in lz.items() if v and k != "requested")) if lz.get("requested") in (True, "yes", "Y", "true") else "not requested"
    ov = m.get("hazard_override")
    return f"\nMVC DETAIL — VEHICLES:\n{vehs}\nHAZARD CHECKLIST: {hz_s}.{' EMERGENCY OVERRIDE ACTIVE: ' + str(ov.get('reason') or '') if ov else ''}\nBLOCKING: {bl_s}. AIR MEDICAL / LZ: {lz_s}.\n"


def mayday_note(t: dict) -> str:
    m = t.get("mayday") or {}
    if not m.get("active"):
        return ""
    whom = m.get("unit_name") or m.get("member") or "unknown unit"
    teams = m.get("rit_teams") or []
    parts = []
    for x in teams:
        if x.get("out_at"):
            parts.append(f"RIT {x['n']} out at {_hm(x['out_at'])}")
        else:
            parts.append(f"RIT {x['n']} inside since {_hm(x['deployed_at'])} ({_mins_since(x['deployed_at'])} min in" + (f", {x['air_min']}-min air clock)" if x.get("air_min") else ", air clock off)"))
    rit = (" " + "; ".join(parts) + ".") if parts else " RIT activated, no team deployed yet."
    return f" MAYDAY ACTIVE — {whom} since {_hm(m.get('declared_at'))}.{rit}"


def tactical_block(ctx: dict) -> str:
    t = ctx.get("tactical")
    mode = ("FIREGROUND MODE: the officer is standing on the Tactical Worksheet for THIS incident. Interpret EVERY order as a fireground order (tactical_*) for this incident only — "
            "never emit fill_in/return/leave/overtime/report orders here (if asked, intent 'unknown' with clarification 'Leave the tactical worksheet to give staffing orders'). "
            "Questions about the incident, crews, benchmarks, weather or the platform are fine.\n") if ctx.get("tactical_only") else ""
    if t and t.get("status") == "closed":
        return mode + f"TACTICAL WORKSHEET: incident #{t.get('number')} is CLOSED (command terminated). Only questions about it are possible; any order except tactical_ics => clarification 'Command was terminated on this incident — reopen it on the board first'."
    if not t:
        return "TACTICAL WORKSHEET: no active command board. Only tactical_start and tactical_ics are possible (any other tactical order => clarification 'There is no active command board — say start a tactical worksheet first')."
    gname = {g["id"]: g["name"] for g in t.get("groups", [])}
    units = "\n".join(f"  - unit_id={u['id']} | {(u.get('agency') + ' ') if u.get('agency') else ''}{u['name']}" + (f" (Sta {u['station_number']})" if u.get("station_number") else "") + f" | crew {u.get('crew_count', 0)}: {', '.join(c['name'] for c in u.get('crew', [])) or 'n/a'} | status={u.get('status')} | group={gname.get(u.get('group_id')) or '-'}" for u in t.get("units", []))
    groups = "\n".join(f"  - group_id={g['id']} | {g['name']}" + (f" | supervisor {g['supervisor']}" if g.get("supervisor") else "") for g in t.get("groups", []))
    marks = ", ".join(b["label"] for b in t.get("benchmarks", [])) or "none yet"
    open_par = any(not r.get("completed_at") for r in t.get("par_runs", []))
    mvc = ""
    if t.get("mvc") is not None:
        m = t["mvc"]
        pts = "\n".join(f"  - patient_id={p['id']} | {p['label']}" + (f" in {p['vehicle']}" if p.get("vehicle") else "") + f" | triage {p.get('triage') or '-'} | {'ENTRAPPED since ' + _hm(p['entrapped_at']) + ' (' + str(_mins_since(p['entrapped_at'])) + ' min trapped so far)' if p.get('entrapped') and not p.get('extricated_at') else 'extricated' if p.get('extricated_at') else 'not trapped'}" + (" | transported" if p.get("transported_at") else "") for p in m.get("patients", [])) or "  (none yet)"
        vehs = ", ".join(f"{v['label']} {v.get('type') or ''}".strip() for v in m.get("vehicles", [])) or "none logged"
        mvc = f"\nMVC / EXTRICATION BOARD — vehicles: {vehs}\nPATIENTS:\n{pts}\n"
    if t.get("hazmat") is not None:
        mvc += hazmat_detail(t["hazmat"])
    if t.get("brush") is not None:
        mvc += brush_detail(t["brush"])
    if t.get("mvc") is not None:
        mvc += mvc_detail(t["mvc"])
    if t.get("weather") and (t["weather"].get("weather_log") or []):
        w = t["weather"]["weather_log"][-1]
        mvc += "\nWEATHER ON SCENE: " + ", ".join(f"{k}: {v}" for k, v in w.items() if v and k not in ("id", "at", "by")) + f" (logged {_hm(w.get('at'))}).\n"
    done_keys = {b["key"] for b in t.get("benchmarks", [])}
    open_marks = ", ".join(lbl for k, lbl in bench_table_for(t) if k not in done_keys) or "none — all benchmarks stamped"
    marks_at = ", ".join(f"{b['label']} ({_hm(b.get('at'))})" for b in t.get("benchmarks", [])) or "none yet"
    elapsed = _mins_since(t.get("started_at") or t.get("created_at"))
    recent = "\n".join(f"  - {_hm(ev.get('at'))} {ev.get('text')}" for ev in (t.get("timeline") or [])[-8:]) or "  (nothing yet)"
    checks = ""
    tables = check_tables_for(t)
    if tables:
        lines = []
        for kind, table in tables.items():
            done = CHECK_STATE[kind](t)
            lines.append(f"  - kind={kind}: " + "; ".join(f"key={k} ({lbl}){' DONE' if k in done else ''}" for k, lbl in table.items()))
        checks = "\nCHECKLIST (tactical_check kind/key pairs):\n" + "\n".join(lines) + "\n"
    return mode + (f"TACTICAL WORKSHEET — ACTIVE command board #{t.get('number')} ({t.get('incident_type') or 'incident'}) at {t.get('address') or 'unknown address'} (incident_id={t['id']}), IC {t.get('ic_name') or '-'}{' — ' + t['command_unit']['name'] + ' holds command since ' + _hm(t['command_unit'].get('since')) if (t.get('command_unit') or {}).get('name') else ''}, "
            f"{'alarm level ' + str(t['alarm_level']) + ', ' if t.get('alarm_level') else ''}elapsed {str(elapsed) + ' min' if elapsed is not None else 'timer not started'}, strategy {t.get('strategy') or 'not set'}, current priority {t.get('priority_focus') or 'not set'}, "
            f"command post {t.get('command_post') or '-'}, tactical channel {t.get('tactical_channel') or '-'}.\nBENCHMARKS DONE: {marks_at}.\nBENCHMARKS OPEN: {open_marks}.{' A PAR IS IN PROGRESS.' if open_par else ''}{mayday_note(t)}{' TAPPED OUT at ' + _hm(t['tapped_out_at']) + ' (fire stopped, crews still on scene).' if t.get('tapped_out_at') else ''}\nGROUPS:\n{groups}\nUNITS:\n{units}\n{mvc}{checks}RECENT TIMELINE:\n{recent}\nAll clock times on this board are department local time — say them as-is, never add 'UTC'."
            "Questions about ANYTHING on this worksheet ('what product are we dealing with', 'what's the ERG guide', 'what are the isolation distances', 'who is in the hot zone', 'how much air does entry one have', 'is anyone waiting on decon', 'what PPE level', 'who is in fire attack', 'how many units on scene', 'what benchmarks are open', 'what's our priority', 'how long has patient one been trapped', 'is the battery disconnected', 'what happened last') => intent question, answered ONLY from this block (never guess; if it isn't on the worksheet say it isn't logged yet). "
            "'Chief, status' / 'status report' / 'give me a status' / 'where are we' / 'sitrep' => intent question with a spoken STATUS READBACK (4-8 short sentences, radio style): incident type + elapsed time, strategy/priority, benchmarks OPEN (then the last one done), units by group, then board specifics — hazmat: product + ERG guide (+ NIOSH LEL/IDLH and the last meter reading if alerting), teams IN the hot zone with air left, anyone WAITING ON DECON (minutes), PPE level; MVC: patients still entrapped with minutes trapped, open critical hazards; any PAR in progress or MAYDAY first. Finish with the open items, not a question.")


def validate_tactical(o: dict, ctx: dict) -> dict:
    t = ctx.get("tactical")
    typ = o.get("type")
    if typ == "tactical_start":
        if ctx.get("tactical_only") and t:
            return {"type": "invalid", "problem": f"You're already on command board #{t.get('number')}. Tap “Another incident” to open a second board."}
        addr = (o.get("address") or "").strip()
        return {"type": "tactical_start", "address": addr, "date": ctx["date"], "summary": f"Open a command board{' at ' + addr if addr else ''} with today's rigs"}
    if typ == "tactical_ics":
        code = re.sub(r"[^A-Z0-9]", "", str(o.get("code") or "").upper().replace("ICS", ""))
        if code not in ICS_FORMS:
            return {"type": "invalid", "problem": "Which ICS form? Say the number, like ICS 214."}
        on_board = bool(ctx.get("tactical_only") and t)
        if on_board and t.get("locked"):
            return {"type": "invalid", "problem": "This worksheet is locked — its ICS forms are closed until it is unlocked."}
        return {"type": "tactical_ics", "code": code, "incident_id": t["id"] if on_board else None,
                "summary": f"Open ICS {code} · {ICS_FORMS[code][0]}" + ("" if on_board else " in My ICS Forms")}
    if not t:
        return {"type": "invalid", "problem": "There is no active command board — say “start a tactical worksheet” first."}
    base = {"incident_id": t["id"]}
    if typ == "tactical_reminders":
        kind = o.get("kind") if o.get("kind") in ("weather", "par", "all") else None
        if not kind:
            return {"type": "invalid", "problem": "Cancel which checks — the weather checks, the PAR timer, or all of them?"}
        if kind == "weather" and "brush" not in (t.get("incident_type") or "").lower() and "grass" not in (t.get("incident_type") or "").lower():
            return {"type": "invalid", "problem": "Weather checks only run on brush and grass fire boards."}
        enabled = bool(o.get("enabled"))
        what = {"weather": "weather checks", "par": "PAR timer prompts", "all": "all weather checks and PAR prompts"}[kind]
        return {**base, "type": "tactical_reminders", "kind": kind, "enabled": enabled, "summary": f"{'Turn ' + what + ' back on' if enabled else 'Cancel ' + what} for #{t['number']}"}
    units = {u["id"]: u for u in t.get("units", [])}
    groups = {g["id"]: g for g in t.get("groups", [])}
    ulabel = lambda u: f"{u.get('agency') + ' ' if u.get('agency') else ''}{u['name']}"
    if typ in ("tactical_rit_deploy", "tactical_rit_out"):
        m = t.get("mayday") or {}
        if not m.get("active"):
            return {"type": "invalid", "problem": "There is no active Mayday — RIT deploys on a Mayday. Say “mayday” first."}
        teams = m.get("rit_teams") or []
        inside = [x for x in teams if x.get("deployed_at") and not x.get("out_at")]
        team = o.get("team") if isinstance(o.get("team"), int) and o.get("team") > 0 else None
        if typ == "tactical_rit_deploy":
            n = team or (max([x["n"] for x in teams], default=0) + 1)
            if any(x["n"] == n for x in inside):
                return {"type": "invalid", "problem": f"RIT {n} is already inside (since {_hm(next(x['deployed_at'] for x in inside if x['n'] == n))}). Say “RIT {n} out” when they exit."}
            return {**base, "type": "tactical_rit_deploy", "team": n, "summary": f"RIT {n} DEPLOYED — log entry time, start its air clock"}
        if team:
            inside = [x for x in inside if x["n"] == team]
        if not inside:
            return {"type": "invalid", "problem": f"RIT {team} is not inside right now." if team else "No RIT team is inside right now."}
        if len(inside) > 1:
            return {"type": "invalid", "problem": " and ".join(f"RIT {x['n']}" for x in inside) + " are both inside — which team is out?"}
        return {**base, "type": "tactical_rit_out", "team": inside[0]["n"], "summary": f"RIT {inside[0]['n']} OUT — log exit time, stop its air clock"}
    if typ in ("tactical_assign", "tactical_release", "tactical_mayday", "tactical_command"):
        u = units.get(o.get("unit_id"))
        if typ != "tactical_mayday" and not u:
            return {"type": "invalid", "problem": "Which unit? I couldn't match that rig on the board."}
        if typ == "tactical_command":
            return {**base, "type": "tactical_command", "unit_id": u["id"], "summary": f"{ulabel(u)} assumes command"}
        if typ == "tactical_assign":
            g = groups.get(o.get("group_id"))
            if not g:
                return {"type": "invalid", "problem": f"Which group should {ulabel(u)} go to?"}
            if u.get("group_id") == g["id"]:
                return {"type": "invalid", "problem": f"{ulabel(u)} is already in {g['name']}."}
            return {**base, "type": "tactical_assign", "unit_id": u["id"], "group_id": g["id"], "summary": f"Assign {ulabel(u)} to {g['name']}" + (f" (crew: {', '.join(c['name'] for c in u.get('crew', []))})" if u.get("crew") else "")}
        if typ == "tactical_release":
            return {**base, "type": "tactical_release", "unit_id": u["id"], "summary": f"Release {ulabel(u)} from the incident"}
        member = (o.get("member") or "").strip() or None
        return {**base, "type": "tactical_mayday", "unit_id": u["id"] if u else None, "member": member,
                "summary": "DECLARE MAYDAY" + (f" — {ulabel(u)}" if u else "") + (f" — {member}" if member else "") + " — RIT activates, PAR starts"}
    if typ == "tactical_par":
        return {**base, "type": "tactical_par", "summary": f"Run a PAR on {sum(1 for u in units.values() if u.get('status') in ('staging', 'assigned', 'command'))} units on scene"}
    if typ == "tactical_benchmark":
        table = dict(bench_table_for(t))
        label = table.get(o.get("key"))
        if not label:
            hint = " / ".join(lbl.lower() for _, lbl in bench_table_for(t))
            return {"type": "invalid", "problem": f"Which benchmark — {hint}?"}
        done = next((b for b in t.get("benchmarks", []) if b["key"] == o["key"]), None)
        if done:
            return {"type": "invalid", "problem": f"{label} was already marked at {_hm(done.get('at'))} — nothing to change."}
        return {**base, "type": "tactical_benchmark", "key": o["key"], "summary": f"Mark benchmark: {label}"}
    if typ == "tactical_check":
        tables = check_tables_for(t)
        if not tables:
            return {"type": "invalid", "problem": "This board has no worksheet checklist — say the benchmark instead."}
        kind, key = o.get("kind"), o.get("key")
        table = tables.get(kind)
        if not table:
            kind = next((kd for kd, tb in tables.items() if key in tb), None)
            table = tables.get(kind)
        label = (table or {}).get(key)
        if not label:
            return {"type": "invalid", "problem": "Which checklist item is that? Say it the way it reads on the worksheet."}
        done = CHECK_STATE[kind](t).get(key)
        if done:
            return {"type": "invalid", "problem": f"{label} is already checked off at {_hm(done.get('at'))}."}
        return {**base, "type": "tactical_check", "kind": kind, "key": key, "summary": f"Check off: {label}"}
    if typ == "tactical_strategy":
        if t.get("mvc") is not None:
            return {"type": "invalid", "problem": "MVC / extrication boards don't use offensive or defensive strategy."}
        st = o.get("strategy")
        if st not in ("offensive", "defensive", "transitional"):
            return {"type": "invalid", "problem": "Offensive, defensive or transitional?"}
        return {**base, "type": "tactical_strategy", "strategy": st, "summary": f"Switch strategy to {st.upper()}"}
    if typ == "tactical_tapout":
        done_keys = {b["key"] for b in t.get("benchmarks", [])}
        open_marks = [label for key, label in bench_table_for(t) if key not in done_keys]
        mins = None
        if t.get("started_at"):
            try:
                mins = int((datetime.now(timezone.utc) - datetime.fromisoformat(t["started_at"])).total_seconds() // 60)
            except Exception:
                mins = None
        status = (f"{mins} minute{'' if mins == 1 else 's'} elapsed" if mins is not None else "timer not started") + (f"; still open: {', '.join(open_marks)}" if open_marks else "; all benchmarks complete")
        return {**base, "type": "tactical_tapout", "summary": f"Tap out incident #{t.get('number')} — fire/emergency stopped, crews stay where they are ({status})"}
    if typ == "tactical_terminate":
        return {**base, "type": "tactical_terminate", "summary": f"Terminate command on incident #{t.get('number')} — stop the clock, close the board, release all units"}
    if typ == "tactical_note":
        text = (o.get("text") or "").strip()
        if not text:
            return {"type": "invalid", "problem": "What should the note say?"}
        return {**base, "type": "tactical_note", "text": text, "summary": f"Log note: “{text}”"}
    if typ == "tactical_irpg":
        target = (o.get("target") or "").strip()
        return {**base, "type": "tactical_irpg", "target": target, "summary": f"Open the IRPG{' to ' + target if target else ''}"}
    if typ == "tactical_niosh":
        target = (o.get("target") or "").strip()
        return {**base, "type": "tactical_niosh", "target": target, "summary": f"Open the NIOSH Pocket Guide{' to ' + target if target else ' on the identified product'}"}
    if typ in ("tactical_patient_add", "tactical_patient"):
        if t.get("mvc") is None:
            return {"type": "invalid", "problem": "Patient tracking is only on an MVC / extrication board."}
        tri = {"R": "RED", "Y": "YELLOW", "G": "GREEN", "B": "BLACK"}
        if typ == "tactical_patient_add":
            triage = o.get("triage") if o.get("triage") in tri else None
            veh = (o.get("vehicle") or "").strip() or None
            cond = (o.get("condition") or "").strip() or None
            n = len(t["mvc"].get("patients", [])) + 1
            return {**base, "type": "tactical_patient_add", "vehicle": veh, "triage": triage, "entrapped": bool(o.get("entrapped")), "condition": cond,
                    "summary": f"Add patient P{n}" + (f" in {veh}" if veh else "") + (f" — {tri[triage]}" if triage else "") + (" — ENTRAPPED, start the 20-minute clock" if o.get("entrapped") else "") + (f" — {cond}" if cond else "")}
        p = next((x for x in t["mvc"].get("patients", []) if x["id"] == o.get("patient_id")), None)
        if not p:
            return {"type": "invalid", "problem": "Which patient — say the number, like patient one."}
        act = o.get("action")
        if act == "entrapped":
            if p.get("entrapped") and not p.get("extricated_at"):
                return {"type": "invalid", "problem": f"{p['label']} is already on the entrapment clock."}
            return {**base, "type": "tactical_patient", "patient_id": p["id"], "action": "entrapped", "summary": f"{p['label']} ENTRAPPED — start the 20-minute extrication clock"}
        if act == "extricated":
            if p.get("extricated_at"):
                return {"type": "invalid", "problem": f"{p['label']} is already marked extricated."}
            return {**base, "type": "tactical_patient", "patient_id": p["id"], "action": "extricated", "summary": f"{p['label']} EXTRICATED — stop the clock"}
        if act == "transported":
            if p.get("transported_at"):
                return {"type": "invalid", "problem": f"{p['label']} is already marked transported."}
            unit, dest = (o.get("unit") or "").strip(), (o.get("destination") or "").strip()
            return {**base, "type": "tactical_patient", "patient_id": p["id"], "action": "transported", "unit": unit, "destination": dest, "summary": f"{p['label']} TRANSPORTED" + (f" by {unit}" if unit else "") + (f" to {dest}" if dest else "")}
        if act == "triage":
            if o.get("triage") not in tri:
                return {"type": "invalid", "problem": f"What triage tag for {p['label']} — red, yellow, green or black?"}
            return {**base, "type": "tactical_patient", "patient_id": p["id"], "action": "triage", "triage": o["triage"], "summary": f"Re-triage {p['label']} to {tri[o['triage']]}"}
        return {"type": "invalid", "problem": f"What should I do with {p['label']} — entrapped, extricated, transported or re-triage?"}
    return {"type": "invalid", "problem": "I didn't understand that fireground order."}


REPORT_TYPES = {
    "daily": "Daily Staffing Summary", "overtime": "Overtime Summary", "deployment": "Deployment Summary", "fill-in": "Fill-In / Detail Summary",
    "chief-voice": "Chief Voice Command", "volunteer-hours": "Volunteer Hours Summary", "part-time-hours": "Part-Time Hours Report", "time-off": "Time Off Summary",
    "leave-accrual-audit": "Leave Accrual Audit", "shift-coverage-heatmap": "Shift Coverage Heatmap", "tactical": "Incident History (Tactical Worksheet)",
}
REPORT_ACTIONS = ("show", "print", "export_csv", "export_pdf")


def extract_json(text: str) -> dict:
    m = re.search(r"\{.*\}", text, re.S)
    if not m:
        raise ValueError("no json")
    return json.loads(m.group(0))


def valid_date(s) -> bool:
    try:
        datetime.strptime(str(s), "%Y-%m-%d")
        return True
    except Exception:
        return False


def validate_order(o: dict, ctx: dict) -> dict:
    """Never let the client act on an invented id. Returns an enriched order or {"type":"invalid", "problem": ...}."""
    if str(o.get("type", "")).startswith("tactical_"):
        return validate_tactical(o, ctx)
    if o.get("type") == "ics_share":
        return validate_share(o, ctx)
    if ctx.get("tactical_only"):
        return {"type": "invalid", "problem": "You're on the tactical worksheet — Chief only takes fireground orders here. Leave the board to give staffing orders."}
    by_station = {s["id"]: s for s in ctx["stations"]}
    by_person = {p["id"]: p for p in ctx["everyone"]}
    label = lambda s: f"Station {s['station_number']}" if s else "?"
    person = by_person.get(o.get("personnel_id"))
    if not person:
        return {"type": "invalid", "problem": "I couldn't match that name to anyone on the roster."}
    date = o.get("date") if valid_date(o.get("date")) else ctx["date"]
    pname = f"{person.get('rank', '')} {person['name']}".strip()
    home = by_station.get(person.get("station_id"))
    fill_in = next((f for f in ctx["fill_ins"] if f["id"] == o.get("fill_in_id")), None) or next((f for f in ctx["fill_ins"] if f["personnel_id"] == person["id"]), None)
    t = o.get("type")
    base = {"personnel_id": person["id"], "personnel_name": person["name"], "rank": person.get("rank", ""), "date": date, "notes": (o.get("notes") or "").strip()}

    if t in ("fill_in", "reroute", "return"):
        if t == "fill_in" and fill_in and date == ctx["date"]:
            t = "reroute"
        if t in ("reroute", "return") and not fill_in:
            if t == "return":
                return {"type": "invalid", "problem": f"{person['name']} isn't filling in anywhere on {date}, so there's nothing to return."}
            t = "fill_in"
        to_station = by_station.get(fill_in["from_station_id"]) if t == "return" else by_station.get(o.get("to_station_id"))
        if not to_station:
            return {"type": "invalid", "problem": f"Which station should {person['name']} go to?"}
        if t == "fill_in" and home and to_station["id"] == home["id"]:
            return {"type": "invalid", "problem": f"{person['name']} is already at {label(home)}."}
        if t == "reroute" and to_station["id"] == fill_in["to_station_id"]:
            return {"type": "invalid", "problem": f"{person['name']} is already at {label(to_station)}."}
        apparatus = o.get("apparatus_name") if o.get("apparatus_name") in (to_station.get("apparatus") or []) and t != "reroute" else None
        position = o.get("position") if apparatus and o.get("position") in SEATS else None
        reason = o.get("reason") if o.get("reason") in REASONS else "Minimum staffing"
        from_station = by_station.get(fill_in["to_station_id"]) if fill_in else home
        duration = "tour" if o.get("duration") == "tour" else "shift"
        seat_txt = (f" · {apparatus}" if apparatus else "") + (f" Seat {position}" if position else "")
        if t == "fill_in":
            summary = f"Fill in {pname} from {label(from_station)} to {label(to_station)}{seat_txt} — {reason}{' — whole tour' if duration == 'tour' else ''}"
        elif t == "reroute":
            summary = f"Re-route {pname} from {label(from_station)} to {label(to_station)} — {reason}"
        else:
            summary = f"Return {pname} from {label(from_station)} home to {label(to_station)}{seat_txt}"
        return {**base, "type": t, "fill_in": fill_in, "from_station_id": from_station["id"] if from_station else None, "from_label": label(from_station),
                "to_station_id": to_station["id"], "to_label": label(to_station), "home_station_id": home["id"] if home else None,
                "in_battalion": bool(home and home.get("battalion_id") == to_station.get("battalion_id")),
                "apparatus_name": apparatus, "position": position, "reason": reason, "duration": duration, "summary": summary}

    if t == "leave":
        lt = o.get("leave_type") if o.get("leave_type") in LEAVE_TYPES else None
        if not lt:
            return {"type": "invalid", "problem": f"What kind of leave for {person['name']} — sick, vacation or holiday?"}
        end = o.get("end_date") if valid_date(o.get("end_date")) and o.get("end_date") >= date else date
        return {**base, "type": "leave", "leave_type": lt, "end_date": end, "hours": 24,
                "summary": f"Mark {pname} on {lt} leave for {date}{' through ' + end if end != date else ''} ({label(home)})"}

    if t == "overtime":
        station = by_station.get(o.get("station_id")) or home
        if not station:
            return {"type": "invalid", "problem": f"Which station is the overtime for {person['name']}?"}
        hours = 12 if str(o.get("hours")) == "12" else 24
        status = "available" if o.get("status") == "available" else "assigned"
        return {**base, "type": "overtime", "station_id": station["id"], "station_label": label(station), "battalion_id": station.get("battalion_id"), "hours": hours, "status": status,
                "summary": (f"Assign {pname} to {hours}-hour overtime at {label(station)} on {date}" if status == "assigned" else f"Mark {pname} available for {hours}-hour overtime at {label(station)} on {date}")}

    return {"type": "invalid", "problem": "I didn't understand that order."}


def spoken_text(result: dict) -> str:
    if result.get("answer"):
        return speakable(result["answer"])
    if result.get("orders"):
        parts = [speakable(o["summary"]) for o in result["orders"]]
        lead = "" if len(parts) == 1 else f"{len(parts)} orders. "
        return lead + ". ".join(parts) + ". Say confirm to record, or cancel."
    return speakable(result.get("clarification") or result.get("error") or "")


# ---------- endpoints ----------

@router.post("/parse")
async def parse_command(
    date: str = Form(...),
    transcript: Optional[str] = Form(None),
    page: Optional[str] = Form(None),
    latitude: Optional[float] = Form(None),
    longitude: Optional[float] = Form(None),
    incident_id: Optional[str] = Form(None),
    form_id: Optional[str] = Form(None),
    audio: Optional[UploadFile] = File(None),
    current_user: dict = Depends(require_role(OFFICER_ROLES)),
):
    if not valid_date(date):
        raise HTTPException(status_code=400, detail="Invalid date")
    scope = add_tenant_to_query({}, current_user)
    ctx = await load_context(scope, date)
    tproj = {"_id": 0, "id": 1, "number": 1, "address": 1, "groups": 1, "units": 1, "benchmarks": 1, "strategy": 1, "par_runs": 1, "mayday": 1, "status": 1, "command_unit": 1, "priority_focus": 1, "tapped_out_at": 1, "started_at": 1, "incident_type": 1, "locked": 1, "mvc": 1, "hazmat": 1, "brush": 1, "weather": 1, "ic_name": 1, "command_post": 1, "tactical_channel": 1, "alarm_level": 1, "created_at": 1, "timeline": {"$slice": -10}}
    # On the tactical worksheet Chief is scoped to THAT incident (fireground mode); elsewhere, the latest active board.
    ctx["tactical_only"] = bool(incident_id)
    ctx["tactical"] = (await db.tactical_incidents.find_one({**scope, "id": incident_id}, tproj)) if incident_id else await db.tactical_incidents.find_one({**scope, "status": "active"}, tproj, sort=[("created_at", -1)])
    # "Share this form …" — only while a personal ICS form is open under My ICS Forms
    ctx["personal_form"] = (await db.personal_ics_forms.find_one({"id": form_id, "user_id": current_user.get("id")}, {"_id": 0, "id": 1, "code": 1, "title": 1})) if form_id else None
    ctx["incident_choices"] = await db.tactical_incidents.find(scope, {"_id": 0, "id": 1, "number": 1, "address": 1, "incident_type": 1, "status": 1}).sort("created_at", -1).to_list(25) if ctx["personal_form"] else []
    ctx["weather"], heat = await load_weather(current_user, latitude, longitude)

    text = (transcript or "").strip()
    if not text:
        if not audio:
            raise HTTPException(status_code=400, detail="Provide audio or transcript")
        data = await read_audio(audio)
        names = ", ".join(p["name"] for p in ctx["roster"][:200])
        hint = f"Fire department staffing order or question. Daily briefing, weather, forecast. Stations: {', '.join('Station ' + str(s['station_number']) for s in ctx['stations'][:60])}. Apparatus: Engine, Ladder, Medic, Battalion, Truck, Rescue. Seats A B C D. Sick, vacation, overtime. Names: {names}"
        text = await transcribe(data, audio.filename, hint[:1000])

    result = {"transcript": text, "intent": "unknown", "orders": [], "answer": None, "report": None, "clarification": None, "error": None}
    if not text:
        result["error"] = "I didn't catch that — try again."
    else:
        from emergentintegrations.llm.chat import LlmChat, UserMessage
        await set_dept_zone(get_tenant_id(current_user))
        chat = LlmChat(api_key=api_key(), session_id=f"chief-{uuid.uuid4()}", system_message=build_system_prompt(ctx)).with_model("openai", "gpt-5.4")
        try:
            parsed = extract_json(await chat.send_message(UserMessage(text=f'Officer said: "{text}"')))
        except Exception as e:
            print(f"Chief parse error: {e}")
            parsed = {"intent": "unknown", "clarification": "Couldn't understand that. Try: “Move Castillo from Station 15 to Ladder 10 seat B for minimum staffing.”"}
        intent = parsed.get("intent") or "unknown"
        if intent == "question":
            result.update(intent="question", answer=(parsed.get("answer") or "").strip() or "I don't have that information in today's snapshot.")
            if heat and WEATHER_Q.search(text):
                result["heat_safety"] = heat
                result["answer"] = f"{heat['spoken']} {result['answer']}"
        elif intent == "report":
            r = parsed.get("report") or {}
            rtype = r.get("type") if r.get("type") in REPORT_TYPES else None
            start = r.get("start_date") if valid_date(r.get("start_date")) else None
            end = r.get("end_date") if valid_date(r.get("end_date")) else None
            if start and end and end < start:
                start, end = end, start
            action = r.get("action") if r.get("action") in REPORT_ACTIONS else "show"
            title = REPORT_TYPES.get(rtype, "current report")
            if action == "show":
                when = f" for {long_date(start)}" if start and start == end else (f" for {long_date(start)} through {long_date(end)}" if start and end else "")
                result["answer"] = f"Opening the {title}{when}."
            else:
                result["answer"] = {"print": f"Printing the {title}.", "export_csv": f"Exporting the {title} to CSV.", "export_pdf": f"Exporting the {title} to PDF."}[action]
            result.update(intent="report", report={"type": rtype, "title": title, "start_date": start, "end_date": end, "action": action})
        elif intent == "orders":
            orders, problems, seen = [], [], set()
            for o in (parsed.get("orders") or [])[:10]:
                v = validate_order(o, ctx)
                key = json.dumps({k: val for k, val in v.items() if k != "summary"}, sort_keys=True, default=str)
                if key in seen:
                    continue  # "tap out, fire is out" => one tap-out, not two
                seen.add(key)
                (problems if v["type"] == "invalid" else orders).append(v)
            if orders and not problems:
                result.update(intent="orders", orders=orders)
            else:
                result.update(intent="unknown", clarification=" ".join(p["problem"] for p in problems) or parsed.get("clarification") or "I couldn't work out that order.")
        else:
            result["clarification"] = parsed.get("clarification") or "I couldn't work out that order."
    result["spoken"] = spoken_text(result)

    now = datetime.now(timezone.utc).isoformat()
    log = {
        "id": str(uuid.uuid4()), **scope, "created_at": now, "dept_time": await dept_now(get_tenant_id(current_user)),
        "user_id": current_user["id"], "user_name": current_user.get("name") or current_user.get("payroll_number"), "user_role": current_user.get("role"),
        "date": date, "page": page or "", "transcript": text, "intent": result["intent"], "answer": result["answer"], "clarification": result["clarification"], "report": result["report"],
        "orders": [{k: v for k, v in o.items() if k != "fill_in"} for o in result["orders"]],
        "outcome": "answered" if result["intent"] == "question" else ("report_opened" if result["intent"] == "report" else ("pending" if result["orders"] else "not_understood")),
        "results": [], "archived": False,
    }
    await db.chief_voice_log.insert_one(log)
    result["log_id"] = log["id"]
    return result


@router.post("/transcribe")
async def transcribe_only(audio: UploadFile = File(...), current_user: dict = Depends(require_role(OFFICER_ROLES))):
    """Short utterances for voice confirm ("confirm" / "cancel" / "edit") and wake-word follow-ups."""
    data = await read_audio(audio)
    text = await transcribe(data, audio.filename, "Confirm. Cancel. Edit. Yes. No. Go ahead. Never mind.")
    return {"transcript": text}


class SpeakRequest(BaseModel):
    text: str
    volume: Optional[str] = "loud"   # normal | loud | bay
    lead_in_ms: int = 400


class ReportSummaryRequest(BaseModel):
    report_type: str
    title: str
    start_date: Optional[str] = None
    end_date: Optional[str] = None
    data: dict


@router.post("/summarize-report")
async def summarize_report(req: ReportSummaryRequest, current_user: dict = Depends(require_role(OFFICER_ROLES))):
    """Spoken 2–4 sentence summary of a generated report (hands-free read-back)."""
    from emergentintegrations.llm.chat import LlmChat, UserMessage
    payload = json.dumps(req.data, default=str)
    if len(payload) > 14000:
        payload = payload[:14000] + " …(truncated)"
    when = f"{long_date(req.start_date)} through {long_date(req.end_date)}" if req.start_date and req.end_date and req.start_date != req.end_date else long_date(req.start_date or req.end_date or "")
    system = ("You are Chief, a fire-department staffing assistant. Summarize the report JSON for a battalion chief in 2 to 4 short spoken sentences: "
              "lead with the headline totals, then the top station or person, then anything notable (zero results, below-minimum, failures). "
              "Say numbers plainly, dates as 'October 10, 2026', no markdown, no field names. Never invent numbers that are not in the JSON.")
    try:
        chat = LlmChat(api_key=api_key(), session_id=f"chief-report-{uuid.uuid4()}", system_message=system).with_model("openai", "gpt-5.4")
        text = await chat.send_message(UserMessage(text=f"Report: {req.title}. Period: {when}.\nJSON:\n{payload}"))
        return {"summary": speakable(text.strip())}
    except Exception as e:
        print(f"Chief report summary error: {e}")
        return {"summary": f"The {req.title} for {when} is on screen."}


SPEAK_GAIN = {"normal": 1.0, "loud": 1.7, "bay": 2.6}


def _loud_wav(wav: bytes, gain: float, lead_in_ms: int) -> bytes:
    """Amplify a 16-bit PCM WAV with soft clipping and prepend silence (iOS clips the first ~300 ms after an audio-route change)."""
    import io
    import wave
    import numpy as np
    with wave.open(io.BytesIO(wav), "rb") as w:  # OpenAI streams WAV with a bogus frame count — read to EOF, don't trust nframes
        ch, sw, rate = w.getnchannels(), w.getsampwidth(), w.getframerate()
        frames = w.readframes(1 << 30)
    if sw != 2:
        return wav
    x = np.frombuffer(frames[: len(frames) - len(frames) % 2], dtype=np.int16).astype(np.float32) / 32768.0
    if gain != 1.0:
        x = np.tanh(x * gain) / np.tanh(gain) if gain > 1 else x * gain
    pad = np.zeros(int(rate * ch * lead_in_ms / 1000), dtype=np.float32)
    y = (np.clip(np.concatenate([pad, x]), -1, 1) * 32767).astype(np.int16)
    out = io.BytesIO()
    with wave.open(out, "wb") as w:
        w.setnchannels(ch); w.setsampwidth(sw); w.setframerate(rate)
        w.writeframes(y.tobytes())
    return out.getvalue()


@router.post("/speak")
async def speak(data: SpeakRequest, current_user: dict = Depends(get_current_user)):
    """Any rank: watchers of a live board hear Chief's Mayday call-outs too. Returns a WAV already boosted to the
    requested level with a silent lead-in, so the browser can play it through a plain <audio> element (most reliable on iOS)."""
    from emergentintegrations.llm.openai import OpenAITextToSpeech
    text = pronounce(data.text.strip()[:1200], await tenant_pronunciations(get_tenant_id(current_user)))
    if not text:
        raise HTTPException(status_code=400, detail="Nothing to say")
    try:
        audio = await OpenAITextToSpeech(api_key=api_key()).generate_speech(text=text, model="tts-1", voice="onyx", speed=1.05, response_format="wav")
        audio = _loud_wav(audio, SPEAK_GAIN.get(data.volume or "loud", 1.7), max(0, min(2000, data.lead_in_ms)))
    except HTTPException:
        raise
    except Exception as e:
        print(f"Chief speak error: {e}")
        raise HTTPException(status_code=502, detail="Speech unavailable")
    return Response(content=audio, media_type="audio/wav", headers={"Cache-Control": "no-store"})


# ---------- Chief log (locked transcript record) ----------

class OutcomeUpdate(BaseModel):
    outcome: str  # confirmed | cancelled | failed | partial | edited
    results: List[dict] = []
    confirmed_by_voice: bool = False


@router.post("/log/{log_id}/outcome")
async def set_outcome(log_id: str, data: OutcomeUpdate, current_user: dict = Depends(require_role(OFFICER_ROLES))):
    if data.outcome not in ("confirmed", "cancelled", "failed", "partial", "edited"):
        raise HTTPException(status_code=400, detail="Invalid outcome")
    q = add_tenant_to_query({"id": log_id, "user_id": current_user["id"]}, current_user)
    r = await db.chief_voice_log.update_one(q, {"$set": {"outcome": data.outcome, "results": data.results[:20], "confirmed_by_voice": data.confirmed_by_voice, "resolved_at": datetime.now(timezone.utc).isoformat()}})
    if not r.matched_count:
        raise HTTPException(status_code=404, detail="Log entry not found")
    return {"ok": True}


def clean(doc: dict) -> dict:
    doc.pop("_id", None)
    return doc


@router.get("/log")
async def list_log(start_date: Optional[str] = None, end_date: Optional[str] = None, archived: bool = False, current_user: dict = Depends(require_role(OFFICER_ROLES))):
    q = add_tenant_to_query({"archived": archived}, current_user)
    if start_date or end_date:
        q["date"] = {}
        if start_date:
            q["date"]["$gte"] = start_date
        if end_date:
            q["date"]["$lte"] = end_date
    rows = await db.chief_voice_log.find(q, {"_id": 0}).sort("created_at", -1).to_list(2000)
    return rows


@router.get("/audit")
async def list_audit(start_date: Optional[str] = None, end_date: Optional[str] = None, current_user: dict = Depends(require_role(OFFICER_ROLES))):
    q = add_tenant_to_query({}, current_user)
    if start_date or end_date:
        q["at"] = {}
        if start_date:
            q["at"]["$gte"] = start_date
        if end_date:
            q["at"]["$lte"] = end_date + "T23:59:59"
    return await db.chief_voice_audit.find(q, {"_id": 0}).sort("at", -1).to_list(2000)


async def audit(action: str, entry: dict, current_user: dict, reason: str = ""):
    await db.chief_voice_audit.insert_one({
        "id": str(uuid.uuid4()), **add_tenant_to_query({}, current_user), "action": action, "at": datetime.now(timezone.utc).isoformat(),
        "dept_time": await dept_now(get_tenant_id(current_user)),
        "by_id": current_user["id"], "by_name": current_user.get("name") or current_user.get("payroll_number"), "by_role": current_user.get("role"), "reason": reason,
        "log_id": entry["id"], "entry": {"date": entry.get("date"), "dept_time": entry.get("dept_time"), "user_name": entry.get("user_name"), "transcript": entry.get("transcript"),
                                          "intent": entry.get("intent"), "outcome": entry.get("outcome"), "orders": [o.get("summary") for o in entry.get("orders", [])], "answer": entry.get("answer")},
    })


class ArchiveRequest(BaseModel):
    reason: str = ""


async def get_entry(log_id: str, current_user: dict) -> dict:
    entry = await db.chief_voice_log.find_one(add_tenant_to_query({"id": log_id}, current_user), {"_id": 0})
    if not entry:
        raise HTTPException(status_code=404, detail="Log entry not found")
    return entry


@router.post("/log/{log_id}/archive")
async def archive_entry(log_id: str, data: ArchiveRequest, current_user: dict = Depends(require_role([UserRole.ADMIN]))):
    entry = await get_entry(log_id, current_user)
    now = datetime.now(timezone.utc).isoformat()
    await db.chief_voice_log.update_one({"id": log_id}, {"$set": {"archived": True, "archived_at": now, "archived_by": current_user.get("name"), "archive_reason": data.reason}})
    await audit("archive", entry, current_user, data.reason)
    return {"ok": True}


@router.post("/log/{log_id}/unarchive")
async def unarchive_entry(log_id: str, data: ArchiveRequest, current_user: dict = Depends(require_role([UserRole.ADMIN]))):
    entry = await get_entry(log_id, current_user)
    await db.chief_voice_log.update_one({"id": log_id}, {"$set": {"archived": False}, "$unset": {"archived_at": "", "archived_by": "", "archive_reason": ""}})
    await audit("restore", entry, current_user, data.reason)
    return {"ok": True}


@router.delete("/log/{log_id}")
async def delete_entry(log_id: str, reason: str = "", current_user: dict = Depends(require_role([UserRole.ADMIN]))):
    entry = await get_entry(log_id, current_user)
    await audit("delete", entry, current_user, reason)
    await db.chief_voice_log.delete_one({"id": log_id})
    return {"ok": True}

"""
"Chief" voice commands — transcribe a spoken staffing order, parse it into a proposed
fill-in / re-route / return. Parsing only: the client confirms and executes via /fill-ins.
"""
from fastapi import APIRouter, HTTPException, Depends, UploadFile, File, Form
from fastapi.responses import Response
from pydantic import BaseModel
from typing import Optional
import json
import os
import re
import tempfile
import uuid
from dotenv import load_dotenv

load_dotenv()

from database import db
from auth import require_role, get_shift_for_date
from models import UserRole
from tenant_utils import add_tenant_to_query

router = APIRouter(prefix="/voice-command", tags=["Voice Command"])

OFFICER_ROLES = [UserRole.ADMIN, UserRole.BATTALION_CHIEF, UserRole.CAPTAIN, UserRole.LIEUTENANT]
REASONS = ["Minimum staffing", "Cover vacancy", "Deployment backfill", "Training", "Apparatus out of service", "Other"]
SEATS = ["A", "B", "C", "D"]


async def transcribe(audio: bytes, filename: str, hint: str) -> str:
    from emergentintegrations.llm.openai import OpenAISpeechToText
    api_key = os.getenv("EMERGENT_LLM_KEY")
    if not api_key:
        raise HTTPException(status_code=503, detail="Voice service not configured")
    suffix = os.path.splitext(filename or "")[1] or ".webm"
    with tempfile.NamedTemporaryFile(delete=False, suffix=suffix) as tmp:
        tmp.write(audio)
        path = tmp.name
    try:
        with open(path, "rb") as f:
            r = await OpenAISpeechToText(api_key=api_key).transcribe(file=f, model="whisper-1", response_format="json", language="en", prompt=hint)
        return (r.text or "").strip()
    finally:
        if os.path.exists(path):
            os.remove(path)


def build_system_prompt(stations: list, roster: list, fill_ins: list, date: str, shift: str) -> str:
    def st_line(s):
        name = f" ({s['name']})" if s.get("name") and s["name"] != f"Station {s['station_number']}" else ""
        apparatus = ", ".join(s.get("apparatus") or []) or "none"
        return f"- id={s['id']} | Station {s['station_number']}{name} | battalion={s.get('battalion_id')} | apparatus: {apparatus}"
    st_lines = "\n".join(st_line(s) for s in stations)
    ro_lines = "\n".join(f'- id={p["id"]} | {p.get("rank", "")} {p["name"]} | home station_id={p["station_id"]}' for p in roster)
    fi_lines = "\n".join(f'- fill_in_id={f["id"]} | {f.get("personnel_name")} (personnel_id={f["personnel_id"]}) | home={f["from_station_id"]} | currently at={f["to_station_id"]}' for f in fill_ins) or "- none"
    return f"""You are "Chief", a staffing assistant for a fire department. Convert ONE spoken order into a JSON object. Output JSON only — no prose.

Date: {date} ({shift} shift). People named below are on duty today.

STATIONS (with apparatus):
{st_lines}

PERSONNEL ON DUTY:
{ro_lines}

ACTIVE FILL-INS TODAY (people already detailed away from home):
{fi_lines}

Schema:
{{
  "action": "fill_in" | "reroute" | "return" | "unknown",
  "personnel_id": string|null,
  "fill_in_id": string|null,          // required for reroute/return — the person's active fill-in
  "to_station_id": string|null,       // fill_in/reroute destination; for return use the home station
  "apparatus_name": string|null,      // exact apparatus name at the destination station, if spoken (e.g. "Engine 10", "Ladder 10", "Medic 10")
  "position": "A"|"B"|"C"|"D"|null,   // riding seat if spoken ("seat B", "B seat", "officer seat" = A, "driver" = B unless stated)
  "reason": one of {json.dumps(REASONS)} | null,
  "notes": string|null,               // ONLY extra detail not already captured (e.g. "until Engine 15 is back"); never repeat the person, stations, apparatus, seat or reason; null if nothing extra
  "duration": "shift" | "tour",       // "whole tour"/"both days"/"48" => tour; default shift
  "confidence": 0..1,
  "clarification": string|null        // if anything is ambiguous or no match, explain in one short sentence
}}

Rules:
- Match people by last name, first name, or rank+name; tolerate transcription errors (e.g. "Castillo" vs "Castio"). If several match, set action "unknown" and ask in clarification.
- "Station 10", "Sta 10", "10s", "ten" => the station with station_number 10. "Engine 10" names an apparatus at Station 10.
- A person with an active fill-in: "send/move ... to another station" => reroute; "return/send home/back to <home station>" => return.
- A person with no active fill-in: "fill in / detail / move / send / cover at <station>" => fill_in.
- Map reasons: "short"/"minimum"/"min staffing" => "Minimum staffing"; "vacancy"/"sick"/"vacation"/"out" => "Cover vacancy"; "deployment"/"strike team" => "Deployment backfill"; "training"/"class" => "Training"; "out of service"/"OOS" => "Apparatus out of service"; otherwise "Other" if a reason was given, else null.
- Never invent ids. Use only ids listed above."""


def extract_json(text: str) -> dict:
    m = re.search(r"\{.*\}", text, re.S)
    if not m:
        raise ValueError("no json")
    return json.loads(m.group(0))


class SpeakRequest(BaseModel):
    text: str


@router.post("/speak")
async def speak(data: SpeakRequest, current_user: dict = Depends(require_role(OFFICER_ROLES))):
    """Chief talks back: read a short summary aloud (tts-1, onyx). Only used when the user enabled it."""
    from emergentintegrations.llm.openai import OpenAITextToSpeech
    api_key = os.getenv("EMERGENT_LLM_KEY")
    if not api_key:
        raise HTTPException(status_code=503, detail="Voice service not configured")
    text = data.text.strip()[:600]
    if not text:
        raise HTTPException(status_code=400, detail="Nothing to say")
    try:
        audio = await OpenAITextToSpeech(api_key=api_key).generate_speech(text=text, model="tts-1", voice="onyx", speed=1.05)
    except Exception as e:
        print(f"Chief speak error: {e}")
        raise HTTPException(status_code=502, detail="Speech unavailable")
    return Response(content=audio, media_type="audio/mpeg", headers={"Cache-Control": "no-store"})


@router.post("/parse")
async def parse_command(
    date: str = Form(...),
    transcript: Optional[str] = Form(None),
    audio: Optional[UploadFile] = File(None),
    current_user: dict = Depends(require_role(OFFICER_ROLES)),
):
    scope = add_tenant_to_query({}, current_user)
    shift = get_shift_for_date(date)
    stations = await db.stations.find(scope, {"_id": 0, "id": 1, "station_number": 1, "name": 1, "battalion_id": 1, "apparatus": 1}).to_list(1000)
    stations.sort(key=lambda s: str(s.get("station_number", "")).zfill(4))
    roster = await db.personnel.find({**scope, "shift": shift, "is_active": {"$ne": False}}, {"_id": 0, "id": 1, "name": 1, "rank": 1, "station_id": 1}).to_list(5000)
    fill_ins = await db.fill_ins.find({**scope, "start_date": {"$lte": date}, "end_date": {"$gte": date}}, {"_id": 0, "id": 1, "personnel_id": 1, "personnel_name": 1, "from_station_id": 1, "to_station_id": 1}).to_list(2000)

    text = (transcript or "").strip()
    if not text:
        if not audio:
            raise HTTPException(status_code=400, detail="Provide audio or transcript")
        data = await audio.read()
        if len(data) > 25 * 1024 * 1024:
            raise HTTPException(status_code=400, detail="Audio too large")
        if len(data) < 500:
            raise HTTPException(status_code=400, detail="No speech captured — hold the button and speak")
        names = ", ".join(p["name"] for p in roster[:200])
        hint = f"Fire department staffing order. Stations: {', '.join('Station ' + str(s['station_number']) for s in stations[:60])}. Apparatus: Engine, Ladder, Medic, Battalion, Truck, Rescue. Seats A B C D. Names: {names}"
        text = await transcribe(data, audio.filename, hint[:1000])
    if not text:
        return {"transcript": "", "proposal": None, "error": "I didn't catch that — try again."}

    from emergentintegrations.llm.chat import LlmChat, UserMessage
    api_key = os.getenv("EMERGENT_LLM_KEY")
    if not api_key:
        raise HTTPException(status_code=503, detail="Voice service not configured")
    chat = LlmChat(api_key=api_key, session_id=f"chief-{uuid.uuid4()}", system_message=build_system_prompt(stations, roster, fill_ins, date, shift)).with_model("openai", "gpt-5.4")
    try:
        raw = await chat.send_message(UserMessage(text=f'Spoken order: "{text}"'))
        parsed = extract_json(raw)
    except Exception as e:
        print(f"Chief parse error: {e}")
        return {"transcript": text, "proposal": None, "error": "Couldn't understand that order. Try: “Move Castillo from Station 15 to Ladder 10 seat B for minimum staffing.”"}

    # Server-side validation / enrichment so the client never acts on an invented id
    by_station = {s["id"]: s for s in stations}
    by_person = {p["id"]: p for p in roster}
    person = by_person.get(parsed.get("personnel_id"))
    action = parsed.get("action") or "unknown"
    fill_in = next((f for f in fill_ins if f["id"] == parsed.get("fill_in_id")), None) or (next((f for f in fill_ins if person and f["personnel_id"] == person["id"]), None) if person else None)
    if action != "unknown" and not person:
        action, parsed["clarification"] = "unknown", parsed.get("clarification") or "I couldn't match that name to anyone on duty today."
    if action == "fill_in" and fill_in:
        action = "reroute"
    if action in ("reroute", "return") and not fill_in:
        action = "fill_in" if action == "reroute" else "unknown"
        if action == "unknown":
            parsed["clarification"] = f"{person['name']} isn't filling in anywhere today, so there's nothing to return."
    to_station = by_station.get(parsed.get("to_station_id"))
    if action == "return":
        to_station = by_station.get(fill_in["from_station_id"])
    if action in ("fill_in", "reroute") and not to_station:
        action, parsed["clarification"] = "unknown", parsed.get("clarification") or "Which station should they go to?"
    if action == "fill_in" and to_station and person and to_station["id"] == person["station_id"]:
        action, parsed["clarification"] = "unknown", f"{person['name']} is already at Station {to_station['station_number']}."
    apparatus = parsed.get("apparatus_name") if to_station and parsed.get("apparatus_name") in (to_station.get("apparatus") or []) else None
    position = parsed.get("position") if apparatus and parsed.get("position") in SEATS else None
    reason = parsed.get("reason") if parsed.get("reason") in REASONS else ("Minimum staffing" if action in ("fill_in", "reroute") else None)
    from_station = by_station.get(fill_in["to_station_id"] if fill_in else (person or {}).get("station_id"))
    home_station = by_station.get((person or {}).get("station_id"))

    label = lambda s: f"Station {s['station_number']}" if s else "?"
    summary = None
    if action == "fill_in":
        summary = f"Fill in {person.get('rank', '')} {person['name']} from {label(from_station)} to {label(to_station)}{' · ' + apparatus if apparatus else ''}{' Seat ' + position if position else ''} — {reason}{' — whole tour' if parsed.get('duration') == 'tour' else ''}"
    elif action == "reroute":
        summary = f"Re-route {person.get('rank', '')} {person['name']} from {label(from_station)} to {label(to_station)} — {reason}"
    elif action == "return":
        summary = f"Return {person.get('rank', '')} {person['name']} from {label(from_station)} home to {label(to_station)}{' · ' + apparatus if apparatus else ''}{' Seat ' + position if position else ''}"

    return {
        "transcript": text,
        "proposal": None if action == "unknown" else {
            "action": action,
            "personnel_id": person["id"], "personnel_name": person["name"], "rank": person.get("rank", ""),
            "fill_in": fill_in,
            "from_station_id": from_station["id"] if from_station else None, "from_label": label(from_station),
            "home_station_id": home_station["id"] if home_station else None,
            "to_station_id": to_station["id"], "to_label": label(to_station),
            "in_battalion": bool(home_station and to_station and home_station.get("battalion_id") == to_station.get("battalion_id")),
            "apparatus_name": apparatus, "position": position,
            "reason": reason, "notes": (parsed.get("notes") or "").strip(),
            "duration": "tour" if parsed.get("duration") == "tour" else "shift",
            "confidence": parsed.get("confidence"),
            "summary": summary.strip(),
            "spoken": re.sub(r"\s*[·—]\s*", ", ", summary).strip() + ". Confirm to record it.",
        },
        "clarification": parsed.get("clarification") if action == "unknown" else None,
    }

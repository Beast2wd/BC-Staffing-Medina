"""Narrator voiceover (OpenAI TTS via Emergent key) + instrumental music bed (Lyria 2 via Fal)."""
import asyncio
import os
import sys

from dotenv import load_dotenv

load_dotenv("/app/backend/.env")
sys.path.insert(0, "/app/marketing")
from fal_media import run, download  # noqa: E402

OUT = "/app/marketing/raw"
os.makedirs(OUT, exist_ok=True)

SCRIPTS = {
    "staffing_real": "Every shift, fully staffed — without the phone tree. BC Staffing 360 shows your Battalion Chief who's on, who's off, and where you're below minimum, in one live worksheet. Leave, trades and overtime, approved in a tap.",
    "staffing_ai": "Shift change shouldn't start with a scramble. BC Staffing 360 projects your staffing days ahead, flags the gaps, and fills them before the tones drop. Built by firefighters, for fire and EMS.",
    "command_real": "From the first engine on scene to the last PAR, run the incident from one board. Assign crews, track air and rehab, and talk to Chief by voice — hands on the fire, not the paperwork.",
    "command_ai": "When the scene gets loud, your command board stays clear. Crew accountability, benchmarks and Mayday alerts, live on every officer's tablet. BC Staffing 360. Command with confidence.",
    "problems_ai": "Empty seats. Paper rosters. Trades lost in text threads. Departments lose hours every day to staffing chaos. BC Staffing 360 replaces it with one platform: staffing, time off, trades and incident command.",
    "problems_real": "One platform for the whole department: daily staffing, benefit time, shift trades, reminders and a live command board — every department's data kept separate and secure. BC Staffing 360. Fire and EMS staffing solutions.",
}


async def voiceovers():
    from emergentintegrations.llm.openai import OpenAITextToSpeech
    tts = OpenAITextToSpeech(api_key=os.environ["EMERGENT_LLM_KEY"])
    for name, text in SCRIPTS.items():
        path = f"{OUT}/vo_{name}.mp3"
        if os.path.exists(path):
            continue
        audio = await tts.generate_speech(text=text, model="tts-1-hd", voice="onyx", speed=1.08, response_format="mp3")
        open(path, "wb").write(audio)
        print("vo", path, len(audio), flush=True)


def music():
    path = f"{OUT}/music.wav"
    if os.path.exists(path):
        return
    res = run("fal-ai/lyria2", {"prompt": "Cinematic corporate trailer underscore, instrumental only, driving low pulse, warm synth pads, subtle percussion build, confident and modern, no vocals", "negative_prompt": "vocals, singing, lyrics, low quality"})
    download(res["audio"]["url"], path)
    print("music", path, flush=True)


if __name__ == "__main__":
    asyncio.run(voiceovers())
    music()

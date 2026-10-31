"""Generate the three AI concept clips (Kling v3 pro, 15s multi-shot, no native audio) in 16:9 and 9:16."""
import json
import os
import sys

from fal_media import run, download

OUT = "/app/marketing/raw"
os.makedirs(OUT, exist_ok=True)
ENDPOINT = "fal-ai/kling-video/v3/pro/text-to-video"
NEG = "text, letters, words, captions, watermark, logo, readable screen text, blur, distort, low quality, extra fingers, deformed faces"

STYLE = "Cinematic documentary style, photoreal, anamorphic lens, natural light, shallow depth of field, steady slow camera movement, no on-screen text."

CONCEPTS = {
    "staffing_ai": [
        {"prompt": f"{STYLE} Pre-dawn fire station apparatus bay, a red fire engine parked with bay lights dim. A tired battalion chief sits at the kitchen table with a paper roster and a ringing desk phone, rubbing his forehead, blue uniform, badge glinting.", "duration": "5"},
        {"prompt": f"{STYLE} Close-up of the chief's hands holding a glowing tablet showing an abstract color-coded grid of red, green and blue blocks that snap into place one by one, soft reflections on his face, relief spreading into a small smile.", "duration": "5"},
        {"prompt": f"{STYLE} Golden sunrise, the apparatus bay doors rise, a full crew of firefighters in navy uniforms walk confidently toward the engine, the chief watching proudly from the doorway, lens flare.", "duration": "5"},
    ],
    "command_ai": [
        {"prompt": f"{STYLE} Night structure fire, thick smoke lit orange from inside a two-story house, a red command SUV parks with emergency lights sweeping across wet pavement, firefighters pulling hose.", "duration": "5"},
        {"prompt": f"{STYLE} An incident commander in a white helmet and reflective vest stands at the open tailgate of the command vehicle, a rugged tablet glows with an abstract tactical board of colored crew markers and a bright countdown ring, he taps once and a marker slides into position.", "duration": "5"},
        {"prompt": f"{STYLE} Two firefighters with air packs and thermal camera advance toward the front door, the commander's face lit by the tablet, he speaks calmly into a radio, a steady exhale, confidence, embers drifting.", "duration": "5"},
    ],
    "problems_ai": [
        {"prompt": f"{STYLE} Fire station day room, a wall whiteboard crowded with colored magnets and sticky notes for a shift roster, a lieutenant frantically shuffling paper binders, three cell phones buzzing on the table, an empty officer seat visible in the engine through the window.", "duration": "5"},
        {"prompt": f"{STYLE} Top-down macro shot, the sticky notes and magnets lift off the whiteboard and dissolve into glowing particles that reassemble into a clean, orderly abstract grid of red, green and blue blocks on a dark tablet screen, satisfying motion.", "duration": "5"},
        {"prompt": f"{STYLE} Wide aerial drone shot at sunrise of a modern fire station, two engines and an ambulance roll out of the bays in formation onto the road, flag waving, warm light, sense of order and readiness.", "duration": "5"},
    ],
}


def main(only=None, ratios=("16:9", "9:16")):
    for name, shots in CONCEPTS.items():
        if only and name not in only:
            continue
        for ratio in ratios:
            tag = "h" if ratio == "16:9" else "v"
            path = f"{OUT}/{name}_{tag}.mp4"
            if os.path.exists(path):
                print("skip", path)
                continue
            print("generating", name, ratio, flush=True)
            res = run(ENDPOINT, {"multi_prompt": shots, "aspect_ratio": ratio, "generate_audio": False, "negative_prompt": NEG, "cfg_scale": 0.5})
            url = res["video"]["url"]
            download(url, path)
            print("saved", path, json.dumps({k: v for k, v in res["video"].items() if k != "url"}), flush=True)


if __name__ == "__main__":
    only = [a for a in sys.argv[1:] if not a.startswith("--")]
    ratios = ("16:9",) if "--h" in sys.argv else ("9:16",) if "--v" in sys.argv else ("16:9", "9:16")
    main(only or None, ratios)

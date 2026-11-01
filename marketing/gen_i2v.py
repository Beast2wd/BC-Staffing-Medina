"""Animate the approved keyframes with Kling v3 pro image-to-video (details stay faithful to the still)."""
import os
import shutil
import sys

from fal_media import run, download

KF, RAW = "/app/marketing/keyframes", "/app/marketing/raw"
PUB = "/app/frontend/public/marketing/refs"
URL = open("/app/frontend/.env").read().split("REACT_APP_BACKEND_URL=")[1].splitlines()[0].strip()
ENDPOINT = "fal-ai/kling-video/v3/pro/image-to-video"
NEG = "text changing, garbled letters, new text appearing, blur, distort, low quality, extra fingers, deformed face, morphing badge"

SHOTS = {
    "staffing_chief": ("10", "Very slow, subtle push-in that keeps the whole tablet in frame. The battalion chief in the white uniform shirt looks down at the tablet he is holding toward the camera, taps the screen once, the red, green and blue shift blocks on the BC STAFFING calendar glow brighter one by one, he exhales and gives a small satisfied nod and faint smile. Warm practical light flickers softly, the fire engine stays out of focus behind him. Badge, crossed bugles, gold A. CASTILLO name plate and sleeve patch stay exactly as in the image. No camera shake."),
    "command_suv": ("5", "The red BATTALION CHIEF command SUV rolls slowly forward and comes to a stop, emergency lights sweeping red and white across wet pavement, rain mist drifting, smoke and orange glow pulsing from the house, firefighters in the background pull hose. Lettering on the door stays crisp and unchanged. Cinematic, subtle handheld."),
    "problems_board": ("5", "Slow dolly in toward the crowded whiteboard. The lieutenant sighs and rubs his neck, both phones on the table light up and buzz, one sticky note peels off and drifts to the floor. Marker writing stays exactly as it is, no new text. Morning light, natural, cinematic."),
    "problems_tablet": ("5", "The tablet screen is on and stays exactly as shown, bright and sharp. Slow smooth dolly in and slight orbit around the tablet on the table, warm morning light drifting across the wood, steam rising from the coffee mug. In the soft background a hand wipes sticky notes off the whiteboard. No text changes, no new text."),
    "command_tablet": ("5", "The incident commander taps the tablet once, a unit chip on the COMMAND BOARD slides into the FIRE ATTACK column and the PAR timer ticks, he glances up toward the fire then back at the board and speaks calmly into his radio. Emergency lights sweep behind him, embers drift. Screen text stays crisp and unchanged. Slow push-in, shallow depth of field."),
}


def main(only=None):
    os.makedirs(PUB, exist_ok=True)
    for shot, (dur, prompt) in SHOTS.items():
        if only and shot not in only:
            continue
        for tag in ("h", "v"):
            out = f"{RAW}/i2v_{shot}_{tag}.mp4"
            if os.path.exists(out):
                print("skip", out)
                continue
            src = f"{KF}/{shot}_{tag}_final.jpg" if os.path.exists(f"{KF}/{shot}_{tag}_final.jpg") else f"{KF}/{shot}_{tag}.jpg"
            shutil.copy(src, f"{PUB}/{shot}_{tag}.jpg")
            img_url = f"{URL}/marketing/refs/{shot}_{tag}.jpg"
            print("animating", shot, tag, img_url, flush=True)
            res = run(ENDPOINT, {"start_image_url": img_url, "prompt": prompt, "duration": dur, "generate_audio": False, "negative_prompt": NEG, "cfg_scale": 0.5})
            download(res["video"]["url"], out)
            print("saved", out, flush=True)


if __name__ == "__main__":
    main(sys.argv[1:] or None)

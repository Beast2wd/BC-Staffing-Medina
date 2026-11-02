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
    "s3_table": ("5", "Realistic documentary footage, natural pre-dawn light, very subtle handheld. The battalion chief lifts the coffee mug, takes a slow sip, sets it down and looks out toward the engine bay, calm and steady. Minimal motion, face and uniform unchanged. No screens, no text."),
    "s3_bay": ("5", "Realistic documentary footage, natural morning light, subtle handheld. The chief and the firefighter finish the handshake, exchange a few words and a nod, the firefighter turns back to his gear while the chief continues walking along the engine. Natural, unhurried motion. No screens, no text."),
    "s3_sunrise": ("5", "Realistic documentary footage at sunrise, slow steady camera. The firefighters climb aboard the fire engine and pull the doors shut, the chief watches with quiet pride and takes a sip of coffee, warm lens flare drifting. Natural motion. No screens, no text."),
    "s5_sunrise": ("5", "Realistic documentary footage at sunrise, slow steady camera. Behind the chief the firefighters climb aboard the fire engine and pull the doors shut; the chief in the white shirt glances back at them, then turns to the camera with quiet pride and takes a sip of coffee, warm lens flare drifting. Natural motion. No screens, no text, the engine stays plain red, the white shirt stays white."),
    "s4_sunrise": ("5", "Realistic documentary footage at sunrise, slow steady camera. The firefighters climb aboard the fire engine and pull the doors shut, the chief watches with quiet pride and takes a sip of coffee, warm lens flare drifting. Natural motion. No screens, no text, the engine stays plain red."),
    "s3_wipe": ("5", "Realistic documentary footage, bright morning light, subtle handheld. The lieutenant wipes the last marks off the whiteboard with steady strokes, peels off a final sticky note and drops it in the trash, then steps back with a relieved exhale. The remaining marker headers stay as they are. No screens lighting up, no new text."),
    "s2_staffing": ("10", "Realistic documentary footage, natural light, very subtle handheld camera. The battalion chief holds the tablet steady toward the camera, glances down at the screen, then looks back up at the camera with a small confident nod and the hint of a smile. Minimal movement, hands stay still on the tablet, screen stays plain dark. Badge, name plate and patch unchanged. No new text."),
    "s2_command_ic": ("5", "Realistic documentary news footage at a night house fire, natural scene light, slight handheld. The incident commander lowers the radio from his mouth, points firmly toward the fire, then raises the radio again and speaks. Emergency lights sweep across him, smoke drifts, firefighters move hose in the background. Face, helmet, vest and patch unchanged. No readable text."),
    "s2_command_entry": ("5", "Realistic documentary news footage, natural scene light, slight handheld. The two firefighters advance steadily up the steps and through the doorway into the smoke, hose line dragging behind them, embers drifting, the fire glow pulsing inside, the commander's shoulder in the foreground shifts slightly. No text, no screens."),
    "s2_station": ("5", "Realistic aerial drone footage at sunrise, slow smooth forward push and gentle descent toward the fire station. The two fire engines and the ambulance roll slowly out of the bays onto the road, the flag waves, long shadows. The STATION 1 lettering on the building stays exactly as it is. No new text."),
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
            cands = [f"{KF}/{shot}_{tag}_fixed.jpg", f"{KF}/{shot}_{tag}.jpg"] if shot.startswith(("s2_", "s3_", "s4_", "s5_")) else [f"{KF}/{shot}_{tag}_final.jpg", f"{KF}/{shot}_{tag}.jpg"]
            src = next(c for c in cands if os.path.exists(c))
            shutil.copy(src, f"{PUB}/{shot}_{tag}.jpg")
            img_url = f"{URL}/marketing/refs/{shot}_{tag}.jpg"
            print("animating", shot, tag, img_url, flush=True)
            res = run(ENDPOINT, {"start_image_url": img_url, "prompt": prompt, "duration": dur, "generate_audio": False, "negative_prompt": NEG, "cfg_scale": 0.5})
            download(res["video"]["url"], out)
            print("saved", out, flush=True)


if __name__ == "__main__":
    main(sys.argv[1:] or None)

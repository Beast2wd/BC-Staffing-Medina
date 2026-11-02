"""Assemble the six 15-second spots (16:9 + 9:16) from AI clips / screen recordings + VO + music, with brand overlays."""
import os
import subprocess
import sys

from PIL import Image, ImageDraw, ImageFont

M = "/app/marketing"
RAW, ASSETS, WORK = f"{M}/raw", f"{M}/assets", f"{M}/work"
OUT = "/app/frontend/public/marketing"
for d in (WORK, OUT):
    os.makedirs(d, exist_ok=True)
DUR, END_AT, FPS = 15, 12.4, 30
RED, NAVY, WHITE = (225, 29, 46), (11, 16, 32), (255, 255, 255)
HEAD = f"{ASSETS}/BarlowCondensed-Bold.ttf"
SEMI = f"{ASSETS}/BarlowCondensed-SemiBold.ttf"
BODY = f"{ASSETS}/Inter.ttf"
TITLE, TAGLINE = "BC STAFFING 360", "Fire & EMS Staffing Solutions"

# screen segments: (recording, start, length)
REAL = {
    "staffing_real": [("worksheet", 3.0, 5.0), ("apparatus", 3.0, 3.6), ("leave_mgmt", 3.0, 3.2), ("leave_calendar", 3.0, 3.2)],
    "command_real": [("tactical", 8.5, 15.0)],
    "problems_real": [("worksheet", 3.5, 2.6), ("tour_projections", 3.0, 2.4), ("leave_mgmt", 3.0, 2.5), ("leave_calendar", 3.5, 2.3), ("day_of_staffing", 3.0, 2.4), ("tactical", 22.0, 2.8)],
}
CAPTIONS = {
    "staffing_real": ["Live daily worksheet. Every station, every shift.", "Below-minimum alerts before the tones drop", "Leave, trades & overtime approved in a tap"],
    "staffing_ai": ["Shift change shouldn't start with a scramble", "Project staffing days ahead. See the gaps.", "Built by firefighters, for Fire & EMS"],
    "command_real": ["One board. Every crew. Live.", "Assign units, stamp benchmarks, track PAR", "Talk to Chief by voice. Hands free."],
    "command_ai": ["When the scene gets loud, your board stays clear", "Accountability  ·  Benchmarks  ·  Mayday", "Command with confidence"],
    "problems_ai": ["Empty seats. Paper rosters. Lost trades.", "Hours lost every day to staffing chaos", "One platform. Staffing to incident command."],
    "problems_real": ["Daily staffing & benefit time", "Shift trades, reminders & projections", "Live incident command board"],
}
CAP_TIMES = [(0.9, 4.9), (5.1, 8.9), (9.1, 12.3)]
CAPTION_TOP = {"staffing_ai", "command_ai"}  # vertical cuts where the subject fills the lower frame
CAPTION_TOP_H = {"staffing_ai"}  # landscape cuts where the tablet sits bottom-left


def sh(cmd):
    print(" ".join(cmd)[:300], flush=True)
    subprocess.run(cmd, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE if "-loglevel" in cmd else None)


def caption_png(text, W, vertical, path):
    size = 74 if vertical else 60
    font = ImageFont.truetype(SEMI, size)
    maxw = W - 160
    words, lines, cur = text.split(), [], ""
    for w in words:
        t = (cur + " " + w).strip()
        if font.getlength(t) > maxw and cur:
            lines.append(cur)
            cur = w
        else:
            cur = t
    lines.append(cur)
    lh = int(size * 1.15)
    pad, bar = 26, 10
    tw = max(font.getlength(l) for l in lines)
    bw, bh = int(tw + pad * 2 + bar + 18), lh * len(lines) + pad * 2
    img = Image.new("RGBA", (bw, bh), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    d.rounded_rectangle((0, 0, bw, bh), 10, fill=(8, 10, 20, 170))
    d.rectangle((0, 0, bar, bh), fill=RED + (255,))
    for i, l in enumerate(lines):
        d.text((bar + 18 + pad, pad + i * lh - 4), l, font=font, fill=WHITE + (255,))
    img.save(path)
    return bw, bh


def endcard_png(W, H, path):
    img = Image.new("RGBA", (W, H), NAVY + (235,))
    d = ImageDraw.Draw(img)
    logo = Image.open(f"{ASSETS}/logo.png").convert("RGBA")
    ls = 300 if H > W else 250
    logo = logo.resize((ls, ls))
    tf = ImageFont.truetype(HEAD, 150 if H > W else 120)
    sf = ImageFont.truetype(BODY, 46 if H > W else 38)
    tw, sw = tf.getlength(TITLE), sf.getlength(TAGLINE)
    if H > W:
        y = H // 2 - 330
        img.alpha_composite(logo, ((W - ls) // 2, y))
        d.text(((W - tw) / 2, y + ls + 40), TITLE, font=tf, fill=WHITE + (255,))
        d.rectangle(((W - 160) / 2, y + ls + 215, (W + 160) / 2, y + ls + 223), fill=RED + (255,))
        d.text(((W - sw) / 2, y + ls + 250), TAGLINE, font=sf, fill=(200, 205, 220, 255))
    else:
        x = (W - (ls + 60 + tw)) / 2
        img.alpha_composite(logo, (int(x), (H - ls) // 2))
        tx = x + ls + 60
        d.text((tx, H / 2 - 110), TITLE, font=tf, fill=WHITE + (255,))
        d.rectangle((tx, H / 2 + 38, tx + 140, H / 2 + 46), fill=RED + (255,))
        d.text((tx, H / 2 + 66), TAGLINE, font=sf, fill=(200, 205, 220, 255))
    img.save(path)


def watermark_png(path):
    logo = Image.open(f"{ASSETS}/logo.png").convert("RGBA").resize((120, 120))
    a = logo.split()[3].point(lambda v: int(v * 0.85))
    logo.putalpha(a)
    logo.save(path)


def body_real(name, vertical):
    """Concatenate screen segments with a slow push-in; vertical gets a blurred fill + framed recording."""
    W, H = (1080, 1920) if vertical else (1920, 1080)
    parts = []
    for i, (rec, st, ln) in enumerate(REAL[name]):
        p = f"{WORK}/{name}_{'v' if vertical else 'h'}_seg{i}.mp4"
        if vertical:  # tablet-portrait recording (810x1440 viewport letterboxed in a 1080x1920 frame)
            src = f"{RAW}/screen_{rec}_v.webm"
            vf = f"[0:v]fps={FPS},crop=810:1440:0:0,scale=1188:2112,crop=1080:1920:(iw-ow)*t/{ln}:0,format=yuv420p"
        else:
            src = f"{RAW}/screen_{rec}.webm"
            vf = f"[0:v]fps={FPS},scale=iw*1.10:ih*1.10,crop=1920:1080:(iw-ow)*t/{ln}:0,format=yuv420p"
        sh(["ffmpeg", "-y", "-loglevel", "error", "-ss", str(st), "-t", str(ln), "-i", src, "-filter_complex", vf, "-an", "-r", str(FPS), "-c:v", "libx264", "-preset", "veryfast", "-crf", "18", p])
        parts.append(p)
    lst = f"{WORK}/{name}_{'v' if vertical else 'h'}.txt"
    open(lst, "w").write("".join(f"file '{p}'\n" for p in parts))
    body = f"{WORK}/{name}_{'v' if vertical else 'h'}_body.mp4"
    sh(["ffmpeg", "-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", lst, "-t", str(DUR), "-c:v", "libx264", "-preset", "veryfast", "-crf", "18", "-r", str(FPS), "-pix_fmt", "yuv420p", body])
    return body, W, H


AI_SEGMENTS = {  # (file pattern, start, length) — keyframe-animated shots first, then the sunrise/advance shot from the original clip
    "staffing_ai": [("i2v_s3_table_{tag}.mp4", 0, 5.0), ("i2v_s3_bay_{tag}.mp4", 0, 5.0), ("i2v_s5_sunrise_{tag}.mp4", 0, 5.0)],
    "command_ai": [("i2v_command_suv_{tag}.mp4", 0, 5.0), ("i2v_s2_command_ic_{tag}.mp4", 0, 5.0), ("i2v_s2_command_entry_{tag}.mp4", 0, 5.0)],
    "problems_ai": [("i2v_problems_board_{tag}.mp4", 0, 5.0), ("i2v_s3_wipe_{tag}.mp4", 0, 5.0), ("i2v_s2_station_{tag}.mp4", 0, 5.0)],
}


def body_ai(name, vertical):
    W, H = (1080, 1920) if vertical else (1920, 1080)
    tag = "v" if vertical else "h"
    body = f"{WORK}/{name}_{tag}_body.mp4"
    segs = AI_SEGMENTS.get(name, [(f"{name}_{{tag}}.mp4", 0, DUR)])
    # film-style grade on generated footage: slight desaturation, soft vignette, fine grain
    grade = "eq=saturation=0.9:contrast=1.03,vignette=angle=PI/5.5,noise=alls=7:allf=t"
    fill = f"fps={FPS},scale={W}:{H}:force_original_aspect_ratio=increase,crop={W}:{H},setsar=1,{grade},format=yuv420p"
    parts = []
    for i, seg in enumerate(segs):
        pat, st, ln = seg[:3]
        speed = seg[3] if len(seg) > 3 else 1.0
        keep_w = seg[4] if len(seg) > 4 else 1.0  # crop away the right edge (fraction of width kept)
        pre = f"crop=iw*{keep_w}:ih:0:0," if keep_w < 1.0 and not vertical else ""
        slow = f",setpts=PTS/{speed},minterpolate=fps={FPS}:mi_mode=mci:mc_mode=aobmc:vsbmc=1" if speed != 1.0 else ""
        src = f"{RAW}/{pat.format(tag=tag)}"
        if not os.path.exists(src):  # vertical fallback: blur-fill the landscape clip
            src = f"{RAW}/{pat.format(tag='h')}"
            vf = f"[0:v]fps={FPS},split[a][b];[a]scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,gblur=sigma=30,eq=brightness=-0.2[bg];[b]scale=1080:-2[fg];[bg][fg]overlay=0:(H-h)/2-120,setsar=1,format=yuv420p"
        else:
            vf = f"[0:v]{pre}{fill}{slow}"
        p = f"{WORK}/{name}_{tag}_seg{i}.mp4"
        sh(["ffmpeg", "-y", "-loglevel", "error", "-ss", str(st), "-t", str(ln), "-i", src, "-filter_complex", vf, "-an", "-r", str(FPS), "-c:v", "libx264", "-preset", "veryfast", "-crf", "18", p])
        parts.append(p)
    lst = f"{WORK}/{name}_{tag}.txt"
    open(lst, "w").write("".join(f"file '{p}'\n" for p in parts))
    sh(["ffmpeg", "-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", lst, "-t", str(DUR), "-c:v", "libx264", "-preset", "veryfast", "-crf", "18", "-r", str(FPS), "-pix_fmt", "yuv420p", body])
    return body, W, H


def finish(name, body, W, H, vertical):
    tag = "vertical" if vertical else "landscape"
    caps = []
    for i, text in enumerate(CAPTIONS[name]):
        p = f"{WORK}/{name}_{tag}_cap{i}.png"
        caps.append((p, *caption_png(text, W, vertical, p)))
    ec = f"{WORK}/endcard_{tag}.png"
    endcard_png(W, H, ec)
    wm = f"{WORK}/watermark.png"
    watermark_png(wm)
    inputs = ["-i", body, "-i", f"{RAW}/vo_{name}.mp3", "-i", f"{RAW}/music.wav", "-loop", "1", "-i", wm, "-loop", "1", "-i", ec]
    for p, _, _ in caps:
        inputs += ["-loop", "1", "-i", p]
    f = [f"[0:v]fade=t=in:st=0:d=0.6,fade=t=out:st={DUR - 0.5}:d=0.5[v0]",
         f"[3:v]format=rgba[wm]", f"[v0][wm]overlay={W - 150}:28:enable='lt(t,{END_AT})'[v1]"]
    last = "v1"
    for i, (p, bw, bh) in enumerate(caps):
        a, b = CAP_TIMES[i]
        x = (W - bw) // 2 if vertical else 80
        y = 230 if (vertical and name in CAPTION_TOP) else 150 if (not vertical and name in CAPTION_TOP_H) else H - bh - (420 if vertical else 110)
        f.append(f"[{5 + i}:v]format=rgba,fade=t=in:st={a}:d=0.35:alpha=1,fade=t=out:st={b - 0.35}:d=0.35:alpha=1[c{i}]")
        f.append(f"[{last}][c{i}]overlay={x}:{y}:enable='between(t,{a},{b})'[v{i + 2}]")
        last = f"v{i + 2}"
    f.append(f"[4:v]format=rgba,fade=t=in:st={END_AT}:d=0.6:alpha=1[ecv]")
    f.append(f"[{last}][ecv]overlay=0:0:enable='gte(t,{END_AT})',format=yuv420p[vout]")
    f.append("[1:a]adelay=900|900,volume=1.5,aformat=sample_rates=48000:channel_layouts=stereo[vo]")
    f.append(f"[2:a]atrim=0:{DUR},afade=t=in:st=0:d=1.2,afade=t=out:st={DUR - 2.2}:d=2.2,volume=0.17,aformat=sample_rates=48000:channel_layouts=stereo[mu]")
    f.append("[vo][mu]amix=inputs=2:duration=longest:normalize=0,loudnorm=I=-16:TP=-1.5:LRA=11[aout]")
    out = f"{OUT}/bc360_{name}_{tag}.mp4"
    sh(["ffmpeg", "-y", "-loglevel", "error", *inputs, "-filter_complex", ";".join(f), "-map", "[vout]", "-map", "[aout]", "-t", str(DUR), "-r", str(FPS),
        "-c:v", "libx264", "-preset", "medium", "-crf", "20", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", out])
    return out


def build(name, vertical):
    body, W, H = (body_real if name in REAL else body_ai)(name, vertical)
    return finish(name, body, W, H, vertical)


if __name__ == "__main__":
    names = [a for a in sys.argv[1:] if not a.startswith("--")] or list(CAPTIONS)
    ratios = [False] if "--h" in sys.argv else [True] if "--v" in sys.argv else [False, True]
    for n in names:
        if n.endswith("_ai") and not os.path.exists(f"{RAW}/{n}_h.mp4"):
            print("skip (no AI clip yet)", n)
            continue
        for v in ratios:
            print("built", build(n, v), flush=True)

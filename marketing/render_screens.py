"""Render the tablet screen graphics (English, brand colors) used as references for the keyframe images."""
from PIL import Image, ImageDraw, ImageFont

A = "/app/marketing/assets"
HEAD, SEMI, BODY = f"{A}/BarlowCondensed-Bold.ttf", f"{A}/BarlowCondensed-SemiBold.ttf", f"{A}/Inter.ttf"
RED, GREEN, BLUE = (225, 29, 46), (34, 170, 90), (40, 120, 230)
NAVY, PANEL, INK, MUTED = (11, 16, 32), (20, 26, 44), (235, 238, 245), (150, 160, 185)


def staffing(path):
    W, H = 1600, 1100
    im = Image.new("RGB", (W, H), NAVY)
    d = ImageDraw.Draw(im)
    logo = Image.open(f"{A}/logo.png").convert("RGBA").resize((110, 110))
    im.paste(logo, (50, 35), logo)
    d.text((180, 40), "BC STAFFING", font=ImageFont.truetype(HEAD, 86), fill=INK)
    d.text((184, 128), "DAILY STAFFING  ·  SHIFT CALENDAR", font=ImageFont.truetype(BODY, 28), fill=MUTED)
    f = ImageFont.truetype(SEMI, 40)
    for i, (lab, col) in enumerate((("A SHIFT", RED), ("B SHIFT", GREEN), ("C SHIFT", BLUE))):
        x = 1010 + i * 190
        d.rounded_rectangle((x, 60, x + 170, 118), 10, fill=col)
        d.text((x + 22, 68), lab, font=f, fill=INK)
    d.rounded_rectangle((50, 200, W - 50, H - 60), 18, fill=PANEL)
    days = ImageFont.truetype(SEMI, 34)
    for i, dn in enumerate(("SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT")):
        d.text((110 + i * 210, 225), dn, font=days, fill=MUTED)
    cols = [RED, GREEN, BLUE]
    num = ImageFont.truetype(SEMI, 46)
    small = ImageFont.truetype(BODY, 24)
    n = 1
    for r in range(4):
        for c in range(7):
            x, y = 85 + c * 210, 285 + r * 190
            col = cols[(r * 7 + c) % 3]
            d.rounded_rectangle((x, y, x + 185, y + 165), 14, fill=col)
            d.text((x + 16, y + 10), str(n), font=num, fill=INK)
            d.text((x + 16, y + 112), f"{30 + (n % 4)} ON DUTY", font=small, fill=INK)
            n += 1
    im.save(path)


def command(path):
    W, H = 1600, 1100
    im = Image.new("RGB", (W, H), NAVY)
    d = ImageDraw.Draw(im)
    logo = Image.open(f"{A}/logo.png").convert("RGBA").resize((96, 96))
    im.paste(logo, (50, 30), logo)
    d.text((165, 30), "COMMAND BOARD", font=ImageFont.truetype(HEAD, 76), fill=INK)
    d.text((168, 110), "1420 FIORELLA ST  ·  STRUCTURE FIRE  ·  ELAPSED 08:42", font=ImageFont.truetype(BODY, 26), fill=MUTED)
    d.rounded_rectangle((1240, 40, 1550, 130), 14, fill=RED)
    d.text((1268, 52), "PAR  04:18", font=ImageFont.truetype(HEAD, 58), fill=INK)
    gf, uf = ImageFont.truetype(SEMI, 36), ImageFont.truetype(SEMI, 32)
    groups = [("FIRE ATTACK", ["ENGINE 10", "LADDER 10"]), ("SEARCH & RESCUE", ["ENGINE 11"]), ("WATER SUPPLY", ["ENGINE 14"]), ("STAGING", ["MEDIC 10", "BATTALION 15"])]
    for i, (g, units) in enumerate(groups):
        x = 50 + i * 380
        d.rounded_rectangle((x, 180, x + 350, 760), 18, fill=PANEL)
        d.rectangle((x, 180, x + 350, 240), fill=(32, 40, 66))
        d.text((x + 18, 190), g, font=gf, fill=INK)
        for j, u in enumerate(units):
            y = 262 + j * 110
            d.rounded_rectangle((x + 18, y, x + 332, y + 90), 12, fill=RED if "ENGINE" in u else BLUE if "LADDER" in u else GREEN)
            d.text((x + 34, y + 24), u, font=uf, fill=INK)
    bf = ImageFont.truetype(SEMI, 32)
    d.rounded_rectangle((50, 800, W - 50, H - 50), 18, fill=PANEL)
    d.text((70, 815), "BENCHMARKS", font=gf, fill=MUTED)
    for i, (b, done) in enumerate((("360 COMPLETE", True), ("WATER SUPPLY", True), ("PRIMARY ALL CLEAR", False), ("UNDER CONTROL", False))):
        x = 70 + i * 375
        d.rounded_rectangle((x, 870, x + 350, 940), 12, fill=GREEN if done else (50, 58, 86))
        d.text((x + 22, 888), b, font=bf, fill=INK)
    im.save(path)


staffing(f"{A}/screen_staffing.png")
command(f"{A}/screen_command.png")
print("ok")

"""Record real app screens with Playwright (webm, 1920x1080) for the marketing cuts."""
import asyncio
import os
import re
import shutil
import sys

from playwright.async_api import async_playwright

URL = open("/app/frontend/.env").read().split("REACT_APP_BACKEND_URL=")[1].splitlines()[0].strip()
OUT = "/app/marketing/raw"
TMP = "/tmp/pw_rec"
os.makedirs(OUT, exist_ok=True)

# name, path, seconds, scroll pixels (gentle drift), optional click selector after load
SCENES = [
    ("worksheet", "/dashboard", 9, 500, None),
    ("leave_calendar", "/battalion-chief/leave-calendar", 7, 300, None),
    ("leave_mgmt", "/battalion-chief/leave", 6, 300, None),
    ("apparatus", "/battalion-chief/apparatus", 6, 300, None),
    ("tactical", "/command/tactical", 10, 0, None),
    ("ics", "/command/ics", 6, 300, None),
    ("sketch", "/command/sketch", 6, 0, None),
    ("shift_trade", "/personnel/shift-trade", 6, 200, None),
    ("leave_request", "/personnel/leave-request", 6, 200, None),
    ("day_of_staffing", "/deputy-chief/day-of-staffing", 6, 300, None),
    ("tour_projections", "/deputy-chief/tour-projections", 6, 300, None),
    ("notifications", "/dashboard", 6, 0, "[data-testid=\"notification-bell\"]"),
    ("profile", "/profile", 6, 400, None),
]


async def main(only=None, vertical=False):
    shutil.rmtree(TMP, ignore_errors=True)
    vp = {"width": 810, "height": 1440} if vertical else {"width": 1920, "height": 1080}
    rec = {"width": 1080, "height": 1920} if vertical else {"width": 1920, "height": 1080}
    sfx = "_v" if vertical else ""
    async with async_playwright() as p:
        browser = await p.chromium.launch()
        ctx = await browser.new_context(viewport={"width": 1920, "height": 1080})
        page = await ctx.new_page()
        await page.goto(f"{URL}/login", wait_until="networkidle")
        await page.fill('input[type="text"]', "100002")
        await page.fill('input[type="password"]', "bc123")
        await page.click('button[type="submit"]')
        await page.wait_for_timeout(3000)
        state = await ctx.storage_state()
        await ctx.close()
        for name, path, secs, scroll, click in SCENES:
            if only and name not in only:
                continue
            rc = await browser.new_context(viewport=vp, storage_state=state, record_video_dir=TMP, record_video_size=rec)
            pg = await rc.new_page()
            await pg.goto(f"{URL}{path}", wait_until="networkidle")
            await pg.wait_for_timeout(1500)
            if click:
                try:
                    await pg.click(click, timeout=5000)
                except Exception as e:
                    print("click failed", name, e)
            if name == "tactical":
                try:
                    await pg.fill('input[placeholder*="address" i]', "1420 Fiorella St, Castroville, TX")
                    await pg.wait_for_timeout(800)
                    await pg.get_by_role("button", name="OPEN COMMAND BOARD").click(timeout=5000)
                    await pg.wait_for_timeout(4500)
                    for unit, group in (("Ladder 10", "Fire Attack"), ("Engine 11", "Search & Rescue"), ("Medic 10", "Staging"), ("Engine 14", "Water Supply"), ("Battalion 15", "Fire Attack")):
                        try:
                            await pg.locator('[data-testid^="unit-card-"]').filter(has_text=re.compile(unit, re.I)).first.click(timeout=4000)
                            await pg.wait_for_timeout(500)
                            await pg.get_by_role("menuitem", name=re.compile(f"^{re.escape(group)}$", re.I)).click(timeout=4000)
                            await pg.wait_for_timeout(1100)
                        except Exception as e:
                            print("move failed", unit, str(e)[:120])
                            await pg.keyboard.press("Escape")
                    for bm in ("360", "supply", "water"):
                        try:
                            await pg.click(f'[data-testid="benchmark-{bm}"]', timeout=3000)
                            await pg.wait_for_timeout(1100)
                        except Exception as e:
                            print("benchmark failed", bm, str(e)[:120])
                except Exception as e:
                    print("tactical open failed", e)
            steps = max(1, int(secs * 10))
            for i in range(steps):
                if scroll:
                    await pg.mouse.wheel(0, scroll / steps)
                await pg.mouse.move(min(vp["width"] - 50, 300 + i * 6), 400 + (i % 20) * 4)
                await pg.wait_for_timeout(100)
            video = pg.video
            await rc.close()
            src = await video.path()
            dst = f"{OUT}/screen_{name}{sfx}.webm"
            shutil.move(src, dst)
            print("recorded", dst, flush=True)
        await browser.close()


if __name__ == "__main__":
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    asyncio.run(main(args or None, vertical="--vertical" in sys.argv))

"""Capture real app screens at tablet aspect (1600x1100) for compositing onto tablets in the concept videos."""
import asyncio
import re

from playwright.async_api import async_playwright

URL = open("/app/frontend/.env").read().split("REACT_APP_BACKEND_URL=")[1].splitlines()[0].strip()
OUT = "/app/marketing/assets"


async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch()
        ctx = await b.new_context(viewport={"width": 1600, "height": 1100}, device_scale_factor=2)
        pg = await ctx.new_page()
        await pg.goto(f"{URL}/login", wait_until="networkidle")
        await pg.fill('input[type="text"]', "100002")
        await pg.fill('input[type="password"]', "bc123")
        await pg.click('button[type="submit"]')
        await pg.wait_for_timeout(3000)
        for name, path in (("ui_worksheet", "/dashboard"), ("ui_calendar", "/battalion-chief/leave-calendar")):
            await pg.goto(f"{URL}{path}", wait_until="networkidle")
            await pg.wait_for_timeout(2000)
            await pg.screenshot(path=f"{OUT}/{name}.png")
            print("shot", name)
        await pg.set_viewport_size({"width": 880, "height": 1220})
        await pg.goto(f"{URL}/dashboard", wait_until="networkidle")
        await pg.wait_for_timeout(2000)
        await pg.screenshot(path=f"{OUT}/ui_worksheet_port.png")
        print("shot ui_worksheet_port")
        await pg.set_viewport_size({"width": 1600, "height": 1100})
        await pg.goto(f"{URL}/command/tactical", wait_until="networkidle")
        await pg.wait_for_timeout(1500)
        await pg.fill('input[placeholder*="address" i]', "1420 Fiorella St, Castroville, TX")
        await pg.wait_for_timeout(800)
        await pg.get_by_role("button", name="OPEN COMMAND BOARD").click(timeout=5000)
        await pg.wait_for_timeout(4500)
        for unit, group in (("Ladder 10", "Fire Attack"), ("Engine 11", "Search & Rescue"), ("Medic 10", "Staging"), ("Engine 14", "Water Supply"), ("Engine 10", "Fire Attack")):
            try:
                await pg.locator('[data-testid^="unit-card-"]').filter(has_text=re.compile(unit, re.I)).first.click(timeout=4000)
                await pg.wait_for_timeout(400)
                await pg.get_by_role("menuitem", name=re.compile(f"^{re.escape(group)}$", re.I)).click(timeout=4000)
                await pg.wait_for_timeout(700)
            except Exception as e:
                print("move failed", unit, str(e)[:80])
                await pg.keyboard.press("Escape")
        for bm in ("360", "supply", "water"):
            try:
                await pg.click(f'[data-testid="benchmark-{bm}"]', timeout=3000)
                await pg.wait_for_timeout(600)
            except Exception as e:
                print("benchmark failed", bm, str(e)[:80])
        await pg.evaluate("window.scrollTo(0,0)")
        await pg.wait_for_timeout(1500)
        await pg.screenshot(path=f"{OUT}/ui_command.png")
        print("shot ui_command")
        await b.close()


asyncio.run(main())

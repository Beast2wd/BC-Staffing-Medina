await page.set_viewport_size({"width":1920,"height":1080})
B="https://medina-fire-staffing.preview.emergentagent.com"
errs=[]
page.on("pageerror", lambda e: errs.append(str(e)))
try:
    await page.goto(B+"/login"); await page.wait_for_timeout(2000)
    await page.fill('[data-testid="payroll-input"]','100001')
    await page.fill('[data-testid="password-input"]','admin123')
    await page.click('[data-testid="login-button"]')
    await page.wait_for_timeout(3500)
    # ---- Personnel Management
    await page.goto(B+"/tools/personnel"); await page.wait_for_timeout(4000)
    T='personnel-shift-tabs'
    tabs = await page.locator(f'[data-testid^="{T}-"][role="tab"]').evaluate_all("els=>els.map(e=>e.dataset.testid)")
    print("personnel tabs", tabs)
    print("old shift dropdown present?", await page.locator('[data-testid="filter-shift"]').count())
    for t in tabs:
        s = t.replace(T+'-','')
        cnt = await page.inner_text(f'[data-testid="{t}-count"]') if await page.locator(f'[data-testid="{t}-count"]').count() else None
        await page.click(f'[data-testid="{t}"]'); await page.wait_for_timeout(500)
        cards = await page.locator('[data-testid^="station-card-"]').evaluate_all("els=>els.map(e=>e.dataset.testid)")
        groups = await page.locator('[data-testid^="shift-group-"]').evaluate_all("els=>els.map(e=>e.dataset.testid.split('-').pop())")
        # count person rows: sum of '(n personnel)' in groups
        txt = await page.locator('[data-testid^="shift-group-"]').evaluate_all("els=>els.map(e=>(e.innerText.match(/\\((\\d+) personnel\\)/)||[0,0])[1]*1)")
        bt = await page.eval_on_selector('[data-testid="personnel-grouped"]', "e=>getComputedStyle(e).borderTopColor+' '+getComputedStyle(e).borderTopWidth")
        sel = await page.get_attribute(f'[data-testid="{t}"]','aria-selected')
        print(f"tab {s}: count={cnt} selected={sel} stations={len(cards)} groupShifts={sorted(set(groups))} sumPersons={sum(txt)} border={bt}")
    await page.screenshot(path=".screenshots/pers_tab_last.jpg", quality=40, full_page=False)
    # combine with search
    await page.click(f'[data-testid="{T}-A"]'); await page.wait_for_timeout(400)
    first = await page.locator('[data-testid^="shift-group-"]').first.inner_text()
    print("A first group text:", first[:200].replace('\n',' | '))
    await page.fill('[data-testid="search-input"]','zzzzqq'); await page.wait_for_timeout(500)
    print("search zzzz on A: station cards", await page.locator('[data-testid^="station-card-"]').count(), "no personnel msg", await page.get_by_text("No personnel found").count())
    await page.fill('[data-testid="search-input"]',''); await page.wait_for_timeout(300)
    # station filter
    await page.click('[data-testid="filter-station"]'); await page.wait_for_timeout(300)
    opts = page.get_by_role("option")
    print("station opts", await opts.count())
    await opts.nth(1).click(force=True); await page.wait_for_timeout(500)
    cards = await page.locator('[data-testid^="station-card-"]').evaluate_all("els=>els.map(e=>e.dataset.testid)")
    groups = await page.locator('[data-testid^="shift-group-"]').evaluate_all("els=>els.map(e=>e.dataset.testid)")
    print("A + station filter:", cards, groups)
    await page.screenshot(path=".screenshots/pers_A_station.jpg", quality=40, full_page=False)
    print("page errors", errs)
except Exception as e:
    print("ERR", e)

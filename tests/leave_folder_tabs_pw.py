import json, datetime
await page.set_viewport_size({"width":1920,"height":1080})
B="https://medina-fire-staffing.preview.emergentagent.com"
balances = {}
async def cap(resp):
    if "/api/leave-balances-by-type/vacation" in resp.url:
        try: balances['v'] = await resp.json()
        except Exception: pass
page.on("response", cap)
try:
    await page.fill('[data-testid="payroll-input"]','100001')
    await page.fill('[data-testid="password-input"]','admin123')
    await page.click('[data-testid="login-button"]')
    await page.wait_for_timeout(3500)
    await page.goto(B+"/battalion-chief/leave")
    await page.wait_for_timeout(3000)
    await page.click('[data-testid="leave-tab-vacation"]')
    await page.wait_for_timeout(3000)
    bl = balances.get('v', {}).get('balances', [])
    print("balances", len(bl), {s: sum(1 for b in bl if b.get('shift')==s) for s in 'ABCD'})
    today = datetime.date.today().isoformat()
    a_people = [b for b in bl if b.get('shift')=='A']
    b_people = [b for b in bl if b.get('shift')=='B']
    # synthetic leave records (mocked in-browser only): 23 on B (today on-duty) for today
    fake_recs = [{"id": f"TEST_rec_{i}", "personnel_id": b_people[i % len(b_people)]['personnel_id'], "leave_type":"vacation", "start_date": today, "end_date": today, "hours": 24, "status":"approved", "notes": f"TEST_{i}"} for i in range(23)] if b_people else []
    async def rec_route(route):
        r = await route.fetch(); data = await r.json()
        await route.fulfill(response=r, body=json.dumps(data + fake_recs))
    async def req_route(route):
        r = await route.fetch(); data = await r.json()
        fake = [{"id": f"TEST_req_{i}", "type":"leave", "leave_type":"vacation", "status":"cancelled", "shift":"C", "requester_name": f"TEST_Member {i}", "start_date": today, "days":[today], "hours":24, "hours_per_day":24, "created_at": today} for i in range(27)]
        data['requests'] = data.get('requests', []) + fake
        await route.fulfill(response=r, body=json.dumps(data))
    await page.route("**/api/leave-records?*", rec_route)
    await page.route("**/api/requests?type=leave*", req_route)
    await page.reload(); await page.wait_for_timeout(3000)
    await page.click('[data-testid="leave-tab-vacation"]'); await page.wait_for_timeout(3000)
    P='leave-requests-shifts-vacation'
    await page.click(f'[data-testid="leave-filter-vacation-all"]'); await page.wait_for_timeout(500)
    print("counts", [await page.inner_text(f'[data-testid="{P}-tab-{s}-count"]') for s in 'ABC'])
    await page.click(f'[data-testid="{P}-tab-C"]'); await page.wait_for_timeout(500)
    print("panel C visible", await page.is_visible(f'[data-testid="{P}-C"]'), "A panel", await page.locator(f'[data-testid="{P}-A"]').count())
    rows = page.locator(f'[data-testid="{P}-C"] [data-testid^="request-row-"]')
    print("C rows page1", await rows.count(), await page.inner_text(f'[data-testid="{P}-pager-range"]'))
    await page.click(f'[data-testid="{P}-pager-next"]'); await page.wait_for_timeout(300)
    print("C page2", await rows.count(), await page.inner_text(f'[data-testid="{P}-pager-range"]'))
    await page.click(f'[data-testid="{P}-pager-size"]'); await page.wait_for_timeout(300)
    opts = await page.locator('[data-testid^="'+P+'-pager-size-"]').all_inner_texts()
    print("size options", opts)
    await page.click(f'[data-testid="{P}-pager-size-20"]', force=True); await page.wait_for_timeout(400)
    print("size20", await rows.count(), await page.inner_text(f'[data-testid="{P}-pager-range"]'))
    await page.click(f'[data-testid="{P}-pager-next"]'); await page.wait_for_timeout(300)
    print("size20 p2", await rows.count(), await page.inner_text(f'[data-testid="{P}-pager-range"]'), "next disabled", await page.is_disabled(f'[data-testid="{P}-pager-next"]'))
    await page.click(f'[data-testid="{P}-tab-A"]'); await page.wait_for_timeout(300)
    print("A tab", await page.locator(f'[data-testid="{P}-A"] [data-testid^="request-row-"]').count(), await page.inner_text(f'[data-testid="{P}-pager-range"]'))
    await page.click(f'[data-testid="{P}-tab-C"]'); await page.wait_for_timeout(300)
    print("back C (size persists?)", await page.inner_text(f'[data-testid="{P}-pager-range"]'))
    await page.click(f'[data-testid="leave-filter-vacation-pending"]'); await page.wait_for_timeout(300)
    print("pending filter, selected tab C still?", await page.locator(f'[data-testid="{P}-C"]').count(), "pager", await page.locator(f'[data-testid="{P}-pager"]').count())
    await page.click(f'[data-testid="leave-filter-vacation-all"]'); await page.wait_for_timeout(300)
    await page.screenshot(path=".screenshots/req_pager.jpg", quality=40, full_page=False)
    # records section
    print("records title", await page.inner_text('[data-testid="leave-records-card"] h3, [data-testid="leave-records-card"] [class*="CardTitle"], [data-testid="leave-records-card"] .font-heading >> nth=0'))
    print("rec tab counts", [await page.inner_text(f'[data-testid="leave-shift-tabs-{s}-count"]') for s in 'ABC'])
    print("on-duty", [s for s in 'ABC' if await page.locator(f'[data-testid="leave-shift-tabs-{s}-on-duty"]').count()])
    print("rec range", await page.inner_text('[data-testid="leave-pager-range"]'))
    await page.click('[data-testid="leave-pager-next"]'); await page.wait_for_timeout(300)
    print("rec range p2", await page.inner_text('[data-testid="leave-pager-range"]'))
    await page.click('[data-testid="leave-pager-size"]'); await page.wait_for_timeout(300)
    await page.click('[data-testid="leave-pager-size-30"]', force=True); await page.wait_for_timeout(400)
    print("rec size30", await page.inner_text('[data-testid="leave-pager-range"]'))
    await page.screenshot(path=".screenshots/rec_pager.jpg", quality=40, full_page=True)
    await page.click('[data-testid="leave-shift-tabs-A"]'); await page.wait_for_timeout(400)
    t = await page.inner_text('[data-testid="leave-records-card"]')
    print("after A click title:", t[:60].replace('\n',' | '), "range", await page.inner_text('[data-testid="leave-pager-range"]'))
    # show balances follows tab
    btn = page.get_by_role("button", name="Show Balances")
    await btn.click(); await page.wait_for_timeout(800)
    body = await page.inner_text('body')
    import re
    m = re.search(r"Showing (\w) Shift personnel balances", body)
    print("balances shift text:", m.group(0) if m else None)
    await page.click('[data-testid="leave-shift-tabs-C"]'); await page.wait_for_timeout(400)
    body = await page.inner_text('body'); m = re.search(r"Showing (\w) Shift personnel balances", body)
    print("balances after C:", m.group(0) if m else None)
    # change view date -> resets to on-duty
    await page.click('[data-testid="next-day-btn"]'); await page.wait_for_timeout(600)
    od = [s for s in 'ABC' if await page.locator(f'[data-testid="leave-shift-tabs-{s}-on-duty"]').count()]
    t = await page.inner_text('[data-testid="leave-records-card"]')
    print("next day: on-duty", od, "title", t[:40].replace('\n',' | '), "badge", await page.inner_text('[data-testid="on-duty-shift-badge"]'), "range", await page.inner_text('[data-testid="leave-pager-range"]'))
    await page.screenshot(path=".screenshots/nextday.jpg", quality=40, full_page=False)
except Exception as e:
    print("ERR", e)

"""Verify an actual OKX minute rollover and replay isolation in a clean profile."""
from playwright.sync_api import sync_playwright

URL='http://127.0.0.1:8876/'

with sync_playwright() as p:
    browser=p.chromium.launch(channel='msedge',headless=True)
    page=browser.new_page(viewport={'width':1620,'height':900})
    page.set_default_timeout(25000)
    errors=[]
    page.on('pageerror',lambda e: errors.append(e.stack))
    page.goto(URL+'?single=1&source=swap&symbol=BTC-USDT-SWAP&tf=M1#gold')
    page.wait_for_function("()=>S.liveBar&&S.studyForming&&S.tf==='M1'")
    first=page.evaluate("()=>S.liveBar[0]")
    print('Start',first,flush=True)
    page.wait_for_function("t=>S.liveBar?.[0]>t&&S.history.at(-1)[0]===t",arg=first,timeout=82000)
    assert page.evaluate("()=>S.rows.length===S.history.length+1&&S.rows.every((r,i,a)=>!i||r[0]>a[i-1][0])")
    print('Next',page.evaluate("()=>S.liveBar[0]"),flush=True)
    page.screenshot(path='local/live-m1.png')
    page.evaluate("()=>instrumentReplay()")
    before=page.evaluate("()=>JSON.stringify(S.rows)")
    page.wait_for_timeout(2500)
    assert page.evaluate("expected=>S.barReplay&&!S.studyForming&&!S.liveBar&&JSON.stringify(S.rows)===expected",before)
    page.click('#barExit')
    page.wait_for_function("()=>S.liveBar&&S.studyForming")
    page.route('**/api/live?*',lambda route: route.abort())
    page.wait_for_function("()=>S.liveFailed&&!S.liveBar&&!S.studyForming")
    page.unroute('**/api/live?*')
    page.wait_for_function("()=>!S.liveFailed&&S.liveBar&&S.studyForming")
    page.click('[data-v=flow]')
    page.wait_for_function("()=>S.flowModel?.foot&&S.moves.length>=500")
    page.click('[data-v=gold]')
    page.wait_for_function("()=>S.liveBar&&S.studyForming")
    page.click('[data-v=flow]')
    page.wait_for_function("()=>S.flowModel?.foot&&S.moves.length>=500")
    page.goto(URL+'?single=1#flow')
    page.wait_for_function("()=>S.page==='flow'&&!S.instrument&&S.flowDisplay")
    assert not errors,errors
    print('Replay, disconnect, recovery, flow switch and gold passed')
    browser.close()


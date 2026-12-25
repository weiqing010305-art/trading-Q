"""End-to-end checks with a clean, temporary browser profile. No orders or model calls."""
import sys
from playwright.sync_api import sync_playwright


def check(browser, url):
    page = browser.new_page(viewport={'width': 1440, 'height': 850})
    errors = []
    page.on('pageerror', lambda exc: (errors.append(exc.stack), print('ERROR', exc.stack[:350], flush=True)))
    page.set_default_timeout(16000)
    page.goto(url)
    page.wait_for_selector('.chartFrame')
    def frame():
        return page.locator('.focused iframe').element_handle().content_frame()
    def find(text, code, source):
        page.click('#marketPicker')
        page.fill('#instrumentQuery', text)
        page.locator(f'#instrumentList [data-code="{code}"][data-source="{source}"]').click()
        page.wait_for_function("""code=>{const s=document.querySelector('.focused iframe')?.contentWindow.chartState;
            return (s?.instrument?.symbol||'XAUUSD')===code&&s?.rows.length&&s.axis}""", arg=code)
        print('Loaded', code, frame().evaluate('()=>S.rows.length'),flush=True)
    find('招商银行','600036','cn')
    assert page.locator('.chartFrame').count()==1
    page.click('[data-v=analysis]')
    frame().wait_for_function("()=>S.page==='analysis' && !!S.structure")
    page.click('[data-v=pa]')
    frame().wait_for_function("()=>PA.data?.symbol==='600036'")
    page.click('[data-v=gold]')
    page.click('#replayMode')
    f=frame()
    f.click('#barStep')
    f.click('#barExit')
    page.click('[data-v=flow]')
    frame().wait_for_function("()=>S.page==='flow' && S.flowKind==='volume' && S.flowModel?.profile.size")
    frame().click('[data-c=marketBook]')
    frame().wait_for_selector('#instrumentSheet table')
    frame().click('#backToFlow')
    page.click('[data-v=brief]')
    frame().wait_for_selector('#instrumentSheet table')
    page.click('[data-v=gold]')
    find('腾讯','00700','hk')
    find('NVDA','NVDA','us')
    find('沪铜','CU0','sina')
    find('比特币','BTC-USDT','okx')
    find('BTC','BTC-USDT-SWAP','swap')
    frame().wait_for_function("()=>S.liveBar && S.rows.at(-1)[0]>S.history.at(-1)[0] && S.studyForming")
    last=frame().evaluate("()=>S.liveInfo.now")
    frame().wait_for_function("t=>S.liveInfo.now>t",arg=last)
    print('Fresh live candle',frame().evaluate("()=>[S.liveInfo.now,S.liveBar?.[4]]"),flush=True)
    page.screenshot(path='local/swap-live.png')
    page.click('[data-v=flow]')
    frame().wait_for_function("()=>S.flowKind==='trades' && S.flowModel?.foot && S.flowModel.bars.some(b=>b.count)")
    frame().wait_for_function("()=>S.moves.length>500&&S.depth.length>0")
    frame().select_option('#panelChoice','cvd')
    page.wait_for_timeout(4500)
    print('Flow coverage',frame().evaluate("()=>[S.moves.length,S.flowModel.bars.filter(b=>b.count).length,S.depth.length]"))
    page.screenshot(path='local/swap-footprint.png')
    frame().click('[data-c=toggleFoot]')
    frame().wait_for_function("()=>S.flowModel&&!S.flowModel.foot")
    page.click('[data-v=gold]')
    page.click('#multiChart')
    page.click('#orderCharts')
    page.wait_for_function("""()=>{const a=[...document.querySelectorAll('.chartWindow:not([hidden]) iframe')].map(f=>f.contentWindow.chartState);
        return a.length===3&&a.every(s=>s?.instrument?.symbol==='BTC-USDT-SWAP'&&s.rows.length)&&a.some(s=>s.page==='flow'&&s.flowModel?.foot)}""")
    page.wait_for_timeout(1700)
    page.screenshot(path='local/swap-three.png')
    page.click('#aiToggle')
    page.wait_for_function("()=>document.querySelector('#aiSource').innerText.includes('BTC-USDT-SWAP')")
    page.click('#aiToggle')
    assert page.locator('.chartWindow:visible').count()==3
    page.click('#marketPicker')
    page.fill('#instrumentQuery','gold')
    page.wait_for_timeout(700)
    page.screenshot(path='local/symbol-search.png')
    page.keyboard.press('Escape')
    page.click('#multiChart')
    page.click('#dualCharts')
    page.wait_for_function("""()=>{const a=[...document.querySelectorAll('.chartWindow:not([hidden]) .chartFrame')];
        return a.length===2&&a.every(f=>f.contentWindow.chartState?.instrument?.symbol==='BTC-USDT-SWAP'&&f.contentWindow.chartState.rows.length)}""")
    page.click('#workspace')
    page.click('#saveWorkspace')
    page.reload()
    page.wait_for_function("""()=>{const a=[...document.querySelectorAll('.chartWindow:not([hidden]) .chartFrame')];
        return a.length===2&&a.every(f=>f.contentWindow.chartState?.instrument?.symbol==='BTC-USDT-SWAP'&&f.contentWindow.chartState.rows.length)}""")
    find('黄金','XAUUSD','mt5')
    assert page.locator('.chartWindow:visible').count()==2
    assert not errors,errors
    print('Search, chart, analysis, depth, brief, replay, multi-chart and gold return passed.')


if __name__=='__main__':
    with sync_playwright() as pw:
        browser=pw.chromium.launch(channel='msedge',headless=True)
        try:
            check(browser,sys.argv[1] if len(sys.argv)>1 else 'http://127.0.0.1:8876/')
        finally:
            browser.close()

"""Smoke test the dashboard with an isolated server, real public quotes and no outbound alerts."""
from pathlib import Path
import tempfile
import threading
import time
import uvicorn
from playwright.sync_api import sync_playwright
import app
from market_hub import Hub
from watch_service import Watch

def check():
    app.PORT=18876
    app.URL='http://127.0.0.1:18876'
    with tempfile.TemporaryDirectory(dir='local') as folder:
        app.hub=Hub(app.mt, Path(folder)/'center.sqlite')
        app.watch=Watch(app.hub)
        app.watch.setup()
        server=uvicorn.Server(uvicorn.Config(app.app,host='127.0.0.1',port=app.PORT,lifespan='off',log_level='warning'))
        threading.Thread(target=server.run,daemon=True).start()
        time.sleep(.6)
        try:
            with sync_playwright() as p:
                browser=p.chromium.launch(channel='msedge',headless=True)
                page=browser.new_page(viewport={'width':1440,'height':860})
                page.set_default_timeout(22000)
                errors=[]
                page.on('pageerror', lambda exc: (errors.append(str(exc)), print(exc.stack[:350], flush=True)))
                page.goto(app.URL)
                page.click('#openOverview')
                page.wait_for_function("()=>document.querySelectorAll('.mcSpark').length>=6")
                page.click('[data-sort="change"]')
                page.wait_for_timeout(3500)
                page.screenshot(path='local/overview-isolated.png')
                page.fill('#mcFilter','苹果')
                page.wait_for_function("()=>document.querySelectorAll('#mcBody tr[data-row]').length===1")
                page.click('#mcBody button')
                page.wait_for_function("()=>document.querySelector('#marketPicker').innerText==='AAPL'")
                page.click('#openWatch')
                assert 'AAPL' in page.inner_text('#watchSymbol')
                page.click('#watchSymbol')
                assert not page.locator('#instrumentGroups [data-group=tv]').count()
                page.fill('#instrumentQuery','比特币')
                page.click('#instrumentList [data-source=swap][data-code="BTC-USDT-SWAP"]')
                page.select_option('#watchAdd select[name=tf]','H4')
                page.fill('#watchAdd input[name=price]','87654')
                page.click('#watchSymbol')
                page.keyboard.press('Escape')
                assert page.input_value('#watchAdd input[name=price]')=='87654'
                assert 'BTC-USDT-SWAP' in page.inner_text('#watchSymbol')
                page.click('#watchSymbol')
                page.fill('#instrumentQuery','茅台')
                page.keyboard.press('Enter')
                assert page.input_value('#watchAdd select[name=tf]')=='H1'
                assert 'H4' not in page.locator('#watchAdd select[name=tf] option').all_text_contents()
                assert page.input_value('#watchAdd input[name=price]')!='87654'
                assert '600519' in page.inner_text('#watchSymbol')
                page.select_option('#watchAdd select[name=tf]','M15')
                page.fill('#watchAdd input[name=price]','1589')
                page.wait_for_timeout(800)
                assert page.input_value('#watchAdd input[name=price]')=='1589'
                assert page.inner_text('#marketPicker')=='AAPL'
                page.screenshot(path='local/watch-selector.png')
                page.click('#watchAdd button[type=submit]')
                page.wait_for_selector('#watchRules article')
                assert '600519' in page.inner_text('#watchRules')
                rule=app.watch.summary()['rules'][0]
                assert (rule['source'],rule['symbol'],rule['tf'],rule['price'])==('cn','600519','M15',1589)
                page.click('[data-act=toggle]')
                page.wait_for_function("()=>document.querySelector('#watchRules').innerText.includes('已暂停')")
                page.click('#watchChannel summary')
                page.screenshot(path='local/watch-check.png')
                page.click('#closeCenter')
                page.click('#marketPicker')
                assert page.locator('#instrumentGroups [data-group=tv]').count()
                page.keyboard.press('Escape')
                print('navigation width',page.evaluate("()=>[document.querySelector('header').scrollWidth,document.querySelector('header').clientWidth]"))
                page.screenshot(path='local/chart-center-check.png')
                print('available',sum(bool(i.get('price')) for i in app.hub.overview(refresh=False)['items']))
                assert not errors, errors
                browser.close()
        finally:
            server.should_exit=True
            app.hub.pool.shutdown(wait=True,cancel_futures=True)

if __name__=='__main__':
    check()

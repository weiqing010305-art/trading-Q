"""Browser integration on an ephemeral loopback port with no MT5 or paid model."""
import os
import socket
import threading
import time
from pathlib import Path
from unittest.mock import patch

import uvicorn
from playwright.sync_api import sync_playwright

import app
import model_api
from test_ict_ai import fake_transport


def exercise(page, url):
    errors=[]
    def preview(selector, name):
        el=page.locator(selector)
        assert el.evaluate("el=>el.scrollWidth <= el.clientWidth + 1"), name
        if os.getenv("GOLDWATCH_PREVIEW"):
            el.screenshot(path=f"local/{name}.png")
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("response",lambda r: print(r.status,r.url) if r.status>=400 and '/ai/' in r.url else None)
    page.set_default_timeout(10000)
    page.goto(url+'/?single=1#ai')
    page.locator('#aiSource b').wait_for()
    assert page.evaluate("()=>S.page==='gold' && !PA.data && !aiDock.hidden")
    page.click('#settings')
    page.click('.settingsTabs [data-ai="knowledge"]')
    preview('#modelDialog','ict-ask')
    page.click('.kbExamples button:first-child')
    page.locator('#kbAnswer details').nth(1).wait_for()
    preview('#modelDialog','ict-answer')
    page.click('#kbExplain')
    page.get_by_text("固定资料回答",exact=True).wait_for()
    page.click('[data-ai="close"]')
    page.click('#replayMode')
    page.fill('#replayStart', '2026-10-15T15:31')
    page.click('#replayGo')
    page.wait_for_function("()=>aiTarget()?.source==='replay' && !!S.forming && ai.signature===aiSnapshot().key")
    page.focus('[data-mode="pa"]')
    page.keyboard.press("End")
    assert page.evaluate("()=>document.activeElement.dataset.mode==='dual' && ai.mode==='pa'")
    page.keyboard.press("Enter")
    page.locator('.ictPreview summary').wait_for()
    assert page.evaluate("()=>!ai.job.id")
    preview('.aiControls','ict-controls')
    page.click('[data-ai="analyze"]')
    page.wait_for_function("()=>ai.job.status==='done' || ai.error || ai.job.status==='error'")
    print(page.evaluate("()=>[ai.error,ai.job.error,ai.job.status,ai.job.requests]"))
    page.locator('.crossReport').get_by_text('方向分歧',exact=False).wait_for()
    assert page.evaluate("()=>ai.job.stamp===S.history.at(-1)[0] && ai.job.requests===3")
    preview('.crossReport','ict-cross')
    page.evaluate("""()=>{
        const root=document.getElementById('aiBar');
        root.style.width='260px';
        root.querySelector('.aiModelLine span').textContent='custom-provider-'+'model'.repeat(18)
    }""")
    preview('.aiControls','ict-controls-narrow')
    preview('.crossReport','ict-cross-narrow')
    page.evaluate("()=>{document.getElementById('aiBar').style.width='';aiLabel()}")
    page.click('.ictFacts summary')
    preview('.ictFacts','ict-events')
    page.fill('#aiQuestion','为什么？')
    page.click('[data-ai="follow"]')
    page.locator('.aiReport').get_by_text('固定资料回答').wait_for()
    page.click('#replayNext')
    page.wait_for_function("()=>!!document.querySelector('details.aiPrevious')")
    page.click('#replayExit')
    print("Replay, dual report, citations, local Q&A and follow-up passed.")
    # Simulate MT5 with a forming candle, then advance it by one bar.
    data=app.bars('M15',0,605)['rows']
    app.mt.bars={'M15':data[:-1]}
    now=time.time()
    app.mt.ticks=dict(confirmed=True,received=now,stamp=now*1000,bid=data[-2][4],ask=data[-2][4]+.1)
    page.wait_for_function("()=>aiTarget()?.source==='mt5' && document.getElementById('aiAuto')")
    page.click('[data-mode="ict"]')
    page.check('#aiAuto')
    page.wait_for_function("()=>ai.job.status==='done' && ai.job.mode==='ict' && ai.job.stamp===S.rows.at(-2)[0]")
    assert page.evaluate("()=>ai.job.requests===1 && ai.auto.last===ai.job.stamp")
    app.mt.bars={'M15':data}
    app.mt.ticks={**app.mt.ticks,'bid':data[-1][4]}
    page.wait_for_function("stamp=>ai.job.status==='done' && ai.job.stamp===stamp",arg=data[-2][0])
    assert page.evaluate("()=>ai.job.requests===1 && ai.job.structure.count===599")
    page.click('#aiClose')
    assert page.evaluate("()=>!ai.auto && aiDock.hidden")
    page.click('#aiToggle')
    page.wait_for_function("()=>!!document.getElementById('aiAuto')")
    assert not page.is_checked('#aiAuto')
    page.click('[data-mode="dual"]')
    assert page.evaluate("()=>!ai.auto")
    assert not errors, errors
    print("Live close update and auto stop passed.")
    page.goto(url+'/#ict-qa')
    page.fill('#kbInput','如何判断OB失效？')
    page.press('#kbInput','Enter')
    page.locator('.kbRule').get_by_text('图表口径 · Order Block').wait_for()
    page.click('[data-ai="close"]')
    page.click('#aiToggle')
    page.locator('#aiSource b').wait_for()
    page.click('[data-mode="ict"]')
    page.locator('.aiReport .ictFacts summary').wait_for()
    page.click('[data-mode="dual"]')
    page.locator('.ictPreview summary').wait_for()
    assert page.evaluate("()=>aiChart().page==='gold' && document.querySelectorAll('iframe').length===1")
    page.wait_for_function("()=>document.getElementById('stage').getBoundingClientRect().right<=aiDock.getBoundingClientRect().left+1")
    if os.getenv('GOLDWATCH_PREVIEW'):
        page.screenshot(path="local/ict-dock.png")
    width=page.locator('#aiDock').bounding_box()['width']
    page.press('#aiResize','ArrowLeft')
    assert page.locator('#aiDock').bounding_box()['width']>width
    page.click('#replayMode')
    page.fill('#replayStart','2026-10-15T15:31')
    page.click('#replayGo')
    page.wait_for_function("()=>aiTarget()?.source==='replay' && document.getElementById('aiSource').innerText.includes('历史回放')")
    assert page.evaluate("()=>aiTarget().stamp===aiChart().history.at(-1)[0]")
    page.click('#replayExit')
    page.wait_for_function("()=>aiTarget()?.source==='mt5'")
    page.click('#newWindow')
    page.wait_for_function("()=>document.querySelector('#aiSource b')?.innerText.includes('H1')")
    page.click('#windowTabs button:first-child')
    page.wait_for_function("()=>document.querySelector('#aiSource b')?.innerText.includes('M15')")
    page.click('#nav [data-v="pa"]')
    page.frame_locator('iframe').last.locator('#paPanel .paIntro').wait_for()
    assert not page.frame_locator('iframe').last.locator('#paPanel #aiBar').count()
    page.wait_for_function("()=>document.getElementById('aiSource').innerText.includes('PA 诊断')")
    page.click('#aiClose')
    assert page.locator('#aiDock').is_hidden()
    page.click('#aiToggle')
    page.locator('#aiSource b').wait_for()
    assert not errors, errors
    page.set_viewport_size({"width":375,"height":760})
    page.goto(url+'/?single=1')
    page.click('#aiToggle')
    page.locator('#aiSource b').wait_for()
    preview('#aiDock','ict-phone-dock')
    page.click('#aiClose')
    assert page.locator('#aiDock').is_hidden()
    page.goto(url+'/?single=1#ict-qa')
    page.locator('#kbForm').wait_for()
    preview('#modelDialog','ict-phone')
    page.click('.kbExamples button:first-child')
    page.locator('#kbAnswer details').first.wait_for()
    preview('#aiBody','ict-result-phone')
    page.click('#kbReset')
    page.locator('.kbExamples').wait_for()
    assert not errors, errors
    print("Desktop Q&A, ICT preview and mobile passed.")


if __name__=='__main__':
    with socket.socket() as sock, patch.object(model_api,'CONFIG',Path('local/nonexistent-test-config')), \
            patch.object(model_api,'transport',fake_transport), \
            patch.object(model_api,'remote_spec',return_value=('https://api.deepseek.com','mock','fake')):
        sock.bind(('127.0.0.1',0))
        app.PORT=sock.getsockname()[1]
        app.URL=f'http://127.0.0.1:{app.PORT}'
        config=dict(model_api.settings(),configured=True,model="mock",provider="deepseek",base="https://api.deepseek.com")
        server=uvicorn.Server(uvicorn.Config(app.app, lifespan='off',log_level='error',access_log=False))
        worker=threading.Thread(target=server.run,kwargs=dict(sockets=[sock]),daemon=True)
        with patch.object(model_api,'settings',return_value=config):
            worker.start()
            try:
                with sync_playwright() as pw:
                    browser=pw.chromium.launch(channel="msedge", headless=True)
                    page=browser.new_page(viewport={"width":1500,"height":900})
                    try:
                        exercise(page,app.URL)
                    except Exception:
                        print(page.evaluate("()=>[ai.error,ai.job.status,ai.job.error,PA.data?.source,S.tf,S.review,document.querySelector('#paPanel').innerText.slice(0,500)]"))
                        raise
                    finally:
                        browser.close()
            finally:
                server.should_exit=True
                worker.join(timeout=5)


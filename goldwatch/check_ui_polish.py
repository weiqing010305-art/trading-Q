import json, math, random, os, sys, threading, functools, time
from pathlib import Path
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from urllib.parse import urlparse,parse_qs
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parent.parent
static=ROOT/'goldwatch'/'static'
out=Path(sys.argv[2]).resolve() if len(sys.argv)>2 else ROOT/'docs'/'ui-preview'
out.mkdir(exist_ok=True)
phase=sys.argv[1] if len(sys.argv)>1 else "refined"
class Handler(SimpleHTTPRequestHandler):
    def log_message(self,*a):pass
server=ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Handler,directory=str(static)))
threading.Thread(target=server.serve_forever,daemon=True).start()
base=f'http://127.0.0.1:{server.server_port}'
now=1798185600
periods={'M1':60,'M3':180,'M5':300,'M15':900,'M30':1800,'H1':3600,'H4':14400,'D1':86400,'W1':604800}
def rows(tf):
    step=periods.get(tf,900)
    rand=random.Random(31)
    ret=[];last=4231.0
    for i in range(420):
        o=last;last=round(o+math.sin(i/11)*.9+rand.gauss(.15,1.9),2)
        ret.append([now-(420-i)*step,o,round(max(o,last)+rand.uniform(.3,2),2),round(min(o,last)-rand.uniform(.3,2),2),last,rand.randrange(100,1600)])
    return ret
def fixture(route):
    u=urlparse(route.request.url)
    if u.netloc!=f'127.0.0.1:{server.server_port}': route.abort();return
    if not u.path.startswith('/api/'):route.continue_();return
    q=parse_qs(u.query);tf=q.get('tf',['M15'])[0];rr=rows(tf)
    path=u.path.split('/')[-1]
    if path=='bars' or path=='older': result={'rows':rr,'first':rr[0][0],'last':rr[-1][0],'total':len(rr)}
    elif path=='state':result={'now':now,'gold':{'symbol':'XAUUSD','msg':'离线测试样例','book':[],'at':0,'recordError':'','tick':None,'live':False,'historyOffset':0,'rows':[],'daily':rows('D1')[-2:]}}
    elif path=='overview':
        items=[]
        for idx,(name,sym,src,val,chg) in enumerate([('黄金','XAUUSD','mt5',4263.02,.42),('贵州茅台','600519','cn',1486.88,-.35),('标普500','SPX','yahoo',6125.34,.18),('英伟达','NVDA','us',187.25,1.43),('比特币','BTC-USDT','okx',92345.50,-.68),('恒生指数','HSI','hk',25889.2,.53),('以太坊','ETH-USDT','okx',3212.23,-.21),('纳斯达克','IXIC','yahoo',22123.2,.89)]):
            items.append(dict(name=name,symbol=sym,source=src,price=val,change=chg,prices=[round(val*(1+math.sin(x/4+idx)*.003+x/20000),2) for x in range(20)],stamp=now-900,quoteAt=now,provider=src.upper(),fetched=now,stale=False,status='测试数据'))
        for i in range(5):
            items.append(dict(items[3], name=f'测试标的 {i}', symbol=f'DEMO{i}', change=i/10))
        result={'now':now,'items':items}
    elif path=='ai':result={'config':{'configured':False,'models':[]},'job':{},'ict':False}
    elif path=='instruments':result={'items':[],'results':[]}
    elif path=='micro': result={'depth':[],'tape':[],'seconds':[],'bins':[],'moves':[],'now':now,'cursor':0,'rows':[]}
    elif path=='coverage': result={'ranges':[],'bars':[],'ticks':[],'book':[]}
    elif path=='health': result={'ok':True}
    else:result={}
    route.fulfill(status=200,json=result)
with sync_playwright() as p:
    browser=p.chromium.launch(channel='msedge',headless=True)
    for label,size in [('desktop',{'width':1440,'height':900}),('mobile',{'width':390,'height':844})]:
        ctx=browser.new_context(viewport=size,device_scale_factor=1)
        ctx.route('**/*',fixture)
        page=ctx.new_page()
        page.set_default_timeout(5000)
        errors=[]
        page.on('pageerror',lambda e:errors.append(str(e)))
        page.goto(base+'/',wait_until='domcontentloaded');page.wait_for_timeout(1800)
        page.evaluate('''()=>{const tag=document.createElement("div");tag.textContent="合成行情 · 界面测试";tag.style.cssText="position:fixed;right:12px;bottom:44px;z-index:2147483647;pointer-events:none;background:#222325;color:#dec086;border:1px solid #444;padding:4px 8px;border-radius:4px;font:12px sans-serif";document.body.append(tag)}''')
        try:page.wait_for_function("()=>document.querySelector('iframe')?.contentWindow?.chartState?.axis || window.chartState?.axis",timeout=4000)
        except Exception as e:raise AssertionError("Chart did not render") from e
        page.screenshot(path=str(out/f'{phase}-{label}-chart.png'),full_page=True)
        if label=='desktop':
            page.wait_for_function("()=>document.querySelector('.barQuote number-flow')?.value>0")
            page.evaluate("""()=>{
              const state=document.querySelector('.chartFrame').contentWindow.chartState;
              const box=document.querySelector('.chartWindow'), bar=[...state.rows.at(-1)];
              bar[4]-=.01;
              terminal.updateQuote(box,{...state,rows:[bar]});
              if(box.querySelector('number-flow').value!==bar[4])throw Error('Quote update failed');
              terminal.updateQuote(box,state);
            }""")
            page.locator('#settings').hover()
            page.wait_for_selector('.terminalTip:visible')
            assert page.locator('.terminalTip').evaluate('(t)=>t.getBoundingClientRect().right<=innerWidth')
            page.frame_locator('.chartFrame').first.locator('#price').click()
            page.keyboard.press('Control+k')
        else:
            assert page.locator('#marketPicker').get_attribute('data-status')=='历史行情'
            page.locator('#commands').click()
        page.wait_for_selector('#palette[open]')
        page.keyboard.press('ArrowDown')
        assert page.locator('#commandList [aria-selected=true]').inner_text()=='市场总览'
        page.screenshot(path=str(out/f'{phase}-{label}-commands.png'),full_page=True,animations='disabled')
        page.keyboard.press('Escape')
        assert not page.locator('#palette').is_visible()
        print(label,'scroll',page.evaluate("({width:innerWidth,scroll:document.documentElement.scrollWidth,header:document.querySelector('header')?.scrollWidth})"),'chart',page.evaluate("()=>!!(document.querySelector('iframe')?.contentWindow?.chartState?.axis||window.chartState?.axis)"),'errors',errors[:6])
        try:
            page.locator('#openOverview').click(timeout=4000);page.wait_for_timeout(600)
            page.screenshot(path=str(out/f'{phase}-{label}-market.png'),full_page=True)
            print(label,'market rows',page.locator('#mcBody tr').count())
            page.select_option('#mcSize','10')
            page.click('#mcNext')
            assert page.locator('#mcBody tr[data-row]').count()==3
            page.click('[data-sort=change]')
            assert page.locator('#mcBody .mcOpen').first.inner_text().startswith('英伟达')
            page.click('#mcBody .mcStar')
            page.click('[data-scope=favorites]')
            assert page.locator('#mcBody tr[data-row]').count()==1
            assert 'NVDA' in page.evaluate("localStorage.getItem('goldwatch.overview.favorites')")
            page.click('[data-scope=all]')
            page.locator('#mcFilter').fill('NVDA');assert page.locator('#mcBody tr').count()==1
            page.locator('#mcBody .mcOpen').focus()
            page.wait_for_timeout(1400)
            assert page.locator('#mcBody .mcOpen:focus').count()==1
            page.locator('#closeCenter').click()
        except Exception as e:raise AssertionError('Market overview failed') from e
        if label=='desktop':
            try:
                frame=page.frame_locator('.chartFrame').first
                page.click('#commands')
                page.fill('#commandQuery','H1')
                page.keyboard.press('Enter')
                page.wait_for_function("()=>document.querySelector('iframe')?.contentWindow?.chartState?.tf==='H1'")
                print('period switch PASS',page.locator('.windowSource').first.text_content())
                frame.locator('#studies').click(timeout=4000)
                frame.locator('[data-do=tab-research]').click(timeout=4000)
                page.wait_for_timeout(400)
                page.screenshot(path=str(out/f'{phase}-{label}-research.png'),full_page=True)
                frame.locator('[data-do=close]').click()
                print('research dialog PASS')
            except Exception as e:raise AssertionError('Research interaction failed') from e
            try:
                page.locator('#aiToggle').click(timeout=4000);page.wait_for_timeout(500);page.screenshot(path=str(out/f'{phase}-{label}-ai.png'),full_page=True)
                page.locator('#aiClose').click()
            except Exception as e:raise AssertionError('AI panel failed') from e
            page.evaluate("()=>{notify('已保存布局');notify('已切换周期');notify('已切换周期')}")
            assert page.locator('#notice>div').count()==2
            page.locator('#notice').hover()
            page.locator('#notice button').last.click()
            assert page.locator('#notice>div').count()==1
            page.click('#newWindow')
            page.wait_for_function("()=>[...document.querySelectorAll('.chartFrame')].every(f=>f.contentWindow.chartState?.axis)")
            tabs=page.locator('#openCharts button')
            order=tabs.all_text_contents()
            assert len(order)==2
            tabs.last.press('Alt+ArrowLeft')
            assert tabs.all_text_contents()==order[::-1]
            page.wait_for_timeout(250)
            tabs.first.drag_to(tabs.last,target_position={'x':120,'y':10})
            assert tabs.all_text_contents()==order
            print('commands, favorites, pagination, focus, notifications and tab reorder PASS')
        print(label,'final errors',errors[:8]);assert not errors,errors;assert page.evaluate('document.documentElement.scrollWidth<=innerWidth');ctx.close()
    browser.close()
server.shutdown()


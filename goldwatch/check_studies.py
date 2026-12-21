"""Desktop indicator checks using an isolated browser and the local gold archive."""
from playwright.sync_api import sync_playwright


def check(page):
    errors=[]
    page.on("pageerror",lambda exc:(print(exc),errors.append(exc)))
    page.set_default_timeout(25000)
    page.goto("http://127.0.0.1:8876/")
    page.click("#replayMode")
    page.fill("#replayStart","2026-12-01T14:58:01")
    page.click("#replayGo")
    page.wait_for_function("()=>document.querySelector('iframe')?.contentWindow.chartState?.reviewLoadedAt===1796108281")
    f=page.frame_locator("iframe").first
    chart=f.locator("#price")
    def ev(code):
        return chart.evaluate("()=>"+code)
    def click(selector):
        f.locator(selector).first.click()
    def act(action):
        click("[data-do='"+action+"']")
    click("#studies")
    f.locator("#studyCenter").screenshot(path="local/indicator-library.png")
    f.locator("#studyQuery").fill("布林")
    click("[data-kind=BOLL] [data-do=star]")
    click("[data-kind=BOLL] [data-do=add]")
    act("filter-收藏")
    assert f.locator("[data-kind=BOLL]").count()==1
    act("tab-library")
    for k in ["RSI","MACD","EMA"]:
        click("[data-kind="+k+"] [data-do=add]")
    act("tab-current")
    f.locator("#studyBody [data-do=edit]").nth(3).click()
    f.locator("#studyForm input[name=n]").fill("12")
    f.locator("#studyForm input[name=minutes]").fill("60")
    click("#studyForm .primary")
    assert ev("Studies.compute()[3].lines[0].some(Number.isFinite)")
    assert ev("document.querySelectorAll('#studyStack canvas').length") == 2
    assert ev("document.querySelector('#studyStack canvas').clientWidth===document.querySelector('#price').clientWidth")
    page.screenshot(path="local/indicator-chart.png")
    click("#studyStack [data-do=max]")
    assert ev("document.querySelector('#studyStack').classList.contains('studyMax')")
    click("#studyStack [data-do=max]")
    click("#studyStack [data-do=fold]")
    click("#studyStack [data-do=fold]")
    click("#studies")
    act("tab-alerts")
    act("newRule")
    f.locator("input[name=ruleName]").fill("测试条件")
    before=ev("S.history.at(-1)[4]")
    after=ev("reviewCandles('M15',1796108401).then(data=>data.rows.at(-1)[4])")
    assert before!=after
    first=f.locator("#ruleRows .ruleLine").first
    first.locator("select").nth(1).select_option("up" if after>before else "down")
    first.locator("input").fill(str((before+after)/2))
    act("addCond")
    f.locator("#ruleRows .ruleLine").nth(1).locator("select").first.select_option(index=4)
    click("#studyRule .primary")
    assert ev("S.studySet.rules[0].conditions.length") == 2
    act("close")
    def go(t):
        page.evaluate("(t)=>workspaceReplay.go(t)",t)
        page.wait_for_function("(t)=>document.querySelector('iframe').contentWindow.chartState?.reviewLoadedAt===t",arg=t)
    go(1796108341)
    assert ev("!S.studyLog?.length")
    go(1796108401)
    assert ev("S.studyLog?.length===1&&S.studyLog[0].time===1796108400&&!$('studyToast').hidden")
    go(1796108461)
    assert ev("S.studyLog.length===1")
    go(1796108281)
    assert ev("S.studyLog.length===0&&$('studyToast').hidden")
    click("#studies")
    act("tab-templates")
    f.locator("#templateName").fill("复盘模板")
    act("saveTemplate")
    act("load-p3")
    assert ev("S.studySet.items[1].kind")== "REGIME"
    page.screenshot(path="local/indicator-state.png")
    click("#studies")
    act("tab-templates")
    act("load-0")
    assert ev("S.studySet.items.length===4&&S.studySet.rules.length===1")
    click("#studyPeriod")
    act("period-10")
    page.wait_for_function("()=>document.querySelector('iframe').contentWindow.chartState?.chartSeconds===600&&document.querySelector('iframe').contentWindow.chartState?.rows.length>40")
    assert ev("S.rows.at(-1)[0]===1796107800")
    page.select_option("#replayStep","60")
    page.click("#replayNext")
    page.wait_for_function("()=>document.querySelector('iframe').contentWindow.chartState?.reviewLoadedAt===1796108341")
    assert ev("S.rows.at(-1)[0]===1796107800")
    click("#tools [data-c=M15]")
    page.wait_for_function("()=>document.querySelector('iframe').contentWindow.chartState?.chartSeconds===900&&document.querySelector('iframe').contentWindow.chartState?.rows.length>40")
    assert ev("S.customMinutes===0")
    page.reload()
    f.locator("#studyStack canvas").first.wait_for()
    assert ev("S.studySet.items.length===4&&S.studySet.rules.length===1")
    page.click("#newWindow")
    page.click("#tileWindows")
    second=page.frame_locator("iframe").nth(1)
    second.locator("#studies").click()
    second.locator("[data-do=tab-templates]").click()
    second.locator("[data-do=load-p4]").click()
    page.wait_for_function("""()=>[...document.querySelectorAll('iframe')].every(f=>{
        const s=f.contentWindow.chartState
        return s?.axis&&s.rows.length>50
    })""")
    assert second.locator("#price").evaluate("()=>Studies.compute().every(d=>d.lines[0].some(Number.isFinite))")
    assert ev("S.studySet.items[0].kind==='BOLL'")
    page.screenshot(path="local/indicator-split.png")
    page.click("#workspace")
    page.click("#saveWorkspace")
    page.reload()
    page.wait_for_function("""()=>document.querySelectorAll('iframe').length===2&&
        [...document.querySelectorAll('iframe')].every(f=>f.contentWindow.chartState?.studySet?.items?.length===4)""")
    assert page.evaluate("""()=>[...document.querySelectorAll('iframe')].map(f=>{
        const set=f.contentWindow.chartState.studySet
        return set.items[0].kind+'-'+set.rules.length
    }).sort()""")==["BOLL-1","VWAP-0"]
    assert not errors,errors
    print("Library, favorites, 4 overlays/panels, templates, rules, periods and replay passed")


if __name__=="__main__":
    with sync_playwright() as pw:
        browser=pw.chromium.launch(channel="msedge",headless=True)
        page=browser.new_page(viewport={"width":1600,"height":980})
        try:
            check(page)
        finally:
            page.screenshot(path="local/studies-last.png")
            browser.close()

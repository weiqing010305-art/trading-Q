"""Isolated browser tests, local archive and no model calls."""
import re
from playwright.sync_api import sync_playwright, expect


def check(page):
    errors=[]
    page.on('pageerror',lambda e:(print(e),errors.append(str(e))))
    page.on("console",lambda m:print(m.text[:220]) if m.type=="error" else None)
    page.set_default_timeout(16000)
    page.goto("http://127.0.0.1:8876/")
    page.click("#replayMode")
    page.fill("#replayStart","2026-12-01T14:58:01")
    page.click("#replayGo")
    page.wait_for_function("()=>document.querySelector('iframe')?.contentWindow.chartState?.reviewLoadedAt===1796108281")
    f=page.frame_locator(".chartFrame").first
    def ev(code):
        return f.locator("#price").evaluate("()=>"+code)
    def click(selector):
        f.locator(selector).first.click()
    def go(t):
        page.evaluate("(t)=>workspaceReplay.go(t)",t)
        page.wait_for_function("(t)=>document.querySelector('iframe').contentWindow.chartState.reviewLoadedAt===t",arg=t)
    click("#labToggle")
    click("[data-lab=zones]")
    click("[data-lab=settings]")
    f.locator("#labOptions [name=fill]").select_option("50")
    f.locator("#labOptions [name=price]").check()
    click("#labOptions .primary")
    expect(f.locator("#labBand tbody tr").first).to_be_visible()
    page.screenshot(path="local/lab-matrix.png")
    click("[data-lab=settings]")
    f.locator("#labOptions [name=lower]").check()
    click("#labOptions .primary")
    expect(f.locator("#labBand tbody tr").first).to_contain_text("M1")
    expect(f.locator("#labBand tbody tr").first.locator("td").nth(1)).to_have_text(re.compile(r".*\d+\.\d+.*"))
    click("[data-lab=action]")
    expect(f.locator(".paCards")).to_contain_text("多头")
    page.screenshot(path="local/lab-pa.png")
    click("#studies")
    click("[data-do=tab-pine]")
    click("#pineRun")
    expect(f.locator("#pineResult")).to_contain_text('已计算',timeout=6500)
    click("#pineSave")
    with page.expect_download() as exported:
        click("#pineExport")
    script=exported.value.path().read_text(encoding="utf8")
    assert 'ta.ema' in script
    f.locator("#pineFile").set_input_files({"name":"gold.pine","mimeType":"text/plain","buffer":script.encode("utf8")})
    expect(f.locator("#pineName")).to_have_value("gold")
    click("#pineRun")
    expect(f.locator("#pineResult")).to_contain_text('已计算')
    page.screenshot(path="local/lab-editor.png")
    click("#pineApply")
    expect(f.locator("#studyStack .studyHead span").first).to_have_text(re.compile(r"-?\d+\.\d+"))
    click("#studyStack [data-do=edit]")
    f.locator("#pineName").fill("已更新")
    click("#pineSave")
    click("#pineApply")
    expect(f.locator("#studyStack .studyHead").first).to_contain_text("已更新")
    click("#studies")
    click("[data-do=tab-pine]")
    f.locator("#pineCode").fill('//@version=6\nindicator("价格")\nplot(close, "价格")')
    f.locator("#pineName").fill("金价")
    f.locator("#pineWhere").select_option("main")
    click("#pineApply")
    expect(f.locator("#studyLegend span").first).to_have_text(re.compile(r".*\d+\.\d+"))
    before=ev("S.history.at(-1)[4]")
    after=ev("reviewCandles('M15',1796108401).then(data=>data.rows.at(-1)[4])")
    click("#studies")
    click("[data-do=tab-alerts]")
    click("[data-do=newRule]")
    f.locator("[name=ruleName]").fill("Pine 触发")
    cond=f.locator(".ruleLine").first
    cond.locator("select").first.select_option(index=2)
    cond.locator("select").nth(1).select_option('up' if after>before else 'down')
    cond.locator("input").fill(str((before+after)/2))
    click("#studyRule .primary")
    click("[data-do=close]")
    go(1796108401)
    expect(f.locator("#studyToast")).to_contain_text("Pine 触发")
    assert ev("Studies.compute()[1].lines[0].at(-2)===S.history.at(-1)[4]")
    threshold=(before+after)/2
    previous=after
    expected=1
    for at in [1796109301,1796110201,1796111101]:
        go(at)
        assert ev("Studies.compute()[1].lines[0].at(S.history.length-1)===S.history.at(-1)[4]")
        current=ev("S.history.at(-1)[4]")
        crossed=(previous<=threshold<current) if after>before else (previous>=threshold>current)
        expected+=int(crossed)
        previous=current
        assert ev("S.studyLog.length")==expected
        assert ev("new Set(S.studyLog.map(e=>e.time)).size===S.studyLog.length")
    go(1796108281)
    expect(f.locator("#studyToast")).to_be_hidden()
    click("#labResearch")
    expect(f.locator("#rOut")).to_contain_text("信号数")
    for i,key in enumerate(["信号数","有效样本","净价差","样本外验证","相关系数","复盘教练"]):
        click("[data-research='"+str(i)+"']")
        expect(f.locator("#rOut")).to_contain_text(key)
        if i in [1,2,3]:
            page.screenshot(path="local/lab-research-"+str(i)+".png")
    click("[data-research='0']")
    f.locator("#rRule").select_option(index=1)
    click("#rGo")
    expect(f.locator("#rOut")).to_contain_text("信号数")
    click("[data-do=close]")
    page.click("#practice")
    page.click("#applyAccount")
    page.wait_for_function("()=>!document.querySelector('#pLong').disabled")
    page.fill("#pQty","0.01")
    page.click("#pLong")
    page.wait_for_selector("#exitTrade")
    page.click("#exitTrade")
    page.wait_for_function("()=>workspaceReplay.paper.reviewTrades().length===1")
    page.click("#paperClose")
    click("#labResearch")
    click("[data-research='5']")
    expect(f.locator("#rReview")).to_contain_text("模拟损益")
    page.screenshot(path="local/lab-coach.png")
    click("[data-do=close]")
    page.reload()
    expect(f.locator("#labBand")).to_be_visible()
    expect(f.locator("#studyLegend span").first).to_have_text(re.compile(r".*\d+\.\d+"))
    assert not errors,errors
    print("MTF, PA, PineTS, script alerts, rewind, research and restore passed")


if __name__=="__main__":
    with sync_playwright() as pw:
        browser=pw.chromium.launch(channel="msedge",headless=True)
        page=browser.new_page(viewport={"width":1600,"height":980})
        try:
            check(page)
        finally:
            page.screenshot(path="local/lab-last.png")
            browser.close()

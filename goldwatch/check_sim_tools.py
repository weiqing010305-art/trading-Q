"""Isolated local replay smoke test with December 2026 XAUUSD quotes."""
from playwright.sync_api import sync_playwright


def check(page):
    errors=[]
    page.on("pageerror",lambda exc: (print(exc),errors.append(exc)))
    page.set_default_timeout(9000)
    page.goto("http://127.0.0.1:8876/")
    page.click("#replayMode")
    page.fill("#replayStart","2026-12-01T14:58:01")
    page.click("#practice")
    page.click("#applyAccount")
    page.wait_for_selector("#pLong:enabled")
    page.select_option("#replayStep","900")
    page.fill("#pSL","3644.80")
    page.select_option("#riskMode","usd")
    page.fill("#budget","1.10")
    assert page.input_value("#pQty")=="0.02"
    page.click("#pLong")
    page.click("#replayNext")
    page.wait_for_function("()=>workspaceReplay.time>1796108281")
    assert page.evaluate("workspaceReplay.time")==1796108281.184001
    page.wait_for_selector("#pLong:enabled")
    page.select_option("#riskMode","manual")
    chart=page.frame_locator("iframe").first.locator("#price")
    chart.click(button="right",position={"x":500,"y":130})
    page.frame_locator("iframe").first.locator("[data-act=buyAt]").click()
    assert page.input_value("#pKind")!="market"
    page.click("#pLong")
    page.wait_for_function("()=>document.querySelector('iframe').contentWindow.chartState.orderHits.some(t=>t.field==='trigger')")
    tag=chart.evaluate("()=>S.orderHits.find(t=>t.field==='trigger')")
    b=chart.bounding_box()
    x,y=b["x"]+tag["left"]+15,b["y"]+tag["y"]
    page.mouse.move(x,y)
    page.mouse.down()
    page.mouse.move(x,y-6,steps=4)
    page.mouse.up()
    assert page.evaluate("workspaceReplay.paper.order.trigger")!=tag["price"]
    page.click("#pAdd")
    page.select_option("#pKind","limit")
    page.fill("#pTrigger","3645.20")
    page.click("#pLong")
    page.click("#cancelAll")
    assert page.evaluate("workspaceReplay.paper.orders.length")==0
    page.select_option("#pKind","limit")
    page.fill("#pTrigger","3645.20")
    page.click("#pLong")
    page.click("#replayNext")
    page.wait_for_function("()=>workspaceReplay.time>1796108281.2")
    assert page.evaluate("workspaceReplay.time")==1796108281.428001
    page.wait_for_selector("#exitTrade:enabled")
    page.fill("#changeSL","3640")
    page.fill("#changeTP","3650")
    page.click("#modify")
    page.click("#pAdd")
    page.select_option("#riskMode","pct")
    page.fill("#pSL","3649")
    page.fill("#budget","1")
    assert page.input_value("#pQty")=="0.02"
    page.click("#pShort")
    page.locator("#paperDock").screenshot(path="local/sim-batch.png")
    page.click("#closeSell")
    assert page.evaluate("workspaceReplay.paper.orders.length")==1
    page.click("#pAdd")
    page.select_option("#riskMode","manual")
    page.click("#pLong")
    page.click("#closeAll")
    assert not page.evaluate("workspaceReplay.paper.order")
    page.click("[data-tab=stats]")
    assert page.locator("#pCurve polyline").count()==2
    assert "已结清 4 单" in page.inner_text("#pReport")
    assert not errors,errors
    print("Exact tick stops, risk sizing, chart order drag, bulk operations and statistics passed")


if __name__=="__main__":
    with sync_playwright() as pw:
        browser=pw.chromium.launch(channel="msedge",headless=True)
        page=browser.new_page(viewport={"width":1540,"height":960})
        try:
            check(page)
        finally:
            page.screenshot(path="local/sim-tools.png")
            browser.close()

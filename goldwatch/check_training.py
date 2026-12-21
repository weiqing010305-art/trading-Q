"""Test training and trade plans against local quotes in a temporary browser profile."""
from playwright.sync_api import sync_playwright


def check(page):
    errors = []
    page.on("pageerror",lambda exc:(print(exc),errors.append(exc)))
    page.set_default_timeout(9000)
    page.goto("http://127.0.0.1:8876/")
    page.click("#replayMode")
    page.fill("#replayStart","2026-12-01T14:58:01")
    page.click("#practice")
    page.fill("#stopOut","50")
    page.click("#applyAccount")
    page.fill("#pQty","0.04")
    page.click("#pLong")
    chart=page.frame_locator("iframe").first.locator("#price")
    page.wait_for_function("()=>document.querySelector('iframe').contentWindow.chartState.orderHits?.length===1")
    for dy in [14,-22]:
        tag=chart.evaluate("()=>S.orderHits.find(t=>t.field==='entry')")
        b=chart.bounding_box()
        x,y=b["x"]+tag["left"]+12,b["y"]+tag["y"]
        page.mouse.move(x,y)
        page.mouse.down()
        page.mouse.move(x,y+dy,steps=4)
        page.mouse.up()
    assert page.evaluate("workspaceReplay.paper.order.sl>0&&workspaceReplay.paper.order.tp>3645.5")
    page.click("#pManage")
    page.fill("#trail","2")
    page.fill("#stage0","3645.50")
    page.fill("#pct0","50")
    page.locator("#modal").screenshot(path="local/plan.png")
    page.click("#applyPlan")
    page.click("#replayNext")
    page.wait_for_function("()=>workspaceReplay.time>1796108281")
    page.wait_for_function("()=>workspaceReplay.paper.order?.qty===2")
    page.wait_for_selector("#pBE:enabled")
    page.click("#pBE")
    assert page.evaluate("workspaceReplay.paper.order.sl===workspaceReplay.paper.order.entry")
    page.click("#exitTrade")
    page.click("[data-tab=history]")
    page.get_by_text("定位",exact=True).first.click()
    page.wait_for_function("()=>workspaceReplay.time===1796108281")
    page.click("#locateExit")
    page.wait_for_function("()=>workspaceReplay.time===workspaceReplay.marker.closed")
    page.click("#train")
    page.wait_for_function("()=>workspaceReplay.blind&&workspaceReplay.time===workspaceReplay.challenge&&workspaceReplay.paper.ready")
    page.wait_for_selector("#retryTrain:enabled")
    page.wait_for_selector("#pLong:enabled")
    start=page.evaluate("workspaceReplay.time")
    assert page.locator("#replayStart").is_hidden()
    assert "2026" not in page.inner_text("#replayClock")
    page.screenshot(path="local/blind.png")
    page.click("#pLong")
    page.click("#exitTrade")
    page.click("#retryTrain")
    page.wait_for_selector("#retryTrain:enabled")
    assert page.evaluate("workspaceReplay.time")==start
    page.click("#train")
    page.click("[data-tab=history]")
    assert page.locator("#pRound option").count()==3
    assert not errors,errors
    print("Plan, drag protection, partial TP, break even, locate, blind round and repeat passed")


if __name__=="__main__":
    with sync_playwright() as pw:
        browser=pw.chromium.launch(channel="msedge",headless=True)
        page=browser.new_page(viewport={"width":1600,"height":980})
        try:
            check(page)
        finally:
            page.screenshot(path="local/training-last.png")
            browser.close()

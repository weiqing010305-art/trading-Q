"""Check order selection, buying power, local restore and footprint summaries in an isolated browser."""
from playwright.sync_api import sync_playwright


def check(page):
    errors = []
    page.on("pageerror", lambda exc: errors.append(exc))
    page.set_default_timeout(10000)
    page.goto("http://127.0.0.1:8876/")
    page.click("#replayMode")
    page.fill("#replayStart", "2026-12-01T14:58:01")
    page.click("#practice")
    page.click("#applyAccount")
    page.wait_for_function("()=>!document.querySelector('#pLong').disabled")
    page.fill("#pSL", "3641")
    page.click("#pLong")
    page.wait_for_selector("#pAdd")
    print(page.inner_text("#pTable tfoot"))
    assert "0.04 手" in page.inner_text(".pCapacity")

    # Existing users may have one order in the old storage format.
    page.evaluate("""()=>{
        const key='goldwatch.practice.v1',s=JSON.parse(localStorage.getItem(key));
        s.order=s.orders[0];delete s.orders;delete s.selectedId;
        localStorage.setItem(key,JSON.stringify(s))
    }""")

    def restore():
        page.reload()
        page.click("#replayMode")
        page.click("#practice")
        page.wait_for_selector("#exitTrade:enabled")

    restore()
    assert page.input_value("#changeSL") == "3641"
    page.click("#pAdd")
    assert page.input_value("#pSL") == ""
    page.fill("#pQty", "0.05")
    page.click("#pLong")
    assert "不足" in page.inner_text("#pMsg")
    assert page.locator("#pTable tbody tr").count() == 1
    page.fill("#pQty", "0.04")
    page.fill("#pTP", "3653")
    page.click("#pLong")
    assert page.locator("#pTable tbody tr").count() == 2
    assert "0.00 手" in page.inner_text(".pCapacity")
    page.fill("#exitQty", "0.01")
    page.click("#exitTrade")
    assert "0.01 手" in page.inner_text(".pCapacity")
    page.click("[data-ticket='2']")
    page.locator("#paperDock").screenshot(path="local/add-positions.png")
    page.click("#pAdd")
    page.click("#pShort")
    assert page.locator("#pTable tbody tr").count() == 3
    page.click("[data-ticket='1']")
    page.fill("#changeSL", "3640")
    page.click("#modify")
    restore()
    orders = page.evaluate("workspaceReplay.paper.orders")
    assert [(o["qty"], o["sl"], o["tp"]) for o in orders] == [(1,3640,0),(3,0,3653),(1,0,0)]
    assert page.evaluate("workspaceReplay.paper.order.id") == 1
    assert page.locator("#pOpen").evaluate("e=>e.scrollWidth<=e.parentElement.clientWidth")
    print(page.inner_text("#pTable tfoot"))
    page.click("#pAdd")
    page.click("#pBack")
    page.click("#exitTrade")
    assert page.evaluate("workspaceReplay.paper.orders.map(o=>o.id)") == [2,3]
    page.click("#pAdd")
    page.select_option("#pKind","limit")
    page.fill("#pTrigger","3600")
    page.click("#pLong")
    page.click("#cancelTrade")
    assert page.evaluate("workspaceReplay.paper.orders.map(o=>o.id)") == [2,3]
    page.click("#replayNext")
    page.wait_for_function("()=>workspaceReplay.time>1796108281")
    page.wait_for_selector("#exitTrade:enabled")
    page.click("#exitTrade")
    page.click("#exitTrade")
    assert page.evaluate("workspaceReplay.paper.orders.length") == 0
    page.click("[data-tab=history]")
    assert page.locator("#pTable tbody tr").count() == 5
    page.click("#paperClose")
    page.click("[data-v=flow]")
    flow=page.frame_locator("iframe").nth(1)
    page.wait_for_function("()=>document.querySelectorAll('iframe')[1].contentWindow.chartState?.flowModel?.bars.at(-1)?.count")
    flow.locator("[data-c=toggleFoot]").click()
    chart=flow.locator("#price")
    assert chart.evaluate("()=>S.flowModel.foot&&S.summary")
    bounds=chart.bounding_box()
    page.screenshot(path="local/delta-range.png",clip=dict(x=bounds["x"],y=bounds["y"]+bounds["height"]-120,width=bounds["width"],height=120))
    x,y=chart.evaluate("()=>[S.flowModel.x(1),S.flowModel.bottom+14]")
    chart.hover(position={"x":x,"y":y})
    flow.locator("#tip").wait_for()
    assert "最大 Δ" in flow.locator("#tip").inner_text()
    assert flow.locator("#tip").evaluate("e=>e.offsetTop+e.offsetHeight<=S.flowModel.bottom")
    assert not errors, errors
    print("Adding positions, partial close, margin checks, restoration and Delta range passed")


if __name__ == "__main__":
    with sync_playwright() as pw:
        browser=pw.chromium.launch(channel="msedge",headless=True)
        try:
            page=browser.new_page(viewport={"width":1600,"height":960})
            check(page)
        finally:
            page.screenshot(path="local/positions-last.png")
            browser.close()

"""Run against a running local Goldwatch using Playwright and headless Edge."""
from playwright.sync_api import sync_playwright


def check(page):
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.goto("http://127.0.0.1:8876/")
    boxes = page.locator(".chartWindow")
    frames = page.frame_locator(".chartFrame")
    page.locator("#newWindow").click()
    frames.nth(1).locator("[data-c=M5]").click()
    assert frames.first.locator("[data-c=M15]").evaluate("b=>b.classList.contains('on')")
    assert frames.nth(1).locator("[data-c=M5]").evaluate("b=>b.classList.contains('on')")
    right = boxes.nth(1)

    def action(name):
        right.locator(f"[data-action={name}]").click()

    def drag(selector, dx, dy, scope=right):
        bounds = scope.locator(selector).bounding_box()
        x, y = (bounds["x"] + bounds["width"]/2, bounds["y"] + bounds["height"]/2)
        page.mouse.move(x, y)
        page.mouse.down()
        page.mouse.move(x+dx, y+dy, steps=8)
        page.mouse.up()

    original = right.bounding_box()
    action("min")
    assert not right.is_visible()
    page.locator("#windowTabs button").nth(1).click()
    action("max")
    assert right.bounding_box()["width"] == page.viewport_size["width"]
    action("max")
    drag(".grip.sw", 100, -100)
    assert right.bounding_box()["width"] < original["width"]
    drag(".windowBar", -95, 50)
    assert right.bounding_box()["y"] > original["y"]
    page.locator("#tileWindows").click()
    assert right.bounding_box() == original
    action("close")
    assert boxes.count() == 1
    chart = frames.first
    chart.locator("#panelChoice").select_option("atr")
    for _ in range(2):
        colors = chart.locator("#price").evaluate('''() => {
            const pixel = id => Array.from($(id).getContext('2d').getImageData(1,1,1,1).data);
            return [pixel('price'), pixel('delta'), S.light, indicatorColor({light:S.light})]
        }''')
        assert colors[0] == colors[1]
        assert colors[0][3] == (255 if colors[2] else 0)
        assert colors[3] == ("#5054bb" if colors[2] else "#f4c673")
        chart.locator("[data-c=theme]").click()
    page.locator("#nav [data-v=flow]").click()
    flow = frames.nth(1)
    def check_title(label):
        page.wait_for_function("label=>document.querySelector('.focused .windowBar span').textContent.includes(label)", arg=label, timeout=4000)

    check_title("市场深度")
    flow.locator("#price").dblclick()
    check_title("报价足迹")
    assert flow.locator("#price").evaluate("()=>flowLayout($('price').clientWidth).foot")
    flow.locator("#price").dblclick()
    assert not flow.locator("#price").evaluate("()=>flowLayout($('price').clientWidth).foot")
    check_title("市场深度")
    assert flow.locator("#flowViewMode,#minutes,#footCount").count() == 0
    assert flow.locator("#depthSeconds").input_value() == "60"
    check_title("市场深度 · 1m")
    drag("#price", 180, 0, flow)
    assert flow.locator("#price").evaluate("()=>S.flowZoom?.first!=null")
    flow.locator("[data-c=followFoot]").click()
    assert flow.locator("#price").evaluate("()=>S.flowZoom?.first==null")
    flow.locator("#depthSeconds").select_option("300")
    check_title("市场深度 · 5m")
    page.locator("#newWindow").click()
    frames.nth(2).locator("#depthSeconds").wait_for()
    assert flow.locator("#depthSeconds").input_value() == "300"
    assert frames.nth(2).locator("#depthSeconds").input_value() == "60"
    assert not errors, errors


if __name__ == "__main__":
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(channel="msedge", headless=True)
        try:
            check(browser.new_page(viewport={"width": 1500, "height": 860}))
            print("Window checks passed.")
        finally:
            browser.close()

"""Run against a local Goldwatch with M15/H1 archives and headless Edge."""
from playwright.sync_api import sync_playwright


def check_studio(page):
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.set_default_timeout(6500)
    page.goto("http://127.0.0.1:8876/")
    frame = page.frame_locator(".chartFrame").first
    canvas = frame.locator("#price")
    page.wait_for_function("()=>document.querySelector('iframe')?.contentWindow?.chartState?.axis")
    bounds = canvas.bounding_box()
    right = bounds["x"] + bounds["width"] - 28

    def drag(x, dy):
        page.mouse.move(x, bounds["y"] + 245)
        page.mouse.down()
        page.mouse.move(x, bounds["y"] + 245 + dy, steps=8)
        page.mouse.up()
        page.wait_for_function("()=>!document.querySelector('iframe').contentWindow.chartState.raf")

    span = canvas.evaluate("()=>S.axis.max-S.axis.min")
    drag(right, -80)
    assert frame.locator("#autoPrice").is_visible()
    assert canvas.evaluate("()=>S.axis.max-S.axis.min") < span
    low = canvas.evaluate("()=>S.priceRange.min")
    drag(bounds["x"]+260, 50)
    assert canvas.evaluate("()=>S.priceRange.min") > low
    page.mouse.dblclick(right, bounds["y"] + 220)
    assert canvas.evaluate("()=>!S.priceRange")
    assert frame.locator("#autoPrice").is_hidden()

    def rail(tool):
        return frame.locator(f"#drawRail [data-action={tool}]")

    rail("space").click()
    assert canvas.evaluate("()=>S.axis.gutter>100")
    rail("magnet").click()
    rail("fib").click()
    canvas.click(position={"x": 192, "y": 115})
    assert canvas.evaluate("""()=>S.rows.find(r=>r[0]===S.origin.time)
        .slice(1,5).some(v=>+v.toFixed(2)===S.origin.price)""")
    canvas.click(position={"x": 570, "y": 412})
    assert canvas.evaluate("()=>notebook().items[0].kind==='fib'&&S.hits.length===7")
    rail("undo").click()
    assert canvas.evaluate("()=>!S.hits.length")
    rail("redo").click()
    assert canvas.evaluate("()=>S.hits.length===7")
    page.reload()
    page.wait_for_function("()=>document.querySelector('iframe')?.contentWindow?.chartState?.hits?.length===7")
    assert not errors, errors


def check_presets(page):
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.set_default_timeout(8000)
    page.goto("http://127.0.0.1:8876/")
    page.click("#multiChart")
    page.click("#quadCharts")
    visible = page.locator(".chartWindow:visible")

    def check_tiles(expected):
        page.wait_for_function("""n=>{
          const frames=[...document.querySelectorAll('.chartWindow:not([hidden]) iframe')];
          return frames.length===n && frames.every(f=>f.contentWindow.chartState?.axis &&
             f.contentDocument.body.classList.contains('cleanPane'))
        }""", arg=len(expected))
        order = visible.evaluate_all("""els=>els.sort((a,b)=>a.offsetTop-b.offsetTop ||
           a.offsetLeft-b.offsetLeft).map(w=>w.querySelector('iframe').contentWindow.chartState.tf)""")
        assert order == expected
        assert page.evaluate("()=>document.querySelector('header').scrollWidth<=innerWidth")

    four = ["H4", "H1", "M15", "M5"]
    check_tiles(four)
    window = visible.first
    tools = window.locator("[data-action=tools]")
    chart = window.frame_locator("iframe")
    assert chart.locator("#tools").is_hidden()
    tools.click()
    assert chart.locator("#tools").is_visible()
    tools.click()
    window.locator("[data-action=max]").click()
    assert chart.locator("#tools").is_visible()
    window.locator("[data-action=max]").click()
    assert chart.locator("#tools").is_hidden()
    page.click("#multiChart")
    page.click("#dualCharts")
    check_tiles(["H1", "M15"])
    assert page.locator("#windowTabs .minimized").count() == 2
    page.click("#multiChart")
    page.click("#quadCharts")
    check_tiles(four)
    assert page.locator("iframe").count() == 4
    page.click("#workspace")
    page.click("#saveWorkspace")
    page.reload()
    check_tiles(four)
    page.click("#replayMode")
    page.fill("#replayStart", "2026-10-15T15:30")
    page.click("#replayGo")
    page.wait_for_function("""()=>[...document.querySelectorAll('iframe')].every(f=>{
        const s=f.contentWindow.chartState;
        return s.review&&s.review===workspaceReplay.time&&s.history.length&&
               s.history.at(-1)[0]+({M5:300,M15:900,H1:3600,H4:14400})[s.tf]<=s.review
    })""")
    assert not errors, errors


def check(page):
    errors = []
    page.on("pageerror", lambda e: (errors.append(str(e)), print(e)))
    page.set_default_timeout(6000)
    page.goto("http://127.0.0.1:8876/")
    page.click("#newWindow")
    frames = page.frame_locator(".chartFrame")

    def ready():
        page.wait_for_function("""()=>document.querySelectorAll('iframe').length===2&&
          [...document.querySelectorAll('iframe')].every(f=>f.contentWindow.chartState?.axis)""")

    ready()
    first, second = frames.first, frames.nth(1)
    canvas = first.locator("#price")
    other = second.locator("#price")

    def tool(name):
        first.locator("[data-c=pen]").click()
        first.locator(f"[data-tool={name}]").click()

    def click(x, y, button="left"):
        canvas.click(position={"x": x, "y": y}, button=button)

    def count():
        return canvas.evaluate("()=>notebook().items.length")

    tool("level")
    click(120, 195)
    assert count() == 1
    assert other.evaluate("()=>S.hits.length===1")
    click(120, 195, "right")
    first.locator("[data-act=remove]").click()
    assert count() == 0
    tool("undo")
    assert count() == 1
    tool("redo")
    assert count() == 0
    tool("undo")
    for kind in ("trend", "zone", "measure"):
        tool(kind)
        click(150, 120)
        click(400, 200)
    assert count() == 3
    assert canvas.evaluate("()=>!!S.measure")
    page.keyboard.press("Escape")
    assert canvas.evaluate("()=>!S.measure")
    canvas.hover(position={"x": 370, "y": 205})
    page.wait_for_function("""()=>document.querySelectorAll('iframe')[1].contentWindow.chartState.axis.hover!=null""")
    assert other.evaluate("""()=>{const a=S.axis,t=S.rows[a.start+a.hover][0];
        return t<=S.linkTime&&S.linkTime<t+3600}""")
    anchor = canvas.evaluate("()=>S.rows[S.axis.start+S.axis.hover][0]")
    page.mouse.wheel(0, -100)
    page.wait_for_function("()=>document.querySelector('iframe').contentWindow.chartState.count>0")
    assert canvas.evaluate("()=>S.rows[S.axis.start+S.axis.hover][0]") == anchor
    zoom = canvas.evaluate("()=>S.count")
    first.locator("#returnLatest").click()
    assert canvas.evaluate("()=>!S.pan && S.count") == zoom
    assert first.locator("#returnLatest").is_hidden()
    page.click("#chartLink")
    first.locator("#panelChoice").select_option("atr")
    second.locator("#panelChoice").select_option("tick")
    page.click("#workspace")
    page.click("#saveWorkspace")
    page.reload()
    ready()
    assert count() == 3
    assert first.locator("#panelChoice").input_value() == "atr"
    assert second.locator("#panelChoice").input_value() == "tick"
    assert page.locator("#chartLink").get_attribute("aria-pressed") == "false"
    assert other.evaluate("()=>S.tf==='H1'")
    page.click("#replayMode")
    page.fill("#replayStart", "2026-10-15T15:30")
    page.click("#replayGo")
    page.wait_for_function("()=>document.querySelector('iframe').contentWindow.chartState.review>0")
    ready()
    assert count() == 0
    tool("level")
    click(180, 150)
    assert count() == 1
    page.click("#replayPrev")
    ready()
    assert canvas.evaluate("()=>!S.hits.length")
    page.click("#replayExit")
    ready()
    assert count() == 3
    page.click("#workspace")
    page.click("#forgetWorkspace")
    page.reload()
    page.locator(".chartWindow").first.wait_for()
    assert page.locator(".chartWindow").count() == 1
    page.click("[data-v=flow]")
    second.locator("#depthSeconds").select_option("300")
    other.dblclick()
    columns = other.evaluate("()=>S.flowZoom.count")
    page.click("#workspace")
    page.click("#saveWorkspace")
    page.reload()
    second.locator("#depthSeconds").wait_for()
    assert other.evaluate("()=>S.depthSeconds===300 && S.flowZoom.count") == columns
    assert not errors, errors


if __name__ == "__main__":
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel="msedge", headless=True)
        try:
            check_studio(browser.new_page(viewport={"width": 1440, "height": 900}))
            print("Price axis and drawing toolbar checks passed.")
            check_presets(browser.new_page(viewport={"width": 1366, "height": 768}))
            print("Desktop presets, restore and four-chart replay passed.")
            check(browser.new_page(viewport={"width": 1500, "height": 860}))
            print("Drawing, time link and workspace checks passed.")
        finally:
            browser.close()

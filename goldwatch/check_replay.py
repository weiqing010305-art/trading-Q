"""Exercise the workspace clock against the local dashboard."""
from playwright.sync_api import sync_playwright


def check(page):
    errors = []
    page.on("pageerror", lambda e: (errors.append(str(e)), print(e)))
    page.set_default_timeout(7000)
    page.goto("http://127.0.0.1:8876/")
    page.click("#newWindow")
    page.click("#replayMode")
    page.fill("#replayStart", "2026-10-15T15:30")
    page.click("#replayGo")
    page.wait_for_function("""()=>[...document.querySelectorAll('iframe')].every(f=>{
        const s=f.contentWindow.chartState;
        return s?.review&&s.history.length&&s.history.at(-1)[0]+(s.tf==='H1'?3600:900)<=s.review
    })""")
    assert page.locator(".chartWindow").count() == 2
    page.select_option("#replayStep", "60")
    page.click("#replayNext")
    page.wait_for_function("""()=>[...document.querySelectorAll('iframe')].every(f=>{
        const s=f.contentWindow.chartState;
        return s.reviewAsOf===workspaceReplay.time&&s.forming&&s.axis.forming
    })""")
    page.evaluate("""()=>{
        const [m15,h1]=[...document.querySelectorAll('iframe')].map(f=>f.contentWindow.chartState);
        if(m15.forming[4]!==h1.forming[4]||m15.history.at(-1)[0]+900>=m15.review||
           h1.history.at(-1)[0]+3600>=h1.review)throw Error('partial candle mismatch')
    }""")
    page.click("#replayPrev")
    page.wait_for_function("""()=>{const s=document.querySelector('iframe').contentWindow.chartState;
        return s.reviewAsOf===workspaceReplay.time&&!s.forming&&!s.axis.forming}""")
    page.select_option("#replayStep", "900")
    page.click("#replayNext")
    page.wait_for_function("""()=>document.querySelector('iframe').contentWindow.chartState.rows.at(-1)[0]===workspaceReplay.time-900""")
    page.click("#replayPrev")
    page.click("#nav [data-v=flow]")
    page.wait_for_function("""()=>document.querySelectorAll('iframe')[2]?.contentWindow.chartState?.last===workspaceReplay.time-1""")
    assert page.frame_locator("iframe").nth(2).locator("#subhead").is_hidden()
    page.click("#replayPlay")
    page.wait_for_function("()=>document.querySelector('#replayClock').textContent.includes('15:45')")
    page.click("#replayPlay")
    page.wait_for_function("""()=>[...document.querySelectorAll('iframe')].every(f=>{
        const s=f.contentWindow.chartState;
        return s.review===workspaceReplay.time&&(s.page==='flow'?s.last<s.review:s.rows.at(-1)[0]<s.review)
    })""")
    page.click("#nav [data-v=analysis]")
    page.click("#nav [data-v=pa]")
    page.wait_for_function("""()=>[...document.querySelectorAll('iframe')].slice(3).every(f=>{
        const s=f.contentWindow.chartState;
        return s?.history.length&&s.history.at(-1)[0]+900<=workspaceReplay.time
    })""")
    page.fill("#replayStart", "2026-12-17T00:45")
    page.click("#replayGo")
    page.wait_for_function("""()=>[...document.querySelectorAll('iframe')].every(f=>{
        const s=f.contentWindow.chartState;
        return s.review===workspaceReplay.time&&(s.page==='flow'?s.last===s.review-1:
          s.history.length&&s.history.at(-1)[0]+(s.tf==='H1'?3600:900)<=s.review)
    })""")
    page.click("#replayExit")
    page.wait_for_function("()=>[...document.querySelectorAll('iframe')].every(f=>!f.contentWindow.chartState.review)")
    page.wait_for_function("()=>!!document.querySelector('iframe').contentWindow.chartState.gold.rows?.length")
    page.goto("http://127.0.0.1:8876/?single=1#flow")
    page.click("#replayMode")
    page.fill("#replayStart", "2026-10-15T15:30")
    page.click("#replayGo")
    page.wait_for_function("()=>S.review&&S.last===S.review-1")
    page.click("#nav [data-v=gold]")
    page.wait_for_function("()=>S.history.length&&S.history.at(-1)[0]+900<=S.review")
    page.click("[data-c=H1]")
    page.wait_for_function("()=>S.history.length&&S.history.at(-1)[0]+3600<=S.review")
    page.click("#replayExit")
    assert not errors, errors
    print("Workspace replay passed.")


if __name__ == "__main__":
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel="msedge", headless=True)
        try:
            check(browser.new_page(viewport={"width": 1500, "height": 860}))
        finally:
            browser.close()
